"""Backend verification for all 16 chart types and all 16 flowchart/diagram patterns + DOCX/PDF export."""

from __future__ import annotations

import io
import os
import uuid
from pathlib import Path
from typing import Any

import docx
import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf

ALL_16_CHART_TYPES = [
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

ALL_16_FLOWCHART_PATTERNS = [
    "linear_process",
    "vertical_process",
    "horizontal_process",
    "decision_flowchart",
    "branching_flowchart",
    "multi_level_branching",
    "swimlane_flowchart",
    "cross_functional",
    "workflow_diagram",
    "bpmn_process",
    "data_flow",
    "system_architecture",
    "network_topology",
    "sequence_diagram",
    "hierarchy_tree",
    "state_transition",
]


@pytest.mark.django_db
def test_all_16_chart_types_and_16_diagram_patterns_render_and_export(settings: Any, tmp_path: Path) -> None:
    settings.STORAGE_ROOT = tmp_path
    for ctype in ALL_16_CHART_TYPES:
        raw_spec = {
            "chart_type": ctype,
            "title": f"Test {ctype}",
            "subtitle": "Grounded dataset",
            "labels": ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"],
            "series": [
                {"name": "Actual", "values": [24.0, 38.0, 19.0, 45.0, 31.0, 52.0]},
                {"name": "Target", "values": [20.0, 35.0, 25.0, 40.0, 30.0, 48.0]},
            ],
            "x_values": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            "sizes": [10.0, 18.0, 12.0, 24.0, 15.0, 28.0],
            "show_legend": True,
            "show_data_labels": True,
            "show_grid": True,
            "height_px": 260,
        }
        rendered = render_chart_assets(raw_spec)
        assert rendered.svg_bytes.startswith(b"<?xml") or b"<svg" in rendered.svg_bytes
        assert rendered.png_bytes.startswith(b"\x89PNG")

    for pattern in ALL_16_FLOWCHART_PATTERNS:
        diag_spec = {
            "id": str(uuid.uuid4()),
            "diagram_kind": "hierarchy" if pattern == "hierarchy_tree" else "flowchart",
            "diagram_pattern": pattern,
            "title": f"Pattern {pattern}",
            "orientation": "auto",
            "layout": "multi_level" if pattern == "multi_level_branching" else "branching",
            "connector_color": "#3525CD",
            "nodes": [
                {
                    "id": "N1",
                    "label": "Start",
                    "description": "Entry",
                    "shape": "terminator",
                    "lane": "Requester",
                    "color": "#F5F2FF",
                    "border_color": "#3525CD",
                    "text_color": "#1B1B24",
                },
                {
                    "id": "N2",
                    "label": "Check?",
                    "shape": "diamond",
                    "lane": "Operations",
                    "color": "#FEF3C7",
                },
                {
                    "id": "N3",
                    "label": "DB Store",
                    "shape": "database",
                    "lane": "Engineering",
                    "color": "#DCFCE7",
                },
            ],
            "edges": [
                {"id": "E1", "source": "N1", "target": "N2", "label": "Submit"},
                {"id": "E2", "source": "N2", "target": "N3", "label": "Yes"},
            ],
        }
        rendered_d = render_diagram_assets(diag_spec)
        assert rendered_d.svg_storage_key.endswith(".svg")
        assert rendered_d.png_storage_key.endswith(".png")

    # End-to-end save + DOCX & LibreOffice PDF export check with representative advanced visuals
    user = User.objects.create_user(email="studio16@example.com", password="StrongPassword123!", full_name="Studio")
    UserPreference.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)

    doc_id = client.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]
    content_res = client.get(f"/api/documents/{doc_id}/content/")
    payload = content_res.json()
    content = dict(payload["content_json"])

    content["blocks"] = list(content["blocks"]) + [
        {
            "id": str(uuid.uuid4()),
            "type": "chart",
            "text": "Waterfall Change",
            "caption": "Figure — Waterfall",
            "alt_text": "Waterfall",
            "origin": "user",
            "visual_spec": {
                "chart_type": "waterfall",
                "title": "Waterfall Change",
                "labels": ["Base", "Growth", "Churn", "Net Total"],
                "series": [{"name": "Delta", "values": [100.0, 35.0, -15.0, 120.0]}],
            },
        },
        {
            "id": str(uuid.uuid4()),
            "type": "chart",
            "text": "Radar Dimensions",
            "caption": "Figure — Radar",
            "alt_text": "Radar",
            "origin": "user",
            "visual_spec": {
                "chart_type": "radar",
                "title": "Radar Dimensions",
                "labels": ["Speed", "Quality", "Cost", "Reach"],
                "series": [{"name": "Score", "values": [80.0, 90.0, 70.0, 85.0]}],
            },
        },
        {
            "id": str(uuid.uuid4()),
            "type": "flowchart",
            "text": "Swimlane Flow",
            "caption": "Diagram — Swimlane Flow",
            "alt_text": "Swimlane Flow",
            "origin": "user",
            "visual_spec": {
                "diagram_kind": "flowchart",
                "diagram_pattern": "swimlane_flowchart",
                "title": "Swimlane Flow",
                "orientation": "horizontal",
                "layout": "branching",
                "nodes": [
                    {"id": "N1", "label": "Draft", "shape": "terminator", "lane": "Author"},
                    {"id": "N2", "label": "Approve", "shape": "diamond", "lane": "Lead"},
                ],
                "edges": [{"id": "E1", "source": "N1", "target": "N2", "label": "Submit"}],
            },
        },
        {
            "id": str(uuid.uuid4()),
            "type": "flowchart",
            "text": "Sequence Messages",
            "caption": "Diagram — Sequence Messages",
            "alt_text": "Sequence Messages",
            "origin": "user",
            "visual_spec": {
                "diagram_kind": "relationship",
                "diagram_pattern": "sequence_diagram",
                "title": "Sequence Messages",
                "orientation": "horizontal",
                "layout": "custom",
                "nodes": [
                    {"id": "N1", "label": "Client", "shape": "rectangle"},
                    {"id": "N2", "label": "API", "shape": "rectangle"},
                ],
                "edges": [{"id": "E1", "source": "N1", "target": "N2", "label": "GET /doc"}],
            },
        },
    ]

    save_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": payload["version_number"], "content_json": content, "summary": "Add 16x16 studio blocks"},
        format="json",
    )
    assert save_res.status_code == 200

    doc = Document.objects.get(pk=doc_id)
    latest: Any = doc.versions.order_by("-version_number").first()
    docx_bytes = export_document_to_docx_bytes(doc, latest)
    parsed = docx.Document(io.BytesIO(docx_bytes))
    joined = "\n".join(p.text for p in parsed.paragraphs)
    assert "Figure — Waterfall" in joined
    assert "Figure — Radar" in joined
    assert "Diagram — Swimlane Flow" in joined
    assert "Diagram — Sequence Messages" in joined

    lo_path = os.getenv("LIBREOFFICE_PATH", r"C:\Program Files\LibreOffice\program\soffice.exe")
    if Path(lo_path).exists():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        assert pdf_bytes.startswith(b"%PDF-")
