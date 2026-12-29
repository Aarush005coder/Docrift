"""Tests for audience & education-level profile normalization, persistence, and presets."""

from __future__ import annotations

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from services.analysis.audience_profiles import (
    COLLEGE_FIELDS,
    PROFESSIONAL_DOCUMENT_TYPES,
    SENIOR_SECONDARY_STREAMS,
    normalize_audience_profile,
)


@pytest.mark.django_db
def test_all_school_classes_and_senior_secondary_streams_normalize() -> None:
    for cls_num in range(1, 11):
        res = normalize_audience_profile({"audience_type": "school", "class_level": cls_num})
        assert res["audience_label"] == f"School · Class {cls_num}"
        if cls_num <= 2:
            expected_tier = "class_1_2"
        elif cls_num <= 5:
            expected_tier = "class_3_5"
        elif cls_num <= 8:
            expected_tier = "class_6_8"
        else:
            expected_tier = "class_9_10"
        assert res["tier_key"] == expected_tier
        assert res["simplify_explanations"] is False
        assert "recommended_visual_types" in res["formatting_profile"]

    for cls_num in (11, 12):
        for stream in SENIOR_SECONDARY_STREAMS:
            res = normalize_audience_profile(
                {"audience_type": "senior_secondary", "class_level": cls_num, "stream": stream}
            )
            assert res["tier_key"] == "class_11_12"
            assert f"Class {cls_num}" in res["audience_label"]
            assert stream in res["audience_label"]


@pytest.mark.django_db
def test_all_college_fields_and_professional_types_normalize() -> None:
    for field in COLLEGE_FIELDS:
        res = normalize_audience_profile({"audience_type": "college", "academic_field": field})
        assert res["tier_key"] == "college"
        assert f"College / University · {field}" == res["audience_label"]
        assert "diagram" in res["formatting_profile"]["recommended_visual_types"]

    for prof in PROFESSIONAL_DOCUMENT_TYPES:
        res = normalize_audience_profile(
            {"audience_type": "professional", "professional_document_type": prof}
        )
        assert res["tier_key"] == "professional"
        if prof == "General Readers":
            assert res["audience_label"] == "General Readers"
        else:
            assert res["audience_label"] == f"Professional · {prof}"


@pytest.mark.django_db
def test_audience_preferences_persist_across_settings_and_documents() -> None:
    user = User.objects.create_user(email="aud@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    pref_patch = client.patch(
        "/api/settings/preferences/",
        {
            "audience_profile_json": {
                "audience_type": "school",
                "class_level": 7,
            },
            "default_audience": "School · Class 7",
        },
        format="json",
    )
    assert pref_patch.status_code == 200
    assert pref_patch.json()["preferences"]["audience_profile_json"]["class_level"] == 7

    created = client.post(
        "/api/documents/",
        {
            "title": "Photosynthesis Notes",
            "text_content": "Plants convert light energy into glucose in chloroplasts.",
            "preferences": {
                "style": "academic",
                "audience_profile": {
                    "audience_type": "senior_secondary",
                    "class_level": 12,
                    "stream": "Science PCB",
                },
            },
        },
        format="json",
    )
    assert created.status_code == 201
    doc = created.json()["document"]
    prefs = doc["preferences_json"]
    assert prefs["audience"] == "Senior Secondary · Class 12 (Science PCB)"
    assert prefs["audience_profile"]["tier_key"] == "class_11_12"
    assert prefs["body_font_size"] == 14

    fetched = client.get(f"/api/documents/{doc['id']}/")
    assert fetched.status_code == 200
    assert (
        fetched.json()["document"]["preferences_json"]["audience"]
        == "Senior Secondary · Class 12 (Science PCB)"
    )

    updated = client.patch(
        f"/api/documents/{doc['id']}/",
        {
            "preferences_json": {
                "audience_profile": {
                    "audience_type": "school",
                    "class_level": 2,
                }
            }
        },
        format="json",
    )
    assert updated.status_code == 200
    u_prefs = updated.json()["document"]["preferences_json"]
    assert u_prefs["audience"] == "School · Class 2"
    assert u_prefs["body_font_size"] == 16
    assert u_prefs["section_spacing"] == "relaxed"
