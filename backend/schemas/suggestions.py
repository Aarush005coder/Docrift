"""Pydantic schemas for AI/rule-based suggestions and visual specifications."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

SuggestionVisualType = Literal[
    "chart",
    "flowchart",
    "diagram",
    "timeline",
    "table",
    "callout",
    "image_placement",
    "visual_summary",
]


class ChartSeriesSchema(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    values: list[float] = Field(min_length=1)


class ChartSpecSchema(BaseModel):
    chart_type: Literal["bar", "horizontal_bar", "line", "pie", "donut", "area"] = "bar"
    title: str = Field(min_length=1, max_length=200)
    labels: list[str] = Field(min_length=1)
    series: list[ChartSeriesSchema] = Field(min_length=1)
    unit: str = ""
    x_label: str = ""
    y_label: str = ""
    palette_id: str = "okabe_ito"


class DiagramNodeSchema(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=120)


class DiagramEdgeSchema(BaseModel):
    source: str = Field(min_length=1, max_length=40)
    target: str = Field(min_length=1, max_length=40)
    label: str = ""


class DiagramSpecSchema(BaseModel):
    diagram_kind: Literal["flowchart", "hierarchy", "concept_map", "relationship", "timeline"] = "flowchart"
    title: str = Field(min_length=1, max_length=200)
    direction: Literal["LR", "TD"] = "LR"
    nodes: list[DiagramNodeSchema] = Field(default_factory=list)
    edges: list[DiagramEdgeSchema] = Field(default_factory=list)
    events: list[dict[str, str]] = Field(default_factory=list)
    mermaid_code: str = ""


class SuggestionCandidateSchema(BaseModel):
    """Strict schema validated before grounding verification and persistence."""

    suggestion_id: str | None = None
    visual_type: SuggestionVisualType
    title: str = Field(min_length=1, max_length=200)
    source_block_ids: list[str] = Field(min_length=1)
    insertion_position: dict[str, str] = Field(default_factory=dict)
    recommendation_reason: str = Field(min_length=5, max_length=600)
    visual_content: dict[str, Any]
    confidence_score: float = Field(ge=0.0, le=1.0)
    review_status: Literal["pending", "accepted", "rejected", "edited"] = "pending"


class AIAnalysisOutputSchema(BaseModel):
    """Container returned by AI providers after strict JSON parsing."""

    topic: str = ""
    summary: str = ""
    suggestions: list[SuggestionCandidateSchema] = Field(default_factory=list)
