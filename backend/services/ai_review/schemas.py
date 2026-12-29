"""Pydantic schemas for AI content review candidates, pass outputs, and validation."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

IssueTypeLiteral = Literal[
    "grammar",
    "clarity",
    "content",
    "structure",
    "consistency",
    "missing_content",
]
PriorityLiteral = Literal["high", "medium", "low"]
ChangeTypeLiteral = Literal["replace", "delete", "insert", "restructure", "add_section", "flag_only"]
ConfidenceLiteral = Literal["low", "medium", "high"]


class AISuggestionCandidateSchema(BaseModel):
    """Single candidate returned by Pass 1, Pass 2, or Basic checks (no AI)."""

    block_id: str
    section_title: str = ""
    page_number: int | None = None
    issue_type: IssueTypeLiteral
    priority: PriorityLiteral = "medium"
    change_type: ChangeTypeLiteral = "replace"
    original_text: str = ""
    suggested_text: str = ""
    explanation: str = ""
    why_better: str = ""
    confidence: ConfidenceLiteral = "medium"
    requires_user_information: bool = False
    evidence_checked: str = ""
    suggested_outline: list[str] = Field(default_factory=list)


class ChunkReviewResponseSchema(BaseModel):
    """Structured JSON returned by Pass 1 (chunk review) or single-suggestion regenerate."""

    suggestions: list[AISuggestionCandidateSchema] = Field(default_factory=list)


class WholeDocReviewResponseSchema(BaseModel):
    """Structured JSON returned by Pass 2 (cross-section consistency & missing content)."""

    overall_assessment: str = ""
    good_points: list[str] = Field(default_factory=list)
    main_problems: list[str] = Field(default_factory=list)
    top_recommendations: list[str] = Field(default_factory=list)
    needs_more_info: list[str] = Field(default_factory=list)
    suggestions: list[AISuggestionCandidateSchema] = Field(default_factory=list)
