"""Tests for deterministic grounding verification, Matplotlib charts, and Mermaid safety."""

from __future__ import annotations

import pytest

from config.exceptions import DocuPolishError
from schemas.document import DocumentBlockSchema
from schemas.suggestions import SuggestionCandidateSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.storage import get_storage_path
from services.validation.grounding import verify_suggestion_grounding


def test_grounding_rejects_fabricated_numbers_dates_and_missing_blocks() -> None:
    b1 = DocumentBlockSchema(
        id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        type="paragraph",
        text="Q1 solar was 140 MWh and Q2 solar was 210 MWh in 2026.",
    )
    blocks = {b1.id: b1}

    valid = SuggestionCandidateSchema(
        visual_type="chart",
        title="Solar Chart",
        source_block_ids=[b1.id],
        recommendation_reason="Shows Q1 and Q2 figures.",
        confidence_score=0.9,
        visual_content={
            "chart_type": "bar",
            "title": "Solar Output",
            "labels": ["Q1", "Q2"],
            "series": [{"name": "MWh", "values": [140, 210]}],
        },
    )
    assert verify_suggestion_grounding(valid, blocks).passed is True

    fabricated = SuggestionCandidateSchema(
        visual_type="chart",
        title="Solar Chart",
        source_block_ids=[b1.id],
        recommendation_reason="Shows Q1, Q2, and invented Q3.",
        confidence_score=0.9,
        visual_content={
            "chart_type": "bar",
            "title": "Solar Output",
            "labels": ["Q1", "Q2", "Q3"],
            "series": [{"name": "MWh", "values": [140, 210, 999]}],
        },
    )
    res_bad = verify_suggestion_grounding(fabricated, blocks)
    assert res_bad.passed is False
    assert any("999" in issue for issue in res_bad.issues)

    missing_blk = SuggestionCandidateSchema(
        visual_type="callout",
        title="Missing",
        source_block_ids=["99999999-9999-9999-9999-999999999999"],
        recommendation_reason="Cites missing block.",
        confidence_score=0.5,
        visual_content={"text": "140"},
    )
    assert verify_suggestion_grounding(missing_blk, blocks).passed is False


def test_chart_renderer_produces_matching_svg_and_png(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    rendered = render_chart_assets(
        {
            "chart_type": "bar",
            "title": "Hub Solar Output",
            "labels": ["Q1", "Q2", "Q3"],
            "series": [{"name": "MWh", "values": [140, 210, 280]}],
            "unit": "MWh",
        }
    )
    assert rendered.svg_bytes.lstrip().startswith(b"<?xml") or b"<svg" in rendered.svg_bytes
    assert rendered.png_bytes.startswith(b"\x89PNG")
    assert get_storage_path(rendered.svg_storage_key).exists()
    assert get_storage_path(rendered.png_storage_key).exists()


def test_diagram_renderer_rejects_unsafe_mermaid_directives(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    with pytest.raises(DocuPolishError) as exc:
        render_diagram_assets(
            {
                "diagram_kind": "flowchart",
                "title": "Unsafe",
                "mermaid_code": 'flowchart LR\nA["Start"]\nclick A "javascript:alert(1)"',
            }
        )
    assert exc.value.error_code == "unsafe_diagram_syntax"


def test_no_ai_chart_extractor_ignores_pdf_cid_glyph_artifacts() -> None:
    from providers.no_ai import _extract_chart_candidates
    from schemas.document import DocumentBlockSchema

    blk = DocumentBlockSchema(
        id="b-cid",
        type="paragraph",
        text="यह परी(cid:5)क्षण दस्ता(cid:10)वेज़ है। Capital cost: 42000 USD; Annual savings: 14500 USD.",
    )
    cand = _extract_chart_candidates(blk, "Financial Summary")
    assert cand is not None
    labels = cand.visual_content["labels"]
    assert all("cid" not in lbl.lower() for lbl in labels)
    assert labels == ["Capital cost", "Annual savings"]
