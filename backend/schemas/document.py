"""Pydantic schemas for DocuPolish canonical DocumentVersion content_json."""

from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field

BlockType = Literal[
    "heading",
    "paragraph",
    "bullet_list",
    "numbered_list",
    "image",
    "table",
    "chart",
    "flowchart",
    "diagram",
    "timeline",
    "callout",
    "page_break",
    # [V1] block types
    "cover_page",
    "table_of_contents",
    "list_of_figures",
    "footnote",
]


class DocumentBlockSchema(BaseModel):
    """Canonical block representation stored inside DocumentVersion.content_json."""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    type: BlockType
    text: str = ""
    level: int | None = Field(default=None, ge=1, le=6)
    items: list[str] = Field(default_factory=list)
    rows: list[list[str]] = Field(default_factory=list)
    has_header: bool = True
    source_block_id: str | None = None
    origin: Literal["original", "ai_suggestion", "user"] = "original"
    caption: str = ""
    alt_text: str = ""
    asset_id: str | None = None
    width_pct: int = Field(default=100, ge=25, le=100)
    visual_id: str | None = None
    visual_spec: dict[str, Any] = Field(default_factory=dict)
    callout_kind: Literal["info", "warning", "summary", "quote"] = "info"
    is_confirmed: bool = False
    confirmed_at: str | None = None
    render_status: Literal["ready", "needs_attention", "failed"] = "ready"
    updated_at: str | None = None
    meta: dict[str, Any] = Field(default_factory=dict)


class DocumentContentSchema(BaseModel):
    """Top-level canonical document JSON payload."""

    schema_version: str = "1.0"
    title: str = "Untitled Document"
    blocks: list[DocumentBlockSchema] = Field(default_factory=list)


class ImportWarningSchema(BaseModel):
    """Legacy entry in ImportReport preserved for backwards compatibility."""

    element_type: str
    location: str
    reason: str
    count: int = 1


class ExtractionNoteSchema(BaseModel):
    """Structured extraction note with code, severity, location, and server-only technical field."""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    code: str
    severity: Literal["info", "warning", "error"] = "warning"
    category: Literal["note", "not_extracted", "needs_review"] = "note"
    block_id: str | None = None
    page_number: int | None = None
    location_label: str | None = None
    message: str
    technical: str = ""
    reviewed: bool = False
    dismissed: bool = False


class ImportReportSchema(BaseModel):
    """Structured import report returned on extraction so nothing is dropped silently."""

    source_type: str
    import_state: Literal["clean", "notes", "partial", "failed"] = "clean"
    paragraph_count: int = 0
    heading_count: int = 0
    list_count: int = 0
    table_count: int = 0
    image_count: int = 0
    hyperlink_count: int = 0
    footnote_count: int = 0
    word_count: int = 0
    has_unicode_non_ascii: bool = False
    has_devanagari: bool = False
    page_count: int = 0
    page_dimensions_mm: list[dict[str, float]] = Field(default_factory=list)
    is_scanned: bool = False
    ocr_used: bool = False
    ocr_available: bool = True
    scanned_page_count: int = 0
    ocr_page_count: int = 0
    ocr_pages: list[int] = Field(default_factory=list)
    ocr_languages_used: list[str] = Field(default_factory=list)
    ocr_available_languages: list[str] = Field(default_factory=list)
    ocr_status: str = "not_needed"
    multi_column_suspected: bool = False
    banner_dismissed: bool = False
    extraction_notes: list[ExtractionNoteSchema] = Field(default_factory=list)
    warnings: list[ImportWarningSchema] = Field(default_factory=list)
