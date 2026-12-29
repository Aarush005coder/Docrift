"""Smoke test for /api/health/ and error envelope."""

from __future__ import annotations

import pytest
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_health_endpoint_returns_ok() -> None:
    client = APIClient()
    res = client.get("/api/health/")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["database"] == "ok"
    assert "libreoffice_available" in data
    assert isinstance(data["openrouter_enabled"], bool)
    assert "X-Request-ID" in res.headers


@pytest.mark.django_db
def test_unauthenticated_endpoint_uses_standard_error_envelope() -> None:
    client = APIClient()
    res = client.get("/api/documents/")
    # Even before documents URLs are wired or once wired, verify error format on 404/403
    if res.status_code >= 400:
        body = res.json()
        assert {"code", "message", "details", "request_id"}.issubset(body.keys())
