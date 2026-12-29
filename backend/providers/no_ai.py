"""Always-available deterministic rule-based provider (zero AI required)."""

from __future__ import annotations

import re
import uuid
from typing import Any

from providers.base import AIProvider, ProviderAnalysisResult
from schemas.document import DocumentBlockSchema
from schemas.suggestions import SuggestionCandidateSchema
from services.recommendations.diversity_manager import diversify_suggestions

_METRIC_PAIR_RE = re.compile(
    r"(?:(?:in|for|at|during|from)\s+)?([A-Z0-9][A-Za-z0-9\s\-/]{1,28}?)\s*"
    r"(?:reached|grew\s+to|was|were|rose\s+to|dropped\s+to|averaged|:|\()\s*"
    r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|MWh|kWh|miles|mi|USD|\$|units|tons)?",
    re.IGNORECASE,
)
_Q_METRIC_RE = re.compile(
    r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|MWh|kWh|miles|mi|USD|units)?\s+in\s+(Q[1-4](?:\s+\d{4})?|[A-Z][a-z]+\s+\d{4})",
    re.IGNORECASE,
)
_MONTH_EVENT_RE = re.compile(
    r"\b(January|February|March|April|May|June|July|August|September|October|November|December)\b"
    r"(?:\s+\d{4})?[,:\s]+([^.;\n]{8,90})",
    re.IGNORECASE,
)
_STEP_RE = re.compile(r"(?:Step\s*\d+[:.\-]\s*|^\d+[.)]\s+)(.+)", re.IGNORECASE)
_CID_ARTIFACT_RE = re.compile(r"\(cid:\d+\)", re.IGNORECASE)


def _to_float(raw: str) -> float:
    return float(raw.replace(",", ""))


def _extract_chart_candidates(block: DocumentBlockSchema, heading_title: str) -> SuggestionCandidateSchema | None:
    text = _CID_ARTIFACT_RE.sub("", block.text or "").strip()
    if not text:
        return None

    # Pattern 1: "140 MWh in Q1 2026 ... 210 MWh in Q2 2026"
    q_matches = _Q_METRIC_RE.findall(text)
    if len(q_matches) >= 2:
        labels = [m[2].strip() for m in q_matches[:6]]
        values = [_to_float(m[0]) for m in q_matches[:6]]
        unit = next((m[1] for m in q_matches if m[1]), "")
        chart_kind = "line" if len(values) >= 3 else "bar"
        title = f"{heading_title} Trend" if heading_title else "Document Metrics Trend"
        return SuggestionCandidateSchema(
            suggestion_id=str(uuid.uuid4()),
            visual_type="chart",
            title=title[:180],
            source_block_ids=[block.id],
            insertion_position={"anchor_block_id": block.id, "placement": "after"},
            recommendation_reason=(
                f"Converts {len(values)} chronological figures ({', '.join(labels)}) into a clear {chart_kind} chart."
            ),
            confidence_score=0.88,
            visual_content={
                "chart_type": chart_kind,
                "title": title[:180],
                "labels": labels,
                "series": [{"name": unit or "Value", "values": values}],
                "unit": unit,
                "palette_id": "okabe_ito",
            },
        )

    # Pattern 2: "Portland Hub reached 62% ... Denver Hub reached 54%"
    pairs = _METRIC_PAIR_RE.findall(text)
    cleaned: list[tuple[str, float, str]] = []
    seen_labels: set[str] = set()
    for raw_label, raw_val, unit in pairs:
        lbl = " ".join(raw_label.strip().split()[-3:])
        if len(lbl) < 2 or lbl.lower() in seen_labels:
            continue
        seen_labels.add(lbl.lower())
        cleaned.append((lbl, _to_float(raw_val), unit or ""))

    if len(cleaned) >= 2:
        labels = [c[0] for c in cleaned[:6]]
        values = [c[1] for c in cleaned[:6]]
        unit = next((c[2] for c in cleaned if c[2]), "")
        is_share = unit == "%" and 85.0 <= sum(values) <= 105.0
        chart_kind = "donut" if is_share else "horizontal_bar"
        title = f"{heading_title} Comparison" if heading_title else "Metric Comparison"
        return SuggestionCandidateSchema(
            suggestion_id=str(uuid.uuid4()),
            visual_type="chart",
            title=title[:180],
            source_block_ids=[block.id],
            insertion_position={"anchor_block_id": block.id, "placement": "after"},
            recommendation_reason=(f"Highlights {len(values)} quantitative values from this paragraph visually."),
            confidence_score=0.82,
            visual_content={
                "chart_type": chart_kind,
                "title": title[:180],
                "labels": labels,
                "series": [{"name": unit or "Value", "values": values}],
                "unit": unit,
                "palette_id": "okabe_ito",
            },
        )
    return None


def _extract_comparison_table_candidate(
    block: DocumentBlockSchema,
    heading_title: str,
) -> SuggestionCandidateSchema | None:
    if block.type != "paragraph" or not block.text:
        return None
    lowered = block.text.lower()
    if not any(tok in lowered for tok in ("compared to", "versus", " vs ", " vs.", "compared with")):
        return None
    cmp_re = re.compile(
        r"([A-Za-z][A-Za-z0-9\s\-]{2,32}?)\s+(?:averaged|was|were|reached|recorded|scored|at)\s+"
        r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|MWh|kWh|miles|mi|USD|ms|s|units|tons)?"
        r".*?(?:compared\s+(?:to|with)|versus|vs\.?)\s+"
        r"(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|MWh|kWh|miles|mi|USD|ms|s|units|tons)?\s+"
        r"(?:for|in|of)\s+([A-Za-z][A-Za-z0-9\s\-]{2,32})",
        re.IGNORECASE,
    )
    m = cmp_re.search(block.text)
    if not m:
        return None
    item_a = " ".join(m.group(1).strip().split()[-4:])
    val_a = f"{m.group(2)} {m.group(3) or ''}".strip()
    val_b = f"{m.group(4)} {m.group(5) or m.group(3) or ''}".strip()
    item_b = " ".join(m.group(6).strip().split()[:4]).rstrip(".,;")
    title = f"{heading_title or 'Metrics'} Comparison Table"
    return SuggestionCandidateSchema(
        suggestion_id=str(uuid.uuid4()),
        visual_type="table",
        title=title[:180],
        source_block_ids=[block.id],
        insertion_position={"anchor_block_id": block.id, "placement": "after"},
        recommendation_reason="Structures the text comparison into a clear, natively editable table.",
        confidence_score=0.80,
        visual_content={
            "title": title[:180],
            "rows": [
                ["Subject", "Observed Value"],
                [item_a, val_a],
                [item_b, val_b],
            ],
        },
    )


def _extract_table_chart_candidate(block: DocumentBlockSchema, heading_title: str) -> SuggestionCandidateSchema | None:
    if block.type != "table" or len(block.rows) < 3 or len(block.rows[0]) < 2:
        return None
    headers = block.rows[0]
    labels: list[str] = []
    values: list[float] = []
    x_vals: list[float] = []
    for row in block.rows[1:]:
        if len(row) < 2:
            continue
        num_match = re.search(r"(\d+(?:,\d{3})*(?:\.\d+)?)", row[1])
        if num_match:
            labels.append(row[0][:30])
            values.append(_to_float(num_match.group(1)))
            if len(row) >= 3:
                x_match = re.search(r"(\d+(?:,\d{3})*(?:\.\d+)?)", row[2])
                if x_match:
                    x_vals.append(_to_float(x_match.group(1)))
    if len(values) < 2:
        return None
    use_scatter = len(x_vals) == len(values) and len(values) >= 3
    unit = "%" if any("%" in r[1] for r in block.rows[1:]) else ""
    chart_type = "scatter" if use_scatter else ("donut" if unit == "%" and 85.0 <= sum(values) <= 105.0 else "bar")
    title = f"{heading_title or headers[1]} Chart"
    spec: dict[str, Any] = {
        "chart_type": chart_type,
        "title": title[:180],
        "labels": labels,
        "series": [{"name": headers[1][:40], "values": values}],
        "unit": unit,
        "palette_id": "okabe_ito",
    }
    if use_scatter and len(headers) >= 3:
        spec["x_values"] = x_vals
        spec["x_label"] = headers[2][:40]
        spec["y_label"] = headers[1][:40]
    return SuggestionCandidateSchema(
        suggestion_id=str(uuid.uuid4()),
        visual_type="chart",
        title=title[:180],
        source_block_ids=[block.id],
        insertion_position={"anchor_block_id": block.id, "placement": "after"},
        recommendation_reason=(f"Visualizes the {len(values)} rows in the source table for faster comparison."),
        confidence_score=0.84,
        visual_content=spec,
    )


def _extract_flowchart_candidate(block: DocumentBlockSchema, heading_title: str) -> SuggestionCandidateSchema | None:
    steps: list[str] = []
    if block.type in ("bullet_list", "numbered_list") and 2 <= len(block.items) <= 7:
        steps = [item.strip()[:70] for item in block.items if item.strip()]
    elif block.type == "paragraph" and block.text:
        for line in re.split(r"(?:\n|(?<=Step\s\d)|(?<=;))", block.text):
            m = _STEP_RE.search(line.strip())
            if m:
                steps.append(m.group(1).strip().rstrip(".")[:70])
        if len(steps) < 2:
            # Check explicit "Step 1: ... Step 2: ..." inline
            inline = re.findall(r"Step\s*\d+\s*:\s*([^.;\n]+)", block.text, re.IGNORECASE)
            if len(inline) >= 2:
                steps = [s.strip()[:70] for s in inline[:6]]

    if len(steps) < 2:
        return None

    nodes = [
        {"id": f"N{i + 1}", "label": step, "shape": "terminator" if i in (0, len(steps[:6]) - 1) else "rounded"}
        for i, step in enumerate(steps[:6])
    ]
    edges = [
        {"id": f"E{i + 1}", "source": f"N{i + 1}", "target": f"N{i + 2}", "label": ""}
        for i in range(len(nodes) - 1)
    ]
    title = heading_title or "Process Workflow"
    return SuggestionCandidateSchema(
        suggestion_id=str(uuid.uuid4()),
        visual_type="flowchart",
        title=f"{title} Flowchart"[:180],
        source_block_ids=[block.id],
        insertion_position={"anchor_block_id": block.id, "placement": "after"},
        recommendation_reason=f"Turns the {len(nodes)}-step sequence into a clear process flowchart.",
        confidence_score=0.86,
        visual_content={
            "id": str(uuid.uuid4()),
            "diagram_kind": "flowchart",
            "title": f"{title} Flowchart"[:180],
            "direction": "LR",
            "orientation": "horizontal",
            "layout": "linear",
            "nodes": nodes,
            "edges": edges,
        },
    )


def _extract_timeline_candidate(block: DocumentBlockSchema, heading_title: str) -> SuggestionCandidateSchema | None:
    if block.type != "paragraph" or not block.text:
        return None
    matches = _MONTH_EVENT_RE.findall(block.text)
    if len(matches) < 2:
        return None
    events = [
        {
            "id": f"ev-{i + 1}",
            "period": m[0].strip(),
            "title": m[1].strip()[:75],
            "description": "",
            "date": m[0].strip(),
            "label": m[1].strip()[:75],
        }
        for i, m in enumerate(matches[:6])
    ]
    nodes = [{"id": f"T{i + 1}", "label": f"{e['period']}: {e['title']}"} for i, e in enumerate(events)]
    edges = [
        {"id": f"E{i + 1}", "source": f"T{i + 1}", "target": f"T{i + 2}", "label": ""}
        for i in range(len(nodes) - 1)
    ]
    title = heading_title or "Timeline"
    return SuggestionCandidateSchema(
        suggestion_id=str(uuid.uuid4()),
        visual_type="timeline",
        title=f"{title} Timeline"[:180],
        source_block_ids=[block.id],
        insertion_position={"anchor_block_id": block.id, "placement": "after"},
        recommendation_reason=f"Visualizes {len(events)} chronological milestones from this section.",
        confidence_score=0.83,
        visual_content={
            "id": str(uuid.uuid4()),
            "diagram_kind": "timeline",
            "title": f"{title} Timeline"[:180],
            "direction": "LR",
            "orientation": "horizontal",
            "layout": "linear",
            "nodes": nodes,
            "edges": edges,
            "events": events,
        },
    )


def _extract_callout_candidate(block: DocumentBlockSchema, heading_title: str) -> SuggestionCandidateSchema | None:
    if block.type != "paragraph" or len(block.text.split()) < 16:
        return None
    if not any(
        kw in (heading_title + " " + block.text).lower()
        for kw in ("summary", "executive", "key", "note", "conclusion", "important")
    ):
        return None
    first_sentence = re.split(r"(?<=[.!?])\s+", block.text.strip())[0]
    return SuggestionCandidateSchema(
        suggestion_id=str(uuid.uuid4()),
        visual_type="callout",
        title=f"Key Takeaway: {heading_title or 'Summary'}"[:180],
        source_block_ids=[block.id],
        insertion_position={"anchor_block_id": block.id, "placement": "after"},
        recommendation_reason="Highlights the key takeaway from this summary paragraph.",
        confidence_score=0.76,
        visual_content={
            "callout_kind": "summary",
            "title": heading_title or "Executive Highlight",
            "text": first_sentence[:400],
        },
    )


class NoAIProvider(AIProvider):
    """Rule-based visual analysis provider; works 100% offline with zero keys."""

    provider_name = "no_ai"

    def analyze(
        self,
        blocks: list[DocumentBlockSchema],
        *,
        allowed_visual_types: list[str],
        audience: str = "General readers",
        density: str = "balanced",
        extra: dict[str, Any] | None = None,
    ) -> ProviderAnalysisResult:
        suggestions: list[SuggestionCandidateSchema] = []
        current_heading = ""
        current_heading_id: str | None = None
        allowed = set(allowed_visual_types)

        def _attach_heading(cand: SuggestionCandidateSchema) -> SuggestionCandidateSchema:
            if current_heading_id and current_heading_id not in cand.source_block_ids:
                cand.source_block_ids = [current_heading_id, *cand.source_block_ids]
            return cand

        for block in blocks:
            if block.type == "heading" and block.text:
                current_heading = re.sub(r"^\d+(?:\.\d+)*\.?\s*", "", block.text.strip())
                current_heading_id = block.id
                continue

            if "chart" in allowed:
                cand = (
                    _extract_table_chart_candidate(block, current_heading)
                    if block.type == "table"
                    else _extract_chart_candidates(block, current_heading)
                )
                if cand:
                    suggestions.append(_attach_heading(cand))

            if "timeline" in allowed:
                t_cand = _extract_timeline_candidate(block, current_heading)
                if t_cand:
                    suggestions.append(_attach_heading(t_cand))

            if "table" in allowed:
                tbl_cand = _extract_comparison_table_candidate(block, current_heading)
                if tbl_cand:
                    suggestions.append(_attach_heading(tbl_cand))

            if "flowchart" in allowed or "diagram" in allowed:
                f_cand = _extract_flowchart_candidate(block, current_heading)
                if f_cand:
                    suggestions.append(_attach_heading(f_cand))

            if ("callout" in allowed or "visual_summary" in allowed) and not any(
                s.visual_type == "callout" for s in suggestions
            ):
                c_cand = _extract_callout_candidate(block, current_heading)
                if c_cand:
                    suggestions.append(_attach_heading(c_cand))

        # Fallback: if document has paragraphs but no structured suggestion yet,
        # produce a factual summary callout from the opening paragraph so real uploads always yield >= 1 suggestion.
        if not suggestions and blocks:
            first_para = next((b for b in blocks if b.type == "paragraph" and b.text.strip()), None)
            if first_para and ("callout" in allowed or "visual_summary" in allowed):
                snippet = re.split(r"(?<=[.!?])\s+", first_para.text.strip())[0][:320]
                suggestions.append(
                    SuggestionCandidateSchema(
                        suggestion_id=str(uuid.uuid4()),
                        visual_type="callout",
                        title="Key Document Summary",
                        source_block_ids=[first_para.id],
                        insertion_position={"anchor_block_id": first_para.id, "placement": "after"},
                        recommendation_reason="Provides a visual highlight box for the opening section.",
                        confidence_score=0.72,
                        visual_content={
                            "callout_kind": "summary",
                            "title": "Document Summary",
                            "text": snippet,
                        },
                    )
                )

        diversified = diversify_suggestions(
            suggestions,
            allowed_visual_types=allowed_visual_types,
            density=density,
            audience_profile=(extra or {}).get("audience_profile"),
        )
        return ProviderAnalysisResult(
            provider_used="no_ai",
            model_id="rule_engine_v1",
            suggestions=diversified,
        )
