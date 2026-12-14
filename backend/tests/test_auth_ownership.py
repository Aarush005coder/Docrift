"""Auth and strict ownership isolation tests."""

from __future__ import annotations

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_register_login_me_logout_flow() -> None:
    client = APIClient()
    reg = client.post(
        "/api/auth/register/",
        {"email": "Alice@Example.com", "password": "StrongPassword123!", "full_name": "Alice"},
        format="json",
    )
    assert reg.status_code == 201
    assert reg.json()["user"]["email"] == "alice@example.com"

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
        {"email": "alice@example.com", "password": "StrongPassword123!"},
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
