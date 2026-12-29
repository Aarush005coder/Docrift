"""Unit & integration tests for production settings guardrails, R2 storage adapter, RedisHuey, CSRF, and health."""

from __future__ import annotations

import io
from unittest.mock import MagicMock, patch

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.accounts.models import User
from apps.documents.services import create_document_from_text_or_sample
from apps.exports.models import ExportJob
from services import storage


@pytest.mark.django_db
def test_csrf_endpoint_and_strict_health_probe(client):
    csrf_res = client.get("/api/auth/csrf/")
    assert csrf_res.status_code == 200
    body = csrf_res.json()
    assert isinstance(body["csrfToken"], str) and len(body["csrfToken"]) >= 16
    assert csrf_res.headers.get("X-CSRFToken") == body["csrfToken"]

    health_res = client.get("/api/health/?strict=1")
    assert health_res.status_code == 200
    h = health_res.json()
    assert h["status"] == "ok"
    assert h["database"] == "ok"
    assert h["storage_ok"] is True
    assert h["queue_ok"] is True
    assert "tesseract_available" in h


def test_r2_object_storage_adapter_roundtrip_and_signed_urls(monkeypatch):
    fake_store: dict[str, bytes] = {}
    fake_client = MagicMock()

    def _put_object(**kwargs):
        fake_store[kwargs["Key"]] = bytes(kwargs["Body"])
        return {"ETag": '"mock"'}

    def _get_object(**kwargs):
        key = kwargs["Key"]
        if key not in fake_store:
            raise KeyError(key)
        return {"Body": io.BytesIO(fake_store[key])}

    def _head_object(**kwargs):
        key = kwargs["Key"]
        if key not in fake_store:
            raise KeyError(key)
        return {"ContentLength": len(fake_store[key])}

    def _delete_object(**kwargs):
        fake_store.pop(kwargs["Key"], None)

    fake_client.put_object.side_effect = _put_object
    fake_client.get_object.side_effect = _get_object
    fake_client.head_object.side_effect = _head_object
    fake_client.delete_object.side_effect = _delete_object
    fake_client.head_bucket.return_value = {}
    fake_client.generate_presigned_url.return_value = "https://r2.example.invalid/signed?X-Amz-Expires=120"

    monkeypatch.setattr(storage, "is_object_storage_enabled", lambda: True)
    monkeypatch.setattr(storage, "_get_s3_client_and_bucket", lambda: (fake_client, "docrift-private"))

    with override_settings(STORAGE_KEY_PREFIX="docrift-prod", STORAGE_SIGNED_URL_TTL=120):
        key, sha = storage.write_bytes("originals", ".pdf", b"%PDF-1.7 test payload")
        assert key.startswith("originals/")
        assert len(sha) == 64
        assert "docrift-prod/" + key in fake_store

        assert storage.storage_exists(key) is True
        assert storage.storage_size(key) == len(b"%PDF-1.7 test payload")
        assert storage.read_bytes(key) == b"%PDF-1.7 test payload"

        signed = storage.generate_signed_download_url(key, filename="report.pdf", content_type="application/pdf")
        assert signed and signed.startswith("https://r2.example.invalid/signed")

        ok, backend = storage.check_storage_health()
        assert ok is True and backend == "r2_s3"

        storage.delete_storage_key(key)
        assert storage.storage_exists(key) is False


@pytest.mark.django_db
def test_duplicate_export_request_reuses_active_job(client, monkeypatch):
    user = User.objects.create_user(email="dedupexp@example.com", password="Password123!")
    client.force_login(user)
    doc = create_document_from_text_or_sample(user, title="Deduplication Doc", text_content="Sample content for export.")

    # Force task dispatch to leave job queued cleanly so duplicate call reuses active job
    monkeypatch.setattr("apps.exports.views.run_export_job_task", lambda _id: None)

    r1 = client.post(f"/api/documents/{doc.id}/export/", {"format": "docx"}, content_type="application/json")
    assert r1.status_code == 202
    r2 = client.post(f"/api/documents/{doc.id}/export/", {"format": "docx"}, content_type="application/json")
    assert r2.status_code == 202
    assert r1.json()["id"] == r2.json()["id"]
    assert ExportJob.objects.filter(document=doc).count() == 1


@pytest.mark.django_db
def test_check_production_readiness_strict_flags_local_dev():
    from django.core.management.base import CommandError

    out = io.StringIO()
    call_command("check_production_readiness", stdout=out)
    text = out.getvalue()
    assert "Docrift Production Readiness Diagnostics" in text

    with pytest.raises(CommandError):
        call_command("check_production_readiness", strict=True, stdout=io.StringIO())


@pytest.mark.django_db
def test_strict_health_returns_503_when_queue_down(client):
    with patch("config.urls._check_queue_health", return_value=("redis", False)):
        res = client.get("/api/health/?strict=1")
        assert res.status_code == 503
        assert res.json()["status"] == "degraded"
        assert res.json()["queue_ok"] is False
