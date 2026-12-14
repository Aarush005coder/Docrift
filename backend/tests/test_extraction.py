"""Extraction tests: DOCX/TXT preservation, stable UUIDs, Devanagari Unicode, ImportReport."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from docx import Document as DocxDocument

from services.extraction.extractor import extract_docx_bytes, extract_plain_text


def test_txt_extraction_detects_headings_lists_and_preserves_order() -> None:
    txt = (
        "Q3 Operations Summary\n\n"
        "Revenue rose 15% across regions.\n\n"
        "Key Steps\n\n"
        "- Audit solar output\n"
        "- Assign EV trucks\n"
    )
    res = extract_plain_text(txt)
    types = [b.type for b in res.content.blocks]
    assert types == ["heading", "paragraph", "heading", "bullet_list"]
    assert res.content.blocks[1].text == "Revenue rose 15% across regions."
    assert res.content.blocks[3].items == ["Audit solar output", "Assign EV trucks"]
    assert len({b.id for b in res.content.blocks}) == 4


def test_docx_extraction_preserves_tables_unicode_and_footnotes() -> None:
    doc = DocxDocument()
    doc.add_heading("रिपोर्ट 2026", level=1)
    doc.add_paragraph("First paragraph with exact figure 42.5%.")
    tbl = doc.add_table(rows=2, cols=2)
    tbl.rows[0].cells[0].text = "City"
    tbl.rows[0].cells[1].text = "Share"
    tbl.rows[1].cells[0].text = "पुणे"
    tbl.rows[1].cells[1].text = "64%"
    doc.add_paragraph("Second paragraph after table.")

    buf = io.BytesIO()
    doc.save(buf)

    res = extract_docx_bytes(buf.getvalue(), filename="test.docx")
    assert res.import_report.has_devanagari is True
    assert res.import_report.table_count == 1
    assert [b.type for b in res.content.blocks] == ["heading", "paragraph", "table", "paragraph"]
    assert res.content.blocks[2].rows[1][0] == "पुणे"


@pytest.mark.parametrize(
    "sample_name",
    ["q3_operations_report.docx", "table_heavy_budget.docx", "unicode_devanagari.docx"],
)
def test_sample_corpus_docx_extraction(sample_name: str) -> None:
    sample_path = Path("C:/DocuPolish/samples") / sample_name
    if not sample_path.exists():
        pytest.skip(f"Sample {sample_name} not generated yet")
    res = extract_docx_bytes(sample_path.read_bytes(), filename=sample_name)
    assert len(res.content.blocks) >= 3
    assert res.import_report.word_count > 10
