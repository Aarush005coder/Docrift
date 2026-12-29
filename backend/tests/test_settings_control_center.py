"""Comprehensive backend tests for Settings Control Center (items 1-19)."""

from __future__ import annotations

import io
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import ConsentRecord, User, UserPreference
from apps.documents.models import Document


@pytest.mark.django_db
def test_settings_profile_avatar_preferences_and_document_defaults(
    settings: MagicMock,
    tmp_path: Path,
) -> None:
    settings.STORAGE_ROOT = tmp_path
    user = User.objects.create_user(email="ctrl@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    # 1. Profile update & honest email verification status + avatar upload
    prof_res = client.patch(
        "/api/settings/profile/",
        {"full_name": "Priya Nair"},
        format="json",
    )
    assert prof_res.status_code == 200
    assert prof_res.json()["profile"]["full_name"] == "Priya Nair"
    assert prof_res.json()["profile"]["email_verified"] is False

    img_buf = io.BytesIO()
    Image.new("RGB", (120, 120), color=(53, 37, 205)).save(img_buf, format="PNG")
    up_avatar = SimpleUploadedFile("me.png", img_buf.getvalue(), content_type="image/png")
    av_res = client.post("/api/settings/profile/avatar/", {"avatar": up_avatar}, format="multipart")
    assert av_res.status_code == 200
    assert av_res.json()["profile"]["has_avatar"] is True
    assert client.get("/api/settings/profile/avatar/").status_code == 200

    # 2. General preferences & education audience persistence (never alters existing docs silently)
    existing_doc = client.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]
    pref_patch = client.patch(
        "/api/settings/preferences/",
        {
            "default_style": "academic",
            "audience_profile_json": {"audience_type": "college", "academic_field": "Physics"},
            "general_settings_json": {
                "default_language": "en",
                "default_landing_page": "/",
                "default_processing_mode": "manual",
                "autosave_enabled": True,
                "confirm_before_delete": True,
            },
        },
        format="json",
    )
    assert pref_patch.status_code == 200
    assert pref_patch.json()["preferences"]["default_audience"] == "College / University · Physics"

    # 3. Document Defaults + visual toggles + custom page/margins
    doc_def_res = client.patch(
        "/api/settings/document-defaults/",
        {
            "default_style": "academic",
            "document_defaults": {
                "page_size": "Letter",
                "page_margins": "wide",
                "default_font_family": "Georgia",
                "body_font_size_pt": 12,
                "auto_add_visuals": True,
                "auto_insert_illustrations": False,
                "generate_charts_numeric_only": False,  # must remain enforced True
                "visual_density": "rich",
            },
        },
        format="json",
    )
    assert doc_def_res.status_code == 200
    dd = doc_def_res.json()["document_defaults"]
    assert dd["default_font_family"] == "Georgia"
    assert dd["generate_charts_numeric_only"] is True
    assert dd["auto_insert_illustrations"] is False

    # Existing document stayed unchanged until explicitly applied
    untouched = Document.objects.get(pk=existing_doc["id"])
    assert untouched.preferences_json["page_size"] == "A4"

    # New document inherits updated defaults cleanly
    new_doc_res = client.post(
        "/api/documents/",
        {"title": "Physics Notes", "text_content": "Wave interference follows superposition laws."},
        format="json",
    )
    assert new_doc_res.status_code == 201
    new_prefs = new_doc_res.json()["document"]["preferences_json"]
    assert new_prefs["page_size"] == "Letter"
    assert new_prefs["page_margins"] == "wide"
    assert new_prefs["formatting_settings"]["default_font_family"] == "Georgia"

    # Explicit apply updates ONLY the chosen owned document
    apply_res = client.post(
        "/api/settings/document-defaults/apply/",
        {"document_id": existing_doc["id"]},
        format="json",
    )
    assert apply_res.status_code == 200
    untouched.refresh_from_db()
    assert untouched.preferences_json["page_size"] == "Letter"


@pytest.mark.django_db
def test_settings_ai_security_privacy_notifications_and_isolation(
    settings: MagicMock,
    tmp_path: Path,
) -> None:
    settings.STORAGE_ROOT = tmp_path
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-super-secret-do-not-leak"
    settings.OPENROUTER_MODEL = "google/gemma-4-26b-a4b-it:free"
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
    settings.OLLAMA_ENABLED = False
    settings.EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

    user_a = User.objects.create_user(email="owner@example.com", password="StrongPassword123!")
    user_b = User.objects.create_user(email="other@example.com", password="StrongPassword123!")

    client_a = APIClient()
    client_a.force_authenticate(user=user_a)
    client_b = APIClient()
    client_b.force_authenticate(user=user_b)

    # API key never exposed in response text
    ai_res = client_a.get("/api/settings/ai/")
    assert ai_res.status_code == 200
    assert "sk-or-super-secret" not in str(ai_res.content)
    assert ai_res.json()["openrouter_api_key_configured"] is True

    # Reject paid or non-allowlisted models cleanly
    paid_res = client_a.patch(
        "/api/settings/ai/",
        {"selected_openrouter_model": "openai/gpt-4o"},
        format="json",
    )
    assert paid_res.status_code == 403
    assert paid_res.json()["code"] == "paid_or_unallowlisted_model_rejected"

    # Require explicit cloud consent before cloud or local_with_cloud_fallback
    no_consent_res = client_a.patch(
        "/api/settings/ai/",
        {"ai_mode": "local_with_cloud_fallback"},
        format="json",
    )
    assert no_consent_res.status_code == 400
    assert no_consent_res.json()["code"] == "consent_required"

    # Grant consent, enable fallback mode, then revoke consent -> automatically downgrades ai_mode
    grant_res = client_a.patch(
        "/api/settings/ai/",
        {"cloud_consent_granted": True, "ai_mode": "local_with_cloud_fallback"},
        format="json",
    )
    assert grant_res.status_code == 200
    assert grant_res.json()["consent_granted"] is True

    revoke_res = client_a.post("/api/settings/privacy/revoke-consent/", {}, format="json")
    assert revoke_res.status_code == 200
    assert revoke_res.json()["consent_granted"] is False
    prefs_a = UserPreference.objects.get(user=user_a)
    assert prefs_a.ai_mode == UserPreference.AIModeChoice.LOCAL_ONLY
    assert not ConsentRecord.objects.filter(user=user_a, revoked_at__isnull=True).exists()

    # Ollama test returns not_configured cleanly when disabled
    ollama_test = client_a.post("/api/settings/ai/test-connection/", {"provider": "ollama"}, format="json")
    assert ollama_test.status_code == 200
    assert ollama_test.json()["status"] == "not_configured"

    # OpenRouter diagnostic test returns mapped connection state cleanly
    with patch("apps.ai.settings_helpers.run_openrouter_diagnostics") as mock_diag:
        mock_diag.return_value = {
            "status": "success",
            "reason": "OpenRouter responded cleanly.",
            "configured_model": "google/gemma-4-26b-a4b-it:free",
            "returned_model": "google/gemma-4-26b-a4b-it:free",
            "pricing_verified_free": True,
        }
        or_test = client_a.post(
            "/api/settings/ai/test-connection/",
            {"provider": "openrouter"},
            format="json",
        )
        assert or_test.status_code == 200
        assert or_test.json()["connection_state"] == "connected"

    # Appearance & Notifications (console email accurately disables email alerts)
    app_res = client_a.patch(
        "/api/settings/appearance/",
        {"theme_mode": "system", "layout_density": "compact", "interface_scale": 110, "reduced_motion": True},
        format="json",
    )
    assert app_res.status_code == 200
    assert app_res.json()["appearance"]["theme_mode"] == "system"

    notif_res = client_a.patch(
        "/api/settings/notifications/",
        {"autosave_failure": False, "email_notifications_enabled": True},
        format="json",
    )
    assert notif_res.status_code == 200
    assert notif_res.json()["email_delivery_available"] is False
    assert notif_res.json()["notifications"]["email_notifications_enabled"] is False
    assert notif_res.json()["notifications"]["autosave_failure"] is False

    # Change Password requires valid current password and records timestamp
    bad_pwd = client_a.post(
        "/api/settings/change-password/",
        {
            "current_password": "Wrong",
            "new_password": "NewStrongPassword123!",
            "confirm_password": "NewStrongPassword123!",
        },
        format="json",
    )
    assert bad_pwd.status_code == 403
    ok_pwd = client_a.post(
        "/api/settings/change-password/",
        {
            "current_password": "StrongPassword123!",
            "new_password": "NewStrongPassword123!",
            "confirm_password": "NewStrongPassword123!",
        },
        format="json",
    )
    assert ok_pwd.status_code == 200
    assert ok_pwd.json()["last_password_changed_at"]

    # Usage & Data management + Temp cleanup + Ownership Isolation
    doc_a_id = client_a.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]
    temp_dir = tmp_path / "temp"
    temp_dir.mkdir(parents=True, exist_ok=True)
    (temp_dir / "scratch_convert.tmp").write_bytes(b"12345")

    usage_res = client_a.get("/api/settings/ai/usage/")
    assert usage_res.status_code == 200
    assert usage_res.json()["total_documents"] == 1

    data_res = client_a.get("/api/settings/data-usage/")
    assert data_res.status_code == 200
    assert data_res.json()["temp_files_count"] == 1

    clear_res = client_a.post("/api/settings/clear-temp/", {}, format="json")
    assert clear_res.status_code == 200
    assert clear_res.json()["removed_files"] == 1
    assert Document.objects.filter(pk=doc_a_id, deleted_at__isnull=True).exists()

    # User B cannot apply defaults to or delete User A's document via settings endpoints
    assert (
        client_b.post("/api/settings/document-defaults/apply/", {"document_id": doc_a_id}, format="json").status_code
        == 403
    )
    assert (
        client_b.post("/api/settings/documents/delete/", {"document_ids": [doc_a_id]}, format="json").status_code
        == 403
    )
