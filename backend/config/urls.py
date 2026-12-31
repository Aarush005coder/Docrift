"""Root URL configuration and health check endpoint."""

from __future__ import annotations

import shutil
from pathlib import Path

from django.conf import settings
from django.contrib import admin
from django.db import connection
from django.http import HttpRequest, JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.otp_service import get_email_config_diagnostics
from config.middleware import get_current_request_id
from services.extraction.extractor import is_docx_parser_available
from services.extraction.pdf_extractor import (
    get_available_tesseract_languages,
    is_pdf_extractor_available,
    resolve_tesseract_cmd,
)
from services.storage import check_storage_health


def api_not_found_view(request: HttpRequest, exception: Exception | None = None) -> JsonResponse:
    return JsonResponse(
        {
            "code": "not_found",
            "message": "The requested API endpoint was not found.",
            "details": {},
            "request_id": get_current_request_id(),
        },
        status=404,
    )


handler404 = "config.urls.api_not_found_view"


def is_libreoffice_available() -> bool:
    configured = getattr(settings, "LIBREOFFICE_PATH", "")
    if configured and Path(configured).exists():
        return True
    return shutil.which("soffice") is not None or shutil.which("libreoffice") is not None


def is_mermaid_cli_available() -> bool:
    configured = getattr(settings, "MERMAID_CLI_PATH", "")
    if configured and Path(configured).exists():
        return True
    return shutil.which("mmdc") is not None


def _check_queue_health() -> tuple[str, bool]:
    from services.async_runner import resolve_execution_mode

    mode = resolve_execution_mode()
    if mode == "in_process":
        return "in_process", True
    redis_url = str(getattr(settings, "REDIS_URL", "") or "").strip()
    if not redis_url or getattr(settings, "TESTING", False):
        return "sqlite", True
    try:
        import redis

        client = redis.from_url(redis_url, socket_connect_timeout=2, socket_timeout=2)
        return "redis", bool(client.ping())
    except Exception:
        return "redis", False


@api_view(["GET"])
@permission_classes([AllowAny])
def health_view(request: Request) -> Response:
    """Return service, database, queue, storage, and capability health without leaking secrets."""
    db_ok = True
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:
        db_ok = False

    queue_backend, queue_ok = _check_queue_health()
    storage_ok, storage_backend = check_storage_health()
    email_diag = get_email_config_diagnostics()
    overall_ok = db_ok and queue_ok and storage_ok
    strict_mode = request.query_params.get("strict") == "1"

    payload: dict[str, object] = {
        "status": "ok" if overall_ok else "degraded",
        "database": "ok" if db_ok else "error",
        "queue_backend": queue_backend,
        "queue_ok": queue_ok,
        "storage_backend": storage_backend,
        "storage_ok": storage_ok,
        "email_transport": email_diag["email_transport"],
        "email_configured": email_diag["email_configured"],
        "brevo_api_key_set": email_diag["brevo_api_key_present"],
        "default_from_email_set": email_diag["resolved_sender_email_present"],
        "libreoffice_available": is_libreoffice_available(),
        "mermaid_cli_available": is_mermaid_cli_available(),
        "pdf_extractor_available": is_pdf_extractor_available(),
        "docx_parser_available": is_docx_parser_available(),
        "tesseract_available": resolve_tesseract_cmd() is not None,
        "ocr_languages": [l for l in get_available_tesseract_languages() if l != "osd"],
        "ollama_enabled": bool(settings.OLLAMA_ENABLED),
        "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
    }

    return Response(
        payload,
        status=200 if (overall_ok or not strict_mode) else 503,
    )


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health_view, name="api-health"),
    path("api/schema/", SpectacularAPIView.as_view(), name="api-schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs"),
    path("api/", include("apps.accounts.urls")),
    path("api/", include("apps.documents.urls")),
    path("api/", include("apps.processing.urls")),
    path("api/", include("apps.ai.urls")),
    path("api/", include("apps.visuals.urls")),
    path("api/", include("apps.editor.urls")),
    path("api/", include("apps.exports.urls")),
]
