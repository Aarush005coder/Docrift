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
    meta: dict[str, Any] = Field(default_factory=dict)


class DocumentContentSchema(BaseModel):
    """Top-level canonical document JSON payload."""

    schema_version: str = "1.0"
    title: str = "Untitled Document"
    blocks: list[DocumentBlockSchema] = Field(default_factory=list)


class ImportWarningSchema(BaseModel):
    """Transparent entry in ImportReport for unsupported or adjusted elements."""

    element_type: str
    location: str
    reason: str
    count: int = 1


class ImportReportSchema(BaseModel):
    """Structured import report returned on extraction so nothing is dropped silently."""

    source_type: str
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
    warnings: list[ImportWarningSchema] = Field(default_factory=list)
