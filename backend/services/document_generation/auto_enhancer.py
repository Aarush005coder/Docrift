"""One-click automatic document formatting, visual conversion, and source-anchored placement."""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any

from apps.accounts.models import User
from apps.documents.models import Document, DocumentVersion
from apps.documents.services import save_document_version
from apps.visuals.models import GeneratedVisual, UploadedAsset, VisualSuggestion
from schemas.document import DocumentBlockSchema
from services.analysis.audience_profiles import normalize_audience_profile
from services.analysis.structure_enhancer import enhance_document_structure
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets

logger = logging.getLogger(__name__)


@dataclass
class AutoEnhanceOutcome:
    inserted_count: int = 0
    warnings: list[str] = field(default_factory=list)
    new_version_number: int | None = None


def suggestion_to_block(
    sug: VisualSuggestion,
    doc: Document,
    edited_content: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Convert a grounded VisualSuggestion into a canonical DocumentBlock dict."""
    visual_content = dict(edited_content or sug.visual_content)
    accent = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")
    block_uuid = str(uuid.uuid4())
    source_meta = {
        "source_block_ids": list(sug.source_block_ids),
        "recommendation_reason": sug.recommendation_reason,
    }

    if sug.visual_type == "chart":
        rendered = render_chart_assets(visual_content, accent_hex=accent)
        gv, _ = GeneratedVisual.objects.update_or_create(
            suggestion=sug,
            defaults={
                "document": doc,
                "visual_type": "chart",
                "spec_json": visual_content,
                "svg_storage_key": rendered.svg_storage_key,
                "png_storage_key": rendered.png_storage_key,
                "spec_hash": rendered.spec_hash,
            },
        )
        return {
            "id": block_uuid,
            "type": "chart",
            "text": visual_content.get("title", sug.title),
            "caption": f"Figure — {visual_content.get('title', sug.title)}",
            "alt_text": visual_content.get("title", sug.title),
            "source_block_id": sug.source_block_ids[-1] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
            "visual_id": str(gv.id),
            "visual_spec": visual_content,
            "meta": source_meta,
        }

    if sug.visual_type in ("flowchart", "diagram", "timeline"):
        rendered_d = render_diagram_assets(visual_content, accent_hex=accent)
        spec_with_mmd = {**visual_content, "mermaid_code": rendered_d.mermaid_code}
        gv, _ = GeneratedVisual.objects.update_or_create(
            suggestion=sug,
            defaults={
                "document": doc,
                "visual_type": str(sug.visual_type),
                "spec_json": spec_with_mmd,
                "svg_storage_key": rendered_d.svg_storage_key,
                "png_storage_key": rendered_d.png_storage_key,
                "spec_hash": rendered_d.spec_hash,
            },
        )
        return {
            "id": block_uuid,
            "type": sug.visual_type,
            "text": visual_content.get("title", sug.title),
            "caption": f"Diagram — {visual_content.get('title', sug.title)}",
            "alt_text": visual_content.get("title", sug.title),
            "source_block_id": sug.source_block_ids[-1] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
            "visual_id": str(gv.id),
            "visual_spec": spec_with_mmd,
            "meta": source_meta,
        }

    if sug.visual_type == "table":
        return {
            "id": block_uuid,
            "type": "table",
            "text": visual_content.get("title", sug.title),
            "rows": visual_content.get("rows", []),
            "has_header": True,
            "caption": f"Table — {visual_content.get('title', sug.title)}",
            "alt_text": visual_content.get("title", sug.title),
            "source_block_id": sug.source_block_ids[-1] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
            "meta": source_meta,
        }

    return {
        "id": block_uuid,
        "type": "callout",
        "text": str(visual_content.get("text", sug.recommendation_reason)),
        "callout_kind": str(visual_content.get("callout_kind", "summary")),
        "caption": str(visual_content.get("title", sug.title)),
        "source_block_id": sug.source_block_ids[-1] if sug.source_block_ids else None,
        "origin": "ai_suggestion",
        "meta": source_meta,
    }


def insert_block_relative(
    blocks: list[dict[str, Any]],
    new_block: dict[str, Any],
    insertion_position: dict[str, Any],
) -> None:
    """Insert a visual block directly adjacent to its cited source anchor while preserving section flow."""
    anchor_id = insertion_position.get("anchor_block_id")
    placement = insertion_position.get("placement", "after")
    if anchor_id:
        for idx, b in enumerate(blocks):
            if b.get("id") == anchor_id:
                if placement == "before":
                    blocks.insert(idx, new_block)
                    return
                # Skip past already-inserted AI visuals attached to the same anchor so order stays natural
                pos = idx + 1
                while pos < len(blocks) and blocks[pos].get("source_block_id") == anchor_id and blocks[pos].get(
                    "origin"
                ) == "ai_suggestion":
                    pos += 1
                blocks.insert(pos, new_block)
                return
    blocks.append(new_block)


def apply_audience_formatting(
    doc: Document,
    blocks: list[DocumentBlockSchema],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Apply semantic structure enhancement, progressive typography, and audience layout tokens."""
    prefs = dict(doc.preferences_json or {})
    raw_aud = prefs.get("audience_profile") or prefs
    norm_aud = normalize_audience_profile(raw_aud if isinstance(raw_aud, dict) else {})
    fp = norm_aud["formatting_profile"]

    style_key = str(prefs.get("style") or "professional").lower()
    existing_fmt = prefs.get("formatting_settings") if isinstance(prefs.get("formatting_settings"), dict) else {}

    refined, typo = enhance_document_structure(
        blocks,
        doc_title=doc.title or "",
        style_key=style_key,
        formatting_profile=fp,
        existing_formatting_settings=existing_fmt,
    )

    merged_fmt = {**existing_fmt, **typo}
    if existing_fmt.get("heading_styles") and isinstance(existing_fmt["heading_styles"], dict):
        merged_fmt["heading_styles"] = {**typo["heading_styles"], **existing_fmt["heading_styles"]}

    prefs["audience_profile"] = norm_aud
    prefs["audience"] = norm_aud["audience_label"]
    prefs["style"] = typo["style"]
    prefs["body_font_size"] = int(fp.get("body_font_size") or round(typo["body_font_size_pt"] * 1.333))
    prefs["section_spacing"] = fp.get("section_spacing", "comfortable")
    prefs["heading_scale"] = fp.get("heading_scale", "balanced")
    prefs["line_height"] = typo["default_line_height"]
    prefs["accent_color"] = merged_fmt.get("accent_color") or typo["accent_color"]
    prefs["formatting_settings"] = merged_fmt
    prefs.setdefault("page_margins", "wide" if fp.get("section_spacing") == "relaxed" else "standard")
    if prefs.get("page_margins") == "relaxed":
        prefs["page_margins"] = "wide"
    doc.preferences_json = prefs
    doc.save(update_fields=["preferences_json", "updated_at"])

    return refined, norm_aud


def apply_auto_enhancements(
    doc: Document,
    user: User,
    *,
    formatted_blocks: list[dict[str, Any]],
    suggestions: list[VisualSuggestion],
    assets: list[UploadedAsset],
    auto_insert: bool = True,
) -> AutoEnhanceOutcome:
    """Build and insert all approved visuals & placed images/illustrations into a new DocumentVersion."""
    outcome = AutoEnhanceOutcome()
    latest = doc.versions.order_by("-version_number").first()
    if not latest:
        return outcome

    # Never overwrite manual edits: if user already made MANUAL_EDITs, preserve current blocks
    has_manual_edits = doc.versions.filter(kind=DocumentVersion.Kind.MANUAL_EDIT).exists()
    base_blocks = list(latest.content_json.get("blocks", [])) if has_manual_edits else list(formatted_blocks)

    if not auto_insert:
        return outcome

    existing_asset_ids = {str(b.get("asset_id")) for b in base_blocks if b.get("asset_id")}
    existing_source_types = {
        (str(b.get("source_block_id") or ""), str(b.get("type") or ""))
        for b in base_blocks
        if b.get("origin") == "ai_suggestion"
    }

    # 1. Insert grounded suggestions (charts, flowcharts, timelines, tables, callouts) at their anchor blocks
    for sug in suggestions:
        if sug.applied_block_uuid or sug.review_status == VisualSuggestion.ReviewStatus.REJECTED:
            continue
        anchor_id = (sug.insertion_position or {}).get("anchor_block_id") or (
            sug.source_block_ids[-1] if sug.source_block_ids else ""
        )
        if (str(anchor_id), str(sug.visual_type)) in existing_source_types:
            continue
        try:
            blk = suggestion_to_block(sug, doc)
            insert_block_relative(
                base_blocks,
                blk,
                sug.insertion_position or ({"anchor_block_id": anchor_id, "placement": "after"} if anchor_id else {}),
            )
            sug.review_status = VisualSuggestion.ReviewStatus.ACCEPTED
            sug.applied_block_uuid = uuid.UUID(blk["id"])
            sug.save(update_fields=["review_status", "applied_block_uuid", "updated_at"])
            existing_source_types.add((str(anchor_id), str(sug.visual_type)))
            outcome.inserted_count += 1
        except Exception as exc:
            logger.warning("Failed inserting suggestion %s: %s", sug.id, exc)
            outcome.warnings.append(f"Skipped visual '{sug.title}': could not render cleanly.")

    # 2. Insert user-uploaded images and/or topic illustrations near their matched sections
    for asset in assets:
        if str(asset.id) in existing_asset_ids:
            continue
        try:
            anchor = str(asset.recommended_section_block_id) if asset.recommended_section_block_id else ""
            is_local_illus = asset.original_filename.startswith("docupolish_local_")
            img_block: dict[str, Any] = {
                "id": str(uuid.uuid4()),
                "type": "image",
                "text": asset.original_filename,
                "asset_id": str(asset.id),
                "alt_text": asset.alt_text or asset.original_filename,
                "caption": asset.caption or f"Figure — {asset.original_filename}",
                "width_pct": 75 if is_local_illus else 85,
                "source_block_id": anchor or None,
                "origin": "ai_suggestion",
                "meta": {
                    "source_block_ids": [anchor] if anchor else [],
                    "recommendation_reason": asset.recommendation_reason,
                    "is_local_illustration": is_local_illus,
                },
            }
            insert_block_relative(
                base_blocks,
                img_block,
                {"anchor_block_id": anchor, "placement": "after"} if anchor else {},
            )
            existing_asset_ids.add(str(asset.id))
            outcome.inserted_count += 1
        except Exception as exc:
            logger.warning("Failed inserting asset %s: %s", asset.id, exc)
            outcome.warnings.append(f"Skipped image '{asset.original_filename}' during placement.")

    if outcome.inserted_count > 0 or not has_manual_edits:
        new_content = dict(latest.content_json)
        new_content["blocks"] = base_blocks
        summary = (
            f"Auto-enhanced formatting and inserted {outcome.inserted_count} visual(s)"
            if outcome.inserted_count > 0
            else "Applied audience-based document formatting"
        )
        new_ver = save_document_version(
            doc,
            user,
            expected_version=doc.current_version,
            content_json=new_content,
            kind=DocumentVersion.Kind.AUTO_ENHANCED,
            summary=summary,
        )
        if outcome.warnings:
            report = dict(new_ver.import_report_json or {})
            report["enhancement_warnings"] = outcome.warnings
            new_ver.import_report_json = report
            new_ver.save(update_fields=["import_report_json"])
        outcome.new_version_number = new_ver.version_number

    return outcome
