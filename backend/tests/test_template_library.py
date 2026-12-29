"""Comprehensive backend tests for the DocuPolish Template Library & Template Application System."""

from __future__ import annotations

import io
import os
from pathlib import Path
from typing import Any

import docx
import pytest
from docx.enum.section import WD_ORIENT
from rest_framework.test import APIClient

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document, Template
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf


def _auth_client(email: str, full_name: str = "Template Tester") -> tuple[APIClient, User]:
    user = User.objects.create_user(email=email, password="StrongPassword123!", full_name=full_name)
    UserPreference.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


@pytest.mark.django_db
def test_builtin_catalog_seed_distinct_and_categories() -> None:
    client, _user = _auth_client("catalog@example.com")

    cat_res = client.get("/api/templates/categories/")
    assert cat_res.status_code == 200
    cats = cat_res.json()["categories"]
    cat_keys = [c["key"] for c in cats]
    assert "all" in cat_keys
    for required in (
        "modern",
        "design",
        "minimal",
        "professional",
        "academic",
        "resume_cv",
        "letters_correspondence",
        "finance_billing",
        "legal_agreements",
        "marketing_sales",
        "technical_developer",
        "education_teaching",
        "certificates_events",
        "government_applications",
    ):
        assert required in cat_keys

    list_res = client.get("/api/templates/")
    assert list_res.status_code == 200
    results = list_res.json()["results"]
    assert list_res.json()["count"] == 165
    assert all(t["is_builtin"] is True for t in results)

    # Templates must actually have distinct formatting configurations, not identical copies.
    signatures = {
        (
            t["config_json"]["typography"]["default_font"],
            t["config_json"]["typography"]["body_font_pt"],
            t["config_json"]["orientation"],
            t["config_json"]["colors"]["primary"],
            t["config_json"]["visual_density"],
        )
        for t in results
    }
    assert len(signatures) >= 12


@pytest.mark.django_db
def test_template_search_combined_filters_and_sorting() -> None:
    client, _user = _auth_client("filters@example.com")

    # Search by academic keyword
    thesis_res = client.get("/api/templates/?q=thesis")
    assert thesis_res.status_code == 200
    names = [t["name"] for t in thesis_res.json()["results"]]
    assert any("Thesis" in n for n in names)

    # Combined filter: creative + landscape orientation
    landscape_res = client.get("/api/templates/?orientation=landscape")
    assert landscape_res.status_code == 200
    assert landscape_res.json()["count"] >= 1
    assert all(t["config_json"]["orientation"] == "landscape" for t in landscape_res.json()["results"])

    # Empty state when impossible combination requested
    empty_res = client.get("/api/templates/?q=nonexistent_xyz_layout_999&orientation=landscape")
    assert empty_res.status_code == 200
    assert empty_res.json()["count"] == 0
    assert empty_res.json()["results"] == []

    # Alphabetical sort verification
    alpha_res = client.get("/api/templates/?sort=alphabetical")
    assert alpha_res.status_code == 200
    alpha_names = [t["name"] for t in alpha_res.json()["results"]]
    assert alpha_names == sorted(alpha_names, key=str.lower)


@pytest.mark.django_db
def test_audience_compatibility_recommendations() -> None:
    client, user = _auth_client("audience_rec@example.com")
    prefs = UserPreference.objects.get(user=user)

    # Class 10 school audience
    prefs.audience_profile_json = {
        "audience_type": "school",
        "class_level": 10,
        "stream": "",
        "academic_field": "",
        "professional_document_type": "",
    }
    prefs.save(update_fields=["audience_profile_json"])

    res_10 = client.get("/api/templates/?sort=recommended")
    assert res_10.status_code == 200
    top_10 = [t for t in res_10.json()["results"] if t["recommendation"]["is_recommended"]]
    assert len(top_10) >= 2
    assert any("Study Guide" in t["name"] or "Lesson Plan" in t["name"] or "Minimal Notes" in t["name"] for t in top_10)

    # Computer Science / IT college audience
    prefs.audience_profile_json = {
        "audience_type": "college",
        "class_level": None,
        "stream": "",
        "academic_field": "computer_science",
        "professional_document_type": "",
    }
    prefs.save(update_fields=["audience_profile_json"])
    res_cs = client.get("/api/templates/?sort=recommended")
    top_cs = [t["name"] for t in res_cs.json()["results"][:6]]
    assert any(
        "Technical" in n or "System Design" in n or "Research" in n or "IEEE" in n or "API" in n or "CV" in n
        for n in top_cs
    )

    # Professional Business audience
    prefs.audience_profile_json = {
        "audience_type": "professional",
        "class_level": None,
        "stream": "",
        "academic_field": "",
        "professional_document_type": "business_report",
    }
    prefs.save(update_fields=["audience_profile_json"])
    res_pro = client.get("/api/templates/?sort=recommended")
    top_pro = [t["name"] for t in res_pro.json()["results"][:6]]
    assert any("Business" in n or "Corporate" in n or "Executive" in n for n in top_pro)


@pytest.mark.django_db
def test_preview_and_apply_to_new_and_existing_document_preserving_content() -> None:
    client, _user = _auth_client("apply_tpl@example.com")
    all_tpls = client.get("/api/templates/").json()["results"]
    landscape_tpl = next(t for t in all_tpls if t["config_json"]["orientation"] == "landscape")
    thesis = next(t for t in all_tpls if t["slug"] == "thesis-document")

    # 1. Multi-page preview (with cover page template -> 3 pages; landscape layout -> >=2 pages)
    thesis_prev = client.get(f"/api/templates/{thesis['id']}/preview/")
    assert thesis_prev.status_code == 200
    assert [p["kind"] for p in thesis_prev.json()["pages"]] == ["cover", "content", "visuals"]

    prev_res = client.get(f"/api/templates/{landscape_tpl['id']}/preview/")
    assert prev_res.status_code == 200
    pages = prev_res.json()["pages"]
    assert len(pages) >= 2
    assert "content" in [p["kind"] for p in pages]
    assert "visuals" in [p["kind"] for p in pages]

    # 2. Apply to new sample document via use-new
    new_res = client.post(
        f"/api/templates/{landscape_tpl['id']}/use-new/",
        {"title": "Styled Magazine Draft", "use_sample": True},
        format="json",
    )
    assert new_res.status_code == 201
    doc_id = new_res.json()["document_id"]

    doc_res = client.get(f"/api/documents/{doc_id}/content/")
    assert doc_res.status_code == 200
    doc_payload = doc_res.json()
    prefs_before = doc_payload["preferences"]
    assert prefs_before["applied_template"]["template_id"] == landscape_tpl["id"]
    assert prefs_before["formatting_settings"]["orientation"] == "landscape"
    content_before = doc_payload["content_json"]

    # Snapshot original block IDs & paragraph text to verify non-destructive apply
    first_para = next(b for b in content_before["blocks"] if b["type"] == "paragraph")
    original_block_ids = [b["id"] for b in content_before["blocks"]]
    original_first_text = first_para["text"]

    # Customize document formatting via PATCH /api/documents/{id}/ so conflict detection triggers
    custom_fmt = dict(prefs_before["formatting_settings"])
    custom_fmt["default_font_family"] = "Georgia"
    custom_fmt["body_font_size_pt"] = 14
    patch_res = client.patch(
        f"/api/documents/{doc_id}/",
        {"preferences_json": {"formatting_settings": custom_fmt}},
        format="json",
    )
    assert patch_res.status_code == 200

    # 3. Conflict detection check before applying University Thesis
    check_res = client.post(
        f"/api/documents/{doc_id}/apply-template/",
        {"template_id": thesis["id"], "mode": "check"},
        format="json",
    )
    assert check_res.status_code == 200
    assert check_res.json()["has_conflicts"] is True

    # 4. Partial apply (only margins & colors -> preserve manual font Georgia & 14pt!)
    partial_res = client.post(
        f"/api/documents/{doc_id}/apply-template/",
        {
            "template_id": thesis["id"],
            "mode": "selected",
            "selected_sections": ["margins", "colors"],
        },
        format="json",
    )
    assert partial_res.status_code == 200
    partial_fmt = partial_res.json()["formatting_settings"]
    assert partial_fmt["default_font_family"] == "Georgia"
    assert partial_fmt["body_font_size_pt"] == 14
    assert partial_res.json()["applied_template"]["template_id"] == thesis["id"]

    # 5. Full apply -> updates typography & style while keeping all block IDs & text verbatim
    full_res = client.post(
        f"/api/documents/{doc_id}/apply-template/",
        {"template_id": thesis["id"], "mode": "all"},
        format="json",
    )
    assert full_res.status_code == 200
    reopened = client.get(f"/api/documents/{doc_id}/content/").json()
    reopened_content = reopened["content_json"]
    assert reopened["preferences"]["applied_template"]["template_id"] == thesis["id"]
    assert [b["id"] for b in reopened_content["blocks"]] == original_block_ids
    reopened_first_para = next(b for b in reopened_content["blocks"] if b["id"] == first_para["id"])
    assert reopened_first_para["text"] == original_first_text

    # 6. Check recent usage appears in /api/templates/my-templates/
    my_res = client.get("/api/templates/my-templates/")
    assert my_res.status_code == 200
    recent_ids = [t["id"] for t in my_res.json()["recently_used"]]
    assert thesis["id"] in recent_ids


@pytest.mark.django_db
def test_custom_template_crud_favorites_and_strict_owner_privacy() -> None:
    client_a, user_a = _auth_client("owner_a@example.com", "Owner A")
    client_b, _user_b = _auth_client("owner_b@example.com", "Owner B")

    all_tpls = client_a.get("/api/templates/").json()["results"]
    builtin_tpl = all_tpls[0]

    # Built-in template cannot be modified or deleted
    assert client_a.patch(f"/api/templates/{builtin_tpl['id']}/", {"name": "Hacked"}, format="json").status_code == 403
    assert client_a.delete(f"/api/templates/{builtin_tpl['id']}/").status_code == 403

    # Favorite toggle
    fav_res = client_a.post(f"/api/templates/{builtin_tpl['id']}/favorite/", {}, format="json")
    assert fav_res.status_code == 200
    assert fav_res.json()["is_favorite"] is True

    # Create private custom template
    create_res = client_a.post(
        "/api/templates/",
        {
            "name": "Lab Private Custom",
            "description": "Custom research notes layout",
            "category": "research_papers",
            "document_type": "research",
            "audience_type": "college_university",
            "config_json": {
                "orientation": "portrait",
                "typography": {"default_font": "Georgia", "heading_font": "Georgia", "body_font_pt": 11},
                "colors": {"primary": "#1E3A8A"},
            },
        },
        format="json",
    )
    assert create_res.status_code == 201
    custom_id = create_res.json()["template"]["id"]
    assert create_res.json()["template"]["is_builtin"] is False

    # Rename & edit custom template
    rename_res = client_a.patch(
        f"/api/templates/{custom_id}/",
        {"name": "Lab Private Renamed"},
        format="json",
    )
    assert rename_res.status_code == 200
    assert rename_res.json()["template"]["name"] == "Lab Private Renamed"

    # Duplicate custom template
    dup_res = client_a.post(
        f"/api/templates/{custom_id}/duplicate/",
        {"name": "Lab Private Copy"},
        format="json",
    )
    assert dup_res.status_code == 201
    copy_id = dup_res.json()["template"]["id"]

    # Strict Owner Privacy: User B must NEVER see, read, edit, or delete User A's private template
    b_list_ids = {t["id"] for t in client_b.get("/api/templates/").json()["results"]}
    assert custom_id not in b_list_ids
    assert copy_id not in b_list_ids
    assert client_b.get(f"/api/templates/{custom_id}/").status_code == 403
    assert client_b.get(f"/api/templates/{custom_id}/preview/").status_code == 403
    assert client_b.patch(f"/api/templates/{custom_id}/", {"name": "Steal"}, format="json").status_code == 403
    assert client_b.delete(f"/api/templates/{custom_id}/").status_code == 403

    # Owner A deletes their custom copy cleanly
    del_res = client_a.delete(f"/api/templates/{copy_id}/")
    assert del_res.status_code == 204
    assert Template.objects.filter(pk=copy_id).exists() is False
    assert user_a.id is not None


@pytest.mark.django_db
def test_template_landscape_and_cover_page_reflects_in_docx_and_pdf_export() -> None:
    client, _user = _auth_client("export_tpl@example.com")
    all_tpls = client.get("/api/templates/").json()["results"]
    landscape_tpl = next(t for t in all_tpls if t["config_json"]["orientation"] == "landscape")

    res = client.post(
        f"/api/templates/{landscape_tpl['id']}/use-new/",
        {"title": "Visual Magazine Showcase", "use_sample": True},
        format="json",
    )
    assert res.status_code == 201
    doc_id = res.json()["document_id"]

    doc = Document.objects.get(pk=doc_id)
    latest: Any = doc.versions.order_by("-version_number").first()
    assert latest is not None

    docx_bytes = export_document_to_docx_bytes(doc, latest)
    parsed_docx = docx.Document(io.BytesIO(docx_bytes))
    sec = parsed_docx.sections[0]
    assert sec.orientation == WD_ORIENT.LANDSCAPE
    assert sec.page_width is not None and sec.page_height is not None
    assert sec.page_width > sec.page_height

    # Verify PDF export via LibreOffice when installed
    lo_path = os.getenv("LIBREOFFICE_PATH", r"C:\Program Files\LibreOffice\program\soffice.exe")
    if Path(lo_path).exists():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        assert pdf_bytes.startswith(b"%PDF-")


@pytest.mark.django_db
def test_all_builtin_templates_default_a4_and_export_uniform_a4_pdf() -> None:
    from services.pdf_conversion.libreoffice import resolve_libreoffice_binary, validate_pdf_bytes

    client, _user = _auth_client("a4_tpls@example.com")
    all_tpls = client.get("/api/templates/").json()["results"]
    assert len(all_tpls) == 165
    for tpl in all_tpls:
        assert tpl["config_json"]["page_size"] == "A4"
        assert tpl["config_json"]["orientation"] in ("portrait", "landscape")

    portrait_tpl = next(t for t in all_tpls if t["slug"] == "research-paper")
    assert portrait_tpl["config_json"]["orientation"] == "portrait"

    res = client.post(
        f"/api/templates/{portrait_tpl['id']}/use-new/",
        {"title": "Uniform A4 Research Paper", "use_sample": True},
        format="json",
    )
    assert res.status_code == 201
    doc = Document.objects.get(pk=res.json()["document_id"])
    latest: Any = doc.versions.order_by("-version_number").first()
    assert latest is not None

    docx_bytes = export_document_to_docx_bytes(doc, latest)
    parsed = docx.Document(io.BytesIO(docx_bytes))
    sec = parsed.sections[0]
    assert round(sec.page_width.mm, 1) == 210.0
    assert round(sec.page_height.mm, 1) == 297.0

    if resolve_libreoffice_binary():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        val = validate_pdf_bytes(pdf_bytes, expected_dimensions_mm=[(210.0, 297.0)])
        assert val.valid is True
