"""Structured education-level & professional audience profiles + formatting guidelines."""

from __future__ import annotations

from typing import Any

SCHOOL_CLASSES: tuple[int, ...] = tuple(range(1, 11))
SENIOR_SECONDARY_CLASSES: tuple[int, ...] = (11, 12)
SENIOR_SECONDARY_STREAMS: tuple[str, ...] = (
    "Science PCM",
    "Science PCB",
    "Commerce",
    "Arts / Humanities",
    "Other / Vocational",
)
COLLEGE_FIELDS: tuple[str, ...] = (
    "Computer Science / IT",
    "Engineering",
    "Medical / Biology",
    "Physics",
    "Chemistry",
    "Mathematics",
    "Commerce",
    "Business / Management",
    "Law",
    "History",
    "Humanities",
    "Social Sciences",
    "Education",
    "Other / Custom",
)
PROFESSIONAL_DOCUMENT_TYPES: tuple[str, ...] = (
    "Business Reports",
    "Research Reports",
    "Technical Documentation",
    "Professional Proposals",
    "General Readers",
)

TIER_FORMATTING_PRESETS: dict[str, dict[str, Any]] = {
    "class_1_2": {
        "body_font_size": 16,
        "heading_scale": 1.4,
        "line_height": 1.65,
        "paragraph_spacing": "relaxed",
        "section_spacing": "relaxed",
        "visual_density": "rich",
        "text_density": "short_paragraphs",
        "complexity_level": "very_simple",
        "recommended_visual_types": ["image_placement", "callout", "diagram", "visual_summary"],
        "summary": "Large readable typography, short paragraphs, rich illustrations, and very simple diagrams.",
    },
    "class_3_5": {
        "body_font_size": 15,
        "heading_scale": 1.35,
        "line_height": 1.6,
        "paragraph_spacing": "relaxed",
        "section_spacing": "relaxed",
        "visual_density": "rich",
        "text_density": "short_structured",
        "complexity_level": "simple",
        "recommended_visual_types": ["image_placement", "diagram", "callout", "flowchart", "visual_summary"],
        "summary": "Large readable type, high educational visual density, and simple labelled diagrams.",
    },
    "class_6_8": {
        "body_font_size": 14,
        "heading_scale": 1.25,
        "line_height": 1.55,
        "paragraph_spacing": "balanced",
        "section_spacing": "balanced",
        "visual_density": "balanced",
        "text_density": "balanced",
        "complexity_level": "medium",
        "recommended_visual_types": ["diagram", "flowchart", "table", "image_placement", "chart"],
        "summary": "Balanced text and visuals with medium-complexity diagrams, flowcharts, and comparison tables.",
    },
    "class_9_10": {
        "body_font_size": 14,
        "heading_scale": 1.25,
        "line_height": 1.5,
        "paragraph_spacing": "balanced",
        "section_spacing": "balanced",
        "visual_density": "balanced",
        "text_density": "structured",
        "complexity_level": "structured",
        "recommended_visual_types": ["chart", "table", "diagram", "flowchart", "timeline"],
        "summary": "Structured explanations, balanced visual density, detailed diagrams, tables, and data charts.",
    },
    "class_11_12": {
        "body_font_size": 14,
        "heading_scale": 1.2,
        "line_height": 1.48,
        "paragraph_spacing": "balanced",
        "section_spacing": "balanced",
        "visual_density": "balanced",
        "text_density": "detailed",
        "complexity_level": "academic",
        "recommended_visual_types": ["diagram", "flowchart", "table", "chart", "callout"],
        "summary": "Detailed academic content, fewer decorative images, and subject-specific flowcharts/tables.",
    },
    "college": {
        "body_font_size": 13,
        "heading_scale": 1.2,
        "line_height": 1.45,
        "paragraph_spacing": "tight",
        "section_spacing": "balanced",
        "visual_density": "light",
        "text_density": "technical",
        "complexity_level": "technical",
        "recommended_visual_types": ["diagram", "flowchart", "chart", "table", "timeline"],
        "summary": "Lower decorative image density with architecture/concept diagrams, detailed tables, and charts.",
    },
    "professional": {
        "body_font_size": 14,
        "heading_scale": 1.25,
        "line_height": 1.5,
        "paragraph_spacing": "balanced",
        "section_spacing": "balanced",
        "visual_density": "balanced",
        "text_density": "executive",
        "complexity_level": "professional",
        "recommended_visual_types": ["chart", "table", "flowchart", "callout", "timeline"],
        "summary": "Clean executive report typography with balanced text and business-oriented charts/tables.",
    },
}


def resolve_tier_key(raw_profile: dict[str, Any] | None) -> str:
    prof = raw_profile or {}
    atype = str(prof.get("audience_type") or "professional").lower()
    class_level = prof.get("class_level")
    if atype == "school":
        try:
            cls_num = int(class_level)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            cls_num = 6
        if cls_num <= 2:
            return "class_1_2"
        if cls_num <= 5:
            return "class_3_5"
        if cls_num <= 8:
            return "class_6_8"
        return "class_9_10"
    if atype == "senior_secondary":
        return "class_11_12"
    if atype == "college":
        return "college"
    return "professional"


def format_audience_label(prof: dict[str, Any] | None) -> str:
    p = prof or {}
    atype = str(p.get("audience_type") or "professional").lower()
    if atype == "school":
        cls_lvl = p.get("class_level") or 6
        return f"School · Class {cls_lvl}"
    if atype == "senior_secondary":
        cls_lvl = p.get("class_level") or 11
        stream = str(p.get("stream") or "Science PCM")
        return f"Senior Secondary · Class {cls_lvl} ({stream})"
    if atype == "college":
        field = str(p.get("academic_field") or "Computer Science / IT")
        if field == "Other / Custom" and str(p.get("custom_field") or "").strip():
            field = str(p["custom_field"]).strip()
        return f"College / University · {field}"
    doc_type = str(p.get("professional_document_type") or "General Readers")
    if doc_type == "General Readers":
        return "General Readers"
    return f"Professional · {doc_type}"


def normalize_audience_profile(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize and enrich a structured audience profile with configurable formatting tokens."""
    inp = dict(raw or {})
    atype = str(inp.get("audience_type") or "professional").lower()
    if atype not in {"school", "senior_secondary", "college", "professional"}:
        atype = "professional"

    class_level = inp.get("class_level")
    stream = str(inp.get("stream") or "")
    academic_field = str(inp.get("academic_field") or "")
    custom_field = str(inp.get("custom_field") or "").strip()[:80]
    prof_doc_type = str(inp.get("professional_document_type") or "General Readers")

    if atype == "school":
        try:
            cls_num = int(class_level)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            cls_num = 6
        class_level = min(max(cls_num, 1), 10)
    elif atype == "senior_secondary":
        try:
            cls_num = int(class_level)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            cls_num = 11
        class_level = 12 if cls_num == 12 else 11
        if stream not in SENIOR_SECONDARY_STREAMS:
            stream = "Science PCM"
    elif atype == "college":
        class_level = None
        if academic_field not in COLLEGE_FIELDS:
            academic_field = "Computer Science / IT"
    else:
        class_level = None
        if prof_doc_type not in PROFESSIONAL_DOCUMENT_TYPES:
            prof_doc_type = "General Readers"

    normalized: dict[str, Any] = {
        "audience_type": atype,
        "class_level": class_level,
        "stream": stream if atype == "senior_secondary" else "",
        "academic_field": academic_field if atype == "college" else "",
        "custom_field": custom_field if atype == "college" else "",
        "professional_document_type": prof_doc_type if atype == "professional" else "",
        "simplify_explanations": bool(inp.get("simplify_explanations", False)),
    }
    tier_key = resolve_tier_key(normalized)
    preset = dict(TIER_FORMATTING_PRESETS[tier_key])
    normalized["tier_key"] = tier_key
    normalized["audience_label"] = format_audience_label(normalized)
    normalized["formatting_profile"] = preset
    return normalized
