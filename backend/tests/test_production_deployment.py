"""Unit, API workflow & optional live integration tests for Supabase S3 storage, health, and prod settings."""

from __future__ import annotations

import io
import os
import zipfile
from unittest.mock import MagicMock, patch

import docx
import pytest
from botocore.exceptions import ClientError, ReadTimeoutError
from django.core.management import call_command
from django.test import override_settings
from PIL import Image
from pypdf import PdfWriter

from apps.accounts.models import User
from apps.documents.models import Document
from apps.documents.services import create_document_from_text_or_sample
from apps.exports.models import ExportJob
from apps.visuals.models import UploadedAsset
from services import storage


def _install_mock_supabase_store(monkeypatch):
    """Install a thread/process-local in-memory S3 mock implementing put/get/head/delete/presign."""
    fake_store: dict[str, tuple[bytes, str, dict[str, str]]] = {}
    fake_client = MagicMock()

    def _put_object(**kwargs):
        fake_store[kwargs["Key"]] = (
            bytes(kwargs["Body"]),
            str(kwargs.get("ContentType") or "application/octet-stream"),
            dict(kwargs.get("Metadata") or {}),
        )
        return {"ETag": '"mock-etag"'}

    def _get_object(**kwargs):
        key = kwargs["Key"]
        if key not in fake_store:
            raise ClientError(
                {"Error": {"Code": "NoSuchKey", "Message": "Not found"}, "ResponseMetadata": {"HTTPStatusCode": 404}},
                "GetObject",
            )
        body, ctype, meta = fake_store[key]
        return {"Body": io.BytesIO(body), "ContentType": ctype, "Metadata": meta}

    def _head_object(**kwargs):
        key = kwargs["Key"]
        if key not in fake_store:
            raise ClientError(
                {"Error": {"Code": "404", "Message": "Not found"}, "ResponseMetadata": {"HTTPStatusCode": 404}},
                "HeadObject",
            )
        body, ctype, meta = fake_store[key]
        return {
            "ContentLength": len(body),
            "ContentType": ctype,
            "ETag": '"mock-etag"',
            "Metadata": meta,
        }

    def _delete_object(**kwargs):
        fake_store.pop(kwargs["Key"], None)

    fake_client.put_object.side_effect = _put_object
    fake_client.get_object.side_effect = _get_object
    fake_client.head_object.side_effect = _head_object
    fake_client.delete_object.side_effect = _delete_object
    fake_client.head_bucket.return_value = {}
    fake_client.generate_presigned_url.side_effect = (
        lambda _op, Params, ExpiresIn: (
            f"https://example.storage.supabase.co/storage/v1/s3/{Params['Bucket']}/{Params['Key']}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires={ExpiresIn}"
        )
    )

    def _get_paginator(_op_name: str):
        paginator = MagicMock()

        def _paginate(Bucket: str, Prefix: str = ""):
            contents = [
                {"Key": k, "Size": len(v[0]), "ETag": '"mock-etag"'}
                for k, v in sorted(fake_store.items())
                if not Prefix or k.startswith(Prefix)
            ]
            return [{"Contents": contents}]

        paginator.paginate.side_effect = _paginate
        return paginator

    fake_client.get_paginator.side_effect = _get_paginator

    monkeypatch.setattr(storage, "is_object_storage_enabled", lambda: True)
    monkeypatch.setattr(storage, "_get_s3_client_and_bucket", lambda: (fake_client, "docrift-private"))
    return fake_store, fake_client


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


def test_supabase_s3_client_uses_sigv4_and_path_style(monkeypatch):
    captured: dict[str, object] = {}

    def _fake_boto3_client(**kwargs):
        captured.update(kwargs)
        return MagicMock()

    import boto3

    monkeypatch.setattr(boto3, "client", _fake_boto3_client)
    storage._cached_s3_client.cache_clear()

    with override_settings(
        STORAGE_BACKEND="supabase_s3",
        SUPABASE_S3_ENDPOINT="https://projref.storage.supabase.co/storage/v1/s3",
        SUPABASE_S3_REGION="ap-south-1",
        SUPABASE_S3_ACCESS_KEY_ID="s3_key_id",
        SUPABASE_S3_SECRET_ACCESS_KEY="s3_secret",
        SUPABASE_STORAGE_BUCKET="docrift-private",
    ):
        _, bucket = storage._get_s3_client_and_bucket()
        assert bucket == "docrift-private"
        assert captured["endpoint_url"] == "https://projref.storage.supabase.co/storage/v1/s3"
        assert captured["region_name"] == "ap-south-1"
        cfg = captured["config"]
        assert getattr(cfg, "signature_version") == "s3v4"
        assert getattr(cfg, "s3") == {"addressing_style": "path"}
    storage._cached_s3_client.cache_clear()


def test_supabase_storage_adapter_roundtrip_metadata_presigned_and_errors(monkeypatch):
    fake_store, fake_client = _install_mock_supabase_store(monkeypatch)

    with override_settings(
        STORAGE_BACKEND="supabase_s3",
        STORAGE_KEY_PREFIX="docrift-prod",
        STORAGE_SIGNED_URL_TTL=120,
    ):
        key, sha = storage.write_bytes("originals", ".pdf", b"%PDF-1.7 test payload")
        assert key.startswith("originals/")
        assert len(sha) == 64
        assert ("docrift-prod/" + key) in fake_store

        assert storage.storage_exists(key) is True
        assert storage.storage_size(key) == len(b"%PDF-1.7 test payload")
        assert storage.read_bytes(key) == b"%PDF-1.7 test payload"

        meta = storage.get_object_metadata(key)
        assert meta["storage_backend"] == "supabase_s3"
        assert meta["bucket"] == "docrift-private"
        assert meta["content_length"] == len(b"%PDF-1.7 test payload")
        assert meta["sha256"] == sha

        signed = storage.generate_signed_download_url(key, filename="report.pdf", content_type="application/pdf")
        assert signed and "X-Amz-Algorithm=AWS4-HMAC-SHA256" in signed and "X-Amz-Expires=120" in signed

        ok, backend = storage.check_storage_health()
        assert ok is True and backend == "supabase_s3"

        # Delete removes object cleanly
        storage.delete_storage_key(key)
        assert storage.storage_exists(key) is False
        with pytest.raises(FileNotFoundError):
            storage.read_bytes(key)

        # Error classification for quota / size / auth / timeout
        from config.exceptions import DocuPolishError

        fake_client.put_object.side_effect = ClientError(
            {"Error": {"Code": "EntityTooLarge", "Message": "exceeded the maximum allowed size"}, "ResponseMetadata": {"HTTPStatusCode": 413}},
            "PutObject",
        )
        with pytest.raises(DocuPolishError) as exc_413:
            storage.write_bytes("originals", ".pdf", b"big")
        assert exc_413.value.error_code == "storage_file_too_large"

        fake_client.put_object.side_effect = ClientError(
            {"Error": {"Code": "QuotaExceeded", "Message": "quota exceeded"}, "ResponseMetadata": {"HTTPStatusCode": 507}},
            "PutObject",
        )
        with pytest.raises(DocuPolishError) as exc_quota:
            storage.write_bytes("originals", ".pdf", b"quota")
        assert exc_quota.value.error_code == "storage_quota_exceeded"

        fake_client.put_object.side_effect = ReadTimeoutError(endpoint_url="https://example.storage.supabase.co")
        with pytest.raises(DocuPolishError) as exc_to:
            storage.write_bytes("originals", ".pdf", b"slow")
        assert exc_to.value.error_code == "storage_timeout"


@pytest.mark.django_db
def test_end_to_end_supabase_workflows_uploads_exports_isolation_and_delete(client, monkeypatch):
    fake_store, _ = _install_mock_supabase_store(monkeypatch)
    owner = User.objects.create_user(email="supaowner@example.com", password="Password123!")
    attacker = User.objects.create_user(email="supaother@example.com", password="Password123!")
    client.force_login(owner)

    with override_settings(STORAGE_BACKEND="supabase_s3", STORAGE_KEY_PREFIX="docrift-e2e"):
        # 1. DOCX upload persists original object in Supabase S3
        doc_obj = docx.Document()
        doc_obj.add_heading("Supabase Cloud Architecture", level=1)
        doc_obj.add_paragraph("Original DOCX persisted privately in Supabase storage.")
        dbuf = io.BytesIO()
        doc_obj.save(dbuf)
        dbuf.seek(0)
        dbuf.name = "cloud_arch.docx"
        r_docx = client.post("/api/documents/upload/", {"file": dbuf})
        assert r_docx.status_code == 201, r_docx.json()
        doc_id = r_docx.json()["document"]["id"]
        doc_rec = Document.objects.get(pk=doc_id)
        assert ("docrift-e2e/" + doc_rec.original_storage_key) in fake_store

        # 2. PDF upload persists original PDF in Supabase S3
        pdf_writer = PdfWriter()
        from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

        page = pdf_writer.add_blank_page(width=595.28, height=841.89)
        font = DictionaryObject(
            {NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"), NameObject("/BaseFont"): NameObject("/Helvetica")}
        )
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 14 Tf 60 760 Td (Supabase PDF Storage Verified) Tj ET")
        page[NameObject("/Contents")] = pdf_writer._add_object(stream)
        pbuf = io.BytesIO()
        pdf_writer.write(pbuf)
        pbuf.seek(0)
        pbuf.name = "supa_sample.pdf"
        r_pdf = client.post("/api/documents/upload/", {"file": pbuf})
        assert r_pdf.status_code == 201, r_pdf.json()
        pdf_id = r_pdf.json()["document"]["id"]
        pdf_rec = Document.objects.get(pk=pdf_id)
        assert ("docrift-e2e/" + pdf_rec.original_storage_key) in fake_store

        # 3. Image upload & download + ownership isolation
        img = Image.new("RGB", (120, 90), "navy")
        ibuf = io.BytesIO()
        img.save(ibuf, format="PNG")
        ibuf.seek(0)
        ibuf.name = "diagram.png"
        r_img = client.post(f"/api/documents/{doc_id}/assets/", {"files": ibuf})
        assert r_img.status_code == 201, r_img.json()
        asset_id = r_img.json()["assets"][0]["id"]
        asset_rec = UploadedAsset.objects.get(pk=asset_id)
        assert ("docrift-e2e/" + asset_rec.storage_key) in fake_store

        dl_asset = client.get(f"/api/assets/{asset_id}/file/")
        assert dl_asset.status_code == 200
        assert b"".join(dl_asset.streaming_content).startswith(b"\x89PNG")

        # 4. DOCX & PDF export stored in Supabase S3 + presigned redirect + direct download
        exp_docx = client.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, content_type="application/json")
        assert exp_docx.status_code in (200, 201, 202), exp_docx.json()
        exp_docx_id = exp_docx.json()["id"]
        dl_exp_docx = client.get(f"/api/exports/{exp_docx_id}/download/")
        assert dl_exp_docx.status_code == 200
        docx_bytes = b"".join(dl_exp_docx.streaming_content)
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
            assert "word/document.xml" in zf.namelist()

        # Presigned redirect support for private downloads
        redir = client.get(f"/api/exports/{exp_docx_id}/download/?redirect=1")
        assert redir.status_code == 302
        assert "storage.supabase.co" in redir["Location"]

        from services.pdf_conversion.libreoffice import resolve_libreoffice_binary

        if resolve_libreoffice_binary():
            exp_pdf = client.post(f"/api/documents/{doc_id}/export/", {"format": "pdf"}, content_type="application/json")
            assert exp_pdf.status_code in (200, 201, 202), exp_pdf.json()
            exp_pdf_id = exp_pdf.json()["id"]
            dl_exp_pdf = client.get(f"/api/exports/{exp_pdf_id}/download/")
            assert dl_exp_pdf.status_code == 200
            assert b"".join(dl_exp_pdf.streaming_content).startswith(b"%PDF-")

        # 5. Unauthorized cross-user access must fail
        client.force_login(attacker)
        assert client.get(f"/api/assets/{asset_id}/file/").status_code in {403, 404}
        assert client.get(f"/api/exports/{exp_docx_id}/download/").status_code in {403, 404}


@pytest.mark.django_db
def test_duplicate_export_request_reuses_active_job(client, monkeypatch):
    user = User.objects.create_user(email="dedupexp@example.com", password="Password123!")
    client.force_login(user)
    doc = create_document_from_text_or_sample(user, title="Deduplication Doc", text_content="Sample content for export.")

    monkeypatch.setattr("apps.exports.views.run_export_job_task", lambda _id: None)

    r1 = client.post(f"/api/documents/{doc.id}/export/", {"format": "docx"}, content_type="application/json")
    assert r1.status_code == 202
    r2 = client.post(f"/api/documents/{doc.id}/export/", {"format": "docx"}, content_type="application/json")
    assert r2.status_code == 202
    assert r1.json()["id"] == r2.json()["id"]
    assert ExportJob.objects.filter(document=doc).count() == 1


@pytest.mark.django_db
def test_check_production_readiness_strict_flags_local_dev_and_does_not_fake_supabase():
    from django.core.management.base import CommandError

    out = io.StringIO()
    with override_settings(STORAGE_BACKEND="local"):
        call_command("check_production_readiness", test_storage_roundtrip=True, stdout=out)
    text = out.getvalue()
    assert "Docrift Production Readiness Diagnostics" in text
    assert "Supabase S3 Endpoint" in text
    assert "Supabase S3 Roundtrip   : SKIPPED" in text

    with override_settings(STORAGE_BACKEND="local"):
        with pytest.raises(CommandError):
            call_command("check_production_readiness", strict=True, stdout=io.StringIO())


@pytest.mark.django_db
def test_storage_backend_validation_rejects_invalid_and_missing_credentials():
    from config.exceptions import DocuPolishError

    with override_settings(STORAGE_BACKEND="local"):
        assert storage.resolve_storage_backend() == "local"
        assert storage.is_object_storage_enabled() is False

    with override_settings(STORAGE_BACKEND="r2"):
        with pytest.raises(DocuPolishError) as exc_bad:
            storage.resolve_storage_backend()
        assert exc_bad.value.error_code == "invalid_storage_backend"

    with override_settings(
        STORAGE_BACKEND="supabase_s3",
        SUPABASE_S3_ENDPOINT="",
        SUPABASE_S3_REGION="eu-west-1",
        SUPABASE_S3_ACCESS_KEY_ID="",
        SUPABASE_S3_SECRET_ACCESS_KEY="",
        SUPABASE_STORAGE_BUCKET="docrift-private",
    ):
        with pytest.raises(DocuPolishError) as exc_missing:
            storage._get_s3_client_and_bucket()
        assert exc_missing.value.error_code == "storage_misconfigured"

    with override_settings(
        DEBUG=False,
        TESTING=False,
        STORAGE_BACKEND="supabase_s3",
        SUPABASE_S3_ENDPOINT="http://insecure.storage.supabase.co/storage/v1/s3",
        SUPABASE_S3_REGION="eu-west-1",
        SUPABASE_S3_ACCESS_KEY_ID="k",
        SUPABASE_S3_SECRET_ACCESS_KEY="s",
        SUPABASE_STORAGE_BUCKET="docrift-private",
    ):
        with pytest.raises(DocuPolishError) as exc_http:
            storage._get_s3_client_and_bucket()
        assert exc_http.value.error_code == "storage_misconfigured"


@pytest.mark.django_db
def test_migrate_local_storage_to_supabase_dry_run_retry_missing_and_failures(tmp_path, monkeypatch):
    from django.core.management.base import CommandError

    # 1. Refuses migration cleanly if backend is still 'local'
    with override_settings(STORAGE_BACKEND="local"):
        with pytest.raises(CommandError) as exc_local:
            call_command("migrate_local_storage_to_supabase", dry_run=True, stdout=io.StringIO())
        assert "STORAGE_BACKEND=supabase_s3" in str(exc_local.value)

    # Setup isolated temporary local STORAGE_ROOT with 2 files + 1 missing DB ref
    (tmp_path / "originals").mkdir()
    (tmp_path / "assets").mkdir()
    (tmp_path / "originals" / "a1.pdf").write_bytes(b"%PDF-1.7 one")
    (tmp_path / "assets" / "img1.png").write_bytes(b"\x89PNGtwo")

    user = User.objects.create_user(email="miguser@example.com", password="Password123!")
    doc = Document.objects.create(
        owner=user,
        title="Mig Doc",
        original_storage_key="originals/a1.pdf",
        source_type="pdf",
    )
    UploadedAsset.objects.create(
        document=doc,
        owner=user,
        original_filename="missing.png",
        storage_key="assets/missing_on_disk.png",
    )

    fake_store, fake_client = _install_mock_supabase_store(monkeypatch)
    # Restore real _get_paginator + head_object behavior while keeping STORAGE_BACKEND=supabase_s3
    monkeypatch.setattr("apps.documents.management.commands.migrate_local_storage_to_supabase._get_s3_client_and_bucket", lambda: (fake_client, "docrift-private"))
    monkeypatch.setattr("apps.documents.management.commands.migrate_local_storage_to_supabase.list_objects", lambda: storage.list_objects())

    with override_settings(
        STORAGE_ROOT=tmp_path,
        STORAGE_BACKEND="supabase_s3",
        STORAGE_KEY_PREFIX="docrift-mig",
        SUPABASE_S3_ENDPOINT="https://proj.storage.supabase.co/storage/v1/s3",
        SUPABASE_S3_REGION="eu-west-1",
        SUPABASE_S3_ACCESS_KEY_ID="ak",
        SUPABASE_S3_SECRET_ACCESS_KEY="sk",
        SUPABASE_STORAGE_BUCKET="docrift-private",
    ):
        # 2. Dry-run: uploads nothing, reports 2 files + total_bytes + 1 missing DB source file
        dry_out = io.StringIO()
        call_command("migrate_local_storage_to_supabase", dry_run=True, stdout=dry_out)
        dry_txt = dry_out.getvalue()
        assert len(fake_store) == 0
        assert "would_upload=2" in dry_txt
        assert "missing_db_source_files=1" in dry_txt
        assert (tmp_path / "originals" / "a1.pdf").exists()

        # 3. Partial interrupted migration: pre-seed originals/a1.pdf with matching size -> only assets/img1.png uploaded
        fake_store["docrift-mig/originals/a1.pdf"] = (b"%PDF-1.7 one", "application/pdf", {})
        run_out = io.StringIO()
        call_command("migrate_local_storage_to_supabase", stdout=run_out)
        run_txt = run_out.getvalue()
        assert "uploaded=1" in run_txt
        assert "already_verified=1" in run_txt
        assert "docrift-mig/assets/img1.png" in fake_store
        # Source files are NEVER deleted
        assert (tmp_path / "originals" / "a1.pdf").exists()
        assert (tmp_path / "assets" / "img1.png").exists()

        # 4. Size mismatch protection skips without --overwrite
        fake_store["docrift-mig/assets/img1.png"] = (b"DIFF", "image/png", {})
        mismatch_out = io.StringIO()
        call_command("migrate_local_storage_to_supabase", stdout=mismatch_out)
        assert "size_mismatches=1" in mismatch_out.getvalue()
        assert fake_store["docrift-mig/assets/img1.png"][0] == b"DIFF"

        # 5. Simulated upload failure exits non-zero cleanly
        fake_client.put_object.side_effect = RuntimeError("network drop")
        with pytest.raises(CommandError):
            call_command("migrate_local_storage_to_supabase", overwrite=True, stdout=io.StringIO(), stderr=io.StringIO())


@pytest.mark.django_db
def test_strict_health_returns_503_when_queue_down(client):
    with override_settings(STORAGE_BACKEND="local"):
        with patch("config.urls._check_queue_health", return_value=("redis", False)):
            res = client.get("/api/health/?strict=1")
            assert res.status_code == 503
            assert res.json()["status"] == "degraded"
            assert res.json()["queue_ok"] is False


@pytest.mark.skipif(
    not all(
        os.environ.get(k, "").strip()
        for k in (
            "SUPABASE_S3_ENDPOINT",
            "SUPABASE_S3_REGION",
            "SUPABASE_S3_ACCESS_KEY_ID",
            "SUPABASE_S3_SECRET_ACCESS_KEY",
            "SUPABASE_STORAGE_BUCKET",
        )
    ),
    reason="Real Supabase S3 credentials not configured in environment",
)
def test_live_supabase_s3_roundtrip_when_configured():
    import httpx

    with override_settings(STORAGE_BACKEND="supabase_s3"):
        ok, backend = storage.check_storage_health()
        assert ok is True and backend == "supabase_s3"
        key, sha = storage.write_bytes("temp", ".txt", b"docrift-live-supabase-s3-verify")
        try:
            assert storage.storage_exists(key) is True
            assert storage.read_bytes(key) == b"docrift-live-supabase-s3-verify"
            meta = storage.get_object_metadata(key)
            assert meta["bucket"] == os.environ["SUPABASE_STORAGE_BUCKET"]
            assert meta["sha256"] == sha
            signed_url = storage.generate_signed_download_url(key, filename="live_diag.txt", content_type="text/plain")
            assert signed_url
            # Verify presigned URL works while unsigned URL is blocked (private bucket)
            dl_res = httpx.get(signed_url, timeout=15)
            assert dl_res.status_code == 200
            assert dl_res.content == b"docrift-live-supabase-s3-verify"
            unsigned_url = signed_url.split("?")[0]
            priv_res = httpx.get(unsigned_url, timeout=15)
            assert priv_res.status_code in {400, 401, 403, 404}
        finally:
            storage.delete_storage_key(key)
            assert storage.storage_exists(key) is False


def test_free_blueprint_zero_cost_and_paid_blueprint_preserved():
    from pathlib import Path

    import yaml

    repo_root = Path(__file__).resolve().parents[2]
    free_bp = (repo_root / "render.yaml").read_text(encoding="utf-8")
    paid_bp = (repo_root / "render.paid.yaml").read_text(encoding="utf-8")
    dockerfile = (repo_root / "backend" / "Dockerfile").read_text(encoding="utf-8")

    parsed_free = yaml.safe_load(free_bp)
    parsed_paid = yaml.safe_load(paid_bp)

    # Default render.yaml MUST strictly validate as $0/month Render Free Blueprint (no paid services, no preDeployCommand)
    assert len(parsed_free["services"]) == 1
    free_svc = parsed_free["services"][0]
    assert free_svc["name"] == "docrift-api"
    assert free_svc["type"] == "web"
    assert free_svc["runtime"] == "docker"
    assert free_svc["plan"] == "free"
    assert "preDeployCommand" not in free_svc
    assert "databases" not in parsed_free
    assert "preDeployCommand" not in free_bp
    assert "plan: standard" not in free_bp
    assert "plan: starter" not in free_bp
    assert "plan: basic-256mb" not in free_bp

    svc_env = {e["key"]: e.get("value") for e in free_svc["envVars"] if "key" in e}
    assert svc_env["WEB_CONCURRENCY"] == "1"
    assert svc_env["GUNICORN_THREADS"] == "2"
    assert svc_env["RUN_MIGRATIONS_ON_START"] == "true"

    shared_groups = {g["name"]: {v["key"]: v.get("value") for v in g["envVars"]} for g in parsed_free["envVarGroups"]}
    shared_env = shared_groups["docrift-shared-env"]
    assert shared_env["ASYNC_EXECUTION_MODE"] == "in_process"
    assert shared_env["EMAIL_TRANSPORT"] == "brevo_api"
    assert shared_env["STORAGE_BACKEND"] == "supabase_s3"
    assert shared_env["SUPABASE_STORAGE_BUCKET"] == "docrift-private"

    # Dockerfile startup migrations must run fail-fast BEFORE exec gunicorn (never flush/reset)
    assert "RUN_MIGRATIONS_ON_START" in dockerfile
    assert "set -e;" in dockerfile
    assert "python manage.py startup_prepare" in dockerfile
    assert dockerfile.index("startup_prepare") < dockerfile.index("exec gunicorn")
    assert "flush" not in dockerfile.lower() and "reset_db" not in dockerfile.lower()

    # Inactive paid blueprint retains original paid definitions cleanly
    assert "INACTIVE PAID REFERENCE BLUEPRINT" in paid_bp
    assert [s["name"] for s in parsed_paid["services"]] == ["docrift-api", "docrift-worker", "docrift-queue"]
    assert parsed_paid["databases"][0]["name"] == "docrift-db"
    assert parsed_paid["services"][0]["plan"] == "standard"


@pytest.mark.django_db(transaction=True)
def test_in_process_execution_locking_memory_error_and_stale_recovery():
    from datetime import timedelta

    from django.utils import timezone

    from apps.accounts.models import User
    from apps.ai.models import AIReview
    from apps.documents.models import Document, DocumentVersion
    from apps.exports.models import ExportJob
    from apps.processing.models import ProcessingJob
    from config.exceptions import DocuPolishError
    from services.async_runner import (
        dispatch_background_job,
        heavy_resource_guard,
        reconcile_stale_jobs,
        resolve_execution_mode,
        wait_for_in_process_jobs,
    )

    with override_settings(ASYNC_EXECUTION_MODE="invalid_mode"):
        with pytest.raises(DocuPolishError) as exc_mode:
            resolve_execution_mode()
        assert exc_mode.value.error_code == "invalid_async_execution_mode"

    # MemoryError inside heavy resource guard surfaces clean 503 DocuPolishError
    with pytest.raises(DocuPolishError) as exc_oom:
        with heavy_resource_guard("test_oom"):
            raise MemoryError("simulated 512MB RAM exhaustion")
    assert exc_oom.value.error_code == "memory_limit_exceeded"
    assert exc_oom.value.status_code == 503

    owner = User.objects.create_user(email="free-async@example.com", password="StrongPassword123!")
    doc = Document.objects.create(owner=owner, title="Free Mode Doc", status=Document.Status.PROCESSING)
    DocumentVersion.objects.create(
        document=doc,
        created_by=owner,
        version_number=1,
        content_json={"title": "Free Mode Doc", "blocks": [{"id": "b1", "type": "paragraph", "text": "Hello world"}]},
        content_hash="abc123",
    )

    # 1. Bounded thread-pool execution in in_process mode runs real ExportJob without Huey/Redis
    with override_settings(ASYNC_EXECUTION_MODE="in_process", ASYNC_IN_PROCESS_IMMEDIATE=False):
        assert resolve_execution_mode() == "in_process"
        ejob = ExportJob.objects.create(
            document=doc,
            owner=owner,
            version_number=1,
            export_format=ExportJob.Format.DOCX,
            status=ExportJob.Status.QUEUED,
        )
        from apps.exports.views import execute_export_job, run_export_job_task

        token = dispatch_background_job(
            "export",
            str(ejob.id),
            huey_task=run_export_job_task,
            executor_fn=execute_export_job,
        )
        assert token.startswith("in_process:export:")
        assert wait_for_in_process_jobs(timeout=10.0) is True
        ejob.refresh_from_db()
        assert ejob.status == ExportJob.Status.COMPLETED
        assert ejob.output_storage_key

        # 2. Pre-boot orphan & timeout recovery prevents stuck jobs on Render sleep/restart
        old_time = timezone.now() - timedelta(minutes=10)
        pjob = ProcessingJob.objects.create(
            document=doc,
            owner=owner,
            idempotency_key="orphan1",
            status=ProcessingJob.Status.RUNNING,
            created_at=old_time,
            started_at=old_time,
        )
        stuck_export = ExportJob.objects.create(
            document=doc,
            owner=owner,
            version_number=1,
            export_format=ExportJob.Format.PDF,
            status=ExportJob.Status.QUEUED,
            created_at=old_time,
        )
        orphan_review = AIReview.objects.create(
            document=doc,
            owner=owner,
            version_number=1,
            content_hash="abc123",
            status=AIReview.Status.RUNNING,
            created_at=old_time,
            started_at=old_time,
        )

        counts = reconcile_stale_jobs(
            document=doc,
            stale_seconds=60,
            boot_time=timezone.now(),
        )
        assert counts["processing"] == 1
        assert counts["exports"] == 1
        assert counts["ai_reviews"] == 1

        pjob.refresh_from_db()
        stuck_export.refresh_from_db()
        orphan_review.refresh_from_db()
        doc.refresh_from_db()
        assert pjob.status == ProcessingJob.Status.FAILED
        assert pjob.error_code == "job_interrupted"
        assert doc.status == Document.Status.FAILED
        assert stuck_export.status == ExportJob.Status.FAILED
        assert stuck_export.error_code == "export_interrupted"
        assert orphan_review.status == AIReview.Status.FAILED


@pytest.mark.django_db
def test_free_profile_production_readiness_diagnostics():
    from django.core.management.base import CommandError

    out = io.StringIO()
    with override_settings(
        DEBUG=False,
        SECRET_KEY="f" * 48,
        STORAGE_BACKEND="local",
        ASYNC_EXECUTION_MODE="in_process",
        REDIS_URL="",
        EMAIL_TRANSPORT="brevo_api",
        BREVO_API_KEY="xkeysib-test-placeholder",
        RAW_FROM_EMAIL="noreply@docrift.test",
    ):
        # Fails strict because local DB is sqlite3 and storage is local
        with pytest.raises(CommandError):
            call_command("check_production_readiness", profile="free", strict=True, stdout=out)
        txt = out.getvalue()
        assert "Deployment Profile      : free" in txt
        assert "Async Execution Mode    : in_process" in txt
        assert "Email Transport         : brevo_api (configured=True)" in txt
        assert txt.startswith("=== Docrift Production Readiness Diagnostics ===") or "Email Transport" in txt
        assert "REDIS_URL not configured" not in txt


@pytest.mark.django_db
def test_startup_prepare_postgres_advisory_lock_same_connection_timeout_and_failure(monkeypatch):
    from django.core.management.base import CommandError
    from django.db import DatabaseError

    from apps.documents.management.commands import startup_prepare as sp_mod

    class _RecordingCursor:
        def __init__(self, state):
            self.state = state
            self._last_row = None

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

        def execute(self, sql, params=None):
            conn_id = id(self.state["conn"])
            self.state["events"].append(("sql", conn_id, sql, tuple(params or ())))
            if "pg_try_advisory_lock" in sql:
                res = (
                    self.state["lock_sequence"].pop(0)
                    if self.state["lock_sequence"]
                    else self.state["default_lock_result"]
                )
                self._last_row = (res,)
                if res:
                    self.state["locked"] = True
            elif "pg_advisory_unlock" in sql:
                assert self.state["needs_rollback"] is False, "must rollback aborted txn before unlock"
                was_locked = self.state["locked"]
                self.state["locked"] = False
                self._last_row = (was_locked,)

        def fetchone(self):
            return self._last_row

    class _FakePgConnection:
        vendor = "postgresql"

        def __init__(self, lock_sequence, *, default_lock_result=True, needs_rollback=False):
            self.needs_rollback = needs_rollback
            self.state = {
                "conn": self,
                "events": [],
                "lock_sequence": list(lock_sequence),
                "default_lock_result": default_lock_result,
                "locked": False,
                "needs_rollback": needs_rollback,
            }
            self.connect_error = None

        def ensure_connection(self):
            if self.connect_error is not None:
                raise self.connect_error

        def cursor(self):
            self.state["needs_rollback"] = self.needs_rollback
            return _RecordingCursor(self.state)

        def rollback(self):
            self.needs_rollback = False
            self.state["needs_rollback"] = False

    # 1. Contention then acquisition + same connection preserved through migrate/seed/unlock
    pg_conn = _FakePgConnection([False, False, True])
    called_cmds = []

    def fake_call_command(name, *args, **kwargs):
        assert pg_conn.state["locked"] is True, f"{name} ran without holding advisory lock!"
        called_cmds.append((name, id(pg_conn)))

    monkeypatch.setattr(sp_mod, "connection", pg_conn)
    monkeypatch.setattr(sp_mod, "call_command", fake_call_command)
    monkeypatch.setattr(sp_mod.time, "sleep", lambda _s: None)

    out = io.StringIO()
    call_command("startup_prepare", lock_timeout=5.0, poll_interval=0.01, stdout=out)
    assert pg_conn.state["locked"] is False
    assert [c[0] for c in called_cmds] == ["migrate", "seed_docupolish", "seed_templates"]
    assert all(c[1] == id(pg_conn) for c in called_cmds)
    assert pg_conn.state["events"][0][2].startswith("SELECT pg_try_advisory_lock")
    assert pg_conn.state["events"][-1][2].startswith("SELECT pg_advisory_unlock")

    # 2. Lock timeout fails cleanly without running migrate/seeds and never calls unlock
    pg_timeout = _FakePgConnection([], default_lock_result=False)
    monkeypatch.setattr(sp_mod, "connection", pg_timeout)
    called_cmds.clear()
    ticks = iter([0.0, 0.01, 0.02, 0.05])
    monkeypatch.setattr(sp_mod.time, "monotonic", lambda: next(ticks, 1.0))

    with pytest.raises(CommandError) as exc_to:
        call_command("startup_prepare", lock_timeout=0.02, poll_interval=0.01, stdout=io.StringIO())
    assert "Timed out" in str(exc_to.value)
    assert called_cmds == []
    assert all("pg_advisory_unlock" not in e[2] for e in pg_timeout.state["events"])

    # 3. Migration failure rolls back aborted txn, releases advisory lock in finally, and fails non-zero
    pg_fail = _FakePgConnection([True], needs_rollback=True)
    monkeypatch.setattr(sp_mod, "connection", pg_fail)

    def failing_migrate(name, *args, **kwargs):
        if name == "migrate":
            raise RuntimeError("simulated migration failure")

    monkeypatch.setattr(sp_mod, "call_command", failing_migrate)
    with pytest.raises(CommandError) as exc_fail:
        call_command("startup_prepare", lock_timeout=2.0, stdout=io.StringIO())
    assert "Startup prepare failed" in str(exc_fail.value)
    assert pg_fail.state["locked"] is False
    assert pg_fail.needs_rollback is False
    assert any("pg_advisory_unlock" in e[2] for e in pg_fail.state["events"])

    # 4. Connection failure raises CommandError cleanly
    pg_down = _FakePgConnection([True])
    pg_down.connect_error = DatabaseError("connection refused")
    monkeypatch.setattr(sp_mod, "connection", pg_down)
    with pytest.raises(CommandError) as exc_conn:
        call_command("startup_prepare", lock_timeout=2.0, stdout=io.StringIO())
    assert "Cannot connect to PostgreSQL" in str(exc_conn.value)


@pytest.mark.django_db(transaction=True)
def test_startup_prepare_sqlite_concurrent_and_repeated_idempotent(monkeypatch):
    import threading
    import time

    from apps.documents.management.commands import startup_prepare as sp_mod

    timeline = []
    timeline_lock = threading.Lock()
    active = {"count": 0, "max_concurrent": 0}

    def tracked_call_command(name, *args, **kwargs):
        if name == "migrate":
            with timeline_lock:
                active["count"] += 1
                active["max_concurrent"] = max(active["max_concurrent"], active["count"])
                timeline.append(f"start:{threading.current_thread().name}")
            time.sleep(0.08)
            with timeline_lock:
                timeline.append(f"end:{threading.current_thread().name}")
                active["count"] -= 1

    monkeypatch.setattr(sp_mod, "call_command", tracked_call_command)

    errors = []

    def worker(idx):
        try:
            call_command("startup_prepare", lock_timeout=5.0, poll_interval=0.01, stdout=io.StringIO())
        except Exception as exc:
            errors.append(exc)

    t1 = threading.Thread(target=worker, args=(1,), name="w1")
    t2 = threading.Thread(target=worker, args=(2,), name="w2")
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    assert errors == []
    assert active["max_concurrent"] == 1
    assert len(timeline) == 4
    # Second caller could not start before first finished
    assert timeline[1].startswith("end:")

    # Repeated invocation stays cleanly idempotent
    call_command("startup_prepare", lock_timeout=5.0, stdout=io.StringIO())


@pytest.mark.django_db
def test_cors_preflight_and_csrf_for_vercel_production_and_git_preview_origins(settings, client):
    assert settings.MIDDLEWARE[0] == "corsheaders.middleware.CorsMiddleware"
    assert ".onrender.com" in settings.ALLOWED_HOSTS
    assert ".vercel.app" in settings.ALLOWED_HOSTS

    # Verify both primary Vercel domain and branch preview domain receive CORS + credentials headers
    for origin in (
        "https://docrift-frontend.vercel.app",
        "https://docrift-frontend-git-main-aarush01.vercel.app",
    ):
        res = client.options(
            "/api/auth/register/",
            HTTP_ORIGIN=origin,
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type,x-csrftoken",
        )
        assert res.status_code == 200
        assert res.headers.get("Access-Control-Allow-Origin") == origin
        assert res.headers.get("Access-Control-Allow-Credentials") == "true"

    # Untrusted external origin must NOT receive Access-Control-Allow-Origin
    untrusted = client.options(
        "/api/auth/register/",
        HTTP_ORIGIN="https://evil.example.com",
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
    )
    assert untrusted.headers.get("Access-Control-Allow-Origin") is None
    assert "POST" in settings.CORS_ALLOW_METHODS
    assert "x-csrftoken" in [h.lower() for h in settings.CORS_ALLOW_HEADERS]
    assert "x-request-id" in [h.lower() for h in settings.CORS_ALLOW_HEADERS]

    # Verify both root and frontend vercel.json contain /api/(.*) proxy and /(.*) SPA fallback
    import json
    from pathlib import Path

    repo_root = Path(__file__).resolve().parents[2]
    for cfg_path in (repo_root / "vercel.json", repo_root / "frontend" / "vercel.json"):
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        assert cfg["rewrites"][0]["source"] == "/api/(.*)"
        assert cfg["rewrites"][0]["destination"].endswith("/api/$1")
        assert cfg["rewrites"][1] == {"source": "/(.*)", "destination": "/index.html"}
