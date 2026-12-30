"""Diagnostic management command verifying Docrift production readiness without exposing secrets."""

from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection

from config.exceptions import DocuPolishError
from config.urls import _check_queue_health, is_libreoffice_available, is_mermaid_cli_available
from providers.openrouter import APPROVED_FREE_MODELS
from services.extraction.pdf_extractor import get_tesseract_diagnostics
from services.storage import (
    _resolve_supabase_config,
    check_storage_health,
    delete_storage_key,
    generate_signed_download_url,
    get_object_metadata,
    read_bytes,
    resolve_storage_backend,
    write_bytes,
)


class Command(BaseCommand):
    help = "Verify production readiness: settings, PostgreSQL, Redis/Huey, Supabase S3 storage, Tesseract, LibreOffice, Brevo & OpenRouter."

    def add_arguments(self, parser) -> None:  # type: ignore[no-untyped-def]
        parser.add_argument(
            "--strict",
            action="store_true",
            help="Fail with non-zero exit code if production blockers (PostgreSQL, Redis, Supabase S3, DEBUG=True) remain.",
        )
        parser.add_argument(
            "--test-storage-roundtrip",
            action="store_true",
            help="Upload a temporary test object, verify download, metadata & presigned URL, and delete it cleanly.",
        )

    def handle(self, *args, **options) -> None:  # type: ignore[no-untyped-def]
        strict = bool(options.get("strict"))
        test_roundtrip = bool(options.get("test_storage_roundtrip"))

        local_dev_warnings: list[str] = []
        missing_prod_config: list[str] = []
        runtime_failures: list[str] = []
        optional_notices: list[str] = []

        secret_ok = (
            getattr(settings, "SECRET_KEY", "") != "dev-insecure-only-override-in-env"
            and len(str(getattr(settings, "SECRET_KEY", ""))) >= 32
        )
        debug_off = not bool(settings.DEBUG)
        if not debug_off:
            local_dev_warnings.append("DJANGO_DEBUG is True (local development mode)")
        if not secret_ok:
            missing_prod_config.append("DJANGO_SECRET_KEY is placeholder or < 32 chars")

        db_engine = str(settings.DATABASES["default"].get("ENGINE") or "")
        is_pg = "postgresql" in db_engine
        db_ok = True
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except Exception as exc:
            db_ok = False
            runtime_failures.append(f"Database unreachable ({type(exc).__name__})")
        if not is_pg:
            missing_prod_config.append(f"Database engine is '{db_engine}' (PostgreSQL required in production)")

        queue_backend, queue_ok = _check_queue_health()
        if queue_backend != "redis":
            missing_prod_config.append("REDIS_URL not configured (using SqliteHuey locally)")
        elif not queue_ok:
            runtime_failures.append("Redis / Render Key Value ping failed")

        supa_endpoint, supa_region, supa_access, supa_secret, supa_bucket = _resolve_supabase_config()
        storage_backend = "invalid"
        storage_ok = False
        try:
            storage_mode = resolve_storage_backend()
        except DocuPolishError as exc:
            storage_mode = str(getattr(settings, "STORAGE_BACKEND", "invalid") or "invalid")
            runtime_failures.append(exc.user_message)
        else:
            storage_ok, storage_backend = check_storage_health()
            if storage_mode != "supabase_s3":
                missing_prod_config.append(
                    f"STORAGE_BACKEND is '{storage_mode}' (Supabase S3 roundtrip skipped; set 'supabase_s3' for production)"
                )
            elif not all((supa_endpoint, supa_region, supa_access, supa_secret, supa_bucket)):
                missing_prod_config.append("Supabase S3 endpoint/region/bucket/credentials are incomplete")
            elif not storage_ok:
                runtime_failures.append("Supabase S3 bucket head_bucket check failed")

        lo_ok = is_libreoffice_available()
        if not lo_ok:
            runtime_failures.append("LibreOffice headless binary unavailable")

        mmdc_ok = is_mermaid_cli_available()
        if not mmdc_ok:
            optional_notices.append("Mermaid CLI (mmdc) not installed; Python diagram fallback active")

        tess = get_tesseract_diagnostics()
        if not (tess["tesseract_available"] and tess["eng_available"] and tess["hin_available"]):
            runtime_failures.append("Tesseract OCR with eng and hin models is incomplete")

        brevo_ok = bool(getattr(settings, "BREVO_SMTP_LOGIN", "")) and bool(
            getattr(settings, "BREVO_SMTP_KEY", "")
        )
        if not brevo_ok:
            missing_prod_config.append("Brevo SMTP credentials not configured")

        or_model = str(getattr(settings, "OPENROUTER_MODEL", "") or "").strip()
        or_allowlisted = (not getattr(settings, "OPENROUTER_ENABLED", False)) or (or_model in APPROVED_FREE_MODELS)
        if not or_allowlisted:
            runtime_failures.append("Configured OpenRouter model is not on free-only allowlist")

        self.stdout.write("=== Docrift Production Readiness Diagnostics ===")
        self.stdout.write(f"DEBUG disabled          : {debug_off}")
        self.stdout.write(f"Strong SECRET_KEY       : {secret_ok}")
        self.stdout.write(f"Database                : {db_engine} (ok={db_ok})")
        self.stdout.write(f"Huey Queue              : {queue_backend} (ok={queue_ok})")
        self.stdout.write(f"Storage Backend         : {storage_mode} / active={storage_backend} (ok={storage_ok})")
        self.stdout.write(f"Supabase S3 Endpoint    : {'configured' if bool(supa_endpoint) else 'missing'}")
        self.stdout.write(f"Supabase S3 Region      : {supa_region or 'missing'}")
        self.stdout.write(f"Supabase Storage Bucket : {supa_bucket or 'missing'}")
        self.stdout.write(f"Supabase Access Key Set : {bool(supa_access)}")
        self.stdout.write(f"Supabase Secret Key Set : {bool(supa_secret)}")
        self.stdout.write(f"LibreOffice PDF engine  : {lo_ok}")
        self.stdout.write(f"Mermaid CLI (optional)  : {mmdc_ok}")
        self.stdout.write(
            f"Tesseract OCR           : {tess['tesseract_available']} (eng={tess['eng_available']}, hin={tess['hin_available']}, osd={tess['osd_available']})"
        )
        self.stdout.write(f"Brevo SMTP configured   : {brevo_ok}")
        self.stdout.write(
            f"OpenRouter Free-Only    : enabled={bool(settings.OPENROUTER_ENABLED)}, allowlisted={or_allowlisted}"
        )
        self.stdout.write(f"Allowed Hosts count     : {len(settings.ALLOWED_HOSTS)}")
        self.stdout.write(f"CORS Origins count      : {len(settings.CORS_ALLOWED_ORIGINS)}")

        if test_roundtrip or (strict and storage_mode == "supabase_s3" and storage_ok):
            if storage_mode != "supabase_s3":
                self.stdout.write(
                    "Supabase S3 Roundtrip   : SKIPPED (active backend is 'local'; local filesystem write is not counted as Supabase proof)"
                )
            elif not storage_ok:
                self.stdout.write("Supabase S3 Roundtrip   : FAIL (bucket unreachable)")
                runtime_failures.append("Supabase S3 roundtrip skipped/failed because bucket check failed")
            else:
                payload = b"docrift-supabase-roundtrip-check"
                expected_sha = hashlib.sha256(payload).hexdigest()
                temp_key = ""
                try:
                    temp_key, actual_sha = write_bytes("temp", ".txt", payload)
                    downloaded = read_bytes(temp_key)
                    meta = get_object_metadata(temp_key)
                    signed = generate_signed_download_url(temp_key, filename="diag.txt", content_type="text/plain")
                    roundtrip_ok = (
                        actual_sha == expected_sha
                        and downloaded == payload
                        and meta.get("content_length") == len(payload)
                        and bool(signed)
                    )
                    self.stdout.write(f"Supabase S3 Roundtrip   : {'PASS' if roundtrip_ok else 'FAIL'}")
                    if not roundtrip_ok:
                        runtime_failures.append("Supabase S3 upload/download/metadata verification failed")
                except Exception as exc:
                    self.stdout.write(f"Supabase S3 Roundtrip   : FAIL ({type(exc).__name__})")
                    runtime_failures.append(f"Supabase S3 roundtrip failed ({type(exc).__name__})")
                finally:
                    if temp_key:
                        delete_storage_key(temp_key)

        if local_dev_warnings:
            self.stdout.write("Local development warnings:")
            for item in local_dev_warnings:
                self.stdout.write(f"  - {item}")
        if missing_prod_config:
            self.stdout.write(self.style.WARNING("Missing production configuration:"))
            for item in missing_prod_config:
                self.stdout.write(f"  - {item}")
        if runtime_failures:
            self.stdout.write(self.style.ERROR("Runtime failures:"))
            for item in runtime_failures:
                self.stdout.write(f"  - {item}")
        if optional_notices:
            self.stdout.write("Optional notices:")
            for item in optional_notices:
                self.stdout.write(f"  - {item}")

        if strict and (local_dev_warnings or missing_prod_config or runtime_failures):
            raise CommandError("Strict production readiness checks failed.")
        if not (local_dev_warnings or missing_prod_config or runtime_failures):
            self.stdout.write(self.style.SUCCESS("All production readiness checks passed cleanly."))
