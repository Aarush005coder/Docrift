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

from config.middleware import get_current_request_id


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


@api_view(["GET"])
@permission_classes([AllowAny])
def health_view(request: Request) -> Response:
    """Return service, database, and external capability health without leaking secrets."""
    db_ok = True
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:
        db_ok = False

    return Response(
        {
            "status": "ok" if db_ok else "degraded",
            "database": "ok" if db_ok else "error",
            "libreoffice_available": is_libreoffice_available(),
            "ollama_enabled": bool(settings.OLLAMA_ENABLED),
            "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
        }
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
