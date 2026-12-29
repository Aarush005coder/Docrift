"""Tests for processing pipeline, suggestion accept/bulk, 409 save conflict, and version restore."""

from __future__ import annotations

from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_upload_analyze_no_ai_accept_conflict_and_restore(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="editor@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    # Create document and upload real sample DOCX
    doc_id = client.post("/api/documents/", {"title": "Q3 Report"}, format="json").json()["document"]["id"]
    sample_bytes = (
        Path(__file__).resolve().parents[2] / "samples" / "q3_operations_report.docx"
    ).read_bytes()
    up_file = SimpleUploadedFile(
        "q3_operations_report.docx",
        sample_bytes,
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    up_res = client.post(f"/api/documents/{doc_id}/upload/", {"file": up_file}, format="multipart")
    assert up_res.status_code == 200
    assert up_res.json()["word_count"] > 40

    # Run 7-stage manual-review analysis with NoAI
    an_res = client.post(f"/api/documents/{doc_id}/analyze/", {"auto_enhance": False}, format="json")
    assert an_res.status_code == 202
    assert an_res.json()["status"] == "completed"
    assert an_res.json()["provider_used"] == "no_ai"
    assert len(an_res.json()["stages_json"]) == 7

    # Original paragraphs must be intact and suggestions present
    sugs = client.get(f"/api/documents/{doc_id}/suggestions/").json()["results"]
    assert len(sugs) >= 1
    sug_id = sugs[0]["id"]

    # Accept suggestion -> advances version from 1 to 2
    acc = client.post(f"/api/suggestions/{sug_id}/accept/", {}, format="json")
    assert acc.status_code == 200
    assert acc.json()["version_number"] == 2

    # Attempt stale save at version 1 -> must return 409 Conflict
    content_v2 = client.get(f"/api/documents/{doc_id}/content/?include_original=true").json()
    assert content_v2["version_number"] == 2
    assert len(content_v2["original_content_json"]["blocks"]) < len(content_v2["content_json"]["blocks"])

    stale_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": 1, "content_json": content_v2["content_json"]},
        format="json",
    )
    assert stale_res.status_code == 409
    assert stale_res.json()["code"] == "version_conflict"

    # Restore v1 -> creates v3 matching original block count
    versions = client.get(f"/api/documents/{doc_id}/versions/").json()["results"]
    v1_id = next(v["id"] for v in versions if v["version_number"] == 1)
    restore_res = client.post(f"/api/documents/{doc_id}/versions/{v1_id}/restore/", {}, format="json")
    assert restore_res.status_code == 200
    assert restore_res.json()["version_number"] == 3
    assert len(restore_res.json()["content_json"]["blocks"]) == len(content_v2["original_content_json"]["blocks"])
