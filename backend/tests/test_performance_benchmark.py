"""Performance benchmark test (Section 20: 20-page DOCX processed without AI < 30s)."""

from __future__ import annotations

import time
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_long_docx_processed_without_ai_under_30_seconds(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    sample_path = Path("C:/DocuPolish/samples/long_technical_50p.docx")
    if not sample_path.exists():
        pytest.skip("Long benchmark DOCX sample not found")

    user = User.objects.create_user(email="perf@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)
    doc_id = client.post("/api/documents/", {"title": "Benchmark"}, format="json").json()["document"]["id"]

    t0 = time.perf_counter()
    up_file = SimpleUploadedFile(
        "long_technical_50p.docx",
        sample_path.read_bytes(),
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert client.post(f"/api/documents/{doc_id}/upload/", {"file": up_file}, format="multipart").status_code == 200
    res = client.post(f"/api/documents/{doc_id}/analyze/", {}, format="json")
    elapsed = time.perf_counter() - t0

    assert res.status_code == 202
    assert res.json()["status"] == "completed"
    assert elapsed < 30.0, f"Processing took {elapsed:.2f}s (target < 30s)"
