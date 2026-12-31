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


@pytest.mark.django_db
def test_export_download_auth_ownership_missing_and_s3_failures(settings: object, tmp_path: object, monkeypatch) -> None:
    from unittest.mock import MagicMock

    from botocore.exceptions import ClientError, EndpointConnectionError

    from apps.documents.models import Document
    from apps.exports.models import ExportJob
    from services import storage

    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    owner = User.objects.create_user(email="dl_owner@example.com", password="StrongPassword123!")
    other = User.objects.create_user(email="dl_other@example.com", password="StrongPassword123!")

    owner_client = APIClient()
    owner_client.force_authenticate(user=owner)
    doc_id = owner_client.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]
    exp = owner_client.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, format="json")
    assert exp.status_code == 202
    export_id = exp.json()["id"]
    download_url = exp.json()["download_url"]
    assert download_url == f"/api/exports/{export_id}/download/"

    # 1. Authenticated owner download succeeds with attachment & private cache headers
    ok = owner_client.get(download_url)
    assert ok.status_code == 200
    assert "attachment;" in ok.headers.get("Content-Disposition", "")
    assert ok.headers.get("X-Content-Type-Options") == "nosniff"
    assert "no-store" in ok.headers.get("Cache-Control", "")
    assert len(b"".join(ok.streaming_content)) > 100  # type: ignore[attr-defined]

    # 2. Unauthenticated / expired-session request receives 403 not_authenticated
    anon_client = APIClient()
    unauth = anon_client.get(download_url)
    assert unauth.status_code == 403
    assert unauth.json()["code"] == "not_authenticated"

    expired_session_client = APIClient()
    expired_session_client.cookies["sessionid"] = "expired-invalid-session-token"
    expired_res = expired_session_client.get(download_url)
    assert expired_res.status_code == 403
    assert expired_res.json()["code"] == "not_authenticated"

    # 3. Cross-user access is blocked cleanly (403)
    other_client = APIClient()
    other_client.force_authenticate(user=other)
    cross = other_client.get(download_url)
    assert cross.status_code == 403
    assert cross.json()["code"] == "permission_denied"

    # 4. Missing export UUID returns 404
    missing_job = owner_client.get("/api/exports/00000000-0000-0000-0000-000000000000/download/")
    assert missing_job.status_code == 404

    # 5. Missing S3 object returns 404 export_file_missing (not hidden behind generic errors)
    mock_s3 = MagicMock()
    mock_s3.get_object.side_effect = ClientError(
        {"Error": {"Code": "NoSuchKey", "Message": "Not found"}, "ResponseMetadata": {"HTTPStatusCode": 404}},
        "GetObject",
    )
    monkeypatch.setattr(storage, "is_object_storage_enabled", lambda: True)
    monkeypatch.setattr(storage, "_get_s3_client_and_bucket", lambda: (mock_s3, "docrift-private"))

    missing_obj = owner_client.get(download_url)
    assert missing_obj.status_code == 404
    assert missing_obj.json()["code"] == "export_file_missing"

    # 6. Supabase S3 403 / connectivity failure returns 502/503 (NOT masked as 404)
    mock_s3.get_object.side_effect = ClientError(
        {"Error": {"Code": "AccessDenied", "Message": "Forbidden"}, "ResponseMetadata": {"HTTPStatusCode": 403}},
        "GetObject",
    )
    s3_auth_err = owner_client.get(download_url)
    assert s3_auth_err.status_code == 502
    assert s3_auth_err.json()["code"] == "storage_unauthorized"

    mock_s3.get_object.side_effect = EndpointConnectionError(endpoint_url="https://example.supabase.co")
    s3_down_err = owner_client.get(download_url)
    assert s3_down_err.status_code == 503
    assert s3_down_err.json()["code"] == "storage_unavailable"

    # 7. Non-completed job returns 400 export_not_ready
    job = ExportJob.objects.get(pk=export_id)
    job.status = ExportJob.Status.QUEUED
    job.save(update_fields=["status"])
    not_ready = owner_client.get(download_url)
    assert not_ready.status_code == 400
    assert not_ready.json()["code"] == "export_not_ready"
    assert Document.objects.filter(pk=doc_id).exists()
