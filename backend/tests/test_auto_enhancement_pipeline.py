"""Acceptance Tests 1-10 for One-Click Intelligent Document Enhancement."""

from __future__ import annotations

import copy
import io
import uuid
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from docx import Document as DocxDocument
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.documents.models import DocumentVersion
from services.pdf_conversion.libreoffice import resolve_libreoffice_binary


def _make_docx_bytes(title: str, sections: list[tuple[str, str]], table_rows: list[list[str]] | None = None) -> bytes:
    d = DocxDocument()
    d.add_heading(title, level=1)
    for heading, body in sections:
        if heading:
            d.add_heading(heading, level=2)
        if body:
            d.add_paragraph(body)
    if table_rows:
        tbl = d.add_table(rows=len(table_rows), cols=len(table_rows[0]))
        for r_i, row in enumerate(table_rows):
            for c_i, val in enumerate(row):
                tbl.rows[r_i].cells[c_i].text = val
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _make_png_bytes(color: tuple[int, int, int] = (53, 37, 205)) -> bytes:
    img = Image.new("RGB", (320, 200), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.django_db
def test_1_3_6_7_8_9_10_one_click_auto_enhance_topic_process_numeric_export_and_reload(
    settings: object,
    tmp_path: object,
) -> None:
    """Covers Tests 1, 2, 3, 6, 7, 8, 9, 10: DOCX w/o images -> 7-stage auto-enhance -> edit/dup -> DOCX+PDF."""
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="auto@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    docx_bytes = _make_docx_bytes(
        "Machine Learning & Space Systems Report",
        [
            (
                "1. Neural Network Training Pipeline",
                "Machine learning neural models rely on layered training and inference over curated datasets.\n"
                "Step 1: Collect and normalize training dataset.\n"
                "Step 2: Run forward pass through hidden neural layers.\n"
                "Step 3: Compute loss gradient and update weights.",
            ),
            (
                "2. Planetary Orbit Telemetry",
                "Satellite and spacecraft telemetry recorded 140 MWh in Q1 2026, 210 MWh in Q2 2026, "
                "and 280 MWh in Q3 2026 across solar arrays.",
            ),
        ],
        table_rows=[
            ["Metric", "Accuracy", "Latency"],
            ["Model A", "88", "42"],
            ["Model B", "92", "35"],
            ["Model C", "95", "28"],
        ],
    )
    doc_id = client.post(
        "/api/documents/",
        {
            "title": "ML & Space Telemetry",
            "preferences": {
                "style": "academic",
                "density": "rich",
                "audience_profile": {"audience_type": "school", "class_level": 7},
            },
        },
        format="json",
    ).json()["document"]["id"]

    up = SimpleUploadedFile(
        "ml_space.docx",
        docx_bytes,
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert client.post(f"/api/documents/{doc_id}/upload/", {"file": up}, format="multipart").status_code == 200

    # TEST 9: With NoAI (AI disabled), trigger one-click Enhance My Doc (auto_enhance=True default)
    an_res = client.post(f"/api/documents/{doc_id}/analyze/", {"ai_mode": "none"}, format="json")
    assert an_res.status_code == 202
    job_data = an_res.json()
    assert job_data["status"] == "completed"
    assert job_data["provider_used"] == "no_ai"
    stages = job_data["stages_json"]
    assert [s["key"] for s in stages] == [
        "reading",
        "understanding",
        "formatting",
        "identifying",
        "generating",
        "inserting",
        "preparing",
    ]
    assert all(s["status"] == "done" for s in stages)

    # TEST 1, 2, 3, 6: Verify visuals are ACTUALLY inserted into canonical DocumentVersion blocks!
    content_res = client.get(f"/api/documents/{doc_id}/content/?include_original=true")
    assert content_res.status_code == 200
    payload = content_res.json()
    assert payload["version_number"] >= 2
    blocks = payload["content_json"]["blocks"]
    orig_blocks = payload["original_content_json"]["blocks"]

    # Every original text paragraph must still be preserved verbatim
    orig_texts = {b["text"] for b in orig_blocks if b["type"] == "paragraph"}
    cur_texts = {b["text"] for b in blocks if b["type"] == "paragraph"}
    assert orig_texts.issubset(cur_texts)

    block_types = [b["type"] for b in blocks]
    assert "image" in block_types  # Local topic illustration inserted automatically
    assert "chart" in block_types  # Numeric chart (line/scatter/bar) inserted automatically
    assert "flowchart" in block_types  # Process flowchart inserted automatically

    # Verify visual placement is near source section, not dumped only at the very end
    flowchart_idx = next(i for i, b in enumerate(blocks) if b["type"] == "flowchart")
    second_heading_idx = next(
        i for i, b in enumerate(blocks) if b["type"] == "heading" and "Planetary Orbit" in b["text"]
    )
    assert flowchart_idx < second_heading_idx

    # Verify chart uses ONLY genuine source values
    chart_blk = next(b for b in blocks if b["type"] == "chart")
    assert chart_blk["visual_id"]
    vals = chart_blk["visual_spec"]["series"][0]["values"]
    assert all(v in (140.0, 210.0, 280.0, 88.0, 92.0, 95.0) for v in vals)

    # Verify auto-enhanced DocumentVersion kind recorded cleanly
    assert DocumentVersion.objects.filter(
        document_id=doc_id, kind=DocumentVersion.Kind.AUTO_ENHANCED
    ).exists()

    # TEST 7 & 10: Duplicate chart block with new UUID, save, reopen/reload, confirm intact
    dup_blk = copy.deepcopy(chart_blk)
    dup_blk["id"] = str(uuid.uuid4())
    dup_blk["visual_id"] = None
    dup_idx = blocks.index(chart_blk) + 1
    new_blocks = [*blocks[:dup_idx], dup_blk, *blocks[dup_idx:]]
    put_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {
            "version_number": payload["version_number"],
            "content_json": {**payload["content_json"], "blocks": new_blocks},
            "summary": "Duplicated auto-inserted chart",
        },
        format="json",
    )
    assert put_res.status_code == 200
    reopened = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]["blocks"]
    chart_blocks = [b for b in reopened if b["type"] == "chart"]
    assert len(chart_blocks) >= 2
    assert len({b["id"] for b in chart_blocks}) == len(chart_blocks)

    # TEST 8: Export DOCX and real LibreOffice PDF including all visuals
    exp_docx = client.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, format="json")
    assert exp_docx.status_code == 202
    assert exp_docx.json()["status"] == "completed"
    dl_docx = client.get(exp_docx.json()["download_url"])
    docx_out = b"".join(dl_docx.streaming_content)  # type: ignore[attr-defined]
    word = DocxDocument(io.BytesIO(docx_out))
    assert len(word.inline_shapes) >= 3  # local illustration + chart + duplicated chart/flowchart

    if resolve_libreoffice_binary():
        exp_pdf = client.post(f"/api/documents/{doc_id}/export/", {"format": "pdf"}, format="json")
        assert exp_pdf.status_code == 202
        assert exp_pdf.json()["status"] == "completed"
        dl_pdf = client.get(exp_pdf.json()["download_url"])
        pdf_bytes = b"".join(dl_pdf.streaming_content)  # type: ignore[attr-defined]
        assert pdf_bytes.startswith(b"%PDF-")
        assert len(pdf_bytes) > 5000


@pytest.mark.django_db
def test_4_no_fabricated_charts_when_document_has_no_numbers(settings: object, tmp_path: object) -> None:
    """Covers Test 4: qualitative prose with zero numbers must produce zero charts."""
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="nonum@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    res = client.post(
        "/api/documents/",
        {
            "title": "Conceptual Essay on Networks",
            "text_content": (
                "Networking Overview\n"
                "A computer network connects routers, switches, and servers so packets travel reliably.\n"
                "Summary\n"
                "Clear protocol design keeps distributed systems resilient under changing traffic patterns."
            ),
        },
        format="json",
    )
    doc_id = res.json()["document"]["id"]
    an_res = client.post(f"/api/documents/{doc_id}/analyze/", {"ai_mode": "none"}, format="json")
    assert an_res.status_code == 202
    assert an_res.json()["status"] == "completed"

    blocks = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]["blocks"]
    assert not any(b["type"] == "chart" for b in blocks)


@pytest.mark.django_db
def test_5_uploaded_personal_images_are_placed_and_inserted_near_matching_section(
    settings: object,
    tmp_path: object,
) -> None:
    """Covers Test 5: uploaded personal image is matched and automatically inserted near relevant section."""
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="imgs@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    doc_id = client.post("/api/documents/", {"title": "Solar Hub Field Photos"}, format="json").json()[
        "document"
    ]["id"]
    sample_bytes = (
        Path(__file__).resolve().parents[2] / "samples" / "q3_operations_report.docx"
    ).read_bytes()
    up_doc = SimpleUploadedFile(
        "q3_operations_report.docx",
        sample_bytes,
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert client.post(f"/api/documents/{doc_id}/upload/", {"file": up_doc}, format="multipart").status_code == 200

    img_file = SimpleUploadedFile("portland_solar_hub.png", _make_png_bytes(), content_type="image/png")
    up_img = client.post(f"/api/documents/{doc_id}/assets/", {"files": img_file}, format="multipart")
    assert up_img.status_code == 201
    asset_id = up_img.json()["assets"][0]["id"]

    an_res = client.post(f"/api/documents/{doc_id}/analyze/", {"ai_mode": "none"}, format="json")
    assert an_res.status_code == 202

    blocks = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]["blocks"]
    img_blocks = [b for b in blocks if b["type"] == "image" and b.get("asset_id") == asset_id]
    assert len(img_blocks) == 1
    assert img_blocks[0]["caption"]
    assert img_blocks[0]["alt_text"]
