"""Capability matrix mapping rich template features to native DOCX & LibreOffice PDF fallbacks."""

from __future__ import annotations

from typing import Any

DOCX_CAPABILITY_MATRIX: dict[str, dict[str, str]] = {
    "two-column": {
        "feature": "True Two-Column Page Flow",
        "docxBehavior": "Native Word multi-column section (<w:cols w:num='2'/>).",
        "note": "Rendered natively as 2 columns in DOCX; wide charts and tables stay bounded inside column width.",
    },
    "left-sidebar": {
        "feature": "Asymmetric Left Sidebar Layout",
        "docxBehavior": "Borderless structured two-zone header summary + full-width flow or 2-column split.",
        "note": "Left sidebar metadata rail exports as a clean structured Word header summary block to preserve editability.",
    },
    "right-sidebar": {
        "feature": "Asymmetric Right Sidebar Layout",
        "docxBehavior": "Borderless structured summary rail paired with editable Word body paragraphs.",
        "note": "Right rail notes export as structured summary callout blocks in DOCX for universal Word editing.",
    },
    "swiss-grid": {
        "feature": "Swiss Modular Grid",
        "docxBehavior": "Multi-row Word grid tables with explicit border rules and fixed widths.",
        "note": "CSS sub-grid micro-alignments simplify to structured Word tables with exact A4 margins.",
    },
    "editorial-grid": {
        "feature": "Editorial Magazine Grid",
        "docxBehavior": "Styled pull-quotes and bounded two-column sections.",
        "note": "Drop-cap or editorial banner flourishes convert cleanly to accented Word callouts.",
    },
    "card-sections": {
        "feature": "Card Section Containers",
        "docxBehavior": "Single-cell shaded Word containers with keep-together pagination.",
        "note": "Rounded CSS corners become square bordered/shaded containers in Word DOCX.",
    },
    "certificate-frame": {
        "feature": "Ornamental Certificate Double Border",
        "docxBehavior": "Native Word page borders (<w:pgBorders>) on an A4 Landscape section.",
        "note": "Decorative corner flourishes are rendered cleanly as double-line accent page borders in DOCX.",
    },
    "gradient-band": {
        "feature": "Subtle Accent Gradient Header",
        "docxBehavior": "Solid primary accent banner shading (<w:shd>) in DOCX.",
        "note": "CSS linear-gradients convert to flat brand accent shading in Word DOCX for universal compatibility.",
    },
    "margin-notes": {
        "feature": "Marginalia / Margin Notes",
        "docxBehavior": "Inline right-aligned italic/callout annotation blocks.",
        "note": "Margin notes appear as structured inline callout notes before the referenced section in DOCX.",
    },
    "devanagari": {
        "feature": "Hindi / Devanagari Complex Script",
        "docxBehavior": "Dual w:ascii + w:cs='Nirmala UI' complex-script font binding.",
        "note": "Latin text uses the template font; Devanagari glyphs bind to Nirmala UI fallback.",
    },
}


def compute_export_fallbacks(config_dict: dict[str, Any]) -> list[dict[str, str]]:
    """Derive declared exportFallbacks for a template config from the capability matrix."""
    fallbacks: list[dict[str, str]] = []
    layout = config_dict.get("layout") if isinstance(config_dict.get("layout"), dict) else {}
    archetype = str(layout.get("archetype") or config_dict.get("archetype") or "single-column")
    title_block = str(layout.get("titleBlock") or "left-rule")
    columns = int(layout.get("columns") or 1)

    seen: set[str] = set()
    for key in (archetype, "two-column" if columns == 2 else ""):
        if key and key in DOCX_CAPABILITY_MATRIX and key not in seen:
            seen.add(key)
            fallbacks.append(dict(DOCX_CAPABILITY_MATRIX[key]))

    if title_block == "band" or "gradient" in str(config_dict.get("id") or ""):
        entry = DOCX_CAPABILITY_MATRIX["gradient-band"]
        if "gradient-band" not in seen:
            seen.add("gradient-band")
            fallbacks.append(dict(entry))

    return fallbacks
