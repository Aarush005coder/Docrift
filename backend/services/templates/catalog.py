"""Built-in 165-template library, validation, idempotent seeding, and rule-based recommendations."""

from __future__ import annotations

import copy
import functools
from typing import Any

from django.db import transaction

from apps.documents.models import Template, TemplateVersion
from apps.documents.services import ensure_default_theme
from schemas.template import (
    TEMPLATE_CATEGORY_DEFS,
    VALID_CATEGORY_KEYS,
    TemplateConfigSchema,
    serialize_full_template_config,
)
from services.templates.capability_matrix import compute_export_fallbacks
from services.templates.data_core import populate_core_templates
from services.templates.data_expansion import populate_expansion_templates
from services.templates.sample_builders import build_category_sample_blocks
from services.templates.spec_factory import TemplateCatalogBuilder, slugify

TEMPLATE_CATEGORIES: list[dict[str, str]] = list(TEMPLATE_CATEGORY_DEFS)

REFERENCE_TEMPLATE_SLUGS: list[str] = [
    "ieee-inspired-research",
    "architecture-board",
    "annual-business-report",
    "thesis-document",
    "system-design-document",
    "research-paper",
    "ats-classic",
    "gst-invoice",
    "achievement-certificate",
    "leave-application",
]

LEGACY_CATEGORY_ALIAS_MAP: dict[str, str] = {
    "academic": "academic",
    "school_education": "education_teaching",
    "senior_secondary": "education_teaching",
    "college_university": "academic",
    "research_papers": "academic",
    "business_reports": "professional",
    "professional_documents": "professional",
    "technical_documentation": "technical_developer",
    "creative": "design",
    "minimal": "minimal",
}


@functools.lru_cache(maxsize=1)
def get_builtin_template_specs() -> tuple[dict[str, Any], ...]:
    """Assemble and cache the validated 165 built-in templates across 14 categories."""
    builder = TemplateCatalogBuilder()
    populate_core_templates(builder)
    populate_expansion_templates(builder)
    assert len(builder.configs) == 165, f"Expected 165 templates, got {len(builder.configs)}"
    return tuple(copy.deepcopy(c) for c in builder.configs)


def ensure_builtin_templates_seeded(*, force: bool = False) -> dict[str, int]:
    """Idempotently seed all 165 built-in templates & immutable TemplateVersion records.

    Never modifies or deletes user custom templates (owner IS NOT NULL).
    """
    specs = get_builtin_template_specs()
    valid_slugs = {s["slug"] for s in specs}

    if not force:
        existing_builtin_slugs = set(
            Template.objects.filter(is_builtin=True, owner__isnull=True).values_list("slug", flat=True)
        )
        if existing_builtin_slugs == valid_slugs and TemplateVersion.objects.filter(
            template__is_builtin=True
        ).count() >= len(specs):
            return {"created": 0, "updated": 0, "removed_obsolete": 0, "total": len(specs)}

    created = 0
    updated = 0
    with transaction.atomic():
        # Remove obsolete pre-165 built-in seeds while never touching user custom templates
        removed_obsolete, _ = (
            Template.objects.filter(
                is_builtin=True,
                owner__isnull=True,
            )
            .exclude(slug__in=valid_slugs)
            .delete()
        )

        for spec in specs:
            slug = str(spec["slug"])
            version = str(spec.get("version") or "1.0.0")
            theme = ensure_default_theme(str(spec.get("document_style") or "professional"))
            layout = spec.get("layout") or {}
            cols = int(layout.get("columns") or 1)
            orient = str((spec.get("page") or {}).get("orientation") or "portrait")
            ats_flag = bool(spec.get("atsFriendly", False))

            tpl = Template.objects.filter(slug=slug, owner__isnull=True).first()
            defaults_brand = {
                "accent": (spec.get("colors") or {}).get("accent", "#3525CD"),
                "header": (spec.get("header") or {}).get("content", ""),
                "footer": (spec.get("footer") or {}).get("content", ""),
            }
            if tpl is None:
                tpl = Template.objects.create(
                    slug=slug,
                    version=version,
                    owner=None,
                    name=str(spec["name"]),
                    description=str(spec.get("description") or "")[:255],
                    category=str(spec["category"]),
                    document_type=str(spec.get("documentType") or "general"),
                    audience_type=str(spec.get("audienceType") or "professional"),
                    orientation=orient,
                    columns=cols,
                    ats_friendly=ats_flag,
                    is_builtin=True,
                    theme=theme,
                    brand_kit_json=defaults_brand,
                    config_json=copy.deepcopy(spec),
                )
                created += 1
            else:
                changed_fields = False
                if (
                    tpl.version != version
                    or tpl.name != spec["name"]
                    or tpl.category != spec["category"]
                    or tpl.orientation != orient
                    or tpl.columns != cols
                    or tpl.ats_friendly != ats_flag
                    or not isinstance(tpl.config_json, dict)
                    or tpl.config_json.get("schemaVersion") != 1
                ):
                    tpl.version = version
                    tpl.name = str(spec["name"])
                    tpl.description = str(spec.get("description") or "")[:255]
                    tpl.category = str(spec["category"])
                    tpl.document_type = str(spec.get("documentType") or "general")
                    tpl.audience_type = str(spec.get("audienceType") or "professional")
                    tpl.orientation = orient
                    tpl.columns = cols
                    tpl.ats_friendly = ats_flag
                    tpl.is_builtin = True
                    tpl.theme = theme
                    tpl.brand_kit_json = defaults_brand
                    tpl.config_json = copy.deepcopy(spec)
                    tpl.save()
                    updated += 1
                    changed_fields = True
                if not changed_fields and tpl.config_json != spec:
                    tpl.config_json = copy.deepcopy(spec)
                    tpl.save(update_fields=["config_json", "updated_at"])
                    updated += 1

            # Ensure immutable TemplateVersion exists for (tpl, version)
            if not TemplateVersion.objects.filter(template=tpl, version=version).exists():
                TemplateVersion.objects.create(
                    template=tpl,
                    version=version,
                    schema_version=int(spec.get("schemaVersion") or 1),
                    config_json=copy.deepcopy(spec),
                    changelog="Built-in seed snapshot",
                )

    return {
        "created": created,
        "updated": updated,
        "removed_obsolete": removed_obsolete,
        "total": len(specs),
    }


def normalize_template_config(
    raw_cfg: dict[str, Any],
    *,
    name: str,
    description: str,
    category: str,
    document_type: str,
    audience_type: str,
    style_key: str,
    slug: str | None = None,
    version: str = "1.0.0",
) -> dict[str, Any]:
    """Normalize either a full v1 Template JSON or customizer partial dict strictly via Pydantic."""
    resolved_cat = (
        category if category in VALID_CATEGORY_KEYS else LEGACY_CATEGORY_ALIAS_MAP.get(category, "professional")
    )
    resolved_slug = slug or str(raw_cfg.get("id") or raw_cfg.get("slug") or slugify(name) or "custom-template")
    if not resolved_slug[0].isalnum():
        resolved_slug = f"tpl-{resolved_slug}"

    typo = raw_cfg.get("typography") if isinstance(raw_cfg.get("typography"), dict) else {}
    tokens = raw_cfg.get("tokens") if isinstance(raw_cfg.get("tokens"), dict) else {}
    t_fonts = tokens.get("fonts") if isinstance(tokens.get("fonts"), dict) else {}
    t_colors = tokens.get("colors") if isinstance(tokens.get("colors"), dict) else {}
    t_scale = tokens.get("typeScalePt") if isinstance(tokens.get("typeScalePt"), dict) else {}

    colors = raw_cfg.get("colors") if isinstance(raw_cfg.get("colors"), dict) else {}
    hs = raw_cfg.get("heading_styles") if isinstance(raw_cfg.get("heading_styles"), dict) else {}
    spacing = raw_cfg.get("spacing") if isinstance(raw_cfg.get("spacing"), dict) else {}
    page = raw_cfg.get("page") if isinstance(raw_cfg.get("page"), dict) else {}
    margins = raw_cfg.get("margins") if isinstance(raw_cfg.get("margins"), dict) else {}
    layout = raw_cfg.get("layout") if isinstance(raw_cfg.get("layout"), dict) else {}
    styles = raw_cfg.get("styles") if isinstance(raw_cfg.get("styles"), dict) else {}
    hf = raw_cfg.get("header_footer_settings") if isinstance(raw_cfg.get("header_footer_settings"), dict) else {}
    hdr = raw_cfg.get("header") if isinstance(raw_cfg.get("header"), dict) else {}
    ftr = raw_cfg.get("footer") if isinstance(raw_cfg.get("footer"), dict) else {}

    preset = str(margins.get("preset") or "normal").lower()
    preset_mm = {
        "narrow": [13.0, 13.0, 13.0, 13.0],
        "moderate": [25.0, 19.0, 25.0, 19.0],
        "wide": [25.0, 32.0, 25.0, 32.0],
    }.get(preset, [25.0, 25.0, 25.0, 25.0])
    if isinstance(page.get("marginsMm"), list) and len(page["marginsMm"]) == 4:
        margins_mm = [float(x) for x in page["marginsMm"]]
    elif all(k in margins for k in ("top_mm", "right_mm", "bottom_mm", "left_mm")):
        margins_mm = [
            float(margins["top_mm"]),
            float(margins["right_mm"]),
            float(margins["bottom_mm"]),
            float(margins["left_mm"]),
        ]
    else:
        margins_mm = preset_mm

    orient = str(page.get("orientation") or raw_cfg.get("orientation") or "portrait").lower()
    if orient not in ("portrait", "landscape"):
        orient = "portrait"

    body_pt = float(t_scale.get("body") or typo.get("body_font_pt") or 10.5)
    h1_pt = float(t_scale.get("h1") or hs.get("h1_pt") or max(body_pt + 6.0, 20.0))
    h2_pt = float(t_scale.get("h2") or hs.get("h2_pt") or max(body_pt + 3.0, 15.0))
    h3_pt = float(t_scale.get("h3") or hs.get("h3_pt") or max(body_pt + 1.5, 13.0))
    h4_pt = float(t_scale.get("h4") or hs.get("h4_pt") or max(body_pt + 0.5, 11.5))

    purpose_raw = raw_cfg.get("purpose")
    if isinstance(purpose_raw, list):
        purpose_list = [str(p) for p in purpose_raw if p]
    elif isinstance(purpose_raw, str) and purpose_raw.strip():
        purpose_list = [purpose_raw.strip()]
    else:
        purpose_list = [document_type or "general"]

    tbl_border = (
        (raw_cfg.get("table_styles") or {}).get("border_style")
        if isinstance(raw_cfg.get("table_styles"), dict)
        else None
    )
    tbl_val = str(
        styles.get("table")
        or ("minimal" if tbl_border == "minimal" else "grid" if tbl_border == "grid" else "horizontal-rules")
    )

    candidate: dict[str, Any] = {
        "schemaVersion": 1,
        "id": resolved_slug[:80],
        "version": str(raw_cfg.get("version") or version or "1.0.0"),
        "name": name,
        "description": description,
        "category": resolved_cat,
        "purpose": purpose_list,
        "page": {
            "size": "A4",
            "orientation": orient,
            "marginsMm": margins_mm,
        },
        "layout": {
            "archetype": str(
                layout.get("archetype") or ("landscape-board" if orient == "landscape" else "single-column")
            ),
            "titleBlock": str(layout.get("titleBlock") or "left-rule"),
            "columns": 2 if int(layout.get("columns") or 1) == 2 else 1,
        },
        "tokens": {
            "fonts": {
                "heading": str(t_fonts.get("heading") or typo.get("heading_font") or "Noto Sans"),
                "body": str(t_fonts.get("body") or typo.get("default_font") or "Noto Sans"),
                "mono": str(t_fonts.get("mono") or typo.get("mono_font") or "Liberation Mono"),
            },
            "colors": {
                "text": str(
                    t_colors.get("text") or (raw_cfg.get("paragraph_styles") or {}).get("text_color") or "#1F2328"
                ),
                "muted": str(t_colors.get("muted") or colors.get("muted") or "#59636E"),
                "accent": str(t_colors.get("accent") or colors.get("accent") or colors.get("primary") or "#3525CD"),
                "heading": str(
                    t_colors.get("heading") or colors.get("heading") or hs.get("heading_color") or "#1B1B24"
                ),
                "surface": str(t_colors.get("surface") or colors.get("table_header") or "#F5F2FF"),
                "tableHeader": str(t_colors.get("tableHeader") or colors.get("table_header") or "#F5F2FF"),
                "calloutBg": str(t_colors.get("calloutBg") or colors.get("callout_bg") or "#F5F2FF"),
                "paperBg": str(t_colors.get("paperBg") or colors.get("paper_bg") or "#FFFFFF"),
            },
            "typeScalePt": {
                "body": body_pt,
                "h1": h1_pt,
                "h2": h2_pt,
                "h3": h3_pt,
                "h4": h4_pt,
                "h5": float(t_scale.get("h5") or max(8.5, body_pt)),
                "h6": float(t_scale.get("h6") or max(8.0, body_pt - 1.0)),
            },
            "lineHeight": float(tokens.get("lineHeight") or typo.get("line_spacing") or 1.4),
            "paragraphSpacingPt": float(tokens.get("paragraphSpacingPt") or spacing.get("paragraph_after_pt") or 6.0),
        },
        "styles": {
            "headingNumbering": str(styles.get("headingNumbering") or "none"),
            "lists": str(styles.get("lists") or "disc-dash"),
            "table": tbl_val
            if tbl_val in ("horizontal-rules", "grid", "minimal", "striped", "ledger-double")
            else "horizontal-rules",
            "caption": str(styles.get("caption") or "below"),
            "chart": str(styles.get("chart") or (raw_cfg.get("chart_styles") or {}).get("theme") or "indigo"),
            "image": str(styles.get("image") or (raw_cfg.get("image_styles") or {}).get("layout") or "centered"),
        },
        "header": {
            "enabled": bool(hdr.get("enabled", hf.get("show_header", True))),
            "content": str(hdr.get("content") if "content" in hdr else hf.get("header_text") or "{{title}}"),
            "alignment": str(hdr.get("alignment") or "right"),
        },
        "footer": {
            "enabled": bool(ftr.get("enabled", hf.get("show_footer", True))),
            "content": str(ftr.get("content") if "content" in ftr else hf.get("footer_text") or "{{page}} / {{pages}}"),
            "differentFirstPage": bool(ftr.get("differentFirstPage", hf.get("different_first_page", True))),
            "placement": str(ftr.get("placement") or hf.get("page_number_placement") or "right"),
        },
        "blocks": list(
            raw_cfg.get("blocks") or (["cover", "callout"] if hf.get("include_cover_page") else ["callout"])
        ),
        "fields": list(
            raw_cfg.get("fields")
            or [
                {"key": "title", "label": "Title", "type": "text", "required": True, "defaultValue": name},
                {"key": "author", "label": "Author", "type": "text", "required": False, "defaultValue": ""},
                {"key": "organisation", "label": "Organisation", "type": "text", "required": False, "defaultValue": ""},
                {"key": "date", "label": "Date", "type": "date", "required": False, "defaultValue": ""},
            ]
        ),
        "documentType": document_type or str(raw_cfg.get("documentType") or "general"),
        "audienceType": audience_type or str(raw_cfg.get("audienceType") or "professional"),
        "recommendedAudienceLabel": str(
            raw_cfg.get("recommendedAudienceLabel") or raw_cfg.get("recommended_audience_label") or "Custom"
        ),
        "visualDensity": str(raw_cfg.get("visualDensity") or raw_cfg.get("visual_density") or "balanced"),
        "atsFriendly": bool(raw_cfg.get("atsFriendly", False)),
        "disclaimerKind": str(raw_cfg.get("disclaimerKind") or "none"),
        "supportsDevanagari": True,
    }
    candidate["exportFallbacks"] = compute_export_fallbacks(candidate)
    candidate["sampleBlocks"] = build_category_sample_blocks(
        slug=candidate["id"],
        name=name,
        category=resolved_cat,
        include_cover="cover" in candidate["blocks"],
        supports_devanagari=True,
    )
    validated = TemplateConfigSchema.model_validate(candidate)
    return serialize_full_template_config(validated)


def evaluate_template_recommendation(
    tpl: Template,
    audience_profile: dict[str, Any] | None = None,
    *,
    doc_stats: dict[str, Any] | None = None,
) -> tuple[bool, int, str]:
    """Deterministic recommendation scoring using audience profile AND optional document structure."""
    score = 0
    reasons: list[str] = []
    cfg = tpl.config_json if isinstance(tpl.config_json, dict) else {}

    if doc_stats:
        word_count = int(doc_stats.get("word_count") or 0)
        heading_count = int(doc_stats.get("heading_count") or 0)
        table_count = int(doc_stats.get("table_count") or 0)
        has_devanagari = bool(doc_stats.get("has_devanagari"))
        has_currency_or_numbers = bool(doc_stats.get("has_finance_terms"))

        if has_devanagari and cfg.get("supportsDevanagari", True) and tpl.category == "government_applications":
            score += 45
            reasons.append("Supports Hindi / Devanagari text cleanly")
        if word_count >= 1500 and ("cover" in (cfg.get("blocks") or []) or "toc" in (cfg.get("blocks") or [])):
            score += 35
            reasons.append(f"Long document ({word_count} words) benefits from Cover & TOC")
        if heading_count >= 4 and (cfg.get("styles") or {}).get("headingNumbering") == "decimal":
            score += 30
            reasons.append(f"Detected {heading_count} headings suited for numbered hierarchy")
        if table_count >= 2 and (cfg.get("styles") or {}).get("table") in ("grid", "ledger-double", "striped"):
            score += 25
            reasons.append(f"Contains {table_count} data tables matching structured table rules")
        if has_currency_or_numbers and tpl.category == "finance_billing":
            score += 35
            reasons.append("Financial figures align with deterministic Decimal tables")

    aud = audience_profile or {}
    aud_type = str(aud.get("audience_type") or "").lower()
    academic_field = str(aud.get("academic_field") or "").lower()
    prof_doc_type = str(aud.get("professional_document_type") or "").lower()
    stream = str(aud.get("stream") or "").lower()
    name_slug = " ".join(
        [
            str(tpl.name or ""),
            str(tpl.slug or ""),
            str(tpl.description or ""),
            str(tpl.document_type or ""),
            *[str(x) for x in (cfg.get("purpose") or [])],
        ]
    ).lower()

    if aud_type == "school" and tpl.category in ("education_teaching", "minimal"):
        score += 30
        if any(k in name_slug for k in ("study", "lesson", "notes", "worksheet")):
            score += 10
        reasons.append("Aligned with School & Study audience")
    elif aud_type == "senior_secondary" and tpl.category in ("education_teaching", "academic"):
        score += 30
        if ("commerce" in stream and "commerce" in name_slug) or any(
            k in name_slug for k in ("lab", "study", "notes", "exam")
        ):
            score += 10
        reasons.append("Aligned with Senior Secondary coursework")
    elif aud_type == "college" and tpl.category in ("academic", "technical_developer", "resume_cv", "legal_agreements", "finance_billing", "professional"):
        if tpl.category in ("academic", "technical_developer", "resume_cv"):
            score += 30
            reasons.append("Aligned with University & Technical fields")
        if any(k in academic_field for k in ("computer", "software", "it", "engineering", "data")):
            if tpl.category == "technical_developer" or any(
                k in name_slug for k in ("technical", "system design", "api", "ieee", "architecture", "rfc")
            ):
                score += 20
                if "Technical" not in " ".join(reasons):
                    reasons.append("Tailored for Computing & Engineering specs")
        elif any(k in academic_field for k in ("law", "legal")) and tpl.category == "legal_agreements":
            score += 35
            reasons.append("Aligned with Legal studies")
        elif any(k in academic_field for k in ("business", "commerce", "finance", "economics")) and tpl.category in ("professional", "finance_billing"):
            score += 35
            reasons.append("Aligned with Business & Economics coursework")
    elif aud_type == "professional":
        if tpl.category in ("professional", "modern", "finance_billing"):
            score += 25
            reasons.append("Suited for Professional business workflows")
        if prof_doc_type:
            if any(k in prof_doc_type for k in ("business", "report", "executive", "corporate", "proposal")):
                if tpl.category == "professional" or any(
                    k in name_slug for k in ("business", "corporate", "executive")
                ):
                    score += 20
                    reasons.append("Matches Business & Executive format")
            elif any(k in prof_doc_type for k in ("finance", "invoice", "budget")) and tpl.category == "finance_billing":
                score += 30
                reasons.append("Matches Finance & Billing format")
            elif any(k in prof_doc_type for k in ("legal", "contract", "policy")) and tpl.category == "legal_agreements":
                score += 30
                reasons.append("Matches Legal & Agreement format")
            elif any(k in prof_doc_type for k in ("marketing", "sales", "pitch")) and tpl.category == "marketing_sales":
                score += 30
                reasons.append("Matches Marketing & Sales format")
            elif any(k in prof_doc_type for k in ("technical", "api", "engineering")) and tpl.category == "technical_developer":
                score += 30
                reasons.append("Matches Technical Documentation format")

    if not reasons:
        return (False, score, str(cfg.get("recommendedAudienceLabel") or "General A4 Layout"))
    return (score >= 25, score, "; ".join(reasons[:2]))
