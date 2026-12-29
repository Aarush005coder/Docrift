"""Tests for branching flowcharts, timelines, validation, audience formatting, and real DOCX+PDF exports."""

from __future__ import annotations

import io
import uuid

import pytest
from docx import Document as DocxDocument
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.processing.models import ProcessingJob
from apps.processing.tasks import execute_processing_job
from config.exceptions import DocuPolishError
from schemas.suggestions import DiagramSpecSchema
from services.diagram_generation.renderer import (
    compile_safe_mermaid,
    render_diagram_assets,
    validate_flowchart_spec,
)
from services.pdf_conversion.libreoffice import resolve_libreoffice_binary


def _branching_flowchart_spec(orientation: str = "horizontal") -> dict[str, object]:
    return {
        "id": str(uuid.uuid4()),
        "diagram_kind": "flowchart",
        "title": "Deployment Approval Flow",
        "orientation": orientation,
        "direction": "TD" if orientation == "vertical" else "LR",
        "layout": "branching",
        "nodes": [
            {"id": "N1", "label": "Start Build", "shape": "terminator", "color": "#F5F2FF", "text_align": "center"},
            {"id": "N2", "label": "Tests Pass?", "shape": "diamond", "color": "#FEF3C7", "text_align": "center"},
            {"id": "N3A", "label": "Stage Deploy", "shape": "rounded", "color": "#DCFCE7", "text_align": "left"},
            {"id": "N3B", "label": "Fix Bugs", "shape": "rectangle", "color": "#FEE2E2", "text_align": "center"},
            {"id": "N3C", "label": "Notify QA", "shape": "circle", "color": "#E0F2FE", "text_align": "center"},
        ],
        "edges": [
            {"id": "E1", "source": "N1", "target": "N2", "label": ""},
            {"id": "E2", "source": "N2", "target": "N3A", "label": "Yes"},
            {"id": "E3", "source": "N2", "target": "N3B", "label": "No"},
            {"id": "E4", "source": "N2", "target": "N3C", "label": "Audit"},
        ],
    }


def test_flowchart_graph_validation_and_shapes() -> None:
    spec = DiagramSpecSchema.model_validate(_branching_flowchart_spec("vertical"))
    warnings = validate_flowchart_spec(spec)
    assert warnings == []
    dsl = compile_safe_mermaid(spec)
    assert dsl.startswith("flowchart TD")
    assert '(["Start Build"])' in dsl
    assert '{"Tests Pass?"}' in dsl
    assert '-->|Yes|' in dsl

    bad_edge = DiagramSpecSchema.model_validate(
        {
            "title": "Broken",
            "nodes": [{"id": "N1", "label": "Only One"}],
            "edges": [{"source": "N1", "target": "MISSING"}],
        }
    )
    with pytest.raises(DocuPolishError):
        validate_flowchart_spec(bad_edge)

    dup_edge = DiagramSpecSchema.model_validate(
        {
            "title": "Dup Edge",
            "nodes": [{"id": "N1", "label": "A"}, {"id": "N2", "label": "B"}],
            "edges": [{"source": "N1", "target": "N2"}, {"source": "N1", "target": "N2"}],
        }
    )
    with pytest.raises(DocuPolishError):
        validate_flowchart_spec(dup_edge)


@pytest.mark.django_db
def test_render_branching_flowcharts_and_timelines(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    horiz = render_diagram_assets(_branching_flowchart_spec("horizontal"))
    vert = render_diagram_assets(_branching_flowchart_spec("vertical"))
    assert horiz.spec_hash != vert.spec_hash
    assert "flowchart LR" in horiz.mermaid_code
    assert "flowchart TD" in vert.mermaid_code

    timeline = render_diagram_assets(
        {
            "diagram_kind": "timeline",
            "title": "Product Milestones",
            "events": [
                {"id": "ev-1", "period": "Q1 2026", "title": "Prototype", "description": "Initial release"},
                {"id": "ev-2", "period": "Q2 2026", "title": "Beta", "description": "User testing"},
                {"id": "ev-3", "period": "Q3 2026", "title": "GA", "description": "General launch"},
            ],
        }
    )
    assert timeline.png_storage_key


@pytest.mark.django_db
def test_audience_processing_preserves_text_and_exports_branching_docx_and_pdf(
    settings: object,
    tmp_path: object,
) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="flowexp@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    res = client.post(
        "/api/documents/",
        {
            "title": "Photosynthesis & Deployment Flow",
            "text_content": (
                "1. Introduction\n"
                "Step 1: Sunlight enters leaf cells.\n"
                "Step 2: Chlorophyll captures energy to make glucose.\n"
                "January 2025: Experiment begun in lab. March 2025: Published observations."
            ),
            "preferences": {
                "style": "academic",
                "audience_profile": {"audience_type": "school", "class_level": 5},
            },
        },
        format="json",
    )
    assert res.status_code == 201
    doc_id = res.json()["document"]["id"]
    assert res.json()["document"]["preferences_json"]["audience"] == "School · Class 5"

    job = ProcessingJob.objects.create(document_id=doc_id, owner=user)
    execute_processing_job(str(job.id))
    job.refresh_from_db()
    assert job.status == ProcessingJob.Status.COMPLETED

    content_res = client.get(f"/api/documents/{doc_id}/content/")
    assert content_res.status_code == 200
    payload = content_res.json()
    blocks = payload["content_json"]["blocks"]
    ver = payload["version_number"]

    # Append a branching 1->3 flowchart AND a chronological timeline cleanly via editor API
    flow_blk = {
        "id": str(uuid.uuid4()),
        "type": "flowchart",
        "text": "Deployment Approval Flow",
        "caption": "Diagram — Branching Approval Flow",
        "alt_text": "Branching approval flowchart",
        "visual_spec": _branching_flowchart_spec("vertical"),
    }
    time_blk = {
        "id": str(uuid.uuid4()),
        "type": "timeline",
        "text": "Research Timeline",
        "caption": "Timeline — Research Milestones",
        "alt_text": "Research milestones timeline",
        "visual_spec": {
            "diagram_kind": "timeline",
            "title": "Research Timeline",
            "events": [
                {"id": "ev-1", "period": "Jan 2025", "title": "Lab Setup", "description": ""},
                {"id": "ev-2", "period": "Mar 2025", "title": "Results Published", "description": ""},
            ],
        },
    }
    put_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {
            "version_number": ver,
            "content_json": {**payload["content_json"], "blocks": [*blocks, flow_blk, time_blk]},
            "summary": "Added branching flowchart and timeline",
        },
        format="json",
    )
    assert put_res.status_code == 200

    # Reload and verify persistence
    reloaded = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]["blocks"]
    assert len([b for b in reloaded if b["type"] == "flowchart"]) >= 1
    assert len([b for b in reloaded if b["type"] == "timeline"]) >= 1

    # Export DOCX and confirm both text and rendered visuals are embedded
    docx_exp = client.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, format="json")
    assert docx_exp.status_code == 202
    dl_docx = client.get(docx_exp.json()["download_url"])
    assert dl_docx.status_code == 200
    docx_bytes = b"".join(dl_docx.streaming_content)  # type: ignore[attr-defined]
    opened = DocxDocument(io.BytesIO(docx_bytes))
    assert "Chlorophyll captures energy" in "\n".join(p.text for p in opened.paragraphs)
    assert len(opened.inline_shapes) >= 2

    # Export PDF using configured LibreOffice when installed
    if resolve_libreoffice_binary():
        pdf_exp = client.post(f"/api/documents/{doc_id}/export/", {"format": "pdf"}, format="json")
        assert pdf_exp.status_code == 202
        assert pdf_exp.json()["status"] == "completed"
        dl_pdf = client.get(pdf_exp.json()["download_url"])
        assert dl_pdf.status_code == 200
        pdf_bytes = b"".join(dl_pdf.streaming_content)  # type: ignore[attr-defined]
        assert pdf_bytes.startswith(b"%PDF-")
