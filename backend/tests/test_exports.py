"""Tests for DOCX export, Unicode/Devanagari survival, checklist, and PDF conversion guard."""

from __future__ import annotations

import io
from pathlib import Path
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from docx import Document as DocxDocument
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_end_to_end_docx_export_preserves_text_tables_and_devanagari(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="exp@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    doc_id = client.post("/api/documents/", {"title": "Unicode Report"}, format="json").json()["document"]["id"]
    sample_bytes = (
        Path(__file__).resolve().parents[2] / "samples" / "unicode_devanagari.docx"
    ).read_bytes()
    up_file = SimpleUploadedFile(
        "unicode_devanagari.docx",
        sample_bytes,
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert client.post(f"/api/documents/{doc_id}/upload/", {"file": up_file}, format="multipart").status_code == 200
    assert client.post(f"/api/documents/{doc_id}/analyze/", {}, format="json").status_code == 202

    # Accept all grounded suggestions in bulk
    sugs = client.get(f"/api/documents/{doc_id}/suggestions/").json()["results"]
    if sugs:
        bulk = client.post(
            f"/api/documents/{doc_id}/suggestions/bulk/",
            {"action": "accept", "suggestion_ids": [s["id"] for s in sugs]},
            format="json",
        )
        assert bulk.status_code == 200

    # Export DOCX
    exp = client.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, format="json")
    assert exp.status_code == 202
    data = exp.json()
    assert data["status"] == "completed"
    dl = client.get(data["download_url"])
    assert dl.status_code == 200
    exported_bytes = b"".join(dl.streaming_content)  # type: ignore[attr-defined]

    # Re-open exported DOCX with python-docx to verify structure & Devanagari survival
    reopened = DocxDocument(io.BytesIO(exported_bytes))
    all_text = "\n".join(p.text for p in reopened.paragraphs)
    assert "सतत ऊर्जा" in all_text
    assert len(reopened.tables) >= 1


@pytest.mark.django_db
def test_pdf_export_blocked_cleanly_when_libreoffice_unavailable(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="pdf@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)
    doc_id = client.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]

    with patch("apps.exports.views.resolve_libreoffice_binary", return_value=None):
        checklist = client.get(f"/api/documents/{doc_id}/export/checklist/")
        assert checklist.status_code == 200
        assert checklist.json()["pdf_available"] is False

        res = client.post(f"/api/documents/{doc_id}/export/", {"format": "pdf"}, format="json")
        assert res.status_code == 400
        assert res.json()["code"] == "pdf_engine_unavailable"
