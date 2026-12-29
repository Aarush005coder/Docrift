"""Deterministic v1 template builder guaranteeing >=3-of-7 structural uniqueness across all templates."""

from __future__ import annotations

import re
from typing import Any

from schemas.template import (
    ArchetypeType,
    TemplateConfigSchema,
    TitleBlockType,
    serialize_full_template_config,
)
from services.templates.capability_matrix import compute_export_fallbacks
from services.templates.sample_builders import build_category_sample_blocks
from services.templates.uniqueness import (
    TemplateUniquenessVector,
    compute_uniqueness_vector,
    pair_distance,
)

# Self-hosted open-licensed font pairings bundled in backend/assets/fonts and frontend/public/fonts
FONT_PAIRINGS: list[tuple[str, str, str]] = [
    ("Noto Sans", "Noto Sans", "Liberation Mono"),
    ("Noto Serif", "Noto Sans", "Liberation Mono"),
    ("Carlito", "Carlito", "DejaVu Sans Mono"),
    ("Caladea", "Carlito", "Liberation Mono"),
    ("Liberation Serif", "Liberation Sans", "Liberation Mono"),
    ("Liberation Sans", "Liberation Serif", "DejaVu Sans Mono"),
    ("DejaVu Sans Condensed", "Noto Sans", "DejaVu Sans Mono"),
    ("DejaVu Serif", "Noto Sans", "Liberation Mono"),
    ("Noto Serif", "Caladea", "Liberation Mono"),
    ("Caladea", "Noto Sans", "DejaVu Sans Mono"),
    ("Liberation Serif", "Carlito", "Liberation Mono"),
    ("DejaVu Sans", "Liberation Sans", "DejaVu Sans Mono"),
    ("Noto Sans", "Liberation Serif", "Liberation Mono"),
    ("Carlito", "Noto Serif", "DejaVu Sans Mono"),
    ("DejaVu Serif", "Carlito", "DejaVu Sans Mono"),
]

ATS_FONT_PAIRINGS: list[tuple[str, str, str]] = [
    ("Carlito", "Carlito", "Liberation Mono"),
    ("Liberation Sans", "Liberation Sans", "Liberation Mono"),
    ("Noto Sans", "Noto Sans", "DejaVu Sans Mono"),
    ("Caladea", "Carlito", "Liberation Mono"),
]

TITLE_BLOCKS: list[TitleBlockType] = [
    "left-rule",
    "centered",
    "band",
    "editorial-serif",
    "minimal-clean",
    "boxed-badge",
    "academic-formal",
    "certificate-crested",
]

HEADING_NUMBERINGS = ["none", "decimal", "roman-decimal", "section-prefix"]

SCALE_PRESETS: list[tuple[float, float, float, float, float]] = [
    # body, h1, h2, h3, h4
    (10.5, 22.0, 16.5, 13.0, 11.5),
    (11.0, 24.0, 17.5, 14.0, 12.0),
    (10.0, 20.5, 15.5, 12.5, 11.0),
    (11.5, 26.0, 18.5, 14.5, 12.5),
    (10.5, 19.0, 15.0, 12.5, 11.0),
    (11.0, 28.0, 19.0, 15.0, 12.5),
]

HF_PRESETS: list[tuple[bool, str, bool, bool, str]] = [
    # hdr_on, hdr_align, ftr_on, diff_first, ftr_place
    (True, "right", True, True, "right"),
    (True, "left", True, False, "right"),
    (False, "right", True, False, "center"),
    (True, "center", True, True, "center"),
    (True, "left", True, True, "left"),
    (False, "left", True, True, "right"),
    (True, "right", True, False, "center"),
    (False, "center", True, False, "left"),
]

TABLE_LIST_CAPTION_PRESETS: list[tuple[str, str, str]] = [
    ("horizontal-rules", "disc-dash", "below"),
    ("grid", "decimal-outline", "italic-muted"),
    ("minimal", "minimal-dash", "below"),
    ("striped", "check-accent", "above"),
    ("horizontal-rules", "square-bullet", "italic-muted"),
    ("grid", "disc-dash", "above"),
    ("striped", "decimal-outline", "below"),
    ("minimal", "check-accent", "italic-muted"),
    ("ledger-double", "decimal-outline", "below"),
    ("ledger-double", "disc-dash", "above"),
]

SPACING_PRESETS: list[tuple[list[float], float, float]] = [
    ([25, 25, 25, 25], 1.45, 6.0),
    ([22, 20, 22, 20], 1.38, 7.0),
    ([18, 18, 18, 18], 1.32, 5.0),
    ([25, 20, 25, 28], 1.50, 8.0),
    ([15, 15, 15, 15], 1.28, 4.5),
    ([26, 22, 26, 22], 1.55, 9.0),
    ([20, 18, 22, 24], 1.42, 6.5),
    ([24, 24, 24, 24], 1.35, 7.5),
    ([16, 16, 20, 16], 1.48, 5.5),
    ([22, 26, 22, 26], 1.60, 8.5),
]

ACCENT_PALETTE: list[tuple[str, str, str, str]] = [
    # accent, heading, table_header, callout_bg
    ("#3525CD", "#1B1B24", "#EEF0FF", "#F5F2FF"),
    ("#1D4E89", "#102A43", "#E6F0FA", "#F0F6FC"),
    ("#0F766E", "#134E4A", "#E6F7F5", "#F0FDFA"),
    ("#7C2D12", "#291812", "#FDF2EE", "#FFF7ED"),
    ("#4338CA", "#1E1B4B", "#EEF2FF", "#F5F3FF"),
    ("#334155", "#0F172A", "#F1F5F9", "#F8FAFC"),
    ("#166534", "#14532D", "#ECFDF5", "#F0FDF4"),
    ("#9F1239", "#4C0519", "#FFF1F2", "#FFF5F5"),
]


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


class TemplateCatalogBuilder:
    """Builds validated v1 configs and verifies pairwise >=3-of-7 structural separation."""

    def __init__(self) -> None:
        self.configs: list[dict[str, Any]] = []
        self._vectors: list[TemplateUniquenessVector] = []
        self._seen_ids: set[str] = set()

    def add(
        self,
        *,
        name: str,
        category: str,
        description: str,
        archetype: ArchetypeType = "single-column",
        columns: int = 1,
        orientation: str = "portrait",
        title_block: TitleBlockType | None = None,
        heading_numbering: str | None = None,
        font_pair_idx: int = 0,
        purpose: list[str] | None = None,
        document_type: str = "general",
        audience_type: str = "professional",
        recommended_audience_label: str = "Professional & General",
        visual_density: str = "balanced",
        blocks: list[str] | None = None,
        fields: list[dict[str, Any]] | None = None,
        ats_friendly: bool = False,
        disclaimer_kind: str = "none",
        color_idx: int = 0,
        image_style: str = "centered",
        chart_style: str = "indigo",
        preferred_table: str | None = None,
        preferred_margins: list[float] | None = None,
        slug: str | None = None,
        hf_override: tuple[bool, str, bool, bool, str] | None = None,
    ) -> None:
        tid = slug or slugify(name)
        if tid in self._seen_ids:
            raise ValueError(f"Duplicate template slug detected: {tid}")
        self._seen_ids.add(tid)

        idx = len(self.configs)
        accent, heading_hex, tbl_hdr, callout_bg = ACCENT_PALETTE[(color_idx + idx) % len(ACCENT_PALETTE)]
        if category == "minimal":
            accent = "#374151"
            heading_hex = "#111827"
            tbl_hdr = "#F3F4F6"
            callout_bg = "#F9FAFB"

        tb_candidates = [title_block] + [t for t in TITLE_BLOCKS if t != title_block] if title_block else TITLE_BLOCKS
        if ats_friendly:
            hn_candidates = [heading_numbering or "none", "decimal"]
            fp_candidates = ATS_FONT_PAIRINGS
            tl_candidates = [x for x in TABLE_LIST_CAPTION_PRESETS if x[0] in ("minimal", "horizontal-rules")]
        else:
            hn_candidates = (
                [heading_numbering] + [h for h in HEADING_NUMBERINGS if h != heading_numbering]
                if heading_numbering
                else HEADING_NUMBERINGS
            )
            fp_candidates = FONT_PAIRINGS
            if preferred_table:
                tl_candidates = [x for x in TABLE_LIST_CAPTION_PRESETS if x[0] == preferred_table] + [
                    x for x in TABLE_LIST_CAPTION_PRESETS if x[0] != preferred_table
                ]
            else:
                tl_candidates = TABLE_LIST_CAPTION_PRESETS

        hf_candidates = [hf_override] + HF_PRESETS if hf_override else HF_PRESETS
        sp_candidates = [(preferred_margins, 1.4, 6.0)] + SPACING_PRESETS if preferred_margins else SPACING_PRESETS

        chosen_params: tuple[Any, ...] | None = None
        # Rotate starting offsets by template index so natural combinations are diverse immediately
        n_tb = len(tb_candidates)
        n_hn = len(hn_candidates)
        n_sc = len(SCALE_PRESETS)
        n_fp = len(fp_candidates)
        n_hf = len(hf_candidates)
        n_tl = len(tl_candidates)
        n_sp = len(sp_candidates)

        # Deterministic search over candidate indices, keeping preferred first choices if unique >= 3
        for step in range(4000):
            tb = tb_candidates[0] if (step == 0 and title_block) else tb_candidates[(idx + step) % n_tb]
            hn = hn_candidates[0] if (step == 0 and heading_numbering) else hn_candidates[(idx // 2 + step * 3) % n_hn]
            sc = SCALE_PRESETS[(idx + step * 5) % n_sc]
            fp = (
                fp_candidates[font_pair_idx % n_fp]
                if step == 0
                else fp_candidates[(font_pair_idx + idx + step * 7) % n_fp]
            )
            hf = hf_candidates[0] if (step == 0 and hf_override) else hf_candidates[(idx + step * 3) % n_hf]
            tl = tl_candidates[0] if (step == 0 and preferred_table) else tl_candidates[(idx * 3 + step) % n_tl]
            sp = sp_candidates[0] if (step == 0 and preferred_margins) else sp_candidates[(idx * 5 + step * 2) % n_sp]

            probe_cfg = self._assemble(
                tid=tid,
                name=name,
                category=category,
                description=description,
                archetype=archetype,
                columns=columns,
                orientation=orientation,
                title_block=tb,
                heading_numbering=hn,
                scale=sc,
                font_pair=fp,
                hf=hf,
                tl=tl,
                sp=sp,
                purpose=purpose or [document_type],
                document_type=document_type,
                audience_type=audience_type,
                recommended_audience_label=recommended_audience_label,
                visual_density=visual_density,
                blocks=blocks or ["metadata-strip", "callout"],
                fields=fields,
                ats_friendly=ats_friendly,
                disclaimer_kind=disclaimer_kind,
                accent=accent,
                heading_hex=heading_hex,
                tbl_hdr=tbl_hdr,
                callout_bg=callout_bg,
                image_style=image_style,
                chart_style=chart_style,
            )
            vec = compute_uniqueness_vector(probe_cfg)
            if all(pair_distance(vec, existing) >= 3 for existing in self._vectors):
                chosen_params = (probe_cfg, vec)
                break

        if chosen_params is None:
            raise RuntimeError(f"Could not find unique >=3-of-7 structural configuration for template '{tid}'.")

        final_cfg, final_vec = chosen_params
        self.configs.append(final_cfg)
        self._vectors.append(final_vec)

    def _assemble(
        self,
        *,
        tid: str,
        name: str,
        category: str,
        description: str,
        archetype: ArchetypeType,
        columns: int,
        orientation: str,
        title_block: TitleBlockType,
        heading_numbering: str,
        scale: tuple[float, float, float, float, float],
        font_pair: tuple[str, str, str],
        hf: tuple[bool, str, bool, bool, str],
        tl: tuple[str, str, str],
        sp: tuple[list[float], float, float],
        purpose: list[str],
        document_type: str,
        audience_type: str,
        recommended_audience_label: str,
        visual_density: str,
        blocks: list[str],
        fields: list[dict[str, Any]] | None,
        ats_friendly: bool,
        disclaimer_kind: str,
        accent: str,
        heading_hex: str,
        tbl_hdr: str,
        callout_bg: str,
        image_style: str,
        chart_style: str,
    ) -> dict[str, Any]:
        body_pt, h1_pt, h2_pt, h3_pt, h4_pt = scale
        h_font, b_font, m_font = font_pair
        hdr_on, hdr_align, ftr_on, diff_first, ftr_place = hf
        tbl_style, lst_style, cap_style = tl
        margins_mm, line_h, para_sp = sp

        default_fields = fields or [
            {"key": "title", "label": "Document Title", "type": "text", "required": True, "defaultValue": name},
            {"key": "author", "label": "Prepared By", "type": "text", "required": False, "defaultValue": ""},
            {"key": "organisation", "label": "Organisation", "type": "text", "required": False, "defaultValue": ""},
            {"key": "date", "label": "Document Date", "type": "date", "required": False, "defaultValue": ""},
        ]

        pilot_v2 = {
            "modern-corporate",
            "creative-editorial",
            "swiss-grid",
            "pure-minimal",
            "ats-classic",
        }
        raw_cfg: dict[str, Any] = {
            "schemaVersion": 1,
            "id": tid,
            "version": "2.0.0" if tid in pilot_v2 else "1.0.0",
            "layoutId": tid,
            "name": name,
            "description": description[:255],
            "category": category,
            "purpose": purpose,
            "page": {
                "size": "A4",
                "orientation": orientation,
                "marginsMm": list(margins_mm),
            },
            "layout": {
                "archetype": archetype,
                "titleBlock": title_block,
                "columns": 2 if columns == 2 else 1,
            },
            "tokens": {
                "fonts": {"heading": h_font, "body": b_font, "mono": m_font},
                "colors": {
                    "text": "#1F2328",
                    "muted": "#59636E",
                    "accent": accent,
                    "heading": heading_hex,
                    "surface": tbl_hdr,
                    "tableHeader": tbl_hdr,
                    "calloutBg": callout_bg,
                    "paperBg": "#FFFFFF",
                },
                "typeScalePt": {
                    "body": body_pt,
                    "h1": h1_pt,
                    "h2": h2_pt,
                    "h3": h3_pt,
                    "h4": h4_pt,
                    "h5": round(max(8.5, body_pt), 1),
                    "h6": round(max(8.0, body_pt - 1.0), 1),
                },
                "lineHeight": line_h,
                "paragraphSpacingPt": para_sp,
            },
            "styles": {
                "headingNumbering": heading_numbering,
                "lists": lst_style,
                "table": tbl_style,
                "caption": cap_style,
                "chart": chart_style,
                "image": image_style,
            },
            "header": {
                "enabled": hdr_on,
                "content": "{{title}} · {{organisation}}" if hdr_on else "",
                "alignment": hdr_align,
            },
            "footer": {
                "enabled": ftr_on,
                "content": "{{author}} · {{date}} · {{page}} / {{pages}}" if ftr_on else "",
                "differentFirstPage": diff_first,
                "placement": ftr_place,
            },
            "blocks": blocks,
            "fields": default_fields,
            "exportFallbacks": [],
            "documentType": document_type,
            "audienceType": audience_type,
            "recommendedAudienceLabel": recommended_audience_label,
            "visualDensity": visual_density,
            "atsFriendly": ats_friendly,
            "disclaimerKind": disclaimer_kind,
            "supportsDevanagari": True,
            "sampleBlocks": [],
        }
        raw_cfg["exportFallbacks"] = compute_export_fallbacks(raw_cfg)
        raw_cfg["sampleBlocks"] = build_category_sample_blocks(
            slug=tid,
            name=name,
            category=category,
            include_cover="cover" in blocks,
            supports_devanagari=True,
        )
        validated = TemplateConfigSchema.model_validate(raw_cfg)
        return serialize_full_template_config(validated)
