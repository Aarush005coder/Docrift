"""Versioned Pydantic schema & strict allow-list sanitization for Docrift v1 templates."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
UNSAFE_STR_RE = re.compile(
    r"(<\s*script|<\s*style|<\s*iframe|<\s*object|javascript:|https?://|data:text/html|on\w+\s*=)",
    re.IGNORECASE,
)

TEMPLATE_CATEGORY_DEFS: list[dict[str, str]] = [
    {"key": "modern", "label": "Modern"},
    {"key": "design", "label": "Design"},
    {"key": "minimal", "label": "Minimal"},
    {"key": "professional", "label": "Professional"},
    {"key": "academic", "label": "Academic"},
    {"key": "resume_cv", "label": "Resume & CV"},
    {"key": "letters_correspondence", "label": "Letters & Correspondence"},
    {"key": "finance_billing", "label": "Finance & Billing"},
    {"key": "legal_agreements", "label": "Legal & Agreements"},
    {"key": "marketing_sales", "label": "Marketing & Sales"},
    {"key": "technical_developer", "label": "Technical & Developer"},
    {"key": "education_teaching", "label": "Education & Teaching"},
    {"key": "certificates_events", "label": "Certificates & Events"},
    {"key": "government_applications", "label": "Government & Applications"},
]

VALID_CATEGORY_KEYS = {c["key"] for c in TEMPLATE_CATEGORY_DEFS}

ArchetypeType = Literal[
    "single-column",
    "two-column",
    "left-sidebar",
    "right-sidebar",
    "editorial-grid",
    "swiss-grid",
    "top-band",
    "side-rail",
    "cover-led",
    "margin-notes",
    "card-sections",
    "timeline",
    "form-grid",
    "ledger",
    "landscape-board",
    "certificate-frame",
]

TitleBlockType = Literal[
    "left-rule",
    "centered",
    "band",
    "editorial-serif",
    "minimal-clean",
    "boxed-badge",
    "academic-formal",
    "certificate-crested",
]


def _assert_safe_text(val: str, field_name: str) -> str:
    cleaned = str(val or "").strip()
    if UNSAFE_STR_RE.search(cleaned):
        raise ValueError(f"Disallowed HTML, script, or remote URL in template field '{field_name}'.")
    if "<" in cleaned and ">" in cleaned:
        raise ValueError(f"Raw HTML markup is not allowed in template field '{field_name}'.")
    return cleaned


def _norm_hex(val: str, fallback: str = "#1F2328") -> str:
    cleaned = str(val or "").strip()
    if HEX_RE.match(cleaned):
        return cleaned.upper()
    return fallback.upper()


class TemplatePageSchema(BaseModel):
    size: Literal["A4"] = "A4"
    orientation: Literal["portrait", "landscape"] = "portrait"
    marginsMm: list[float] = Field(default_factory=lambda: [25, 25, 25, 25], min_length=4, max_length=4)

    @field_validator("marginsMm")
    @classmethod
    def check_margins(cls, v: list[float]) -> list[float]:
        out: list[float] = []
        for item in v:
            num = float(item)
            if num < 8 or num > 48:
                raise ValueError("Template page margins must be between 8 mm and 48 mm.")
            out.append(round(num, 1))
        return out


class TemplateLayoutSchema(BaseModel):
    archetype: ArchetypeType = "single-column"
    titleBlock: TitleBlockType = "left-rule"
    columns: Literal[1, 2] = 1


class TemplateFontsSchema(BaseModel):
    heading: str = "Noto Sans"
    body: str = "Noto Sans"
    mono: str = "Liberation Mono"

    @field_validator("heading", "body", "mono")
    @classmethod
    def sanitize_font(cls, v: str, info: Any) -> str:
        return _assert_safe_text(v, info.field_name)[:80]


class TemplateColorsSchema(BaseModel):
    text: str = "#1F2328"
    muted: str = "#59636E"
    accent: str = "#3525CD"
    heading: str = "#1B1B24"
    surface: str = "#F5F2FF"
    tableHeader: str = "#F5F2FF"
    calloutBg: str = "#F5F2FF"
    paperBg: str = "#FFFFFF"

    @field_validator("text", "muted", "accent", "heading", "surface", "tableHeader", "calloutBg", "paperBg")
    @classmethod
    def validate_hex(cls, v: str) -> str:
        cleaned = str(v or "").strip()
        if not HEX_RE.match(cleaned):
            raise ValueError(f"Invalid hex color '{cleaned}'. Expected #RRGGBB.")
        return cleaned.upper()


class TemplateTypeScaleSchema(BaseModel):
    body: float = Field(default=10.5, ge=8.5, le=15.0)
    h1: float = Field(default=22.0, ge=14.0, le=38.0)
    h2: float = Field(default=16.5, ge=12.0, le=28.0)
    h3: float = Field(default=13.5, ge=10.5, le=22.0)
    h4: float = Field(default=11.5, ge=9.5, le=18.0)
    h5: float = Field(default=10.5, ge=8.5, le=16.0)
    h6: float = Field(default=9.5, ge=8.0, le=14.0)

    @model_validator(mode="after")
    def verify_scale_order(self) -> TemplateTypeScaleSchema:
        if self.h1 <= self.body or self.h2 <= self.body:
            raise ValueError("H1 and H2 sizes must remain strictly larger than body size.")
        return self


class TemplateTokensSchema(BaseModel):
    fonts: TemplateFontsSchema = Field(default_factory=TemplateFontsSchema)
    colors: TemplateColorsSchema = Field(default_factory=TemplateColorsSchema)
    typeScalePt: TemplateTypeScaleSchema = Field(default_factory=TemplateTypeScaleSchema)
    lineHeight: float = Field(default=1.45, ge=1.05, le=2.1)
    paragraphSpacingPt: float = Field(default=6.0, ge=0.0, le=24.0)


class TemplateStylesSchema(BaseModel):
    headingNumbering: Literal["none", "decimal", "roman-decimal", "section-prefix"] = "none"
    lists: Literal[
        "disc-dash",
        "square-bullet",
        "decimal-outline",
        "check-accent",
        "minimal-dash",
    ] = "disc-dash"
    table: Literal["horizontal-rules", "grid", "minimal", "striped", "ledger-double"] = "horizontal-rules"
    caption: Literal["below", "above", "italic-muted"] = "below"
    chart: Literal["flat-accent", "indigo", "slate", "forest", "terracotta"] = "flat-accent"
    image: Literal["full-width", "centered", "inline-left", "framed"] = "centered"


class TemplateHeaderSchema(BaseModel):
    enabled: bool = True
    content: str = "{{title}}"
    alignment: Literal["left", "center", "right"] = "right"

    @field_validator("content")
    @classmethod
    def check_content(cls, v: str) -> str:
        return _assert_safe_text(v, "header.content")[:140]


class TemplateFooterSchema(BaseModel):
    enabled: bool = True
    content: str = "{{page}} / {{pages}}"
    differentFirstPage: bool = True
    placement: Literal["left", "center", "right", "none"] = "right"

    @field_validator("content")
    @classmethod
    def check_content(cls, v: str) -> str:
        return _assert_safe_text(v, "footer.content")[:140]


class TemplateFieldSchema(BaseModel):
    key: str = Field(min_length=1, max_length=40, pattern=r"^[a-zA-Z0-9_]+$")
    label: str = Field(min_length=1, max_length=80)
    type: Literal["text", "date", "number", "email"] = "text"
    required: bool = False
    defaultValue: str = ""

    @field_validator("label", "defaultValue")
    @classmethod
    def check_safe(cls, v: str, info: Any) -> str:
        return _assert_safe_text(v, f"fields.{info.field_name}")[:160]


class ExportFallbackSchema(BaseModel):
    feature: str
    docxBehavior: str
    note: str


class TemplateConfigSchema(BaseModel):
    schemaVersion: Literal[1] = 1
    id: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9][a-z0-9-]*$")
    version: str = Field(default="1.0.0", pattern=r"^\d+\.\d+(\.\d+)?$")
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=255)
    category: str
    purpose: list[str] = Field(default_factory=lambda: ["general"])
    page: TemplatePageSchema = Field(default_factory=TemplatePageSchema)
    layout: TemplateLayoutSchema = Field(default_factory=TemplateLayoutSchema)
    tokens: TemplateTokensSchema = Field(default_factory=TemplateTokensSchema)
    styles: TemplateStylesSchema = Field(default_factory=TemplateStylesSchema)
    header: TemplateHeaderSchema = Field(default_factory=TemplateHeaderSchema)
    footer: TemplateFooterSchema = Field(default_factory=TemplateFooterSchema)
    blocks: list[str] = Field(default_factory=list)
    fields: list[TemplateFieldSchema] = Field(default_factory=list)
    exportFallbacks: list[ExportFallbackSchema] = Field(default_factory=list)

    # Catalog & gallery metadata + runtime compatibility layer
    documentType: str = "general"
    audienceType: str = "professional"
    recommendedAudienceLabel: str = "General & Professional"
    visualDensity: Literal["light", "balanced", "rich"] = "balanced"
    atsFriendly: bool = False
    disclaimerKind: Literal[
        "none", "finance_non_statutory", "legal_draft", "government_draft", "certificate_original"
    ] = "none"
    supportsDevanagari: bool = True
    sampleBlocks: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("category")
    @classmethod
    def check_category(cls, v: str) -> str:
        if v not in VALID_CATEGORY_KEYS:
            raise ValueError(f"Unsupported template category '{v}'. Must be one of {sorted(VALID_CATEGORY_KEYS)}.")
        return v

    @field_validator("name", "description", "documentType", "audienceType", "recommendedAudienceLabel")
    @classmethod
    def check_safe_meta(cls, v: str, info: Any) -> str:
        return _assert_safe_text(v, info.field_name)

    @field_validator("purpose", "blocks")
    @classmethod
    def check_safe_lists(cls, vals: list[str], info: Any) -> list[str]:
        return [_assert_safe_text(x, info.field_name)[:48] for x in vals[:16] if str(x).strip()]


def build_legacy_compat_fields(cfg: TemplateConfigSchema) -> dict[str, Any]:
    """Derive backwards-compatible formatting keys from canonical v1 TemplateConfigSchema."""
    margins_mm = cfg.page.marginsMm
    top_m, right_m, bot_m, left_m = margins_mm
    preset = "normal"
    if top_m <= 14 and left_m <= 14:
        preset = "narrow"
    elif abs(top_m - 25) <= 1 and abs(left_m - 32) <= 2:
        preset = "wide"
    elif abs(top_m - 25) <= 1 and abs(left_m - 19) <= 2:
        preset = "moderate"

    style_map = {
        "modern": "professional",
        "design": "creative",
        "minimal": "minimal",
        "professional": "professional",
        "academic": "academic",
        "resume_cv": "minimal",
        "letters_correspondence": "professional",
        "finance_billing": "professional",
        "legal_agreements": "academic",
        "marketing_sales": "creative",
        "technical_developer": "academic",
        "education_teaching": "academic",
        "certificates_events": "creative",
        "government_applications": "minimal",
    }
    doc_style = style_map.get(cfg.category, "professional")

    table_border = "horizontal"
    if cfg.styles.table in ("grid", "ledger-double"):
        table_border = "grid"
    elif cfg.styles.table == "minimal":
        table_border = "minimal"

    chart_theme = cfg.styles.chart if cfg.styles.chart in ("indigo", "slate", "forest", "terracotta") else "indigo"

    return {
        "slug": cfg.id,
        "document_style": doc_style,
        "page_size": "A4",
        "orientation": cfg.page.orientation,
        "margins": {
            "preset": preset,
            "top_mm": int(round(top_m)),
            "right_mm": int(round(right_m)),
            "bottom_mm": int(round(bot_m)),
            "left_mm": int(round(left_m)),
        },
        "typography": {
            "default_font": cfg.tokens.fonts.body,
            "heading_font": cfg.tokens.fonts.heading,
            "mono_font": cfg.tokens.fonts.mono,
            "body_font_pt": cfg.tokens.typeScalePt.body,
            "line_spacing": cfg.tokens.lineHeight,
        },
        "heading_styles": {
            "title_pt": round(max(26.0, cfg.tokens.typeScalePt.h1 + 4.0), 1),
            "h1_pt": cfg.tokens.typeScalePt.h1,
            "h2_pt": cfg.tokens.typeScalePt.h2,
            "h3_pt": cfg.tokens.typeScalePt.h3,
            "h4_pt": cfg.tokens.typeScalePt.h4,
            "heading_color": cfg.tokens.colors.heading,
        },
        "paragraph_styles": {
            "text_color": cfg.tokens.colors.text,
            "first_line_indent_pt": 14.0 if cfg.category in ("academic", "legal_agreements") else 0.0,
            "align": "justify" if cfg.category in ("academic", "legal_agreements") else "left",
        },
        "spacing": {
            "paragraph_after_pt": cfg.tokens.paragraphSpacingPt,
            "section_rhythm": "relaxed"
            if cfg.tokens.lineHeight >= 1.55
            else "tight"
            if cfg.tokens.paragraphSpacingPt <= 4
            else "balanced",
            "image_gap_pt": 14 if cfg.visualDensity == "rich" else 10,
            "table_gap_pt": 12,
        },
        "image_styles": {
            "layout": cfg.styles.image,
            "width_pct": 100 if cfg.styles.image == "full-width" else 85,
            "rounded": cfg.category in ("modern", "design", "marketing_sales"),
        },
        "table_styles": {
            "header_bg": cfg.tokens.colors.tableHeader,
            "border_style": table_border,
            "variant": cfg.styles.table,
            "cell_align": "left",
        },
        "chart_styles": {
            "theme": chart_theme,
            "accent_color": cfg.tokens.colors.accent,
        },
        "caption_styles": {
            "align": "center",
            "italic": cfg.styles.caption != "above",
            "size_pt": 9.5,
        },
        "header_footer_settings": {
            "show_header": cfg.header.enabled,
            "header_text": cfg.header.content,
            "show_footer": cfg.footer.enabled,
            "footer_text": cfg.footer.content,
            "page_number_placement": cfg.footer.placement,
            "different_first_page": cfg.footer.differentFirstPage,
            "include_cover_page": "cover" in cfg.blocks,
        },
        "visual_density": cfg.visualDensity,
        "colors": {
            "primary": cfg.tokens.colors.accent,
            "accent": cfg.tokens.colors.accent,
            "heading": cfg.tokens.colors.heading,
            "muted": cfg.tokens.colors.muted,
            "table_header": cfg.tokens.colors.tableHeader,
            "callout_bg": cfg.tokens.colors.calloutBg,
            "paper_bg": cfg.tokens.colors.paperBg,
        },
    }


def serialize_full_template_config(cfg: TemplateConfigSchema) -> dict[str, Any]:
    """Produce canonical config_json combining v1 schema fields and derived runtime compatibility keys."""
    base = cfg.model_dump()
    compat = build_legacy_compat_fields(cfg)
    return {**base, **compat}
