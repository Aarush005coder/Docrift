"""Authoritative template application, conflict inspection, revert, accessibility & preview builder."""

from __future__ import annotations

import copy
import uuid
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User, UserPreference
from apps.documents.activity import record_activity
from apps.documents.models import (
    ActivityLog,
    Document,
    DocumentVersion,
    Template,
    TemplateUsage,
    TemplateVersion,
)
from apps.documents.services import (
    create_document_from_text_or_sample,
    ensure_default_theme,
    save_document_version,
)
from config.exceptions import DocuPolishError
from schemas.document import DocumentContentSchema
from services.templates.capability_matrix import compute_export_fallbacks
from services.templates.sample_builders import (
    find_unfilled_placeholders,
    resolve_smart_fields_map,
    substitute_smart_fields,
)

TEMPLATE_SECTIONS = (
    "typography",
    "spacing",
    "margins",
    "colors",
    "visuals",
    "header_footer",
)


def _srgb_luminance(hex_color: str) -> float:
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        return 0.5
    vals = []
    for i in (0, 2, 4):
        c = int(cleaned[i : i + 2], 16) / 255.0
        vals.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2]


def contrast_ratio(hex_a: str, hex_b: str) -> float:
    la = _srgb_luminance(hex_a)
    lb = _srgb_luminance(hex_b)
    hi, lo = max(la, lb), min(la, lb)
    return round((hi + 0.05) / (lo + 0.05), 2)


def run_template_accessibility_checks(
    cfg: dict[str, Any], blocks: list[dict[str, Any]] | None = None
) -> list[dict[str, str]]:
    """Return accessibility warnings for low contrast, small type, and missing image alt text."""
    warnings: list[dict[str, str]] = []
    colors = cfg.get("colors") or {}
    t_colors = ((cfg.get("tokens") or {}).get("colors")) or {}
    text_hex = str(t_colors.get("text") or colors.get("text") or "#1F2328")
    paper_hex = str(t_colors.get("paperBg") or colors.get("paper_bg") or "#FFFFFF")
    accent_hex = str(t_colors.get("accent") or colors.get("accent") or "#3525CD")
    heading_hex = str(t_colors.get("heading") or colors.get("heading") or "#1B1B24")

    if contrast_ratio(text_hex, paper_hex) < 4.5:
        warnings.append(
            {
                "code": "low_body_contrast",
                "severity": "warning",
                "message": f"Body text {text_hex} on {paper_hex} has contrast < 4.5:1.",
            }
        )
    if contrast_ratio(heading_hex, paper_hex) < 3.0 or contrast_ratio(accent_hex, paper_hex) < 3.0:
        warnings.append(
            {
                "code": "low_accent_contrast",
                "severity": "warning",
                "message": f"Heading/accent color contrast against {paper_hex} may be hard to read.",
            }
        )

    typo = cfg.get("typography") or {}
    scale = ((cfg.get("tokens") or {}).get("typeScalePt")) or {}
    body_pt = float(scale.get("body") or typo.get("body_font_pt") or 10.5)
    if body_pt < 9.0:
        warnings.append(
            {
                "code": "small_body_type",
                "severity": "warning",
                "message": f"Body size ({body_pt}pt) is below 9pt minimum readability target.",
            }
        )

    for idx, blk in enumerate(blocks or [], start=1):
        if blk.get("type") in ("image", "chart", "flowchart", "diagram", "timeline"):
            if not str(blk.get("alt_text") or "").strip():
                warnings.append(
                    {
                        "code": "missing_alt_text",
                        "severity": "warning",
                        "message": f"Visual block #{idx} is missing alt text for screen readers.",
                    }
                )
    return warnings


def template_config_to_formatting_settings(tpl: Template) -> dict[str, Any]:
    """Translate canonical Template.config_json (v1 schema + compat) into formatting_settings."""
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) and tpl.config_json else {}
    tokens = cfg.get("tokens") or {}
    t_fonts = tokens.get("fonts") or {}
    t_colors = tokens.get("colors") or {}
    t_scale = tokens.get("typeScalePt") or {}
    layout = cfg.get("layout") or {}
    styles = cfg.get("styles") or {}
    page = cfg.get("page") or {}
    header = cfg.get("header") or {}
    footer = cfg.get("footer") or {}

    typo = cfg.get("typography") or {}
    headings = cfg.get("heading_styles") or {}
    para = cfg.get("paragraph_styles") or {}
    margins = cfg.get("margins") or {}
    spacing = cfg.get("spacing") or {}
    colors = cfg.get("colors") or {}
    img_styles = cfg.get("image_styles") or {}
    tbl_styles = cfg.get("table_styles") or {}
    chart_styles = cfg.get("chart_styles") or {}
    cap_styles = cfg.get("caption_styles") or {}
    hf = cfg.get("header_footer_settings") or {}
    style_key = str(cfg.get("document_style") or (tpl.theme.style_key if tpl.theme else "professional"))

    margins_mm = (
        page.get("marginsMm")
        if isinstance(page.get("marginsMm"), list) and len(page.get("marginsMm")) == 4
        else [
            margins.get("top_mm", 25),
            margins.get("right_mm", 25),
            margins.get("bottom_mm", 25),
            margins.get("left_mm", 25),
        ]
    )

    h1_pt = float(t_scale.get("h1") or headings.get("h1_pt") or 22.0)
    return {
        "style": style_key,
        "default_font_family": str(t_fonts.get("body") or typo.get("default_font") or "Noto Sans"),
        "heading_font_family": str(t_fonts.get("heading") or typo.get("heading_font") or "Noto Sans"),
        "mono_font_family": str(t_fonts.get("mono") or typo.get("mono_font") or "Liberation Mono"),
        "body_font_size_pt": float(t_scale.get("body") or typo.get("body_font_pt") or 10.5),
        "default_line_height": float(tokens.get("lineHeight") or typo.get("line_spacing") or 1.45),
        "paragraph_spacing_pt": float(tokens.get("paragraphSpacingPt") or spacing.get("paragraph_after_pt") or 6.0),
        "section_spacing": str(spacing.get("section_rhythm") or "balanced"),
        "image_spacing_pt": float(spacing.get("image_gap_pt") or 12.0),
        "table_spacing_pt": float(spacing.get("table_gap_pt") or 12.0),
        "caption_spacing_pt": 6.0,
        "page_size": "A4",
        "orientation": str(page.get("orientation") or cfg.get("orientation") or "portrait"),
        "custom_page_width_mm": 210,
        "custom_page_height_mm": 297,
        "page_margins": str(margins.get("preset") or "custom"),
        "custom_margins_mm": {
            "top": int(round(float(margins_mm[0]))),
            "right": int(round(float(margins_mm[1]))),
            "bottom": int(round(float(margins_mm[2]))),
            "left": int(round(float(margins_mm[3]))),
        },
        "layout_archetype": str(layout.get("archetype") or "single-column"),
        "title_block_style": str(layout.get("titleBlock") or "left-rule"),
        "columns": int(layout.get("columns") or 1),
        "heading_numbering": str(styles.get("headingNumbering") or "none"),
        "list_style": str(styles.get("lists") or "disc-dash"),
        "show_header": bool(header.get("enabled", hf.get("show_header", True))),
        "header_text": str(
            header.get("content")
            if "content" in header
            else hf.get("header_text") or (tpl.brand_kit_json or {}).get("header") or ""
        ),
        "header_alignment": str(header.get("alignment") or "right"),
        "show_footer": bool(footer.get("enabled", hf.get("show_footer", True))),
        "footer_text": str(
            footer.get("content")
            if "content" in footer
            else hf.get("footer_text") or (tpl.brand_kit_json or {}).get("footer") or ""
        ),
        "different_first_page": bool(footer.get("differentFirstPage", hf.get("different_first_page", True))),
        "page_number_placement": str(footer.get("placement") or hf.get("page_number_placement") or "right"),
        "include_cover_page": "cover" in (cfg.get("blocks") or []) or bool(hf.get("include_cover_page", False)),
        "primary_color": str(t_colors.get("accent") or colors.get("primary") or "#3525CD"),
        "heading_color": str(
            t_colors.get("heading") or colors.get("heading") or headings.get("heading_color") or "#1B1B24"
        ),
        "default_text_color": str(t_colors.get("text") or para.get("text_color") or "#1F2328"),
        "muted_color": str(t_colors.get("muted") or colors.get("muted") or "#59636E"),
        "accent_color": str(
            t_colors.get("accent") or colors.get("accent") or (tpl.brand_kit_json or {}).get("accent") or "#3525CD"
        ),
        "table_header_color": str(
            t_colors.get("tableHeader") or colors.get("table_header") or tbl_styles.get("header_bg") or "#F5F2FF"
        ),
        "callout_color": str(t_colors.get("calloutBg") or colors.get("callout_bg") or "#F5F2FF"),
        "chart_theme": str(styles.get("chart") or chart_styles.get("theme") or "indigo"),
        "page_background_color": str(t_colors.get("paperBg") or colors.get("paper_bg") or "#FFFFFF"),
        "heading_styles": {
            "title_pt": float(headings.get("title_pt") or max(26.0, h1_pt + 4.0)),
            "h1_pt": h1_pt,
            "h2_pt": float(t_scale.get("h2") or headings.get("h2_pt") or 16.5),
            "h3_pt": float(t_scale.get("h3") or headings.get("h3_pt") or 13.5),
            "h4_pt": float(t_scale.get("h4") or headings.get("h4_pt") or 11.5),
        },
        "paragraph_styles": {
            "first_line_indent_pt": float(para.get("first_line_indent_pt") or 0.0),
            "align": str(para.get("align") or "left"),
        },
        "image_styles": {
            "layout": str(styles.get("image") or img_styles.get("layout") or "centered"),
            "width_pct": int(img_styles.get("width_pct") or 85),
        },
        "table_styles": {
            "border_style": str(tbl_styles.get("border_style") or "horizontal"),
            "variant": str(styles.get("table") or tbl_styles.get("variant") or "horizontal-rules"),
            "cell_align": str(tbl_styles.get("cell_align") or "left"),
        },
        "caption_styles": {
            "align": str(cap_styles.get("align") or "center"),
            "italic": bool(cap_styles.get("italic", True)),
            "size_pt": float(cap_styles.get("size_pt") or 9.5),
        },
        "disclaimer_kind": str(cfg.get("disclaimerKind") or "none"),
        "export_fallbacks": cfg.get("exportFallbacks") or compute_export_fallbacks(cfg),
    }


def build_template_preview_payload(tpl: Template, *, doc: Document | None = None) -> dict[str, Any]:
    """Build multi-page preview representation directly from Template.config_json and optional Document."""
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) and tpl.config_json else {}
    fmt = template_config_to_formatting_settings(tpl)
    include_cover = bool(fmt.get("include_cover_page"))
    purpose = (
        ", ".join(cfg.get("purpose") or [])
        if isinstance(cfg.get("purpose"), list)
        else str(cfg.get("purpose") or tpl.description or tpl.name)
    )

    pages: list[dict[str, Any]] = []
    if include_cover:
        pages.append(
            {
                "page_number": 1,
                "kind": "cover",
                "title": tpl.name,
                "subtitle": tpl.description or purpose,
                "meta_line": f"{cfg.get('recommendedAudienceLabel', tpl.audience_type)} · A4 {fmt['orientation'].title()}",
                "elements": ["cover_badge", "cover_title", "cover_subtitle", "cover_divider"],
            }
        )

    pages.append(
        {
            "page_number": len(pages) + 1,
            "kind": "content",
            "title": "1. Core Structure & Hierarchy",
            "elements": ["h1", "h2", "paragraph", "callout", "image_placeholder"],
            "sample_table": {
                "headers": ["Section / Metric", "Baseline", "Template Rule"],
                "rows": [
                    ["Layout Archetype", "Standard", fmt["layout_archetype"]],
                    ["Columns & Margins", "1 Col", f"{fmt['columns']} Col · {fmt['custom_margins_mm']['top']}mm"],
                ],
            },
            "sample_blocks": cfg.get("sampleBlocks") or [],
        }
    )

    pages.append(
        {
            "page_number": len(pages) + 1,
            "kind": "visuals",
            "title": "2. Tables, Charts & Process Flows",
            "elements": ["chart", "flowchart", "table", "caption"],
            "sample_chart": {
                "title": f"{tpl.name} Metrics Pattern",
                "labels": ["Phase 1", "Phase 2", "Phase 3"],
                "values": [42, 68, 91],
            },
            "sample_flow": ["Structured Input", "A4 Template Layout", "DOCX & PDF Export"],
        }
    )

    my_blocks: list[dict[str, Any]] = []
    if doc is not None:
        latest = doc.versions.order_by("-version_number").first()
        if latest and isinstance(latest.content_json, dict):
            my_blocks = list(latest.content_json.get("blocks") or [])[:12]

    return {
        "template_id": str(tpl.id),
        "slug": tpl.slug or "",
        "name": tpl.name,
        "version": tpl.version,
        "config_json": cfg,
        "formatting_settings": fmt,
        "export_fallbacks": fmt["export_fallbacks"],
        "accessibility_warnings": run_template_accessibility_checks(cfg, my_blocks),
        "pages": pages,
        "document_blocks": my_blocks,
    }


def inspect_apply_conflicts(doc: Document, version: DocumentVersion | None) -> dict[str, Any]:
    """Inspect whether applying a template would override user-customized formatting or leave ambiguity."""
    conflicts: list[dict[str, str]] = []
    prefs = doc.preferences_json if isinstance(doc.preferences_json, dict) else {}
    existing_fmt = prefs.get("formatting_settings")
    if isinstance(existing_fmt, dict) and any(
        k in existing_fmt for k in ("default_font_family", "heading_font_family", "heading_color", "accent_color")
    ):
        conflicts.append(
            {
                "section": "typography_and_theme",
                "message": "Document already has customized fonts, colors, or page formatting settings.",
            }
        )

    inline_override_count = 0
    mapping_summary = {"headings": 0, "paragraphs": 0, "lists": 0, "tables": 0, "images": 0, "ambiguous": 0}
    ambiguous_blocks: list[dict[str, str]] = []

    if version:
        parsed = DocumentContentSchema.model_validate(version.content_json)
        for b in parsed.blocks:
            meta = b.meta or {}
            if meta.get("rich_runs") or meta.get("paragraph_format"):
                inline_override_count += 1
            if b.type == "heading":
                mapping_summary["headings"] += 1
            elif b.type in ("bullet_list", "numbered_list"):
                mapping_summary["lists"] += 1
            elif b.type == "table":
                mapping_summary["tables"] += 1
            elif b.type in ("image", "chart", "flowchart", "diagram", "timeline"):
                mapping_summary["images"] += 1
            else:
                mapping_summary["paragraphs"] += 1
                txt = b.text.strip()
                if (
                    b.type == "paragraph"
                    and 2 <= len(txt) <= 45
                    and not txt.endswith((".", "!", "?"))
                    and "\n" not in txt
                ):
                    mapping_summary["ambiguous"] += 1
                    ambiguous_blocks.append(
                        {
                            "block_id": b.id,
                            "text": txt,
                            "note": "Short unpunctuated paragraph—kept as body unless promoted to heading.",
                        }
                    )

    if inline_override_count > 0:
        conflicts.append(
            {
                "section": "inline_blocks",
                "message": f"{inline_override_count} block(s) carry manual inline text or paragraph overrides.",
            }
        )

    return {
        "has_conflicts": len(conflicts) > 0,
        "conflicts": conflicts,
        "inline_override_count": inline_override_count,
        "mapping_summary": mapping_summary,
        "ambiguous_blocks": ambiguous_blocks[:8],
    }


def _record_recent_template_use(
    user: User,
    tpl: Template,
    *,
    doc: Document | None = None,
    action: str = TemplateUsage.Action.APPLY,
) -> None:
    prefs, _ = UserPreference.objects.get_or_create(user=user)
    gen = dict(prefs.general_settings_json or {})
    recent = [
        item
        for item in (gen.get("recent_template_uses") or [])
        if isinstance(item, dict) and item.get("template_id") != str(tpl.id)
    ]
    recent.insert(0, {"template_id": str(tpl.id), "used_at": timezone.now().isoformat()})
    gen["recent_template_uses"] = recent[:20]
    prefs.general_settings_json = gen
    prefs.save(update_fields=["general_settings_json", "updated_at"])

    tpl_ver = TemplateVersion.objects.filter(template=tpl, version=tpl.version).first()
    TemplateUsage.objects.create(
        user=user,
        template=tpl,
        template_version=tpl_ver,
        document=doc,
        action=action,
    )


def _strip_inline_overrides(parsed: dict[str, Any]) -> bool:
    changed = False
    for blk in parsed.get("blocks") or []:
        meta = blk.get("meta")
        if isinstance(meta, dict):
            for key in ("rich_runs", "paragraph_format", "element_style"):
                if key in meta:
                    meta.pop(key, None)
                    changed = True
    return changed


@transaction.atomic
def apply_template_to_document(
    doc: Document,
    user: User,
    tpl: Template,
    *,
    mode: str = "keep_manual",
    selected_sections: list[str] | None = None,
    smart_fields: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Apply Template styling to an owned Document while preserving source content, block IDs & visuals.

    Modes:
    - 'keep_manual' (default): applies template formatting_settings while preserving manual block inline overrides.
    - 'reset': applies template formatting_settings AND resets inline block overrides to clean template styles.
    - 'all': alias for keep_manual.
    - 'selected': merges only selected_sections from template.
    """
    tpl_fmt = template_config_to_formatting_settings(tpl)
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}
    tpl_ver = TemplateVersion.objects.filter(template=tpl, version=tpl.version).first()

    doc_prefs = dict(doc.preferences_json or {})
    # Save exact pre-apply snapshot for 1-step revert-template
    doc_prefs["previous_template_snapshot"] = {
        "style": doc_prefs.get("style"),
        "page_size": doc_prefs.get("page_size"),
        "page_margins": doc_prefs.get("page_margins"),
        "orientation": doc_prefs.get("orientation"),
        "accent_color": doc_prefs.get("accent_color"),
        "density": doc_prefs.get("density"),
        "formatting_settings": copy.deepcopy(doc_prefs.get("formatting_settings")),
        "applied_template": copy.deepcopy(doc_prefs.get("applied_template")),
        "smart_fields": copy.deepcopy(doc_prefs.get("smart_fields")),
        "version_number": doc.current_version,
        "saved_at": timezone.now().isoformat(),
    }

    raw_fmt = doc_prefs.get("formatting_settings")
    cur_fmt = dict(raw_fmt) if isinstance(raw_fmt, dict) else {}

    if mode == "selected" and selected_sections:
        allowed = set(selected_sections)
        next_fmt = dict(cur_fmt)
        if "typography" in allowed:
            for k in (
                "default_font_family",
                "heading_font_family",
                "mono_font_family",
                "body_font_size_pt",
                "default_line_height",
                "heading_styles",
                "paragraph_styles",
                "heading_numbering",
                "list_style",
            ):
                next_fmt[k] = tpl_fmt[k]
        if "spacing" in allowed:
            for k in ("paragraph_spacing_pt", "section_spacing", "image_spacing_pt", "table_spacing_pt"):
                next_fmt[k] = tpl_fmt[k]
        if "margins" in allowed:
            for k in (
                "page_size",
                "orientation",
                "custom_page_width_mm",
                "custom_page_height_mm",
                "page_margins",
                "custom_margins_mm",
                "layout_archetype",
                "columns",
            ):
                next_fmt[k] = tpl_fmt[k]
        if "colors" in allowed:
            for k in (
                "style",
                "primary_color",
                "heading_color",
                "default_text_color",
                "muted_color",
                "accent_color",
                "table_header_color",
                "callout_color",
                "page_background_color",
            ):
                next_fmt[k] = tpl_fmt[k]
        if "visuals" in allowed:
            for k in ("chart_theme", "image_styles", "table_styles", "caption_styles"):
                next_fmt[k] = tpl_fmt[k]
        if "header_footer" in allowed:
            for k in (
                "show_header",
                "header_text",
                "header_alignment",
                "show_footer",
                "footer_text",
                "different_first_page",
                "page_number_placement",
                "include_cover_page",
            ):
                next_fmt[k] = tpl_fmt[k]
    else:
        next_fmt = tpl_fmt

    existing_smart = dict(doc_prefs.get("smart_fields") or {})
    if isinstance(smart_fields, dict):
        for k, v in smart_fields.items():
            if v is not None:
                existing_smart[str(k)] = str(v)

    doc_prefs["smart_fields"] = existing_smart
    doc_prefs["style"] = next_fmt.get("style", tpl_fmt["style"])
    doc_prefs["page_size"] = next_fmt.get("page_size", tpl_fmt["page_size"])
    doc_prefs["page_margins"] = next_fmt.get("page_margins", tpl_fmt["page_margins"])
    doc_prefs["orientation"] = next_fmt.get("orientation", tpl_fmt["orientation"])
    doc_prefs["accent_color"] = next_fmt.get("accent_color", tpl_fmt["accent_color"])
    doc_prefs["density"] = (
        cfg.get("visualDensity") or cfg.get("visual_density") or doc_prefs.get("density") or "balanced"
    )
    doc_prefs["formatting_settings"] = next_fmt
    doc_prefs["applied_template"] = {
        "template_id": str(tpl.id),
        "template_version_id": str(tpl_ver.id) if tpl_ver else "",
        "template_slug": tpl.slug or "",
        "version": tpl.version,
        "name": tpl.name,
        "category": tpl.category,
        "layout_archetype": next_fmt.get("layout_archetype", "single-column"),
        "applied_mode": mode,
        "applied_sections": list(selected_sections or TEMPLATE_SECTIONS),
        "applied_at": timezone.now().isoformat(),
    }

    doc.theme = ensure_default_theme(str(doc_prefs["style"]))
    doc.preferences_json = doc_prefs
    doc.save(update_fields=["theme", "preferences_json", "updated_at"])

    latest = doc.versions.order_by("-version_number").first()
    if latest:
        parsed = copy.deepcopy(DocumentContentSchema.model_validate(latest.content_json).model_dump())
        changed = False
        if mode == "reset":
            if _strip_inline_overrides(parsed):
                changed = True
        elif mode in ("all", "keep_manual"):
            for blk in parsed["blocks"]:
                meta = blk.get("meta")
                if isinstance(meta, dict):
                    if blk.get("type") == "image" and tpl_fmt.get("image_styles", {}).get("width_pct"):
                        es = meta.setdefault("element_style", {})
                        if isinstance(es, dict) and not es.get("align"):
                            layout = tpl_fmt["image_styles"]["layout"]
                            es["align"] = "left" if layout == "inline-left" else "center"
                            changed = True
                    if blk.get("type") == "table":
                        es = meta.setdefault("element_style", {})
                        if isinstance(es, dict) and not es.get("table_border_style"):
                            es["table_border_style"] = tpl_fmt["table_styles"]["border_style"]
                            changed = True
        if changed:
            save_document_version(
                doc,
                user,
                expected_version=latest.version_number,
                content_json=parsed,
                kind=DocumentVersion.Kind.MANUAL_EDIT,
                summary=f"Applied template '{tpl.name}' (v{tpl.version})",
            )

    _record_recent_template_use(user, tpl, doc=doc, action=TemplateUsage.Action.APPLY)
    record_activity(
        user,
        ActivityLog.ActivityType.TEMPLATE_APPLIED,
        f"Applied template '{tpl.name}' to '{doc.title}'",
        document=doc,
        metadata={"template_id": str(tpl.id), "template_slug": tpl.slug or "", "version": tpl.version},
    )
    doc.refresh_from_db()

    blocks_list = (
        doc.versions.order_by("-version_number").first().content_json.get("blocks", []) if doc.versions.exists() else []
    )
    return {
        "document_id": str(doc.id),
        "version_number": doc.current_version,
        "applied_template": doc.preferences_json.get("applied_template"),
        "formatting_settings": doc.preferences_json.get("formatting_settings"),
        "export_fallbacks": next_fmt.get("export_fallbacks", []),
        "unfilled_placeholders": find_unfilled_placeholders(
            blocks_list,
            str(next_fmt.get("header_text") or ""),
            str(next_fmt.get("footer_text") or ""),
        ),
        "accessibility_warnings": run_template_accessibility_checks(cfg, blocks_list),
    }


@transaction.atomic
def revert_template_on_document(doc: Document, user: User) -> dict[str, Any]:
    """One-step revert restoring pre-template formatting without touching document text/blocks/visuals."""
    doc_prefs = dict(doc.preferences_json or {})
    snap = doc_prefs.get("previous_template_snapshot")
    if not isinstance(snap, dict):
        raise DocuPolishError(
            "No previous template state is available to revert on this document.",
            code="nothing_to_revert",
            status_code=400,
        )

    for key in ("style", "page_size", "page_margins", "orientation", "accent_color", "density", "smart_fields"):
        if snap.get(key) is not None:
            doc_prefs[key] = snap[key]
        else:
            doc_prefs.pop(key, None)

    if isinstance(snap.get("formatting_settings"), dict):
        doc_prefs["formatting_settings"] = snap["formatting_settings"]
    else:
        doc_prefs.pop("formatting_settings", None)

    if isinstance(snap.get("applied_template"), dict):
        doc_prefs["applied_template"] = snap["applied_template"]
    else:
        doc_prefs.pop("applied_template", None)

    doc_prefs.pop("previous_template_snapshot", None)
    doc.theme = ensure_default_theme(str(doc_prefs.get("style") or "professional"))
    doc.preferences_json = doc_prefs
    doc.save(update_fields=["theme", "preferences_json", "updated_at"])

    # Record reversible audit trail in DocumentVersion while preserving exact content_json
    latest = doc.versions.order_by("-version_number").first()
    if latest:
        save_document_version(
            doc,
            user,
            expected_version=latest.version_number,
            content_json=copy.deepcopy(latest.content_json),
            kind=DocumentVersion.Kind.RESTORE,
            summary="Reverted last template application",
        )

    record_activity(
        user,
        ActivityLog.ActivityType.TEMPLATE_REVERTED,
        f"Reverted template on '{doc.title}'",
        document=doc,
    )
    doc.refresh_from_db()
    return {
        "document_id": str(doc.id),
        "version_number": doc.current_version,
        "reverted": True,
        "applied_template": doc.preferences_json.get("applied_template"),
        "formatting_settings": doc.preferences_json.get("formatting_settings") or {},
    }


@transaction.atomic
def create_document_with_template(
    owner: User,
    tpl: Template,
    *,
    title: str = "",
    text_content: str = "",
    use_sample: bool = False,
    smart_fields: dict[str, Any] | None = None,
) -> Document:
    """Create a new Document pre-loaded cleanly with editable template starter blocks or supplied text."""
    tpl_fmt = template_config_to_formatting_settings(tpl)
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}
    tpl_ver = TemplateVersion.objects.filter(template=tpl, version=tpl.version).first()
    resolved_title = title.strip() or f"{tpl.name} Draft"
    user_fields = dict(smart_fields or {})
    if owner.full_name and "author" not in user_fields:
        user_fields["author"] = owner.full_name

    preferences: dict[str, Any] = {
        "style": tpl_fmt["style"],
        "page_size": tpl_fmt["page_size"],
        "page_margins": tpl_fmt["page_margins"],
        "orientation": tpl_fmt["orientation"],
        "density": cfg.get("visualDensity") or cfg.get("visual_density") or "balanced",
        "accent_color": tpl_fmt["accent_color"],
        "smart_fields": user_fields,
        "formatting_settings": tpl_fmt,
        "applied_template": {
            "template_id": str(tpl.id),
            "template_version_id": str(tpl_ver.id) if tpl_ver else "",
            "template_slug": tpl.slug or "",
            "version": tpl.version,
            "name": tpl.name,
            "category": tpl.category,
            "layout_archetype": tpl_fmt.get("layout_archetype", "single-column"),
            "applied_mode": "all",
            "applied_at": timezone.now().isoformat(),
        },
    }

    sample_blocks = cfg.get("sampleBlocks") if isinstance(cfg.get("sampleBlocks"), list) else []
    if not text_content.strip() and not use_sample and sample_blocks:
        # Start new document from structured editable template blocks (preserve placeholders unless filled)
        fmap = resolve_smart_fields_map(
            title=resolved_title,
            author=str(user_fields.get("author") or ""),
            organisation=str(user_fields.get("organisation") or ""),
            extra_fields=user_fields,
        )
        blocks_copy = []
        for b in sample_blocks:
            blk = copy.deepcopy(b)
            blk["id"] = str(uuid.uuid4())
            blk["origin"] = "user"
            if blk.get("text"):
                blk["text"] = substitute_smart_fields(str(blk["text"]), fmap)
            if blk.get("caption"):
                blk["caption"] = substitute_smart_fields(str(blk["caption"]), fmap)
            blocks_copy.append(blk)

        doc = create_document_from_text_or_sample(
            owner,
            title=resolved_title,
            text_content=resolved_title,
            preferences=preferences,
        )
        latest = doc.versions.order_by("-version_number").first()
        if latest:
            save_document_version(
                doc,
                owner,
                expected_version=latest.version_number,
                content_json={"schema_version": "1.0", "title": resolved_title, "blocks": blocks_copy},
                kind=DocumentVersion.Kind.ORIGINAL,
                summary=f"Initialized from template '{tpl.name}'",
            )
    else:
        doc = create_document_from_text_or_sample(
            owner,
            title=resolved_title if text_content.strip() else title,
            text_content=text_content,
            use_sample=use_sample,
            preferences=preferences,
        )
    _record_recent_template_use(owner, tpl, doc=doc, action=TemplateUsage.Action.USE_NEW)
    return doc
