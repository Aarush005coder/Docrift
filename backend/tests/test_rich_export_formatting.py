"""Tests for rich text/paragraph formatting persistence and DOCX + PDF export fidelity."""

from __future__ import annotations

import io
import uuid

import pytest
from django.contrib.auth import get_user_model
from docx import Document as DocxDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt, RGBColor
from rest_framework.test import APIClient

from apps.documents.services import create_document_from_text_or_sample
from config.urls import is_libreoffice_available
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.pdf_conversion.libreoffice import convert_docx_bytes_to_pdf

User = get_user_model()


@pytest.mark.django_db
def test_rich_formatting_sanitized_persisted_and_exported_to_docx_and_pdf() -> None:
    user = User.objects.create_user(email="fmt@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    doc = create_document_from_text_or_sample(
        user,
        title="Formatting Verification Report",
        text_content=(
            "Executive Overview\n\n"
            "Revenue reached 420 units in Q3 while keeping operational costs flat."
        ),
    )

    content_res = client.get(f"/api/documents/{doc.id}/content/")
    assert content_res.status_code == 200
    blocks = content_res.json()["content_json"]["blocks"]
    vnum = content_res.json()["version_number"]

    para_block = next(b for b in blocks if b["type"] == "paragraph")
    para_block["meta"] = {
        "rich_runs": [
            {"text": "Revenue reached "},
            {
                "text": "420 units",
                "bold": True,
                "italic": True,
                "underline": True,
                "font_family": "Georgia",
                "font_size_pt": 18,
                "color": "#3525CD",
                "highlight": "#FEF08A",
            },
            {"text": " in Q3 while keeping operational costs flat."},
        ],
        "paragraph_format": {
            "align": "justify",
            "line_spacing": 1.5,
            "space_before_pt": 10,
            "space_after_pt": 16,
            "indent_left_pt": 24,
            "first_line_indent_pt": 18,
            "semantic_role": "normal",
        },
    }

    # Add a heading block with malicious script tag attempt in meta to verify sanitization
    heading_id = str(uuid.uuid4())
    blocks.insert(
        0,
        {
            "id": heading_id,
            "type": "heading",
            "level": 2,
            "text": "Quarterly Performance",
            "meta": {
                "rich_runs": [
                    {
                        "text": "<script>alert(1)</script>Quarterly Performance",
                        "font_family": "Arial",
                        "font_size_pt": 16,
                        "font_weight": 700,
                    }
                ],
                "paragraph_format": {"align": "center", "semantic_role": "h2"},
            },
        },
    )

    # Save document-wide preferences including US Letter, wide margins, custom header/footer
    patch_res = client.patch(
        f"/api/documents/{doc.id}/",
        data={
            "theme_slug": "academic",
            "preferences_json": {
                "style": "academic",
                "page_size": "Letter",
                "page_margins": "wide",
                "formatting_settings": {
                    "style": "academic",
                    "default_font_family": "Georgia",
                    "heading_font_family": "Arial",
                    "body_font_size_pt": 11,
                    "default_line_height": 1.5,
                    "paragraph_spacing_pt": 10,
                    "page_size": "Letter",
                    "page_margins": "wide",
                    "show_header": True,
                    "header_text": "Custom Running Header",
                    "show_footer": True,
                    "footer_text": "Confidential Draft",
                    "page_number_placement": "center",
                    "heading_color": "#1B1B24",
                    "accent_color": "#3525CD",
                },
            },
        },
        format="json",
    )
    assert patch_res.status_code == 200

    put_res = client.put(
        f"/api/documents/{doc.id}/content/",
        data={
            "version_number": vnum,
            "content_json": {
                "schema_version": "1.0",
                "title": doc.title,
                "blocks": blocks,
            },
            "summary": "Apply inline & paragraph formatting",
        },
        format="json",
    )
    assert put_res.status_code == 200

    doc.refresh_from_db()
    latest = doc.versions.order_by("-version_number").first()
    assert latest is not None

    # Verify script sanitization on rich run text
    saved_heading = next(b for b in latest.content_json["blocks"] if b["id"] == heading_id)
    assert "<script>" not in saved_heading["meta"]["rich_runs"][0]["text"]

    # Export to DOCX and inspect real Word OOXML formatting
    docx_bytes = export_document_to_docx_bytes(doc, latest)
    assert len(docx_bytes) > 5000

    parsed_docx = DocxDocument(io.BytesIO(docx_bytes))
    sec = parsed_docx.sections[0]
    assert sec.page_width is not None
    assert abs(sec.page_width.inches - Inches(8.5).inches) < 0.05
    assert "Custom Running Header" in sec.header.paragraphs[0].text
    assert "Confidential Draft" in sec.footer.paragraphs[0].text

    target_para = next(p for p in parsed_docx.paragraphs if "420 units" in p.text)
    assert target_para.alignment == WD_ALIGN_PARAGRAPH.JUSTIFY
    assert target_para.paragraph_format.line_spacing == 1.5
    assert target_para.paragraph_format.space_before == Pt(10)
    assert target_para.paragraph_format.space_after == Pt(16)
    assert target_para.paragraph_format.left_indent == Pt(24)
    assert target_para.paragraph_format.first_line_indent == Pt(18)

    highlighted_run = next(r for r in target_para.runs if r.text == "420 units")
    assert highlighted_run.bold is True
    assert highlighted_run.italic is True
    assert highlighted_run.underline is True
    assert highlighted_run.font.name == "Georgia"
    assert highlighted_run.font.size == Pt(18)
    assert highlighted_run.font.color.rgb == RGBColor(0x35, 0x25, 0xCD)
    assert "FEF08A" in highlighted_run._r.xml

    # Verify unrelated run kept plain text without bold/italic override
    prefix_run = next(r for r in target_para.runs if "Revenue reached" in r.text)
    assert prefix_run.bold is not True

    # Convert generated DOCX to PDF via LibreOffice if available and verify integrity
    if is_libreoffice_available():
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes)
        assert pdf_bytes.startswith(b"%PDF-")
        assert len(pdf_bytes) > 5000
