"""Diagnostic management command verifying Docrift production readiness without exposing secrets."""

from __future__ import annotations

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection

from config.urls import _check_queue_health, is_libreoffice_available, is_mermaid_cli_available
from providers.openrouter import APPROVED_FREE_MODELS
from services.extraction.pdf_extractor import get_tesseract_diagnostics
from services.storage import check_storage_health


class Command(BaseCommand):
    help = "Verify production readiness: settings, PostgreSQL, Redis/Huey, R2/S3 storage, Tesseract, LibreOffice, Brevo & OpenRouter."

    def add_arguments(self, parser) -> None:  # type: ignore[no-untyped-def]
        parser.add_argument(
            "--strict",
            action="store_true",
            help="Fail with non-zero exit code if production blockers (PostgreSQL, Redis, Object Storage, DEBUG=True) remain.",
        )

    def handle(self, *args, **options) -> None:  # type: ignore[no-untyped-def]
        strict = bool(options.get("strict"))
        blockers: list[str] = []

        secret_ok = (
            getattr(settings, "SECRET_KEY", "") != "dev-insecure-only-override-in-env"
            and len(str(getattr(settings, "SECRET_KEY", ""))) >= 32
        )
        debug_off = not bool(settings.DEBUG)
        if not debug_off:
            blockers.append("DJANGO_DEBUG is True")
        if not secret_ok:
            blockers.append("DJANGO_SECRET_KEY is placeholder or < 32 chars")

        db_engine = str(settings.DATABASES["default"].get("ENGINE") or "")
        is_pg = "postgresql" in db_engine
        db_ok = True
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except Exception as exc:
            db_ok = False
            blockers.append(f"Database unreachable ({type(exc).__name__})")
        if not is_pg:
            blockers.append(f"Database engine is not PostgreSQL ({db_engine})")

        queue_backend, queue_ok = _check_queue_health()
        if queue_backend != "redis":
            blockers.append("REDIS_URL not configured (falling back to SqliteHuey)")
        elif not queue_ok:
            blockers.append("Redis / Render Key Value connection failed")

        storage_ok, storage_backend = check_storage_health()
        if storage_backend != "r2_s3":
            blockers.append("STORAGE_BACKEND is local (ephemeral in container deploys)")
        elif not storage_ok:
            blockers.append("R2 / S3 object storage bucket unreachable")

        lo_ok = is_libreoffice_available()
        if not lo_ok:
            blockers.append("LibreOffice headless binary unavailable")

        tess = get_tesseract_diagnostics()
        if not (tess["tesseract_available"] and tess["eng_available"] and tess["hin_available"]):
            blockers.append("Tesseract OCR with eng and hin models is incomplete")

        brevo_ok = bool(getattr(settings, "BREVO_SMTP_LOGIN", "")) and bool(
            getattr(settings, "BREVO_SMTP_KEY", "")
        )
        if not brevo_ok:
            blockers.append("Brevo SMTP credentials not configured")

        or_model = str(getattr(settings, "OPENROUTER_MODEL", "") or "").strip()
        or_allowlisted = (not getattr(settings, "OPENROUTER_ENABLED", False)) or (or_model in APPROVED_FREE_MODELS)
        if not or_allowlisted:
            blockers.append("Configured OpenRouter model is not on free-only allowlist")

        self.stdout.write("=== Docrift Production Readiness Diagnostics ===")
        self.stdout.write(f"DEBUG disabled          : {debug_off}")
        self.stdout.write(f"Strong SECRET_KEY       : {secret_ok}")
        self.stdout.write(f"Database                : {db_engine} (ok={db_ok})")
        self.stdout.write(f"Huey Queue              : {queue_backend} (ok={queue_ok})")
        self.stdout.write(f"Storage Backend         : {storage_backend} (ok={storage_ok})")
        self.stdout.write(f"LibreOffice PDF engine  : {lo_ok}")
        self.stdout.write(f"Mermaid CLI (optional)  : {is_mermaid_cli_available()}")
        self.stdout.write(
            f"Tesseract OCR           : {tess['tesseract_available']} (eng={tess['eng_available']}, hin={tess['hin_available']}, osd={tess['osd_available']})"
        )
        self.stdout.write(f"Brevo SMTP configured   : {brevo_ok}")
        self.stdout.write(
            f"OpenRouter Free-Only    : enabled={bool(settings.OPENROUTER_ENABLED)}, allowlisted={or_allowlisted}"
        )
        self.stdout.write(f"Allowed Hosts count     : {len(settings.ALLOWED_HOSTS)}")
        self.stdout.write(f"CORS Origins count      : {len(settings.CORS_ALLOWED_ORIGINS)}")

        if blockers:
            self.stdout.write(self.style.WARNING("Production blockers / warnings:"))
            for b in blockers:
                self.stdout.write(f"  - {b}")
            if strict:
                raise CommandError("Strict production readiness checks failed.")
        else:
            self.stdout.write(self.style.SUCCESS("All production readiness checks passed cleanly."))
