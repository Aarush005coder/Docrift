"""Diagnostic management command verifying Docrift readiness cleanly without exposing secrets."""

from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection

from apps.accounts.otp_service import get_email_config_diagnostics, resolve_email_transport
from config.exceptions import DocuPolishError
from config.urls import _check_queue_health, is_libreoffice_available, is_mermaid_cli_available
from providers.openrouter import APPROVED_FREE_MODELS
from services.async_runner import resolve_execution_mode
from services.extraction.extractor import is_docx_parser_available
from services.extraction.pdf_extractor import get_tesseract_diagnostics, is_pdf_extractor_available
from services.storage import (
    _resolve_supabase_config,
    check_storage_health,
    delete_storage_key,
    diagnose_storage_health,
    generate_signed_download_url,
    get_object_metadata,
    read_bytes,
    resolve_storage_backend,
    write_bytes,
)


class Command(BaseCommand):
    help = "Verify deployment readiness (free $0 or paid multi-container profile) without exposing secrets."

    def add_arguments(self, parser) -> None:  # type: ignore[no-untyped-def]
        parser.add_argument(
            "--strict",
            action="store_true",
            help="Fail with non-zero exit code if blockers for the selected deployment profile remain.",
        )
        parser.add_argument(
            "--profile",
            choices=["auto", "free", "paid"],
            default="auto",
            help="Deployment profile to validate ('auto', 'free' for $0/month Render Free, or 'paid').",
        )
        parser.add_argument(
            "--test-storage-roundtrip",
            action="store_true",
            help="Upload a temporary test object, verify download, metadata & presigned URL, and delete it cleanly.",
        )

    def handle(self, *args, **options) -> None:  # type: ignore[no-untyped-def]
        strict = bool(options.get("strict"))
        test_roundtrip = bool(options.get("test_storage_roundtrip"))
        requested_profile = str(options.get("profile") or "auto").strip().lower()

        local_dev_warnings: list[str] = []
        missing_prod_config: list[str] = []
        runtime_failures: list[str] = []
        optional_notices: list[str] = []

        try:
            async_mode = resolve_execution_mode()
        except DocuPolishError as exc:
            async_mode = str(getattr(settings, "ASYNC_EXECUTION_MODE", "invalid"))
            runtime_failures.append(exc.user_message)

        profile = (
            ("free" if async_mode == "in_process" and not str(getattr(settings, "REDIS_URL", "") or "").strip() else "paid")
            if requested_profile == "auto"
            else requested_profile
        )

        secret_ok = (
            getattr(settings, "SECRET_KEY", "") != "dev-insecure-only-override-in-env"
            and len(str(getattr(settings, "SECRET_KEY", ""))) >= 32
        )
        debug_off = not bool(settings.DEBUG)
        if not debug_off:
            local_dev_warnings.append("DJANGO_DEBUG is True (local development mode)")
        if not secret_ok:
            missing_prod_config.append("DJANGO_SECRET_KEY is placeholder or < 32 chars")

        db_cfg = settings.DATABASES["default"]
        db_engine = str(db_cfg.get("ENGINE") or "")
        db_host = str(db_cfg.get("HOST") or "").strip().lower()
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
        elif db_host.startswith("db.") and db_host.endswith(".supabase.co"):
            optional_notices.append(
                "Supabase direct DB host (db.*.supabase.co) is IPv6-only on Free tier; "
                "use Supavisor Session Pooler (*.pooler.supabase.com:5432) from Render IPv4."
            )

        queue_backend, queue_ok = _check_queue_health()
        if profile == "paid":
            if queue_backend != "redis":
                missing_prod_config.append("REDIS_URL not configured (paid multi-container profile requires RedisHuey)")
            elif not queue_ok:
                runtime_failures.append("Redis / Key Value ping failed")
        else:
            if async_mode != "in_process":
                optional_notices.append(
                    f"Free profile normally sets ASYNC_EXECUTION_MODE=in_process (currently '{async_mode}')"
                )
            elif not queue_ok:
                runtime_failures.append("Queue health check failed")

        supa_endpoint, supa_region, supa_access, supa_secret, supa_bucket = _resolve_supabase_config()
        storage_diag = diagnose_storage_health()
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
                runtime_failures.append(
                    f"Supabase S3 bucket head_bucket check failed "
                    f"(http_status={storage_diag.get('http_status')}, code={storage_diag.get('error_code') or 'unknown'})"
                )

        lo_ok = is_libreoffice_available()
        if not lo_ok:
            runtime_failures.append("LibreOffice headless binary unavailable")

        mmdc_ok = is_mermaid_cli_available()
        if not mmdc_ok:
            optional_notices.append("Mermaid CLI (mmdc) not installed; Python diagram fallback active")

        tess = get_tesseract_diagnostics()
        if not (tess["tesseract_available"] and tess["eng_available"] and tess["hin_available"]):
            runtime_failures.append("Tesseract OCR with eng and hin models is incomplete")

        try:
            email_transport = resolve_email_transport()
        except DocuPolishError as exc:
            email_transport = "invalid"
            runtime_failures.append(exc.user_message)

        email_diag = get_email_config_diagnostics(email_transport if email_transport != "invalid" else None)
        brevo_api_ok = email_diag["brevo_api_configured"]
        brevo_smtp_ok = email_diag["smtp_configured"]
        if email_transport == "brevo_api":
            email_ok = brevo_api_ok
            if not email_ok:
                missing_list = ", ".join(email_diag["missing_fields"]) or "BREVO_API_KEY / DEFAULT_FROM_EMAIL"
                missing_prod_config.append(
                    f"Brevo HTTPS API credentials incomplete (missing: {missing_list}; "
                    f"BREVO_API_KEY set={email_diag['brevo_api_key_present']}, "
                    f"sender set={email_diag['resolved_sender_email_present']})"
                )
        elif email_transport == "smtp":
            email_ok = brevo_smtp_ok
            if not email_ok:
                missing_prod_config.append("Brevo SMTP credentials not configured")
            elif profile == "free":
                optional_notices.append(
                    "SMTP ports 25/465/587 are blocked on Render Free web services; set EMAIL_TRANSPORT=brevo_api & BREVO_API_KEY."
                )
        else:
            email_ok = False

        or_model = str(getattr(settings, "OPENROUTER_MODEL", "") or "").strip()
        or_allowlisted = (not getattr(settings, "OPENROUTER_ENABLED", False)) or (or_model in APPROVED_FREE_MODELS)
        if not or_allowlisted:
            runtime_failures.append("Configured OpenRouter model is not on free-only allowlist")

        self.stdout.write("=== Docrift Production Readiness Diagnostics ===")
        self.stdout.write(f"Deployment Profile      : {profile}")
        self.stdout.write(f"DEBUG disabled          : {debug_off}")
        self.stdout.write(f"Strong SECRET_KEY       : {secret_ok}")
        self.stdout.write(f"Database                : {db_engine} (ok={db_ok})")
        self.stdout.write(f"Async Execution Mode    : {async_mode}")
        self.stdout.write(f"Queue Backend           : {queue_backend} (ok={queue_ok})")
        self.stdout.write(f"Storage Backend         : {storage_mode} / active={storage_backend} (ok={storage_ok})")
        self.stdout.write(f"Supabase S3 Endpoint    : {'configured' if bool(supa_endpoint) else 'missing'}")
        self.stdout.write(f"Supabase S3 Region      : {supa_region or 'missing'}")
        self.stdout.write(f"Supabase Storage Bucket : {supa_bucket or 'missing'}")
        self.stdout.write(f"Supabase Access Key Set : {bool(supa_access)}")
        self.stdout.write(f"Supabase Secret Key Set : {bool(supa_secret)}")
        self.stdout.write(f"LibreOffice PDF engine  : {lo_ok}")
        self.stdout.write(f"PDF Extractor (pypdf)   : {is_pdf_extractor_available()}")
        self.stdout.write(f"DOCX Parser             : {is_docx_parser_available()}")
        self.stdout.write(f"Mermaid CLI (optional)  : {mmdc_ok}")
        self.stdout.write(
            f"Tesseract OCR           : {tess['tesseract_available']} (eng={tess['eng_available']}, hin={tess['hin_available']}, osd={tess['osd_available']})"
        )
        self.stdout.write(f"Email Transport         : {email_transport} (configured={email_ok})")
        self.stdout.write(f"BREVO_API_KEY Set       : {email_diag['brevo_api_key_present']}")
        self.stdout.write(f"DEFAULT_FROM_EMAIL Set  : {email_diag['default_from_email_present']}")
        self.stdout.write(f"BREVO_SENDER_EMAIL Set  : {email_diag['brevo_sender_email_present']}")
        self.stdout.write(f"Resolved Sender Set     : {email_diag['resolved_sender_email_present']}")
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
