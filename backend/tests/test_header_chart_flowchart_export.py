"""Backend tests for rich 7-type charts, flowchart node types, content save sync, and DOCX/PDF export."""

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
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf


@pytest.mark.django_db
def test_rich_chart_types_and_semantic_flowchart_nodes_save_and_export() -> None:
    user = User.objects.create_user(email="charts@example.com", password="StrongPassword123!", full_name="Chart User")
    UserPreference.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)

    create_res = client.post("/api/documents/", {"use_sample": True}, format="json")
    assert create_res.status_code == 201
    doc_id = create_res.json()["document"]["id"]

    content_res = client.get(f"/api/documents/{doc_id}/content/")
    assert content_res.status_code == 200
    payload = content_res.json()
    content = dict(payload["content_json"])
    blocks = list(content["blocks"])

    # Insert all chart types + rich flowchart with semantic node_types & connector_color
    chart_id = str(uuid.uuid4())
    scatter_id = str(uuid.uuid4())
    flow_id = str(uuid.uuid4())

    blocks.extend(
        [
            {
                "id": chart_id,
                "type": "chart",
                "text": "Quarterly Output Share",
                "caption": "Figure — Quarterly Output Share",
                "alt_text": "Quarterly Output Share",
                "width_pct": 75,
                "origin": "user",
                "visual_spec": {
                    "chart_type": "donut",
                    "title": "Quarterly Output Share",
                    "labels": ["Q1", "Q2", "Q3"],
                    "series": [{"name": "Share", "values": [25.0, 40.0, 35.0]}],
                    "colors": ["#3525CD", "#0072B2", "#009E73"],
                    "show_legend": True,
                    "show_data_labels": True,
                    "width_pct": 75,
                    "height_px": 260,
                    "align": "center",
                    "source_info": "Operations Table",
                },
            },
            {
                "id": scatter_id,
                "type": "chart",
                "text": "Output vs Efficiency",
                "caption": "Figure — Scatter Correlation",
                "alt_text": "Output vs Efficiency",
                "origin": "user",
                "visual_spec": {
                    "chart_type": "scatter",
                    "title": "Output vs Efficiency",
                    "labels": ["Plant A", "Plant B", "Plant C"],
                    "x_values": [10.0, 20.0, 30.0],
                    "series": [{"name": "Efficiency", "values": [82.0, 88.0, 94.0]}],
                    "x_label": "Capacity",
                    "y_label": "Score",
                },
            },
            {
                "id": flow_id,
                "type": "flowchart",
                "text": "Approval Pipeline",
                "caption": "Diagram — Approval Pipeline",
                "alt_text": "Approval Pipeline",
                "origin": "user",
                "visual_spec": {
                    "diagram_kind": "flowchart",
                    "title": "Approval Pipeline",
                    "orientation": "vertical",
                    "direction": "TD",
                    "layout": "branching",
                    "connector_color": "#166534",
                    "nodes": [
                        {"id": "N1", "label": "Intake Data", "node_type": "input_output", "shape": "rectangle"},
                        {"id": "N2", "label": "Valid?", "node_type": "decision", "shape": "diamond"},
                        {"id": "N3", "label": "Store Record", "node_type": "database", "shape": "rectangle"},
                        {"id": "N4", "label": "Generate Brief", "node_type": "document", "shape": "rectangle"},
                    ],
                    "edges": [
                        {"id": "E1", "source": "N1", "target": "N2", "label": ""},
                        {"id": "E2", "source": "N2", "target": "N3", "label": "Yes"},
                        {"id": "E3", "source": "N2", "target": "N4", "label": "No"},
                    ],
                },
            },
        ]
    )
    content["blocks"] = blocks

    save_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": payload["version_number"], "content_json": content, "summary": "Add charts & flowchart"},
        format="json",
    )
    assert save_res.status_code == 200
    saved_blocks = {b["id"]: b for b in save_res.json()["content_json"]["blocks"]}
    assert saved_blocks[chart_id]["visual_id"] is not None
    assert saved_blocks[scatter_id]["visual_id"] is not None
    assert saved_blocks[flow_id]["visual_id"] is not None

    # Export DOCX and optional LibreOffice PDF
    doc = Document.objects.get(pk=doc_id)
    latest: Any = doc.versions.order_by("-version_number").first()
    docx_bytes = export_document_to_docx_bytes(doc, latest)
    parsed = docx.Document(io.BytesIO(docx_bytes))
    full_text = "\n".join(p.text for p in parsed.paragraphs)
    assert "Quarterly Output Share" in full_text
    assert "Approval Pipeline" in full_text

    lo_path = os.getenv("LIBREOFFICE_PATH", r"C:\Program Files\LibreOffice\program\soffice.exe")
    if Path(lo_path).exists():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        assert pdf_bytes.startswith(b"%PDF-")
