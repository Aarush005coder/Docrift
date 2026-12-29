"""Huey background task and sequential 7-stage automatic enhancement pipeline."""

from __future__ import annotations

import hashlib
import logging
from typing import Any

from django.db import transaction
from django.utils import timezone
from huey.contrib.djhuey import task

from apps.accounts.models import UserPreference
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document, DocumentVersion
from apps.processing.models import ProcessingJob, default_processing_stages
from apps.visuals.models import GeneratedVisual, UploadedAsset, VisualSuggestion
from providers.base import ProviderAnalysisResult
from providers.no_ai import NoAIProvider
from providers.ollama import OllamaProvider
from providers.openrouter import OpenRouterProvider
from schemas.document import DocumentBlockSchema, DocumentContentSchema
from services.analysis.audience_profiles import normalize_audience_profile
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.document_generation.auto_enhancer import (
    apply_audience_formatting,
    apply_auto_enhancements,
)
from services.recommendations.diversity_manager import diversify_suggestions
from services.recommendations.image_recommender import recommend_asset_placements
from services.recommendations.topic_illustrations import generate_topic_illustrations_for_doc
from services.validation.grounding import verify_suggestion_grounding

logger = logging.getLogger(__name__)


def _update_stage(job: ProcessingJob, stage_key: str, stage_status: str, detail: str) -> None:
    stages = list(job.stages_json or default_processing_stages())
    for st in stages:
        if st["key"] == stage_key:
            st["status"] = stage_status
            st["detail"] = detail
    job.current_stage = stage_key
    job.stages_json = stages
    job.save(update_fields=["current_stage", "stages_json"])


def _is_cancelled(job_id: str) -> bool:
    job = ProcessingJob.objects.filter(pk=job_id).values("cancel_requested", "status").first()
    return bool(not job or job["cancel_requested"] or job["status"] == ProcessingJob.Status.CANCELLED)


def _select_provider(ai_mode: str) -> Any:
    if ai_mode == UserPreference.AIModeChoice.CLOUD_WITH_CONSENT:
        return OpenRouterProvider()
    if ai_mode in (
        UserPreference.AIModeChoice.LOCAL_ONLY,
        UserPreference.AIModeChoice.LOCAL_WITH_CLOUD_FALLBACK,
    ):
        return OllamaProvider()
    return NoAIProvider()


def _run_analysis_with_mode(
    ai_mode: str,
    blocks: list[Any],
    *,
    allowed_visual_types: list[str],
    audience: str,
    density: str,
    extra: dict[str, Any],
) -> ProviderAnalysisResult:
    if ai_mode == UserPreference.AIModeChoice.LOCAL_WITH_CLOUD_FALLBACK:
        local_res = OllamaProvider().analyze(
            blocks,
            allowed_visual_types=allowed_visual_types,
            audience=audience,
            density=density,
            extra=extra,
        )
        if local_res.provider_used == "ollama":
            return local_res
        return OpenRouterProvider().analyze(
            blocks,
            allowed_visual_types=allowed_visual_types,
            audience=audience,
            density=density,
            extra=extra,
        )
    provider = _select_provider(ai_mode)
    return provider.analyze(
        blocks,
        allowed_visual_types=allowed_visual_types,
        audience=audience,
        density=density,
        extra=extra,
    )


def execute_processing_job(job_id: str) -> None:
    """Idempotent 7-stage enhancement pipeline executed sequentially by Huey worker."""
    job = ProcessingJob.objects.select_related("document", "owner").filter(pk=job_id).first()
    if not job:
        return
    if job.status in (ProcessingJob.Status.COMPLETED, ProcessingJob.Status.CANCELLED):
        return

    doc = job.document
    job.status = ProcessingJob.Status.RUNNING
    job.started_at = timezone.now()
    if len(job.stages_json or []) != 7:
        job.stages_json = default_processing_stages()
    job.save(update_fields=["status", "started_at", "stages_json"])
    doc.status = Document.Status.PROCESSING
    doc.save(update_fields=["status", "updated_at"])

    try:
        # Stage 1: Reading document
        _update_stage(job, "reading", "working", "Reading extracted sections, lists, tables, and figures")
        latest_version = doc.versions.order_by("-version_number").first()
        if not latest_version:
            raise ValueError("No extracted document version available.")
        parsed_doc = DocumentContentSchema.model_validate(latest_version.content_json)
        blocks = parsed_doc.blocks
        blocks_by_id = {b.id: b for b in blocks}

        headings = [b for b in blocks if b.type == "heading"]
        paras = [b for b in blocks if b.type == "paragraph"]
        tables = [b for b in blocks if b.type == "table"]
        imp_rep = latest_version.import_report_json if isinstance(latest_version.import_report_json, dict) else {}
        stage1_detail = f"Read {len(headings)} sections, {len(paras)} paragraphs, and {len(tables)} tables"
        if imp_rep.get("is_scanned"):
            ocr_pages_cnt = int(imp_rep.get("ocr_page_count") or len(imp_rep.get("ocr_pages") or []))
            ocr_langs = [str(l) for l in (imp_rep.get("ocr_languages_used") or []) if l]
            lang_label = f" ({', '.join(ocr_langs)})" if ocr_langs else ""
            if imp_rep.get("ocr_used") and ocr_pages_cnt > 0:
                stage1_detail += f" · OCR applied to {ocr_pages_cnt} scanned page(s){lang_label}"
            elif imp_rep.get("ocr_status") == "unavailable":
                stage1_detail += " · Scanned pages detected (Tesseract OCR unavailable)"
            else:
                stage1_detail += " · Scanned pages detected (OCR review needed)"
        _update_stage(
            job,
            "reading",
            "done",
            stage1_detail,
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 2: Understanding content
        _update_stage(job, "understanding", "working", "Mapping heading hierarchy, numbers, dates, and sequences")
        prefs = dict(doc.preferences_json or {})
        user_prefs, _ = UserPreference.objects.get_or_create(user=job.owner)
        ai_mode = str(prefs.get("ai_mode") or user_prefs.ai_mode or "none")
        raw_aud = prefs.get("audience_profile") or user_prefs.audience_profile_json or {}
        norm_aud = normalize_audience_profile(raw_aud if isinstance(raw_aud, dict) else {})
        fp = norm_aud["formatting_profile"]
        audience = str(
            prefs.get("audience")
            or norm_aud["audience_label"]
            or user_prefs.default_audience
            or "General readers"
        )
        density = str(prefs.get("density") or fp.get("visual_density") or user_prefs.default_density or "balanced")
        allowed_visuals = list(prefs.get("allowed_visual_types") or user_prefs.allowed_visual_types)
        _update_stage(
            job,
            "understanding",
            "done",
            f"Mapped {len(blocks)} blocks for {audience} ({density} density)",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 3: Applying audience-based formatting
        _update_stage(job, "formatting", "working", f"Applying typography and layout rules for {audience}")
        formatted_blocks, norm_aud = apply_audience_formatting(doc, blocks)
        has_manual_edits = doc.versions.filter(kind=DocumentVersion.Kind.MANUAL_EDIT).exists()
        if not has_manual_edits and formatted_blocks:
            blocks = [DocumentBlockSchema.model_validate(b) for b in formatted_blocks]
            blocks_by_id = {b.id: b for b in blocks}
        body_pt_label = (doc.preferences_json or {}).get("formatting_settings", {}).get(
            "body_font_size_pt", 11
        )
        _update_stage(
            job,
            "formatting",
            "done",
            f"Applied {norm_aud['audience_label']} typography ({body_pt_label}pt body)",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 4: Identifying visual opportunities
        _update_stage(
            job,
            "identifying",
            "working",
            "Evaluating charts, flowcharts, timelines, tables, and section illustrations",
        )
        analysis_res = _run_analysis_with_mode(
            ai_mode,
            blocks,
            allowed_visual_types=allowed_visuals,
            audience=audience,
            density=density,
            extra={"user": job.owner, "document": doc, "audience_profile": norm_aud},
        )
        diversified_candidates = diversify_suggestions(
            analysis_res.suggestions,
            allowed_visual_types=allowed_visuals,
            density=density,
            audience_profile=norm_aud,
        )

        # Score user-uploaded images OR generate local topic illustrations if none uploaded
        accent_hex = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")
        user_assets = list(
            UploadedAsset.objects.filter(document=doc).exclude(original_filename__startswith="docupolish_local_")
        )
        if user_assets:
            recommend_asset_placements(user_assets, blocks)
            placed_assets = user_assets
        else:
            tier_key = str(norm_aud.get("tier_key") or "professional")
            max_illus = 2 if tier_key in ("class_1_2", "class_3_5", "class_6_8") or density == "rich" else 1
            if "image_placement" not in set(allowed_visuals) and "diagram" not in set(allowed_visuals):
                max_illus = 0
            illus_list = generate_topic_illustrations_for_doc(
                doc,
                blocks,
                audience_tier=tier_key,
                accent_hex=accent_hex,
                max_illustrations=max_illus,
            )
            placed_assets = [item.asset for item in illus_list]

        _update_stage(
            job,
            "identifying",
            "done",
            f"Found {len(diversified_candidates)} visual(s) and {len(placed_assets)} image placement(s)",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 5: Generating visual elements & deterministic grounding verification
        _update_stage(job, "generating", "working", "Verifying factual grounding and rendering charts & diagrams")
        created_suggestions: list[VisualSuggestion] = []
        render_warnings: list[str] = []
        with transaction.atomic():
            VisualSuggestion.objects.filter(
                document=doc, review_status=VisualSuggestion.ReviewStatus.PENDING
            ).delete()

            for cand in diversified_candidates:
                grounding = verify_suggestion_grounding(cand, blocks_by_id)
                if not grounding.passed:
                    logger.info(
                        "Filtered ungrounded suggestion '%s': %s",
                        cand.title,
                        "; ".join(grounding.issues),
                    )
                    continue

                sug = VisualSuggestion.objects.create(
                    document=doc,
                    analysis_job=job,
                    visual_type=cand.visual_type,
                    title=cand.title[:255],
                    source_block_ids=cand.source_block_ids,
                    insertion_position=cand.insertion_position,
                    recommendation_reason=cand.recommendation_reason,
                    visual_content=cand.visual_content,
                    confidence_score=cand.confidence_score,
                    review_status=VisualSuggestion.ReviewStatus.PENDING,
                    grounding_passed=True,
                    grounding_issues=[],
                    provider_used=analysis_res.provider_used,
                    content_hash=hashlib.sha256(cand.title.encode("utf-8")).hexdigest(),
                )
                try:
                    if cand.visual_type == "chart":
                        rendered = render_chart_assets(cand.visual_content, accent_hex=accent_hex)
                        GeneratedVisual.objects.create(
                            document=doc,
                            suggestion=sug,
                            visual_type="chart",
                            spec_json=cand.visual_content,
                            svg_storage_key=rendered.svg_storage_key,
                            png_storage_key=rendered.png_storage_key,
                            spec_hash=rendered.spec_hash,
                        )
                    elif cand.visual_type in ("flowchart", "diagram", "timeline"):
                        rendered_d = render_diagram_assets(cand.visual_content, accent_hex=accent_hex)
                        GeneratedVisual.objects.create(
                            document=doc,
                            suggestion=sug,
                            visual_type=cand.visual_type,
                            spec_json={**cand.visual_content, "mermaid_code": rendered_d.mermaid_code},
                            svg_storage_key=rendered_d.svg_storage_key,
                            png_storage_key=rendered_d.png_storage_key,
                            spec_hash=rendered_d.spec_hash,
                        )
                    created_suggestions.append(sug)
                except Exception as exc:
                    logger.warning("Visual rendering skipped for '%s': %s", cand.title, exc)
                    render_warnings.append(f"Skipped unrenderable visual '{cand.title}'.")

        _update_stage(
            job,
            "generating",
            "done",
            f"Verified and rendered {len(created_suggestions)} grounded visuals",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 6: Inserting visuals into editable document draft
        auto_enhance = bool((doc.preferences_json or {}).get("auto_enhance", True))
        _update_stage(
            job,
            "inserting",
            "working",
            "Inserting approved visuals near their source sections"
            if auto_enhance
            else "Saving visual suggestions for manual review",
        )
        outcome = apply_auto_enhancements(
            doc,
            job.owner,
            formatted_blocks=formatted_blocks,
            suggestions=created_suggestions,
            assets=placed_assets,
            auto_insert=auto_enhance,
        )
        all_notices = [n for n in [analysis_res.notice, *render_warnings, *outcome.warnings] if n]
        _update_stage(
            job,
            "inserting",
            "done",
            (
                f"Inserted {outcome.inserted_count} visual(s) into editable document"
                if auto_enhance
                else f"Prepared {len(created_suggestions)} suggestion(s) for manual approval"
            ),
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 7: Preparing final preview
        _update_stage(job, "preparing", "working", "Finalizing editable preview and export workspace")
        job.status = ProcessingJob.Status.COMPLETED
        job.provider_used = analysis_res.provider_used
        job.ai_notice = " · ".join(all_notices)[:500]
        job.finished_at = timezone.now()
        _update_stage(
            job,
            "preparing",
            "done",
            (
                f"Enhanced draft ready ({outcome.inserted_count} visual(s) inserted)"
                if auto_enhance
                else f"Ready for review ({len(created_suggestions)} suggestions)"
            ),
        )
        job.save(update_fields=["status", "provider_used", "ai_notice", "finished_at"])
        doc.status = Document.Status.READY
        doc.save(update_fields=["status", "updated_at"])
        record_activity(
            job.owner,
            ActivityLog.ActivityType.DOCUMENT_ENHANCED,
            f"Enhanced '{doc.title}' ({outcome.inserted_count} visuals inserted)"
            if auto_enhance
            else f"Analyzed '{doc.title}' ({len(created_suggestions)} suggestions)",
            document=doc,
            metadata={
                "provider": analysis_res.provider_used,
                "inserted_visuals": outcome.inserted_count,
            },
        )

    except Exception:
        logger.exception("Processing job %s failed", job_id)
        job.status = ProcessingJob.Status.FAILED
        job.error_code = "processing_failed"
        job.error_message = "We could not finish analyzing this document. You can retry or continue editing manually."
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error_code", "error_message", "finished_at"])
        doc.status = Document.Status.FAILED
        doc.save(update_fields=["status", "updated_at"])


def _mark_cancelled(job: ProcessingJob, doc: Document) -> None:
    job.status = ProcessingJob.Status.CANCELLED
    job.finished_at = timezone.now()
    job.save(update_fields=["status", "finished_at"])
    doc.status = Document.Status.CANCELLED
    doc.save(update_fields=["status", "updated_at"])


@task(retries=2, retry_delay=10)
def run_document_analysis_task(job_id: str) -> None:
    execute_processing_job(job_id)
