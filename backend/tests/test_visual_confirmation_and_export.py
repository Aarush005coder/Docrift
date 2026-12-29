"""Backend verification for per-visual confirmation persistence, checklist warnings, and DOCX/PDF export."""

from __future__ import annotations

import io
import os
import uuid
from pathlib import Path
from typing import Any

import docx
import pytest
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document
from apps.visuals.models import UploadedAsset
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf


@pytest.mark.django_db
def test_visual_confirmation_persists_skips_regen_updates_checklist_and_exports(
    settings: Any, tmp_path: Path
) -> None:
    settings.STORAGE_ROOT = tmp_path
    user = User.objects.create_user(
        email="confirm-test@example.com",
        password="StrongPassword123!",
        full_name="Confirm Tester",
    )
    UserPreference.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)

    doc_res = client.post("/api/documents/", {"use_sample": True}, format="json")
    assert doc_res.status_code == 201
    doc_id = doc_res.json()["document"]["id"]
    doc = Document.objects.get(pk=doc_id)

    # Create a real PNG image asset inside STORAGE_ROOT
    asset_rel = f"assets/{doc_id}/sample.png"
    asset_path = tmp_path / asset_rel
    asset_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (120, 80), color=(53, 37, 205))
    img.save(asset_path, format="PNG")
    asset = UploadedAsset.objects.create(
        document=doc,
        owner=user,
        original_filename="architecture.png",
        mime_type="image/png",
        file_size_bytes=asset_path.stat().st_size,
        storage_key=asset_rel,
        width_px=120,
        height_px=80,
        caption="Figure — System Diagram Image",
        alt_text="System architecture diagram",
    )

    content_res = client.get(f"/api/documents/{doc_id}/content/")
    payload = content_res.json()
    content = dict(payload["content_json"])
    ver = payload["version_number"]

    chart_id = str(uuid.uuid4())
    flowchart_id = str(uuid.uuid4())
    table_id = str(uuid.uuid4())
    image_id = str(uuid.uuid4())
    now_iso = "2026-12-16T18:00:00Z"

    # First save: unconfirmed image + chart + flowchart + table
    content["blocks"] = list(content["blocks"]) + [
        {
            "id": image_id,
            "type": "image",
            "text": "architecture.png",
            "asset_id": str(asset.id),
            "caption": "Figure — System Diagram Image",
            "alt_text": "System architecture diagram",
            "origin": "user",
            "is_confirmed": False,
            "render_status": "ready",
        },
        {
            "id": table_id,
            "type": "table",
            "text": "Benchmark Table",
            "caption": "Table — Latency Summary",
            "alt_text": "Latency Summary table",
            "rows": [["Tier", "Latency"], ["Core", "12 ms"]],
            "has_header": True,
            "origin": "user",
            "is_confirmed": False,
            "render_status": "ready",
        },
        {
            "id": chart_id,
            "type": "chart",
            "text": "Quarterly Output",
            "caption": "Figure — Quarterly Output",
            "alt_text": "Quarterly Output bar chart",
            "origin": "user",
            "is_confirmed": False,
            "render_status": "ready",
            "visual_spec": {
                "chart_type": "bar",
                "title": "Quarterly Output",
                "labels": ["Q1", "Q2"],
                "series": [{"name": "Units", "values": [25.0, 42.0]}],
            },
        },
        {
            "id": flowchart_id,
            "type": "flowchart",
            "text": "Deployment Flow",
            "caption": "Diagram — Deployment Flow",
            "alt_text": "Deployment workflow",
            "origin": "user",
            "is_confirmed": False,
            "render_status": "ready",
            "visual_spec": {
                "diagram_kind": "flowchart",
                "diagram_pattern": "linear_process",
                "title": "Deployment Flow",
                "orientation": "vertical",
                "layout": "linear",
                "nodes": [
                    {"id": "N1", "label": "Build", "shape": "terminator"},
                    {"id": "N2", "label": "Release", "shape": "rectangle"},
                ],
                "edges": [{"id": "E1", "source": "N1", "target": "N2", "label": "Pass"}],
            },
        },
    ]

    save1 = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": ver, "content_json": content, "summary": "Add unconfirmed visuals"},
        format="json",
    )
    assert save1.status_code == 200
    ver = save1.json()["version_number"]
    saved_blocks = save1.json()["content_json"]["blocks"]
    saved_chart = next(b for b in saved_blocks if b["id"] == chart_id)
    saved_flow = next(b for b in saved_blocks if b["id"] == flowchart_id)
    assert saved_chart["visual_id"]
    assert saved_flow["visual_id"]

    # Checklist reports unconfirmed visuals while unconfirmed
    chk1 = client.get(f"/api/documents/{doc_id}/export/checklist/")
    assert chk1.status_code == 200
    codes1 = {w["code"] for w in chk1.json()["warnings"]}
    assert "unconfirmed_visual" in codes1

    # Confirm all 4 visuals explicitly and verify visual_id is preserved without regen
    orig_chart_vid = saved_chart["visual_id"]
    orig_flow_vid = saved_flow["visual_id"]
    confirmed_blocks = []
    for blk in saved_blocks:
        upd = dict(blk)
        if upd["id"] in {image_id, table_id, chart_id, flowchart_id} or upd["type"] in {
            "image",
            "table",
            "chart",
            "flowchart",
            "diagram",
            "timeline",
            "callout",
        }:
            upd["is_confirmed"] = True
            upd["confirmed_at"] = now_iso
            upd["render_status"] = "ready"
            upd["updated_at"] = now_iso
        confirmed_blocks.append(upd)

    save2 = client.put(
        f"/api/documents/{doc_id}/content/",
        {
            "version_number": ver,
            "content_json": {**save1.json()["content_json"], "blocks": confirmed_blocks},
            "summary": "Confirm visuals",
        },
        format="json",
    )
    assert save2.status_code == 200
    ver = save2.json()["version_number"]
    blocks2 = save2.json()["content_json"]["blocks"]
    chart2 = next(b for b in blocks2 if b["id"] == chart_id)
    flow2 = next(b for b in blocks2 if b["id"] == flowchart_id)
    assert chart2["is_confirmed"] is True
    assert chart2["confirmed_at"] == now_iso
    assert chart2["visual_id"] == orig_chart_vid
    assert flow2["visual_id"] == orig_flow_vid

    # Checklist no longer emits unconfirmed_visual once all visuals are confirmed
    chk2 = client.get(f"/api/documents/{doc_id}/export/checklist/")
    assert chk2.status_code == 200
    codes2 = {w["code"] for w in chk2.json()["warnings"]}
    assert "unconfirmed_visual" not in codes2

    # Editing a confirmed visual resets is_confirmed cleanly via persisted save
    edited_blocks = [
        {**b, "is_confirmed": False, "confirmed_at": None, "caption": "Figure — Updated Output"}
        if b["id"] == chart_id
        else b
        for b in blocks2
    ]
    save3 = client.put(
        f"/api/documents/{doc_id}/content/",
        {
            "version_number": ver,
            "content_json": {**save2.json()["content_json"], "blocks": edited_blocks},
            "summary": "Edit confirmed chart",
        },
        format="json",
    )
    assert save3.status_code == 200
    blocks3 = save3.json()["content_json"]["blocks"]
    chart3 = next(b for b in blocks3 if b["id"] == chart_id)
    assert chart3["is_confirmed"] is False
    assert chart3["confirmed_at"] is None

    # Export DOCX + PDF verify confirmed image, table, chart & flowchart are present
    doc.refresh_from_db()
    latest: Any = doc.versions.order_by("-version_number").first()
    docx_bytes = export_document_to_docx_bytes(doc, latest)
    parsed = docx.Document(io.BytesIO(docx_bytes))
    joined = "\n".join(p.text for p in parsed.paragraphs)
    assert "Figure — System Diagram Image" in joined
    assert "Figure — Updated Output" in joined
    assert "Diagram — Deployment Flow" in joined
    assert len(parsed.tables) >= 1

    lo_path = os.getenv("LIBREOFFICE_PATH", r"C:\Program Files\LibreOffice\program\soffice.exe")
    if Path(lo_path).exists():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        assert pdf_bytes.startswith(b"%PDF")
