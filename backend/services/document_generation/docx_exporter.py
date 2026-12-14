"""Editable DOCX generator using python-docx with real Word styles, tables, visuals & Unicode."""

from __future__ import annotations

import io
from typing import Any

from docx import Document as DocxDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Mm, Pt, RGBColor

from apps.documents.models import Document, DocumentVersion
from apps.visuals.models import GeneratedVisual, UploadedAsset
from schemas.document import DocumentBlockSchema, DocumentContentSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.storage import get_storage_path


def _hex_to_rgb(hex_color: str) -> RGBColor:
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        return RGBColor(0x35, 0x25, 0xCD)
    return RGBColor(int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def _set_cell_shading(cell: Any, fill_hex: str) -> None:
    hex_val = fill_hex.lstrip("#") or "F5F2FF"
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_val}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def _set_alt_text(inline_shape: Any, alt_text: str) -> None:
    if not alt_text:
        return
    try:
        doc_pr = inline_shape._inline.docPr
        doc_pr.set("descr", alt_text[:500])
        doc_pr.set("title", alt_text[:120])
    except Exception:
        pass


def _add_page_number_field(paragraph: Any) -> None:
    run = paragraph.add_run("Page ")
    run.font.size = Pt(9)
    run.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
    fld_simple = OxmlElement("w:fldSimple")
    fld_simple.set(qn("w:instr"), "PAGE")
    paragraph._p.append(fld_simple)


def _set_run_font_with_devanagari(run: Any, font_name: str) -> None:
    run.font.name = font_name
    rpr = run._r.get_or_add_rPr()
    rfonts = rpr.rFonts
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), font_name)
    rfonts.set(qn("w:hAnsi"), font_name)
    rfonts.set(qn("w:cs"), "Nirmala UI")
    rfonts.set(qn("w:eastAsia"), "Nirmala UI")


def _configure_styles(word_doc: Any, doc: Document) -> tuple[str, str, RGBColor]:
    theme_tokens = (doc.theme.tokens_json if doc.theme else {}) or {}
    prefs = doc.preferences_json or {}

    heading_font = str(theme_tokens.get("heading_font", "Mulish"))
    body_font = str(theme_tokens.get("body_font", "Radio Canada Big"))
    accent_hex = str(prefs.get("accent_color") or theme_tokens.get("accent_color") or "#3525CD")
    accent_rgb = _hex_to_rgb(accent_hex)
    margin_mm = int(theme_tokens.get("margin_mm", 20))

    page_size = str(prefs.get("page_size", "A4"))
    for section in word_doc.sections:
        if page_size.upper() == "LETTER":
            section.page_width = Inches(8.5)
            section.page_height = Inches(11.0)
        else:
            section.page_width = Mm(210)
            section.page_height = Mm(297)
        section.top_margin = Mm(margin_mm)
        section.bottom_margin = Mm(margin_mm)
        section.left_margin = Mm(margin_mm)
        section.right_margin = Mm(margin_mm)

        # Running header and footer with page number
        hdr = section.header.paragraphs[0]
        hdr.text = doc.title[:90]
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        if hdr.runs:
            hdr.runs[0].font.size = Pt(9)
            hdr.runs[0].font.color.rgb = RGBColor(0x46, 0x45, 0x55)

        ftr = section.footer.paragraphs[0]
        ftr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        _add_page_number_field(ftr)

    normal = word_doc.styles["Normal"]
    normal.font.name = body_font
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor(0x1B, 0x1B, 0x24)

    for lvl, pt_size in [(1, 20), (2, 15), (3, 12.5), (4, 11.5)]:
        h_style = word_doc.styles[f"Heading {lvl}"]
        h_style.font.name = heading_font
        h_style.font.size = Pt(pt_size)
        h_style.font.bold = True
        h_style.font.color.rgb = RGBColor(0x1B, 0x1B, 0x24) if lvl > 1 else accent_rgb

    return heading_font, body_font, accent_rgb


def _resolve_visual_png_bytes(block: DocumentBlockSchema, doc: Document) -> bytes | None:
    if block.visual_id:
        gv = GeneratedVisual.objects.filter(pk=block.visual_id, document=doc).first()
        if gv and gv.png_storage_key:
            path = get_storage_path(gv.png_storage_key)
            if path.exists():
                return path.read_bytes()
    if block.visual_spec:
        accent = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")
        if block.type == "chart":
            return render_chart_assets(block.visual_spec, accent_hex=accent).png_bytes
        if block.type in ("flowchart", "diagram", "timeline"):
            rendered = render_diagram_assets(block.visual_spec, accent_hex=accent)
            return get_storage_path(rendered.png_storage_key).read_bytes()
    return None


def build_pre_export_checklist(doc: Document, version: DocumentVersion) -> list[dict[str, str]]:
    """Inspect current DocumentVersion and return actionable checklist items."""
    parsed = DocumentContentSchema.model_validate(version.content_json)
    warnings: list[dict[str, str]] = []
    for idx, b in enumerate(parsed.blocks, start=1):
        if b.type in ("image", "chart", "flowchart", "diagram", "timeline"):
            if not b.alt_text.strip():
                warnings.append(
                    {
                        "code": "missing_alt_text",
                        "block_id": b.id,
                        "message": f"Block #{idx} ({b.type}) is missing descriptive alt text.",
                    }
                )
            if not b.caption.strip():
                warnings.append(
                    {
                        "code": "missing_caption",
                        "block_id": b.id,
                        "message": f"Block #{idx} ({b.type}) has no figure caption.",
                    }
                )
        if b.type == "paragraph" and not b.text.strip():
            warnings.append(
                {
                    "code": "empty_block",
                    "block_id": b.id,
                    "message": f"Paragraph #{idx} is empty.",
                }
            )
    return warnings


def export_document_to_docx_bytes(doc: Document, version: DocumentVersion) -> bytes:
    """Render canonical DocumentVersion content_json into an editable Word .docx."""
    parsed = DocumentContentSchema.model_validate(version.content_json)
    word_doc = DocxDocument()
    heading_font, body_font, accent_rgb = _configure_styles(word_doc, doc)
    theme_tokens = (doc.theme.tokens_json if doc.theme else {}) or {}
    table_header_bg = str(theme_tokens.get("table_header_bg", "#F5F2FF"))

    for block in parsed.blocks:
        if block.type == "heading":
            lvl = min(max(block.level or 1, 1), 6)
            p = word_doc.add_heading("", level=lvl)
            run = p.add_run(block.text)
            _set_run_font_with_devanagari(run, heading_font)
        elif block.type == "paragraph":
            p = word_doc.add_paragraph()
            run = p.add_run(block.text)
            _set_run_font_with_devanagari(run, body_font)
        elif block.type == "bullet_list":
            for item in block.items:
                p = word_doc.add_paragraph(style="List Bullet")
                run = p.add_run(item)
                _set_run_font_with_devanagari(run, body_font)
        elif block.type == "numbered_list":
            for item in block.items:
                p = word_doc.add_paragraph(style="List Number")
                run = p.add_run(item)
                _set_run_font_with_devanagari(run, body_font)
        elif block.type == "table" and block.rows:
            cols = max(len(r) for r in block.rows)
            if cols > 0:
                tbl = word_doc.add_table(rows=len(block.rows), cols=cols)
                tbl.style = "Table Grid"
                for r_idx, row in enumerate(block.rows):
                    for c_idx in range(cols):
                        val = row[c_idx] if c_idx < len(row) else ""
                        cell = tbl.rows[r_idx].cells[c_idx]
                        cell.text = ""
                        cp = cell.paragraphs[0]
                        run = cp.add_run(val)
                        _set_run_font_with_devanagari(run, body_font)
                        if r_idx == 0 and block.has_header:
                            run.bold = True
                            _set_cell_shading(cell, table_header_bg)
        elif block.type == "callout":
            tbl = word_doc.add_table(rows=1, cols=1)
            cell = tbl.rows[0].cells[0]
            _set_cell_shading(cell, table_header_bg)
            cp = cell.paragraphs[0]
            if block.caption:
                title_run = cp.add_run(f"{block.caption}\n")
                title_run.bold = True
                title_run.font.color.rgb = accent_rgb
                _set_run_font_with_devanagari(title_run, heading_font)
            body_run = cp.add_run(block.text)
            _set_run_font_with_devanagari(body_run, body_font)
        elif block.type == "image" and block.asset_id:
            asset = UploadedAsset.objects.filter(pk=block.asset_id, document=doc).first()
            if asset:
                path = get_storage_path(asset.storage_key)
                if path.exists():
                    width_in = max(2.2, min(6.0, 6.0 * (block.width_pct / 100.0)))
                    p = word_doc.add_paragraph()
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    shape = p.add_run().add_picture(str(path), width=Inches(width_in))
                    _set_alt_text(shape, block.alt_text or asset.alt_text)
                    if block.caption or asset.caption:
                        cap_p = word_doc.add_paragraph()
                        cap_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        cap_run = cap_p.add_run(block.caption or asset.caption)
                        cap_run.italic = True
                        cap_run.font.size = Pt(9.5)
                        cap_run.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
        elif block.type in ("chart", "flowchart", "diagram", "timeline"):
            png_bytes = _resolve_visual_png_bytes(block, doc)
            if png_bytes:
                p = word_doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                shape = p.add_run().add_picture(io.BytesIO(png_bytes), width=Inches(5.8))
                _set_alt_text(shape, block.alt_text or block.text)
                if block.caption:
                    cap_p = word_doc.add_paragraph()
                    cap_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    cap_run = cap_p.add_run(block.caption)
                    cap_run.italic = True
                    cap_run.font.size = Pt(9.5)
                    cap_run.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
        elif block.type == "page_break":
            word_doc.add_page_break()
        elif block.type == "cover_page":
            p = word_doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(block.text or doc.title)
            r.bold = True
            r.font.size = Pt(26)
            r.font.color.rgb = accent_rgb
            _set_run_font_with_devanagari(r, heading_font)
            word_doc.add_page_break()
        elif block.type == "table_of_contents":
            p = word_doc.add_heading("Table of Contents", level=1)
            for b in parsed.blocks:
                if b.type == "heading" and b.text:
                    tp = word_doc.add_paragraph()
                    indent = "  " * max((b.level or 1) - 1, 0)
                    tr = tp.add_run(f"{indent}• {b.text}")
                    _set_run_font_with_devanagari(tr, body_font)
        elif block.type == "list_of_figures":
            word_doc.add_heading("List of Figures", level=1)
            for idx, b in enumerate(parsed.blocks, start=1):
                if b.type in ("image", "chart", "flowchart", "diagram", "timeline"):
                    fp = word_doc.add_paragraph()
                    fr = fp.add_run(b.caption or b.text or f"Figure {idx}")
                    _set_run_font_with_devanagari(fr, body_font)
        elif block.type == "footnote" and block.text:
            fp = word_doc.add_paragraph()
            fr = fp.add_run(f"Note: {block.text}")
            fr.font.size = Pt(9)
            fr.font.color.rgb = RGBColor(0x46, 0x45, 0x55)

    out = io.BytesIO()
    word_doc.save(out)
    return out.getvalue()
