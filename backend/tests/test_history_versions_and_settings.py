"""Backend tests for persistent user history, version diff/restore, concurrency, and dark mode settings."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User, UserPreference
from apps.documents.models import ActivityLog, Document, DocumentVersion
from apps.exports.models import ExportJob


def _create_verified_user(email: str, password: str = "StrongPassword123!") -> User:
    user = User.objects.create_user(
        email=email,
        password=password,
        full_name="History Tester",
        is_active=True,
        email_verified=True,
    )
    UserPreference.objects.create(user=user)
    return user


@pytest.mark.django_db
def test_persistent_history_last_opened_and_strict_owner_isolation(settings: Any, tmp_path: Any) -> None:
    settings.STORAGE_ROOT = tmp_path
    user_a = _create_verified_user("history-a@example.com")
    user_b = _create_verified_user("history-b@example.com")

    client_a = APIClient()
    assert client_a.post(
        "/api/auth/login/",
        {"email": "history-a@example.com", "password": "StrongPassword123!"},
        format="json",
    ).status_code == 200

    # Create sample document
    create_res = client_a.post("/api/documents/", {"use_sample": True, "title": "Q4 Energy Audit"}, format="json")
    assert create_res.status_code == 201
    doc_id = create_res.json()["document"]["id"]
    assert create_res.json()["document"]["last_opened_at"] is not None

    # Fetch content -> updates last_opened_at
    content_res = client_a.get(f"/api/documents/{doc_id}/content/")
    assert content_res.status_code == 200
    payload = content_res.json()
    content = dict(payload["content_json"])
    assert payload["last_opened_at"] is not None

    # Manual text edit
    edited_blocks = list(content["blocks"])
    edited_blocks.append(
        {
            "id": str(uuid.uuid4()),
            "type": "paragraph",
            "text": "Private paragraph content that must never leak into activity logs.",
            "origin": "user",
        }
    )
    content["blocks"] = edited_blocks
    put_res = client_a.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": payload["version_number"], "content_json": content, "summary": "Added findings paragraph"},
        format="json",
    )
    assert put_res.status_code == 200
    v2 = put_res.json()["version_number"]

    # Add flowchart -> classified as flowchart_updated
    edited_blocks.append(
        {
            "id": str(uuid.uuid4()),
            "type": "flowchart",
            "text": "Audit Flow",
            "caption": "Diagram — Audit Flow",
            "origin": "user",
            "visual_spec": {
                "diagram_kind": "flowchart",
                "title": "Audit Flow",
                "direction": "LR",
                "nodes": [
                    {"id": "N1", "label": "Collect"},
                    {"id": "N2", "label": "Verify"},
                ],
                "edges": [{"id": "E1", "source": "N1", "target": "N2", "label": ""}],
            },
        }
    )
    content["blocks"] = edited_blocks
    put_flow = client_a.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": v2, "content_json": content, "summary": "Inserted flowchart"},
        format="json",
    )
    assert put_flow.status_code == 200

    # Rename & Export DOCX
    ren_res = client_a.patch(f"/api/documents/{doc_id}/", {"title": "Q4 Energy Audit Final"}, format="json")
    assert ren_res.status_code == 200
    exp_res = client_a.post(f"/api/documents/{doc_id}/export/", {"format": "docx"}, format="json")
    assert exp_res.status_code == 202
    assert ExportJob.objects.filter(document_id=doc_id, status=ExportJob.Status.COMPLETED).exists()

    # Logout and log back in (simulates restart / fresh session)
    client_a.post("/api/auth/logout/")
    assert client_a.post(
        "/api/auth/login/",
        {"email": "history-a@example.com", "password": "StrongPassword123!"},
        format="json",
    ).status_code == 200

    hist_res = client_a.get("/api/history/")
    assert hist_res.status_code == 200
    hist_data = hist_res.json()
    types = {row["activity_type"] for row in hist_data["results"]}
    assert {
        "document_created",
        "text_edited",
        "flowchart_updated",
        "document_renamed",
        "document_exported",
    }.issubset(types)
    assert len(hist_data["recently_opened"]) >= 1
    assert hist_data["recently_opened"][0]["id"] == doc_id

    # Sensitive document body text must NEVER appear in ActivityLog metadata_json
    for row in hist_data["results"]:
        assert "must never leak" not in str(row.get("metadata_json", ""))

    # Filter by type & search
    exp_hist = client_a.get("/api/history/?type=document_exported&range=today&q=Final")
    assert exp_hist.status_code == 200
    assert exp_hist.json()["count"] == 1
    assert exp_hist.json()["results"][0]["activity_type"] == "document_exported"

    # Sort documents by -last_opened_at
    docs_res = client_a.get("/api/documents/?sort=-last_opened_at")
    assert docs_res.status_code == 200
    assert docs_res.json()["results"][0]["id"] == doc_id

    # Strict multi-user isolation
    client_b = APIClient()
    client_b.force_authenticate(user=user_b)
    b_hist = client_b.get("/api/history/")
    assert b_hist.status_code == 200
    assert b_hist.json()["count"] == 0
    assert b_hist.json()["recently_opened"] == []
    assert client_b.get(f"/api/documents/{doc_id}/").status_code == 403
    assert client_b.get(f"/api/documents/{doc_id}/versions/").status_code == 403
    assert client_b.post(f"/api/documents/{doc_id}/open/").status_code == 403


@pytest.mark.django_db
def test_version_diff_atomic_restore_and_optimistic_conflict() -> None:
    user = _create_verified_user("versions@example.com")
    client = APIClient()
    client.force_authenticate(user=user)

    doc_id = client.post("/api/documents/", {"use_sample": True, "title": "Versioned Doc"}, format="json").json()[
        "document"
    ]["id"]
    doc = Document.objects.get(pk=doc_id)
    v1_content = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]
    v1_obj = DocumentVersion.objects.get(document=doc, version_number=1)

    # Save v2 with one added block
    v2_content = {
        **v1_content,
        "blocks": [
            *v1_content["blocks"],
            {"id": str(uuid.uuid4()), "type": "paragraph", "text": "Version 2 paragraph.", "origin": "user"},
        ],
    }
    r2 = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": 1, "content_json": v2_content, "summary": "Second revision"},
        format="json",
    )
    assert r2.status_code == 200
    assert r2.json()["version_number"] == 2

    # Stale expected_version -> 409 conflict
    conflict_res = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": 1, "content_json": v2_content, "summary": "Stale save"},
        format="json",
    )
    assert conflict_res.status_code == 409

    # Version list & detail diff
    list_res = client.get(f"/api/documents/{doc_id}/versions/")
    assert list_res.status_code == 200
    assert list_res.json()["count"] == 2
    assert "1 added" in list_res.json()["results"][0]["diff_summary"]

    detail_res = client.get(f"/api/documents/{doc_id}/versions/{v1_obj.id}/")
    assert detail_res.status_code == 200
    assert detail_res.json()["diff_vs_current"]["counts"]["added"] == 1

    # Restore v1 -> creates v3 cleanly without deleting v2
    restore_res = client.post(f"/api/documents/{doc_id}/restore/{v1_obj.id}/", {}, format="json")
    assert restore_res.status_code == 200
    assert restore_res.json()["version_number"] == 3
    assert DocumentVersion.objects.filter(document=doc).count() == 3
    v3_obj = DocumentVersion.objects.get(document=doc, version_number=3)
    assert v3_obj.kind == DocumentVersion.Kind.RESTORE
    assert len(v3_obj.content_json["blocks"]) == len(v1_content["blocks"])
    assert ActivityLog.objects.filter(
        user=user, document=doc, activity_type=ActivityLog.ActivityType.DOCUMENT_RESTORED
    ).exists()


@pytest.mark.django_db
def test_unified_settings_and_dark_mode_persistence_across_sessions() -> None:
    _create_verified_user("darkmode@example.com")
    client = APIClient()
    assert client.post(
        "/api/auth/login/",
        {"email": "darkmode@example.com", "password": "StrongPassword123!"},
        format="json",
    ).status_code == 200

    # Set Dark Mode via unified PATCH /api/settings/
    patch_res = client.patch("/api/settings/", {"ui_theme": "dark"}, format="json")
    assert patch_res.status_code == 200
    assert patch_res.json()["ui_theme"] == "dark"
    assert patch_res.json()["appearance"]["theme_mode"] == "dark"

    # Logout and re-login (cross-device / fresh browser persistence)
    client.post("/api/auth/logout/")
    login_res = client.post(
        "/api/auth/login/",
        {"email": "darkmode@example.com", "password": "StrongPassword123!"},
        format="json",
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["preferences"]["ui_theme"] == "dark"
    assert login_res.json()["user"]["preferences"]["appearance_json"]["theme_mode"] == "dark"

    get_res = client.get("/api/settings/")
    assert get_res.status_code == 200
    assert get_res.json()["ui_theme"] == "dark"

    # Switch to system default then light mode
    sys_res = client.patch("/api/settings/", {"theme_mode": "system"}, format="json")
    assert sys_res.status_code == 200
    assert sys_res.json()["ui_theme"] == "system"

    light_res = client.patch("/api/settings/", {"theme_mode": "light"}, format="json")
    assert light_res.status_code == 200
    assert light_res.json()["ui_theme"] == "light"
    assert ActivityLog.objects.filter(activity_type=ActivityLog.ActivityType.SETTINGS_UPDATED).count() >= 3
