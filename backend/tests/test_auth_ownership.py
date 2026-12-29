"""Auth and strict ownership isolation tests."""

from __future__ import annotations

import re
from typing import Any

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_register_login_me_logout_flow(settings: Any) -> None:
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    mail.outbox = []
    client = APIClient()
    reg = client.post(
        "/api/auth/register/",
        {
            "email": "Alice@Example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "full_name": "Alice",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    assert reg.json()["requires_verification"] is True
    assert client.get("/api/auth/me/").status_code in (401, 403)

    unverified_login = client.post(
        "/api/auth/login/",
        {"email": "alice@example.com", "password": "StrongPassword123!"},
        format="json",
    )
    assert unverified_login.status_code == 403
    assert unverified_login.json()["code"] == "email_not_verified"

    assert len(mail.outbox) == 1
    otp_match = re.search(r"\b(\d{6})\b", str(mail.outbox[0].body))
    assert otp_match is not None

    verify = client.post(
        "/api/auth/verify-otp/",
        {"email": "alice@example.com", "otp": otp_match.group(1), "purpose": "register"},
        format="json",
    )
    assert verify.status_code == 200
    assert verify.json()["verified"] is True
    assert verify.json()["user"]["email"] == "alice@example.com"
    assert verify.json()["user"]["email_verified"] is True

    me = client.get("/api/auth/me/")
    assert me.status_code == 200
    assert me.json()["user"]["full_name"] == "Alice"

    out = client.post("/api/auth/logout/")
    assert out.status_code == 204
    assert client.get("/api/auth/me/").status_code in (401, 403)

    bad = client.post(
        "/api/auth/login/",
        {"email": "alice@example.com", "password": "WrongPassword123!"},
        format="json",
    )
    assert bad.status_code == 401
    assert bad.json()["code"] == "invalid_credentials"

    ok = client.post(
        "/api/auth/login/",
        {"email": "alice@example.com", "password": "StrongPassword123!", "remember_me": True},
        format="json",
    )
    assert ok.status_code == 200


@pytest.mark.django_db
def test_user_a_cannot_access_user_b_document_or_assets() -> None:
    user_a = User.objects.create_user(email="a@example.com", password="StrongPassword123!")
    user_b = User.objects.create_user(email="b@example.com", password="StrongPassword123!")

    client_a = APIClient()
    client_a.force_authenticate(user=user_a)
    create_res = client_a.post("/api/documents/", {"use_sample": True}, format="json")
    assert create_res.status_code == 201
    doc_id = create_res.json()["document"]["id"]

    client_b = APIClient()
    client_b.force_authenticate(user=user_b)
    assert client_b.get(f"/api/documents/{doc_id}/").status_code == 403
    assert client_b.patch(f"/api/documents/{doc_id}/", {"title": "Hack"}, format="json").status_code == 403
    assert client_b.delete(f"/api/documents/{doc_id}/").status_code == 403
    assert client_b.post(f"/api/documents/{doc_id}/duplicate/").status_code == 403
    assert client_b.get("/api/documents/").json()["count"] == 0
