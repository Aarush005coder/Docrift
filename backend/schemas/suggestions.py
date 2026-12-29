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


ChartTypeLiteral = Literal[
    "bar",
    "horizontal_bar",
    "grouped_bar",
    "stacked_bar",
    "line",
    "area",
    "stacked_area",
    "pie",
    "donut",
    "histogram",
    "box_plot",
    "scatter",
    "bubble",
    "heatmap",
    "waterfall",
    "radar",
]


class ChartSpecSchema(BaseModel):
    chart_type: ChartTypeLiteral = "bar"
    title: str = Field(min_length=1, max_length=200)
    subtitle: str = Field(default="", max_length=200)
    labels: list[str] = Field(min_length=1)
    series: list[ChartSeriesSchema] = Field(min_length=1)
    x_values: list[float] = Field(default_factory=list)
    sizes: list[float] = Field(default_factory=list)
    unit: str = ""
    x_label: str = ""
    y_label: str = ""
    palette_id: str = "okabe_ito"
    colors: list[str] = Field(default_factory=list)
    show_legend: bool = True
    show_data_labels: bool = True
    show_grid: bool = True
    width_pct: int = Field(default=100, ge=25, le=100)
    height_px: int = Field(default=280, ge=160, le=640)
    align: Literal["left", "center", "right"] = "center"
    source_info: str = ""


class DiagramNodeSchema(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=240)
    shape: Literal[
        "rectangle",
        "rounded",
        "diamond",
        "circle",
        "terminator",
        "input_output",
        "document",
        "database",
    ] = "rounded"
    node_type: str = Field(default="process", max_length=32)
    color: str = Field(default="", max_length=24)
    border_color: str = Field(default="", max_length=24)
    text_color: str = Field(default="", max_length=24)
    lane: str = Field(default="", max_length=64)
    text_align: Literal["left", "center", "right"] = "center"
    width_px: int = Field(default=164, ge=100, le=280)
    height_px: int = Field(default=64, ge=40, le=160)
    position: dict[str, float] | None = None


class DiagramEdgeSchema(BaseModel):
    id: str = ""
    source: str = Field(min_length=1, max_length=64)
    target: str = Field(min_length=1, max_length=64)
    label: str = ""


class DiagramSpecSchema(BaseModel):
    id: str = ""
    diagram_kind: Literal["flowchart", "hierarchy", "concept_map", "relationship", "timeline"] = "flowchart"
    diagram_pattern: str = Field(default="linear_process", max_length=48)
    title: str = Field(min_length=1, max_length=200)
    direction: Literal["LR", "TD"] = "LR"
    orientation: Literal["horizontal", "vertical", "auto"] | None = None
    layout: Literal["linear", "branching", "multi_level", "custom"] = "linear"
    connector_color: str = Field(default="", max_length=24)
    align: Literal["left", "center", "right"] = "center"
    nodes: list[DiagramNodeSchema] = Field(default_factory=list)
    edges: list[DiagramEdgeSchema] = Field(default_factory=list)
    events: list[dict[str, Any]] = Field(default_factory=list)
    mermaid_code: str = ""


class HeadingClassificationSchema(BaseModel):
    block_id: str = Field(min_length=1, max_length=64)
    suggested_level: int = Field(default=2, ge=1, le=4)
    role: str = Field(default="section_heading", max_length=64)
    reason: str = Field(default="", max_length=300)


class SectionAnalysisSchema(BaseModel):
    block_id: str = Field(min_length=1, max_length=64)
    summary: str = Field(default="", max_length=400)
    recommended_visual_types: list[SuggestionVisualType] = Field(default_factory=list)


class EducationRecommendationSchema(BaseModel):
    detected_level: str = Field(default="general", max_length=80)
    recommended_complexity: Literal["simple", "balanced", "technical"] = "balanced"
    clarity_notes: str = Field(default="", max_length=400)
    preserve_technical_accuracy: bool = True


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
    """Container returned by AI providers after strict JSON parsing and Pydantic validation."""

    topic: str = ""
    summary: str = ""
    recommended_density: Literal["light", "balanced", "rich"] = "balanced"
    heading_classifications: list[HeadingClassificationSchema] = Field(default_factory=list)
    section_analyses: list[SectionAnalysisSchema] = Field(default_factory=list)
    education_recommendation: EducationRecommendationSchema | None = None
    suggestions: list[SuggestionCandidateSchema] = Field(default_factory=list)
