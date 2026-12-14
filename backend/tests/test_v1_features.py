"""[V1] Tests for Document Health Report, visual conversion, image crop/rotate, templates, guest & GDPR."""

from __future__ import annotations

import io

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_v1_health_report_conversion_crop_templates_and_gdpr(settings: object, tmp_path: object) -> None:
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    client = APIClient()

    # Guest mode -> create sample -> convert to registered account
    guest_res = client.post("/api/auth/guest/", {}, format="json")
    assert guest_res.status_code == 201
    assert guest_res.json()["user"]["is_guest"] is True

    conv_res = client.post(
        "/api/auth/convert-guest/",
        {"email": "v1@example.com", "password": "StrongPassword123!", "full_name": "V1 User"},
        format="json",
    )
    assert conv_res.status_code == 200
    assert conv_res.json()["user"]["is_guest"] is False

    # Create doc with sample and fetch V1 health report
    doc_id = client.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]
    health = client.get(f"/api/documents/{doc_id}/health/")
    assert health.status_code == 200
    assert health.json()["word_count"] > 50
    assert "flesch_reading_ease" in health.json()

    # Add a table block and convert it to a chart
    tbl_blk = client.post(
        f"/api/documents/{doc_id}/blocks/",
        {
            "version_number": 1,
            "block": {
                "type": "table",
                "text": "Hub Share",
                "rows": [["Hub", "Share"], ["Portland", "62"], ["Denver", "54"]],
                "has_header": True,
            },
        },
        format="json",
    )
    assert tbl_blk.status_code == 201
    blk_id = tbl_blk.json()["block"]["id"]

    convert_res = client.post(
        f"/api/documents/{doc_id}/blocks/{blk_id}/convert/",
        {"target_type": "chart", "version_number": 2},
        format="json",
    )
    assert convert_res.status_code == 200
    assert convert_res.json()["block"]["type"] == "chart"
    assert convert_res.json()["block"]["visual_id"]

    # Image upload + V1 rotate 90 deg
    img_buf = io.BytesIO()
    Image.new("RGB", (80, 40), color=(53, 37, 205)).save(img_buf, format="PNG")
    up_img = SimpleUploadedFile("banner.png", img_buf.getvalue(), content_type="image/png")
    asset_id = client.post(f"/api/documents/{doc_id}/assets/", {"files": [up_img]}, format="multipart").json()[
        "assets"
    ][0]["id"]

    rot_res = client.post(f"/api/assets/{asset_id}/transform/", {"rotate_deg": 90}, format="json")
    assert rot_res.status_code == 200
    assert rot_res.json()["asset"]["width_px"] == 40
    assert rot_res.json()["asset"]["height_px"] == 80

    # Template creation
    tpl_res = client.post(
        "/api/templates/",
        {"name": "Northstar Kit", "style_key": "professional", "brand_kit_json": {"accent": "#3525CD"}},
        format="json",
    )
    assert tpl_res.status_code == 201

    # GDPR export data & account deletion
    export_res = client.post("/api/account/export-data/", {}, format="json")
    assert export_res.status_code == 200
    assert export_res["Content-Type"] == "application/zip"

    del_res = client.delete("/api/account/")
    assert del_res.status_code == 204
    assert not User.objects.filter(email="v1@example.com").exists()
