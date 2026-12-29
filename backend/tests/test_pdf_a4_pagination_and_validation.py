"""Tests for uniform A4/Landscape DOCX/PDF page dimensions, margins, table splitting, and validation."""

from __future__ import annotations

import io
import struct
import uuid
import zlib

import pytest
from docx import Document as DocxDocument
from docx.oxml.ns import qn
from pypdf import PdfWriter

from apps.accounts.models import User
from apps.documents.models import DocumentVersion
from apps.documents.services import create_document_from_text_or_sample, save_document_version
from config.exceptions import DocuPolishError
from services.document_generation.docx_exporter import (
    export_document_to_docx_bytes,
    resolve_expected_section_dimensions_mm,
)
from services.pdf_conversion.libreoffice import (
    convert_docx_bytes_to_pdf,
    resolve_libreoffice_binary,
    validate_pdf_bytes,
)

MM_TO_PT = 72.0 / 25.4


def _make_pdf_bytes(page_sizes_mm: list[tuple[float, float]]) -> bytes:
    writer = PdfWriter()
    for w_mm, h_mm in page_sizes_mm:
        writer.add_blank_page(width=w_mm * MM_TO_PT, height=h_mm * MM_TO_PT)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_png_bytes(width: int = 800, height: int = 600) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw_row = b"\x00" + (b"\x35\x25\xcd" * width)
    idat = zlib.compress(raw_row * height)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def test_validate_pdf_bytes_accepts_uniform_a4_and_rejects_mixed_dimensions() -> None:
    uniform_a4 = _make_pdf_bytes([(210.0, 297.0), (210.0, 297.0), (210.0, 297.0)])
    res = validate_pdf_bytes(uniform_a4, expected_dimensions_mm=[(210.0, 297.0)])
    assert res.valid is True
    assert res.page_count == 3
    for pg in res.pages:
        assert abs(pg.width_mm - 210.0) <= 0.5
        assert abs(pg.height_mm - 297.0) <= 0.5

    landscape_a4 = _make_pdf_bytes([(297.0, 210.0), (297.0, 210.0)])
    res_land = validate_pdf_bytes(landscape_a4, expected_dimensions_mm=[(297.0, 210.0)])
    assert res_land.valid is True
    assert res_land.page_count == 2

    mixed_pdf = _make_pdf_bytes([(210.0, 297.0), (210.0, 175.0)])
    with pytest.raises(DocuPolishError) as exc:
        validate_pdf_bytes(mixed_pdf, expected_dimensions_mm=[(210.0, 297.0)])
    assert exc.value.error_code == "pdf_dimension_mismatch"


@pytest.mark.django_db
def test_docx_default_a4_25mm_margins_table_repeat_header_and_landscape() -> None:
    user = User.objects.create_user(email="a4-docx@example.com", password="Password123!")
    doc = create_document_from_text_or_sample(
        user,
        title="Uniform A4 Specification",
        text_content="1. Overview\nSample body paragraph.",
        preferences={"style": "professional"},
    )
    ver = doc.versions.order_by("-version_number").first()
    assert ver is not None

    rows = [["Metric", "Value", "Status"]] + [[f"Metric {i}", f"{i * 10}", "OK"] for i in range(1, 55)]
    ver.content_json = {
        "schema_version": "1.0",
        "title": "Uniform A4 Specification",
        "blocks": [
            {"id": "b1", "type": "heading", "level": 1, "text": "1. Financial Table", "origin": "original"},
            {
                "id": "b2",
                "type": "table",
                "rows": rows,
                "has_header": True,
                "origin": "original",
            },
            {
                "id": "b3",
                "type": "chart",
                "text": "Output Chart",
                "caption": "Figure 1 — Output Chart",
                "width_pct": 100,
                "origin": "ai_suggestion",
                "visual_spec": {
                    "chart_type": "bar",
                    "title": "Output Chart",
                    "labels": ["Q1", "Q2", "Q3"],
                    "series": [{"name": "MWh", "values": [100, 150, 210]}],
                },
            },
        ],
    }
    ver.save(update_fields=["content_json"])

    docx_bytes = export_document_to_docx_bytes(doc, ver)
    exported = DocxDocument(io.BytesIO(docx_bytes))
    sec = exported.sections[0]
    assert round(sec.page_width.mm, 1) == 210.0
    assert round(sec.page_height.mm, 1) == 297.0
    assert round(sec.top_margin.mm, 1) == 25.0
    assert round(sec.bottom_margin.mm, 1) == 25.0
    assert round(sec.left_margin.mm, 1) == 25.0
    assert round(sec.right_margin.mm, 1) == 25.0

    # First table must repeat header row and prevent split rows across page boundaries
    tbl = exported.tables[0]
    assert tbl.rows[0]._tr.get_or_add_trPr().find(qn("w:tblHeader")) is not None
    assert tbl.rows[1]._tr.get_or_add_trPr().find(qn("w:cantSplit")) is not None

    # Embedded chart picture must fit strictly inside printable width (210 - 50 = 160mm = 6.299in)
    printable_w_emu = sec.page_width - sec.left_margin - sec.right_margin
    for shape in exported.inline_shapes:
        assert shape.width <= printable_w_emu + 1000

    # Switch to Landscape + Custom margins and verify section dimensions
    prefs = dict(doc.preferences_json or {})
    prefs["formatting_settings"] = {
        "page_size": "A4",
        "orientation": "landscape",
        "page_margins": "custom",
        "custom_margins_mm": {"top": 30, "bottom": 25, "left": 18, "right": 22},
    }
    doc.preferences_json = prefs
    doc.save(update_fields=["preferences_json"])

    assert resolve_expected_section_dimensions_mm(doc, ver) == [(297.0, 210.0)]
    land_docx = export_document_to_docx_bytes(doc, ver)
    land_doc = DocxDocument(io.BytesIO(land_docx))
    lsec = land_doc.sections[0]
    assert round(lsec.page_width.mm, 1) == 297.0
    assert round(lsec.page_height.mm, 1) == 210.0
    assert round(lsec.top_margin.mm, 1) == 30.0
    assert round(lsec.left_margin.mm, 1) == 18.0
    assert round(lsec.right_margin.mm, 1) == 22.0


@pytest.mark.django_db
def test_docx_deliberate_section_orientation_break() -> None:
    user = User.objects.create_user(email="sec-break@example.com", password="Password123!")
    doc = create_document_from_text_or_sample(user, title="Mixed Sections", text_content="Intro")
    ver = doc.versions.order_by("-version_number").first()
    assert ver is not None
    ver.content_json = {
        "schema_version": "1.0",
        "title": "Mixed Sections",
        "blocks": [
            {"id": "p1", "type": "paragraph", "text": "Portrait section content.", "origin": "original"},
            {
                "id": "br1",
                "type": "page_break",
                "origin": "user",
                "meta": {"section_orientation": "landscape"},
            },
            {"id": "p2", "type": "paragraph", "text": "Landscape section content.", "origin": "original"},
        ],
    }
    ver.save(update_fields=["content_json"])

    expected = resolve_expected_section_dimensions_mm(doc, ver)
    assert expected == [(210.0, 297.0), (297.0, 210.0)]

    docx_bytes = export_document_to_docx_bytes(doc, ver)
    exported = DocxDocument(io.BytesIO(docx_bytes))
    assert len(exported.sections) == 2
    assert round(exported.sections[0].page_width.mm, 1) == 210.0
    assert round(exported.sections[0].page_height.mm, 1) == 297.0
    assert round(exported.sections[1].page_width.mm, 1) == 297.0
    assert round(exported.sections[1].page_height.mm, 1) == 210.0


@pytest.mark.django_db
@pytest.mark.skipif(resolve_libreoffice_binary() is None, reason="LibreOffice soffice not installed")
def test_libreoffice_pdf_dimensions_across_scenarios_a_to_f(settings: object, tmp_path: object) -> None:
    """Tests A-F against real LibreOffice PDF conversion & pypdf page dimension inspection."""
    settings.STORAGE_ROOT = tmp_path  # type: ignore[attr-defined]
    user = User.objects.create_user(email="lo-a4@example.com", password="Password123!")

    def _export_and_verify(
        title: str,
        blocks: list[dict[str, object]],
        fmt_prefs: dict[str, object],
        expected: list[tuple[float, float]],
        min_pages: int = 1,
    ) -> None:
        doc = create_document_from_text_or_sample(user, title=title, text_content="placeholder")
        doc.preferences_json = {**(doc.preferences_json or {}), "formatting_settings": fmt_prefs}
        doc.save(update_fields=["preferences_json"])
        normalized_blocks = [{**blk, "id": str(uuid.uuid4())} for blk in blocks]
        ver = save_document_version(
            doc,
            user,
            expected_version=doc.current_version,
            content_json={"schema_version": "1.0", "title": title, "blocks": normalized_blocks},
            kind=DocumentVersion.Kind.AUTO_ENHANCED,
            summary=f"Test {title}",
        )
        docx_bytes = export_document_to_docx_bytes(doc, ver)
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes, base_name="test_a4")
        val = validate_pdf_bytes(pdf_bytes, expected_dimensions_mm=expected)
        assert val.valid is True
        assert val.page_count >= min_pages

    # Test A: Short document (1-2 pages)
    _export_and_verify(
        "Test A Short",
        [
            {"id": "a1", "type": "heading", "level": 1, "text": "Short Summary", "origin": "original"},
            {"id": "a2", "type": "paragraph", "text": "Two-line compact note.", "origin": "original"},
        ],
        {"page_size": "A4", "orientation": "portrait", "page_margins": "normal"},
        [(210.0, 297.0)],
        min_pages=1,
    )

    # Test B: Long document (10+ pages)
    long_blocks: list[dict[str, object]] = []
    for idx in range(1, 75):
        if idx % 5 == 1:
            long_blocks.append(
                {"id": f"bh-{idx}", "type": "heading", "level": 1, "text": f"Section {idx}", "origin": "original"}
            )
        long_blocks.append(
            {
                "id": f"bp-{idx}",
                "type": "paragraph",
                "text": ("Space exploration missions measure telemetry accurately across orbits. " * 7),
                "origin": "original",
            }
        )
    _export_and_verify(
        "Test B Long",
        long_blocks,
        {"page_size": "A4", "orientation": "portrait", "page_margins": "normal"},
        [(210.0, 297.0)],
        min_pages=10,
    )

    # Test C: Visual-rich document (Chart + Flowchart)
    _export_and_verify(
        "Test C Visuals",
        [
            {"id": "c1", "type": "heading", "level": 1, "text": "Visual Analytics", "origin": "original"},
            {
                "id": "c2",
                "type": "chart",
                "text": "Output",
                "width_pct": 100,
                "origin": "ai_suggestion",
                "visual_spec": {
                    "chart_type": "bar",
                    "title": "Output",
                    "labels": ["A", "B", "C"],
                    "series": [{"name": "Val", "values": [10, 20, 30]}],
                },
            },
            {
                "id": "c3",
                "type": "flowchart",
                "text": "Process",
                "width_pct": 100,
                "origin": "ai_suggestion",
                "visual_spec": {
                    "diagram_kind": "flowchart",
                    "title": "Pipeline",
                    "orientation": "vertical",
                    "nodes": [{"id": "N1", "label": "Start"}, {"id": "N2", "label": "Finish"}],
                    "edges": [{"id": "E1", "source": "N1", "target": "N2", "label": ""}],
                },
            },
        ],
        {"page_size": "A4", "orientation": "portrait", "page_margins": "normal"},
        [(210.0, 297.0)],
    )

    # Test D: Table-heavy multi-page document
    big_rows = [["Item", "Category", "Count"]] + [[f"Row {i}", "Science", str(i)] for i in range(1, 70)]
    _export_and_verify(
        "Test D Tables",
        [{"id": "d1", "type": "table", "rows": big_rows, "has_header": True, "origin": "original"}],
        {"page_size": "A4", "orientation": "portrait", "page_margins": "normal"},
        [(210.0, 297.0)],
        min_pages=2,
    )

    # Test E: Custom margins
    _export_and_verify(
        "Test E Custom Margins",
        [{"id": "e1", "type": "paragraph", "text": "Custom margin document body.", "origin": "original"}],
        {
            "page_size": "A4",
            "orientation": "portrait",
            "page_margins": "custom",
            "custom_margins_mm": {"top": 32, "bottom": 28, "left": 18, "right": 20},
        },
        [(210.0, 297.0)],
    )

    # Test F: Landscape
    _export_and_verify(
        "Test F Landscape",
        [{"id": "f1", "type": "paragraph", "text": "Landscape A4 document content.", "origin": "original"}],
        {"page_size": "A4", "orientation": "landscape", "page_margins": "normal"},
        [(297.0, 210.0)],
    )
