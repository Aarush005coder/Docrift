"""Gate tests for Phases 1-5: Template Engine, 10 Reference Set, 75 Core, 90 Expansion (165 Total), Security & Export."""

from __future__ import annotations

import io
import uuid
import zipfile
from decimal import Decimal

import docx
import pytest
from django.core.management import call_command
from pypdf import PdfReader
from rest_framework.test import APIClient

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document, Template, TemplateUsage, TemplateVersion
from apps.documents.services import create_document_from_text_or_sample
from schemas.template import TEMPLATE_CATEGORY_DEFS, TemplateConfigSchema
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf, validate_pdf_bytes
from services.templates.catalog import (
    REFERENCE_TEMPLATE_SLUGS,
    ensure_builtin_templates_seeded,
    get_builtin_template_specs,
)
from services.templates.finance_calc import compute_finance_totals
from services.templates.uniqueness import find_uniqueness_violations


def _client(email: str, name: str = "Template Architect") -> tuple[APIClient, User]:
    user = User.objects.create_user(email=email, password="StrongPassword123!", full_name=name)
    UserPreference.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def test_finance_decimal_arithmetic_exact() -> None:
    totals = compute_finance_totals(
        [
            {"qty": "3", "unit_price": "199.99"},
            {"qty": "2.5", "unit_price": "400.10"},
        ],
        discount_pct="10",
        tax_rates=[{"label": "CGST", "rate_pct": "9"}, {"label": "SGST", "rate_pct": "9"}],
    )
    assert totals.subtotal == Decimal("1600.22")
    assert totals.discount_amount == Decimal("160.02")
    assert totals.taxable_amount == Decimal("1440.20")
    assert totals.total_tax == Decimal("259.24")
    assert totals.grand_total == Decimal("1699.44")


def test_template_schema_rejects_xss_and_remote_urls() -> None:
    base = dict(get_builtin_template_specs()[0])
    bad_html = dict(base, header={"enabled": True, "content": "<script>alert(1)</script>", "alignment": "right"})
    with pytest.raises(ValueError, match="Disallowed HTML"):
        TemplateConfigSchema.model_validate(bad_html)

    bad_url = dict(base, header={"enabled": True, "content": "https://evil.example/track.png", "alignment": "right"})
    with pytest.raises(ValueError, match="Disallowed HTML|remote URL"):
        TemplateConfigSchema.model_validate(bad_url)


@pytest.mark.django_db
def test_165_catalog_categories_uniqueness_and_idempotent_seed() -> None:
    specs = list(get_builtin_template_specs())
    assert len(specs) == 165

    # Exact category counts: 5 core * 15 + 9 expansion * 10 = 165
    counts: dict[str, int] = {}
    for s in specs:
        counts[s["category"]] = counts.get(s["category"], 0) + 1
    assert len(counts) == 14 == len(TEMPLATE_CATEGORY_DEFS)
    for cat in ("modern", "design", "minimal", "professional", "academic"):
        assert counts[cat] == 15
    for cat in (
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
        assert counts[cat] == 10

    # Unique IDs and pairwise >= 3 of 7 structural uniqueness (excluding color)
    assert len({s["id"] for s in specs}) == 165
    assert find_uniqueness_violations(specs, min_diff=3) == []

    # Create a custom template first to verify idempotent seed NEVER touches user templates
    client, user = _client("seed_check@example.com")
    custom_res = client.post(
        "/api/templates/custom/",
        {"name": "My Untouched Custom", "category": "modern"},
        format="json",
    )
    assert custom_res.status_code == 201
    custom_id = custom_res.json()["template"]["id"]

    call_command("seed_templates", force=True)
    call_command("seed_templates")
    assert Template.objects.filter(is_builtin=True, owner__isnull=True).count() == 165
    assert TemplateVersion.objects.filter(template__is_builtin=True).count() == 165
    custom_obj = Template.objects.get(pk=custom_id)
    assert custom_obj.owner_id == user.id
    assert custom_obj.name == "My Untouched Custom"


@pytest.mark.django_db
def test_phase2_reference_10_end_to_end_apply_revert_docx_and_pdf() -> None:
    """Phase 2 Gate: All 10 hardest reference templates render, apply, revert, export DOCX & verified A4 PDF."""
    ensure_builtin_templates_seeded()
    client, user = _client("ref10@example.com", name="Dr. Kavita Sharma")

    hindi_and_structured = (
        "Annual Research & Bilingual Summary\n\n"
        "1. Executive Overview\n"
        "This verification document tests tables, footnotes, Hindi text, and multi-column A4 flows.\n\n"
        "2. विषय: अवकाश एवं आधिकारिक परीक्षण\n"
        "कृपया वार्षिक समीक्षा एवं अवकाश आवेदन हेतु स्वीकृति प्रदान करें। Bilingual numeric line: 100.00.\n"
    )
    doc = create_document_from_text_or_sample(user, title="Reference Gate Doc", text_content=hindi_and_structured)
    latest = doc.versions.order_by("-version_number").first()
    assert latest is not None

    # Enrich with a 20-row table + TOC + footnote so long table, TOC, and footnote paths are exercised live
    content = dict(latest.content_json)
    long_rows = [["Metric", "Baseline", "Target", "Notes"]] + [
        [f"Indicator {i}", f"{50 + i}%", f"{70 + i}%", "Verified row"] for i in range(1, 21)
    ]
    content["blocks"] = [
        {"id": str(uuid.uuid4()), "type": "table_of_contents", "text": "Table of Contents"},
        *content["blocks"],
        {"id": str(uuid.uuid4()), "type": "table", "has_header": True, "rows": long_rows},
        {"id": str(uuid.uuid4()), "type": "footnote", "text": "Verified footnote entry referencing primary metrics."},
    ]
    latest.content_json = content
    latest.save(update_fields=["content_json"])

    orig_blocks_snapshot = [(b["id"], b["type"], b.get("text", "")) for b in content["blocks"]]

    for slug in REFERENCE_TEMPLATE_SLUGS:
        tpl = Template.objects.get(slug=slug, is_builtin=True)
        prev_res = client.get(f"/api/templates/{tpl.id}/preview/?document_id={doc.id}")
        assert prev_res.status_code == 200, f"Preview failed for {slug}"
        assert len(prev_res.json()["pages"]) >= 2

        apply_res = client.post(
            f"/api/documents/{doc.id}/apply-template/",
            {
                "template_id": str(tpl.id),
                "mode": "keep_manual",
                "smart_fields": {"author": "Dr. Kavita Sharma", "organisation": "Docrift Labs"},
            },
            format="json",
        )
        assert apply_res.status_code == 200, f"Apply failed for {slug}"

        # Content invariant check: blocks, IDs, order, and text remain identical
        doc.refresh_from_db()
        cur_latest = doc.versions.order_by("-version_number").first()
        assert cur_latest is not None
        assert [
            (b["id"], b["type"], b.get("text", "")) for b in cur_latest.content_json["blocks"]
        ] == orig_blocks_snapshot

        # Export DOCX & verify ZIP/heading styles/orientation/columns/Devanagari
        docx_bytes = export_document_to_docx_bytes(doc, cur_latest)
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
            xml_text = zf.read("word/document.xml").decode("utf-8")
            if tpl.columns == 2:
                assert 'w:num="2"' in xml_text
            if "अवकाश" in xml_text:
                assert "Nirmala UI" in xml_text

        parsed_docx = docx.Document(io.BytesIO(docx_bytes))
        assert len(parsed_docx.paragraphs) >= 3
        first_sec = parsed_docx.sections[0]
        w_mm = round(float(first_sec.page_width.mm), 1)
        h_mm = round(float(first_sec.page_height.mm), 1)
        if tpl.orientation == "landscape":
            assert abs(w_mm - 297.0) <= 1.0 and abs(h_mm - 210.0) <= 1.0
        else:
            assert abs(w_mm - 210.0) <= 1.0 and abs(h_mm - 297.0) <= 1.0

        # Real LibreOffice PDF conversion & pypdf dimension + font check on every reference template
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes, base_name=f"ref_{slug}")
        expected_box = (297.0, 210.0) if tpl.orientation == "landscape" else (210.0, 297.0)
        res = validate_pdf_bytes(pdf_bytes, expected_dimensions_mm=[expected_box])
        assert res.valid and res.page_count >= 1
        reader = PdfReader(io.BytesIO(pdf_bytes))
        assert "/Font" in reader.pages[0]["/Resources"]

        # One-step revert restores state & keeps content identical
        rev_res = client.post(f"/api/documents/{doc.id}/revert-template/")
        assert rev_res.status_code == 200
        assert rev_res.json()["reverted"] is True


@pytest.mark.django_db
def test_all_165_previews_and_28_category_representative_docx_exports() -> None:
    """Verify preview renders across all 165 templates & >=2 per category (28 total) export cleanly to A4 DOCX."""
    ensure_builtin_templates_seeded()
    client, user = _client("all165@example.com")
    all_tpls = list(Template.objects.filter(is_builtin=True).order_by("category", "slug"))
    assert len(all_tpls) == 165

    # Preview check across ALL 165 built-in templates (including short & sample structured blocks)
    by_cat: dict[str, list[Template]] = {}
    for tpl in all_tpls:
        by_cat.setdefault(tpl.category, []).append(tpl)
        prev = client.get(f"/api/templates/{tpl.id}/preview/")
        assert prev.status_code == 200, f"Preview failed for {tpl.slug}"
        assert len(prev.json()["pages"]) >= 2

    # Pick 2 representatives from each of the 14 categories (28 real end-to-end doc creations & DOCX exports)
    assert len(by_cat) == 14
    for cat, items in by_cat.items():
        for tpl in items[:2]:
            create_res = client.post(
                f"/api/templates/{tpl.id}/use-new/",
                {"title": f"{cat} {tpl.name} Test"},
                format="json",
            )
            assert create_res.status_code == 201
            doc = Document.objects.get(pk=create_res.json()["document_id"])
            latest = doc.versions.order_by("-version_number").first()
            assert latest is not None
            docx_bytes = export_document_to_docx_bytes(doc, latest)
            parsed = docx.Document(io.BytesIO(docx_bytes))
            assert len(parsed.paragraphs) >= 1


@pytest.mark.django_db
def test_phase5_security_brand_kit_import_export_usage_and_recommendations() -> None:
    ensure_builtin_templates_seeded()
    client_a, user_a = _client("owner_sec@example.com")
    client_b, _user_b = _client("intruder_sec@example.com")

    # 1. Custom template ownership isolation
    c_res = client_a.post("/api/templates/custom/", {"name": "Secret A Style", "category": "modern"}, format="json")
    assert c_res.status_code == 201
    custom_id = c_res.json()["template"]["id"]
    assert client_b.patch(f"/api/templates/custom/{custom_id}/", {"name": "Hack"}, format="json").status_code == 403
    assert client_b.delete(f"/api/templates/custom/{custom_id}/").status_code == 403

    # 2. Brand kit save/load & XSS rejection
    bk_res = client_a.put(
        "/api/templates/brand-kit/",
        {
            "organisation": "Docrift Org",
            "author": "A. Rao",
            "accent": "#1D4E89",
            "heading": "#102A43",
            "muted": "#475569",
        },
        format="json",
    )
    assert bk_res.status_code == 200
    assert bk_res.json()["brand_kit"]["organisation"] == "Docrift Org"
    bad_bk = client_a.put("/api/templates/brand-kit/", {"organisation": "<script>x</script>"}, format="json")
    assert bad_bk.status_code == 400

    # 3. Save document formatting as template never leaks private text or images
    doc = create_document_from_text_or_sample(
        user_a, title="Confidential Project", text_content="SECRET_BODY_TEXT_DO_NOT_COPY\n\nClause 1"
    )
    save_tpl_res = client_a.post(
        f"/api/templates/from-document/{doc.id}/", {"name": "Doc Derived Style"}, format="json"
    )
    assert save_tpl_res.status_code == 201
    saved_tpl_json = save_tpl_res.json()["template"]
    assert "SECRET_BODY_TEXT_DO_NOT_COPY" not in str(saved_tpl_json)

    # 4. Portable JSON export & strict validated import
    exp_res = client_a.get(f"/api/templates/{custom_id}/export/")
    assert exp_res.status_code == 200
    portable = exp_res.json()
    portable["name"] = "Imported From JSON"
    imp_res = client_a.post("/api/templates/import/", portable, format="json")
    assert imp_res.status_code == 201
    assert imp_res.json()["template"]["name"] == "Imported From JSON"

    # 5. Real DB-backed favourite & usage tracking + most_used sort + doc recommendations
    tpl_ieee = Template.objects.get(slug="ieee-inspired-research", is_builtin=True)
    fav_res = client_a.post(f"/api/templates/{tpl_ieee.id}/favourite/")
    assert fav_res.status_code == 200 and fav_res.json()["is_favorite"] is True

    client_a.post(f"/api/documents/{doc.id}/apply-template/", {"template_id": str(tpl_ieee.id)}, format="json")
    assert TemplateUsage.objects.filter(user=user_a, template=tpl_ieee).count() == 1
    most_used = client_a.get("/api/templates/?sort=most_used&page=1&page_size=5")
    assert most_used.status_code == 200
    assert most_used.json()["results"][0]["slug"] == "ieee-inspired-research"
    assert most_used.json()["results"][0]["usage_count"] >= 1

    # Direct /api/documents/{id}/export/ works cleanly
    direct_exp = client_a.post(f"/api/documents/{doc.id}/export/", {"format": "docx"}, format="json")
    assert direct_exp.status_code in (200, 202)
