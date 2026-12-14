"""Huey background task and 5-stage analysis pipeline."""

from __future__ import annotations

import hashlib
import logging
from typing import Any

from django.db import transaction
from django.utils import timezone
from huey.contrib.djhuey import task

from apps.accounts.models import UserPreference
from apps.documents.models import Document
from apps.processing.models import ProcessingJob
from apps.visuals.models import GeneratedVisual, UploadedAsset, VisualSuggestion
from providers.base import ProviderAnalysisResult
from providers.no_ai import NoAIProvider
from providers.ollama import OllamaProvider
from providers.openrouter import OpenRouterProvider
from schemas.document import DocumentContentSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.recommendations.image_recommender import recommend_asset_placements
from services.validation.grounding import verify_suggestion_grounding

logger = logging.getLogger(__name__)


def _update_stage(job: ProcessingJob, stage_key: str, stage_status: str, detail: str) -> None:
    stages = list(job.stages_json)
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
    if ai_mode == UserPreference.AIModeChoice.LOCAL_ONLY:
        return OllamaProvider()
    return NoAIProvider()


def execute_processing_job(job_id: str) -> None:
    """Idempotent 5-stage analysis pipeline executed by Huey worker."""
    job = ProcessingJob.objects.select_related("document", "owner").filter(pk=job_id).first()
    if not job:
        return
    if job.status in (ProcessingJob.Status.COMPLETED, ProcessingJob.Status.CANCELLED):
        return

    doc = job.document
    job.status = ProcessingJob.Status.RUNNING
    job.started_at = timezone.now()
    job.save(update_fields=["status", "started_at"])
    doc.status = Document.Status.PROCESSING
    doc.save(update_fields=["status", "updated_at"])

    try:
        # Stage 1: Reading document
        _update_stage(job, "reading", "working", "Reading extracted sections and blocks")
        latest_version = doc.versions.order_by("-version_number").first()
        if not latest_version:
            raise ValueError("No extracted document version available.")
        parsed_doc = DocumentContentSchema.model_validate(latest_version.content_json)
        blocks = parsed_doc.blocks
        blocks_by_id = {b.id: b for b in blocks}

        headings = [b for b in blocks if b.type == "heading"]
        paras = [b for b in blocks if b.type == "paragraph"]
        tables = [b for b in blocks if b.type == "table"]
        _update_stage(
            job,
            "reading",
            "done",
            f"Read {len(headings)} sections, {len(paras)} paragraphs, and {len(tables)} tables",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 2: Understanding content
        _update_stage(job, "understanding", "working", "Mapping heading hierarchy and factual metrics")
        prefs = doc.preferences_json or {}
        user_prefs, _ = UserPreference.objects.get_or_create(user=job.owner)
        ai_mode = str(prefs.get("ai_mode") or user_prefs.ai_mode or "none")
        audience = str(prefs.get("audience") or user_prefs.default_audience or "General readers")
        density = str(prefs.get("density") or user_prefs.default_density or "balanced")
        allowed_visuals = list(prefs.get("allowed_visual_types") or user_prefs.allowed_visual_types)
        _update_stage(
            job,
            "understanding",
            "done",
            f"Mapped {len(blocks)} blocks for {audience} ({density} density)",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 3: Identifying visual opportunities
        _update_stage(job, "identifying", "working", "Evaluating charts, diagrams, timelines, and images")
        provider = _select_provider(ai_mode)
        analysis_res: ProviderAnalysisResult = provider.analyze(
            blocks,
            allowed_visual_types=allowed_visuals,
            audience=audience,
            density=density,
            extra={"user": job.owner, "document": doc},
        )
        assets = list(UploadedAsset.objects.filter(document=doc))
        recommend_asset_placements(assets, blocks)

        _update_stage(
            job,
            "identifying",
            "done",
            f"Identified {len(analysis_res.suggestions)} candidate visuals ({analysis_res.provider_used})",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 4: Generating visual elements & deterministic grounding verification
        _update_stage(job, "generating", "working", "Verifying grounding and rendering charts & diagrams")
        accent_hex = str(prefs.get("accent_color") or "#3525CD")
        grounded_count = 0
        with transaction.atomic():
            # Keep previously accepted/edited suggestions intact; replace pending ones
            VisualSuggestion.objects.filter(document=doc, review_status=VisualSuggestion.ReviewStatus.PENDING).delete()

            for cand in analysis_res.suggestions:
                grounding = verify_suggestion_grounding(cand, blocks_by_id)
                if not grounding.passed:
                    # Reject fabricated/ungrounded AI candidates per Section 9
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
                grounded_count += 1

        _update_stage(
            job,
            "generating",
            "done",
            f"Verified and rendered {grounded_count} grounded visual suggestions",
        )
        if _is_cancelled(job_id):
            return _mark_cancelled(job, doc)

        # Stage 5: Preparing preview
        _update_stage(job, "preparing", "working", "Finalizing preview and editorial workspace")
        job.status = ProcessingJob.Status.COMPLETED
        job.provider_used = analysis_res.provider_used
        job.ai_notice = analysis_res.notice
        job.finished_at = timezone.now()
        _update_stage(
            job,
            "preparing",
            "done",
            f"Ready for review ({grounded_count} suggestions)",
        )
        job.save(update_fields=["status", "provider_used", "ai_notice", "finished_at"])
        doc.status = Document.Status.READY
        doc.save(update_fields=["status", "updated_at"])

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


@task()
def run_document_analysis_task(job_id: str) -> None:
    execute_processing_job(job_id)
