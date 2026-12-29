"""Tests for automatic document structure detection, progressive typography, and DOCX export fidelity."""

from __future__ import annotations

import io
import zipfile
from typing import Any

import pytest
from docx import Document as DocxDocument
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt

from apps.accounts.models import User
from apps.documents.models import DocumentVersion
from apps.documents.services import create_document_from_text_or_sample, save_document_version
from apps.processing.models import ProcessingJob
from apps.processing.tasks import execute_processing_job
from schemas.document import DocumentBlockSchema, DocumentContentSchema
from services.analysis.structure_enhancer import (
    compute_typography_hierarchy,
    enhance_document_structure,
)
from services.document_generation.auto_enhancer import apply_audience_formatting
from services.document_generation.docx_exporter import export_document_to_docx_bytes
from services.extraction.extractor import extract_docx_bytes, extract_plain_text


def _assert_strict_hierarchy(fmt: dict[str, Any]) -> None:
    hs = fmt["heading_styles"]
    assert hs["title_pt"] > hs["h1_pt"] > hs["h2_pt"] > hs["h3_pt"] > hs["h4_pt"] > fmt["body_font_size_pt"]
    assert fmt["caption_styles"]["size_pt"] < fmt["body_font_size_pt"]


def test_typography_scales_strictly_across_styles_and_audiences() -> None:
    for style_key in ("professional", "academic", "minimal", "creative"):
        fmt = compute_typography_hierarchy(style_key, {"body_font_size": 14})
        _assert_strict_hierarchy(fmt)
        assert 28.0 <= fmt["heading_styles"]["title_pt"] <= 32.0
        assert 22.0 <= fmt["heading_styles"]["h1_pt"] <= 24.0
        assert 18.0 <= fmt["heading_styles"]["h2_pt"] <= 20.0
        assert 15.0 <= fmt["heading_styles"]["h3_pt"] <= 16.0
        assert 13.0 <= fmt["heading_styles"]["h4_pt"] <= 14.0
        assert 11.0 <= fmt["body_font_size_pt"] <= 12.0


def test_academic_multilevel_hierarchy_and_prose_preservation() -> None:
    academic_text = """Deep Learning Research Survey

1. Introduction
Deep learning architectures learn hierarchical representations directly from raw observations.
Multiple layers transform sensory input into progressively abstract concepts.

1.1 Background
Early neural networks struggled with vanishing gradients across deep chains.
Regularization and normalization later enabled stable optimization.

1.1.1 Key Concepts
Attention mechanisms weight token relationships dynamically across long contexts.

1.1.1.1 Attention Scaling
Scaled dot-product attention divides logits by the square root of key dimension 64.

Note: Preserve exact parameter counts and experimental metrics across revisions.
"""
    extracted = extract_plain_text(academic_text, title="Deep Learning Research Survey")
    structured, typo = enhance_document_structure(
        extracted.content.blocks,
        doc_title="Deep Learning Research Survey",
        style_key="academic",
    )
    _assert_strict_hierarchy(typo)

    headings = [b for b in structured if b["type"] == "heading"]
    roles_by_text = {b["text"]: (b["level"], b["meta"]["paragraph_format"]["semantic_role"]) for b in headings}

    assert roles_by_text["Deep Learning Research Survey"] == (1, "title")
    assert roles_by_text["1. Introduction"] == (1, "h1")
    assert roles_by_text["1.1 Background"] == (2, "h2")
    assert roles_by_text["1.1.1 Key Concepts"] == (3, "h3")
    assert roles_by_text["1.1.1.1 Attention Scaling"] == (4, "h4")

    # Multi-sentence academic paragraphs stay normal prose (never converted to bullet lists)
    paras = [b for b in structured if b["type"] == "paragraph"]
    assert any("vanishing gradients across deep chains" in p["text"] for p in paras)
    assert any("dimension 64" in p["text"] for p in paras)

    callout_notes = [b for b in structured if b["meta"]["paragraph_format"]["semantic_role"] == "callout"]
    assert len(callout_notes) == 1
    assert callout_notes[0]["meta"]["rich_runs"][0]["bold"] is True


def test_point_based_notes_auto_convert_to_headings_lists_and_nested_steps() -> None:
    notes_text = """Advantages of Machine Learning
Machine learning offers automation.
It can identify patterns in data.
It improves predictions using historical information.

Procedure for Model Training
  - Collect labeled training records
    - Verify class balance across splits
  - Train baseline classifier
"""
    extracted = extract_plain_text(notes_text, title="Study Notes")
    structured, _ = enhance_document_structure(extracted.content.blocks, doc_title="Study Notes")

    heading_texts = [b["text"] for b in structured if b["type"] == "heading"]
    assert "Advantages of Machine Learning" in heading_texts
    assert "Procedure for Model Training" in heading_texts

    lists = [b for b in structured if b["type"] in ("bullet_list", "numbered_list")]
    assert len(lists) >= 2
    advantages_list = next(b for b in lists if "Machine learning offers automation." in b["items"])
    assert advantages_list["type"] == "bullet_list"
    assert len(advantages_list["items"]) == 3

    nested_list = next(b for b in lists if "Collect labeled training records" in b["items"])
    assert nested_list["meta"]["paragraph_format"]["item_levels"] == [0, 1, 0]


@pytest.mark.django_db
def test_docx_extraction_auto_enhance_and_docx_export_hierarchy() -> None:
    src = DocxDocument()
    p_title = src.add_paragraph("Cloud Reliability Report", style="Title")
    assert p_title.text == "Cloud Reliability Report"

    # Unstyled bold large heading + normal paragraph + nested list
    p_sec = src.add_paragraph()
    r_sec = p_sec.add_run("System Overview")
    r_sec.bold = True
    r_sec.font.size = Pt(18)

    src.add_paragraph("Regional clusters served 99.95% availability across Q4.")

    p_sub = src.add_paragraph("1.1 Key Components")
    p_sub.runs[0].bold = True

    li_top = src.add_paragraph("Primary API gateway cluster", style="List Bullet")
    li_nested = src.add_paragraph("Regional failover replica", style="List Bullet")
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "1")
    num_pr.append(ilvl)
    li_nested._p.get_or_add_pPr().append(num_pr)
    assert li_top.text

    buf = io.BytesIO()
    src.save(buf)
    extracted = extract_docx_bytes(buf.getvalue(), filename="reliability.docx")

    user = User.objects.create_user(email="hier-tester@example.com", password="Password123!")
    doc = create_document_from_text_or_sample(
        user,
        title="Cloud Reliability Report",
        text_content="placeholder",
        preferences={"style": "professional"},
    )
    save_document_version(
        doc,
        user,
        expected_version=doc.current_version,
        content_json=extracted.content.model_dump(),
        kind=DocumentVersion.Kind.ORIGINAL,
        summary="DOCX test extract",
    )
    doc.refresh_from_db()

    formatted_blocks, _ = apply_audience_formatting(doc, extracted.content.blocks)
    enhanced_ver = save_document_version(
        doc,
        user,
        expected_version=doc.current_version,
        content_json={"schema_version": "1.0", "title": doc.title, "blocks": formatted_blocks},
        kind=DocumentVersion.Kind.AUTO_ENHANCED,
        summary="Enhanced hierarchy",
    )
    doc.refresh_from_db()

    docx_bytes = export_document_to_docx_bytes(doc, enhanced_ver)
    exported = DocxDocument(io.BytesIO(docx_bytes))

    assert round(exported.styles["Title"].font.size.pt, 1) >= 28.0
    assert round(exported.styles["Heading 1"].font.size.pt, 1) >= 22.0
    assert round(exported.styles["Heading 2"].font.size.pt, 1) >= 18.0
    assert round(exported.styles["Heading 3"].font.size.pt, 1) >= 15.0
    assert round(exported.styles["Heading 4"].font.size.pt, 1) >= 13.0
    assert exported.styles["Heading 1"].paragraph_format.keep_with_next is True
    assert exported.styles["Normal"].paragraph_format.line_spacing >= 1.15

    with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
        doc_xml = zf.read("word/document.xml").decode("utf-8")
        assert "Cloud Reliability Report" in doc_xml
        assert "System Overview" in doc_xml
        assert "1.1 Key Components" in doc_xml
        assert "Regional failover replica" in doc_xml


@pytest.mark.django_db
def test_enhance_job_persists_hierarchy_and_respects_manual_edits() -> None:
    user = User.objects.create_user(email="pipeline-hier@example.com", password="Password123!")
    raw = """Quarterly Architecture Review

1. Overview
Platform latency decreased from 240ms to 145ms across core APIs.

1.1 Deployment Steps
1. Build signed container artifacts.
2. Verify canary health probes.
3. Promote regional traffic safely.
"""
    doc = create_document_from_text_or_sample(
        user,
        title="Quarterly Architecture Review",
        text_content=raw,
        preferences={"style": "professional", "ai_mode": "none"},
    )
    job = ProcessingJob.objects.create(document=doc, owner=user, provider_used="none")
    execute_processing_job(str(job.id))

    doc.refresh_from_db()
    job.refresh_from_db()
    assert job.status == ProcessingJob.Status.COMPLETED

    fmt_settings = (doc.preferences_json or {}).get("formatting_settings") or {}
    _assert_strict_hierarchy(fmt_settings)

    latest = doc.versions.order_by("-version_number").first()
    assert latest is not None
    parsed = DocumentContentSchema.model_validate(latest.content_json)
    assert any(b.type == "heading" and b.level == 1 for b in parsed.blocks)
    assert any(b.type == "heading" and b.level == 2 for b in parsed.blocks)

    # Simulate manual edit and ensure re-enhancing preserves user content
    manual_blocks = [
        DocumentBlockSchema(
            id=parsed.blocks[0].id,
            type="heading",
            level=1,
            text="User Custom Edited Heading",
            origin="original",
        ).model_dump()
    ] + [b.model_dump() for b in parsed.blocks[1:]]
    save_document_version(
        doc,
        user,
        expected_version=doc.current_version,
        content_json={"schema_version": "1.0", "title": doc.title, "blocks": manual_blocks},
        kind=DocumentVersion.Kind.MANUAL_EDIT,
        summary="User edited heading",
    )

    job2 = ProcessingJob.objects.create(document=doc, owner=user, provider_used="none")
    execute_processing_job(str(job2.id))
    after = doc.versions.order_by("-version_number").first()
    assert after is not None
    assert after.content_json["blocks"][0]["text"] == "User Custom Edited Heading"


@pytest.mark.django_db
def test_space_doc_relative_docx_sizes_and_auto_upgrade_on_open() -> None:
    """Verify documents with 26pt Title, 14pt Subtitle, 15-16pt bold H1s, and subheadings auto-upgrade on GET."""
    from rest_framework.test import APIClient

    user = User.objects.create_user(email="space-open@example.com", password="Password123!")
    raw_blocks = [
        {
            "id": "b-title",
            "type": "paragraph",
            "text": "SPACE",
            "origin": "original",
            "meta": {"docx_font_size_pt": 26.0, "docx_all_bold": True},
        },
        {
            "id": "b-sub",
            "type": "paragraph",
            "text": "An Overview of the Universe and Space Exploration",
            "origin": "original",
            "meta": {"docx_font_size_pt": 14.0},
        },
        {
            "id": "b-intro",
            "type": "paragraph",
            "text": "Introduction to Space",
            "origin": "original",
            "meta": {"docx_font_size_pt": 15.0, "docx_all_bold": True},
        },
        {
            "id": "b-p1",
            "type": "paragraph",
            "text": "Space is the vast region beyond the atmosphere of Earth containing galaxies and stars.",
            "origin": "original",
            "meta": {},
        },
        {
            "id": "b-sec",
            "type": "paragraph",
            "text": "The Solar System",
            "origin": "original",
            "meta": {"docx_font_size_pt": 16.0, "docx_all_bold": True},
        },
        {
            "id": "b-sub2",
            "type": "paragraph",
            "text": "Inner Terrestrial Planets",
            "origin": "original",
            "meta": {"docx_font_size_pt": 13.5, "docx_all_bold": True},
        },
        {
            "id": "b-list",
            "type": "bullet_list",
            "text": "",
            "items": ["Mercury", "Venus", "Earth", "Mars"],
            "origin": "original",
            "meta": {},
        },
    ]

    doc = create_document_from_text_or_sample(
        user,
        title="Space_20_Page_Document",
        text_content="placeholder",
        preferences={"style": "academic"},
    )
    ver = doc.versions.order_by("-version_number").first()
    assert ver is not None
    ver.content_json = {"schema_version": "1.0", "title": doc.title, "blocks": raw_blocks}
    ver.save(update_fields=["content_json"])
    doc.preferences_json = {"style": "academic", "formatting_settings": {"style": "professional"}}
    doc.save(update_fields=["preferences_json"])

    client = APIClient()
    client.force_authenticate(user=user)
    res = client.get(f"/api/documents/{doc.id}/content/")
    assert res.status_code == 200
    data = res.json()

    out_blocks = {b["id"]: b for b in data["content_json"]["blocks"]}
    assert out_blocks["b-title"]["type"] == "heading"
    assert out_blocks["b-title"]["meta"]["paragraph_format"]["semantic_role"] == "title"
    assert out_blocks["b-sub"]["meta"]["paragraph_format"]["semantic_role"] == "subtitle"
    assert out_blocks["b-intro"]["type"] == "heading"
    assert out_blocks["b-intro"]["level"] == 1
    assert out_blocks["b-sec"]["type"] == "heading"
    assert out_blocks["b-sec"]["level"] == 1
    assert out_blocks["b-sub2"]["type"] == "heading"
    assert out_blocks["b-sub2"]["level"] == 2
    assert out_blocks["b-list"]["type"] == "bullet_list"

    fmt_settings = data["preferences"]["formatting_settings"]
    assert fmt_settings["style"] == "academic"
    _assert_strict_hierarchy(fmt_settings)

