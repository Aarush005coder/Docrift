"""Editable DOCX generator using python-docx with rich runs, styles, tables, visuals & Unicode."""

from __future__ import annotations

import copy
import hashlib
import io
import json
from typing import Any

from docx import Document as DocxDocument
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Mm, Pt, RGBColor
from PIL import Image as PILImage

from apps.documents.models import Document, DocumentVersion
from apps.visuals.models import GeneratedVisual, UploadedAsset
from schemas.document import DocumentBlockSchema, DocumentContentSchema
from schemas.suggestions import ChartSpecSchema, DiagramSpecSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.storage import read_bytes, storage_exists
from services.templates.artwork import render_template_artwork_png
from services.templates.capability_matrix import compute_export_fallbacks
from services.templates.sample_builders import (
    find_unfilled_placeholders,
    resolve_smart_fields_map,
    substitute_smart_fields,
)

_ALIGN_MAP = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}

_MARGIN_PRESETS_MM: dict[str, tuple[int, int, int, int]] = {
    "normal": (25, 25, 25, 25),
    "standard": (25, 25, 25, 25),
    "narrow": (13, 13, 13, 13),
    "moderate": (25, 25, 19, 19),
    "wide": (25, 25, 32, 32),
}


def resolve_page_dimensions_mm(
    page_size: str,
    orientation: str,
    *,
    custom_w_mm: int = 210,
    custom_h_mm: int = 297,
) -> tuple[float, float]:
    """Return physical (width_mm, height_mm) for standard A4/Letter/Custom page settings."""
    upper = (page_size or "A4").strip().upper()
    if upper == "LETTER":
        base_w, base_h = 215.9, 279.4
    elif upper == "CUSTOM":
        base_w = float(max(100, min(450, int(custom_w_mm or 210))))
        base_h = float(max(120, min(600, int(custom_h_mm or 297))))
    else:
        base_w, base_h = 210.0, 297.0

    if (orientation or "portrait").strip().lower() == "landscape":
        return (max(base_w, base_h), min(base_w, base_h))
    return (min(base_w, base_h), max(base_w, base_h))


def _set_section_columns(section: Any, columns: int) -> None:
    sect_pr = section._sectPr
    existing = sect_pr.find(qn("w:cols"))
    if existing is not None:
        sect_pr.remove(existing)
    cols_el = OxmlElement("w:cols")
    cols_el.set(qn("w:num"), "2" if columns == 2 else "1")
    cols_el.set(qn("w:space"), "420")
    sect_pr.append(cols_el)


def _set_certificate_page_border(section: Any, accent_hex: str) -> None:
    cleaned = accent_hex.lstrip("#").upper()
    if len(cleaned) != 6:
        cleaned = "3525CD"
    sect_pr = section._sectPr
    existing = sect_pr.find(qn("w:pgBorders"))
    if existing is not None:
        sect_pr.remove(existing)
    borders_xml = (
        f'<w:pgBorders {nsdecls("w")} w:offsetFrom="page">'
        f'<w:top w:val="double" w:sz="12" w:space="20" w:color="{cleaned}"/>'
        f'<w:left w:val="double" w:sz="12" w:space="20" w:color="{cleaned}"/>'
        f'<w:bottom w:val="double" w:sz="12" w:space="20" w:color="{cleaned}"/>'
        f'<w:right w:val="double" w:sz="12" w:space="20" w:color="{cleaned}"/>'
        f"</w:pgBorders>"
    )
    sect_pr.append(parse_xml(borders_xml))


def _apply_section_layout(
    section: Any,
    *,
    page_size: str,
    orientation: str,
    custom_w_mm: int,
    custom_h_mm: int,
    margins_mm: tuple[int, int, int, int],
    show_header: bool,
    header_text: str,
    show_footer: bool,
    footer_text: str,
    page_num_pos: str,
    columns: int = 1,
    different_first_page: bool = False,
    layout_archetype: str = "single-column",
    accent_hex: str = "#3525CD",
) -> tuple[float, float]:
    """Explicitly configure uniform physical page size, margins, columns, borders, and header/footer bounds."""
    w_mm, h_mm = resolve_page_dimensions_mm(
        page_size,
        orientation,
        custom_w_mm=custom_w_mm,
        custom_h_mm=custom_h_mm,
    )
    if (orientation or "portrait").strip().lower() == "landscape":
        section.orientation = WD_ORIENT.LANDSCAPE
    else:
        section.orientation = WD_ORIENT.PORTRAIT
    section.page_width = Mm(w_mm)
    section.page_height = Mm(h_mm)
    _set_section_columns(section, columns)
    if layout_archetype == "certificate-frame":
        _set_certificate_page_border(section, accent_hex)

    top_m, bot_m, left_m, right_m = (max(5, min(60, int(m))) for m in margins_mm)
    section.top_margin = Mm(top_m)
    section.bottom_margin = Mm(bot_m)
    section.left_margin = Mm(left_m)
    section.right_margin = Mm(right_m)
    section.header_distance = Mm(min(12, max(6, top_m - 4)))
    section.footer_distance = Mm(min(12, max(6, bot_m - 4)))
    section.different_first_page_header_footer = bool(different_first_page)

    section.header.is_linked_to_previous = False
    section.footer.is_linked_to_previous = False

    hdr = section.header.paragraphs[0]
    hdr.text = ""
    if show_header:
        r_hdr = hdr.add_run(header_text[:90])
        _set_run_font_with_devanagari(r_hdr, "Noto Sans")
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r_hdr.font.size = Pt(9)
        r_hdr.font.color.rgb = RGBColor(0x46, 0x45, 0x55)

    ftr = section.footer.paragraphs[0]
    ftr.text = ""
    if show_footer:
        ftr.alignment = _ALIGN_MAP.get(page_num_pos, WD_ALIGN_PARAGRAPH.RIGHT)
        if footer_text:
            fr = ftr.add_run(f"{footer_text[:70]}   ")
            _set_run_font_with_devanagari(fr, "Noto Sans")
            fr.font.size = Pt(9)
            fr.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
        if page_num_pos != "none":
            _add_page_number_field(ftr)

    col_divisor = 2.05 if columns == 2 else 1.0
    printable_w_in = max(1.8, ((w_mm - left_m - right_m) / 25.4) / col_divisor)
    printable_h_in = max(2.5, (h_mm - top_m - bot_m) / 25.4)
    return printable_w_in, printable_h_in


def _bounded_image_width_in(
    image_data_or_path: Any,
    width_pct: float,
    max_w_in: float,
    max_h_in: float,
) -> float:
    """Scale visual width inside printable margins while also bounding tall visuals to page height."""
    target_w = max(1.6, min(max_w_in, max_w_in * (max(20.0, min(100.0, width_pct)) / 100.0)))
    try:
        with PILImage.open(image_data_or_path) as im:
            iw, ih = im.size
        if iw > 0 and ih > 0:
            projected_h = target_w * (ih / iw)
            if projected_h > max_h_in:
                target_w = max(1.4, min(max_w_in, max_h_in * (iw / ih)))
    except Exception:
        pass
    return round(target_w, 3)


def _mark_row_repeat_header(row: Any) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:tblHeader")) is None:
        tr_pr.append(OxmlElement("w:tblHeader"))


def _mark_row_cant_split(row: Any) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:cantSplit")) is None:
        tr_pr.append(OxmlElement("w:cantSplit"))


def resolve_expected_section_dimensions_mm(
    doc: Document,
    version: DocumentVersion | None = None,
) -> list[tuple[float, float]]:
    """Return ordered physical (width_mm, height_mm) expected across all sections in the exported PDF."""
    prefs: dict[str, Any] = doc.preferences_json or {}
    raw_fmt = prefs.get("formatting_settings")
    fmt_settings: dict[str, Any] = raw_fmt if isinstance(raw_fmt, dict) else {}
    page_size = str(fmt_settings.get("page_size") or prefs.get("page_size") or "A4")
    base_orient = str(fmt_settings.get("orientation") or prefs.get("orientation") or "portrait").lower()
    custom_w = int(fmt_settings.get("custom_page_width_mm") or 210)
    custom_h = int(fmt_settings.get("custom_page_height_mm") or 297)

    dims: list[tuple[float, float]] = [
        resolve_page_dimensions_mm(page_size, base_orient, custom_w_mm=custom_w, custom_h_mm=custom_h)
    ]
    if version and isinstance(version.content_json, dict):
        for blk in version.content_json.get("blocks", []):
            if isinstance(blk, dict) and blk.get("type") == "page_break":
                meta = blk.get("meta") if isinstance(blk.get("meta"), dict) else {}
                sec_orient = str(meta.get("section_orientation") or "").lower()
                if sec_orient in ("portrait", "landscape"):
                    dims.append(
                        resolve_page_dimensions_mm(
                            page_size,
                            sec_orient,
                            custom_w_mm=custom_w,
                            custom_h_mm=custom_h,
                        )
                    )
    return dims


def _hex_to_rgb(hex_color: str) -> RGBColor:
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        return RGBColor(0x35, 0x25, 0xCD)
    return RGBColor(int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def _set_cell_shading(cell: Any, fill_hex: str) -> None:
    hex_val = fill_hex.lstrip("#") or "F5F2FF"
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_val}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def _set_run_shading(run: Any, fill_hex: str) -> None:
    hex_val = fill_hex.lstrip("#")
    if len(hex_val) != 6:
        return
    rpr = run._r.get_or_add_rPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{hex_val}"/>')
    rpr.append(shd)


def _set_document_background(word_doc: Any, bg_hex: str) -> None:
    cleaned = bg_hex.lstrip("#").upper()
    if len(cleaned) != 6 or cleaned == "FFFFFF":
        return
    bg = parse_xml(f'<w:background {nsdecls("w")} w:color="{cleaned}"/>')
    word_doc._element.insert(0, bg)
    settings_el = word_doc.settings._element
    settings_el.append(parse_xml(f"<w:displayBackgroundShape {nsdecls('w')}/>"))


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


def _apply_paragraph_format(
    paragraph: Any,
    para_fmt: dict[str, Any] | None,
    *,
    default_line_height: float,
    default_space_after_pt: float,
) -> None:
    fmt = para_fmt or {}
    if fmt.get("align") in _ALIGN_MAP:
        paragraph.alignment = _ALIGN_MAP[fmt["align"]]
    pf = paragraph.paragraph_format

    lh = fmt.get("line_spacing")
    if isinstance(lh, (int, float)) and lh > 0:
        pf.line_spacing = round(min(2.0, max(1.0, float(lh))), 2)
    elif default_line_height >= 1.0:
        pf.line_spacing = round(min(2.0, max(1.0, default_line_height)), 2)

    if isinstance(fmt.get("space_before_pt"), (int, float)):
        pf.space_before = Pt(float(fmt["space_before_pt"]))
    if isinstance(fmt.get("space_after_pt"), (int, float)):
        pf.space_after = Pt(float(fmt["space_after_pt"]))
    elif default_space_after_pt >= 0:
        pf.space_after = Pt(default_space_after_pt)

    if isinstance(fmt.get("indent_left_pt"), (int, float)) and fmt["indent_left_pt"] > 0:
        pf.left_indent = Pt(float(fmt["indent_left_pt"]))
    if isinstance(fmt.get("indent_right_pt"), (int, float)) and fmt["indent_right_pt"] > 0:
        pf.right_indent = Pt(float(fmt["indent_right_pt"]))
    if isinstance(fmt.get("first_line_indent_pt"), (int, float)) and fmt["first_line_indent_pt"] != 0:
        pf.first_line_indent = Pt(float(fmt["first_line_indent_pt"]))

    if fmt.get("direction") == "rtl":
        ppr = paragraph._p.get_or_add_pPr()
        ppr.append(OxmlElement("w:bidi"))


def _append_rich_runs(
    paragraph: Any,
    block: DocumentBlockSchema,
    *,
    fallback_font: str,
    fallback_color: RGBColor | None = None,
    fallback_pt: float | None = None,
    default_bold: bool = False,
    default_italic: bool = False,
) -> None:
    meta = block.meta or {}
    runs = meta.get("rich_runs")
    if not isinstance(runs, list) or len(runs) == 0:
        r = paragraph.add_run(block.text)
        _set_run_font_with_devanagari(r, fallback_font)
        if fallback_color:
            r.font.color.rgb = fallback_color
        if fallback_pt:
            r.font.size = Pt(fallback_pt)
        if default_bold:
            r.bold = True
        if default_italic:
            r.italic = True
        return

    for spec in runs:
        if not isinstance(spec, dict):
            continue
        txt = str(spec.get("text") or "")
        if not txt:
            continue
        r = paragraph.add_run(txt)
        font_name = str(spec.get("font_family") or fallback_font)
        _set_run_font_with_devanagari(r, font_name)

        if spec.get("bold") or (spec.get("font_weight") and int(spec["font_weight"]) >= 600) or default_bold:
            r.bold = True

        if spec.get("italic") or default_italic:
            r.italic = True
        if spec.get("underline"):
            r.underline = True
        if spec.get("strike"):
            r.font.strike = True
        if spec.get("superscript"):
            r.font.superscript = True
        if spec.get("subscript"):
            r.font.subscript = True

        if spec.get("font_size_pt"):
            r.font.size = Pt(float(spec["font_size_pt"]))
        elif fallback_pt:
            r.font.size = Pt(fallback_pt)

        if spec.get("color"):
            r.font.color.rgb = _hex_to_rgb(str(spec["color"]))
        elif fallback_color:
            r.font.color.rgb = fallback_color

        if spec.get("highlight"):
            _set_run_shading(r, str(spec["highlight"]))


def _configure_styles(word_doc: Any, doc: Document) -> dict[str, Any]:
    theme_tokens: dict[str, Any] = (doc.theme.tokens_json if doc.theme else {}) or {}
    prefs: dict[str, Any] = doc.preferences_json or {}
    raw_fmt = prefs.get("formatting_settings")
    fmt_settings: dict[str, Any] = raw_fmt if isinstance(raw_fmt, dict) else {}

    default_heading_font = str(theme_tokens.get("heading_font", "Mulish"))
    heading_font = str(
        fmt_settings.get("heading_font_family")
        or ("Georgia" if prefs.get("heading_style") == "serif" else default_heading_font)
    )
    body_font = str(fmt_settings.get("default_font_family") or theme_tokens.get("body_font", "Radio Canada Big"))

    accent_hex = str(
        fmt_settings.get("accent_color") or prefs.get("accent_color") or theme_tokens.get("accent_color") or "#3525CD"
    )
    heading_hex = str(fmt_settings.get("heading_color") or "#1B1B24")
    accent_rgb = _hex_to_rgb(accent_hex)
    heading_rgb = _hex_to_rgb(heading_hex)

    margin_choice = str(fmt_settings.get("page_margins") or prefs.get("page_margins") or "normal").lower()
    if margin_choice == "custom" and isinstance(fmt_settings.get("custom_margins_mm"), dict):
        cm = fmt_settings["custom_margins_mm"]
        margins_mm = (
            int(cm.get("top", 25)),
            int(cm.get("bottom", 25)),
            int(cm.get("left", 25)),
            int(cm.get("right", 25)),
        )
    elif margin_choice in _MARGIN_PRESETS_MM:
        margins_mm = _MARGIN_PRESETS_MM[margin_choice]
    else:
        m = int(theme_tokens.get("margin_mm", 25))
        margins_mm = (m, m, m, m)

    if fmt_settings.get("body_font_size_pt"):
        body_pt = float(fmt_settings["body_font_size_pt"])
    else:
        body_px = int(prefs.get("body_font_size") or 14)
        body_pt = 13.0 if body_px >= 16 else 12.0 if body_px >= 15 else 10.0 if body_px <= 13 else 11.0

    spacing_choice = str(fmt_settings.get("section_spacing") or prefs.get("section_spacing") or "balanced").lower()
    if isinstance(fmt_settings.get("paragraph_spacing_pt"), (int, float)):
        space_after_pt = float(fmt_settings["paragraph_spacing_pt"])
    else:
        space_after_pt = 4.0 if spacing_choice == "tight" else 12.0 if spacing_choice == "relaxed" else 8.0

    raw_aud_prof = prefs.get("audience_profile")
    aud_prof: dict[str, Any] = raw_aud_prof if isinstance(raw_aud_prof, dict) else {}
    raw_aud_fp = aud_prof.get("formatting_profile")
    aud_fp: dict[str, Any] = raw_aud_fp if isinstance(raw_aud_fp, dict) else {}
    raw_lh = float(
        fmt_settings.get("default_line_height") or aud_fp.get("line_height") or prefs.get("line_height") or 1.2
    )
    h_scale = float(aud_fp.get("heading_scale") or prefs.get("heading_scale") or 1.0)

    page_size = str(fmt_settings.get("page_size") or prefs.get("page_size") or "A4")
    orientation = str(fmt_settings.get("orientation") or prefs.get("orientation") or "portrait").lower()
    custom_w_mm = int(fmt_settings.get("custom_page_width_mm") or 210)
    custom_h_mm = int(fmt_settings.get("custom_page_height_mm") or 297)
    columns = 2 if int(fmt_settings.get("columns") or 1) == 2 else 1
    layout_archetype = str(fmt_settings.get("layout_archetype") or "single-column")
    heading_numbering = str(fmt_settings.get("heading_numbering") or "none")
    different_first_page = bool(fmt_settings.get("different_first_page", False))

    smart_map = resolve_smart_fields_map(
        title=doc.title,
        extra_fields=prefs.get("smart_fields") if isinstance(prefs.get("smart_fields"), dict) else None,
    )
    show_header = bool(fmt_settings.get("show_header", True))
    raw_header = str(fmt_settings.get("header_text") or doc.title[:90])
    header_text = substitute_smart_fields(raw_header, smart_map)
    show_footer = bool(fmt_settings.get("show_footer", True))
    raw_footer = str(fmt_settings.get("footer_text") or "")
    footer_text = substitute_smart_fields(
        raw_footer.replace("{{page}} / {{pages}}", "").replace("{{page}}", "").strip(" ·"),
        smart_map,
    )
    page_num_pos = str(fmt_settings.get("page_number_placement") or "right")

    printable_w_in = 6.2
    printable_h_in = 9.0
    for section in word_doc.sections:
        printable_w_in, printable_h_in = _apply_section_layout(
            section,
            page_size=page_size,
            orientation=orientation,
            custom_w_mm=custom_w_mm,
            custom_h_mm=custom_h_mm,
            margins_mm=margins_mm,
            show_header=show_header,
            header_text=header_text,
            show_footer=show_footer,
            footer_text=footer_text,
            page_num_pos=page_num_pos,
            columns=columns,
            different_first_page=different_first_page,
            layout_archetype=layout_archetype,
            accent_hex=accent_hex,
        )

    _set_document_background(word_doc, str(fmt_settings.get("page_background_color") or "#FFFFFF"))

    text_hex = str(fmt_settings.get("default_text_color") or "#1B1B24")
    text_rgb = _hex_to_rgb(text_hex)
    normal = word_doc.styles["Normal"]
    normal.font.name = body_font
    normal.font.size = Pt(body_pt)
    normal.font.color.rgb = text_rgb
    normal.paragraph_format.space_after = Pt(space_after_pt)
    if raw_lh >= 1.0:
        normal.paragraph_format.line_spacing = round(min(2.0, max(1.05, raw_lh)), 2)

    raw_hs = fmt_settings.get("heading_styles")
    hs: dict[str, Any] = raw_hs if isinstance(raw_hs, dict) else {}
    scale_mul = max(0.95, min(1.15, h_scale / 1.15)) if h_scale > 1.15 else 1.0

    h4_pt = max(float(hs.get("h4_pt") or 13.0) * scale_mul, body_pt + 1.5)
    h3_pt = max(float(hs.get("h3_pt") or 15.0) * scale_mul, h4_pt + 1.5)
    h2_pt = max(float(hs.get("h2_pt") or 18.0) * scale_mul, h3_pt + 2.0)
    h1_pt = max(float(hs.get("h1_pt") or 22.0) * scale_mul, h2_pt + 2.0)
    title_pt = max(float(hs.get("title_pt") or 28.0) * scale_mul, h1_pt + 4.0)

    if "Title" in word_doc.styles:
        t_style = word_doc.styles["Title"]
        t_style.font.name = heading_font
        t_style.font.size = Pt(round(title_pt, 1))
        t_style.font.bold = True
        t_style.font.color.rgb = heading_rgb
        t_style.paragraph_format.space_before = Pt(4)
        t_style.paragraph_format.space_after = Pt(14)
        t_style.paragraph_format.keep_with_next = True
        t_style.paragraph_format.keep_together = True

    heading_specs = [
        (1, h1_pt, 16.0, 6.0),
        (2, h2_pt, 13.0, 5.0),
        (3, h3_pt, 10.0, 4.0),
        (4, h4_pt, 8.0, 3.0),
    ]
    for lvl, pt_size, sb_pt, sa_pt in heading_specs:
        h_style = word_doc.styles[f"Heading {lvl}"]
        h_style.font.name = heading_font
        h_style.font.size = Pt(round(pt_size, 1))
        h_style.font.bold = True
        h_style.font.color.rgb = heading_rgb if lvl > 1 else accent_rgb
        h_style.paragraph_format.space_before = Pt(sb_pt)
        h_style.paragraph_format.space_after = Pt(sa_pt)
        h_style.paragraph_format.keep_with_next = True
        h_style.paragraph_format.keep_together = True

    raw_ts = fmt_settings.get("table_styles")
    ts: dict[str, Any] = raw_ts if isinstance(raw_ts, dict) else {}
    raw_cs = fmt_settings.get("caption_styles")
    cs: dict[str, Any] = raw_cs if isinstance(raw_cs, dict) else {}

    return {
        "heading_font": heading_font,
        "body_font": body_font,
        "accent_rgb": accent_rgb,
        "heading_rgb": heading_rgb,
        "text_rgb": text_rgb,
        "table_header_bg": str(
            fmt_settings.get("table_header_color") or theme_tokens.get("table_header_bg") or "#F5F2FF"
        ),
        "callout_bg": str(fmt_settings.get("callout_color") or theme_tokens.get("table_header_bg") or "#F5F2FF"),
        "body_pt": body_pt,
        "title_pt": round(title_pt, 1),
        "heading_pts": {
            1: round(h1_pt, 1),
            2: round(h2_pt, 1),
            3: round(h3_pt, 1),
            4: round(h4_pt, 1),
        },
        "line_height": raw_lh,
        "space_after_pt": space_after_pt,
        "default_table_border": str(ts.get("border_style") or "grid"),
        "default_table_align": str(ts.get("cell_align") or "left"),
        "caption_italic": bool(cs.get("italic", True)),
        "caption_pt": float(cs.get("size_pt") or 9.5),
        "include_cover_page": bool(fmt_settings.get("include_cover_page", False)),
        "layout_id": str(
            (prefs.get("applied_template") or {}).get("template_slug")
            or fmt_settings.get("layout_archetype")
            or ""
        ),
        "heading_numbering": heading_numbering,
        "smart_map": smart_map,
        "printable_w_in": printable_w_in,
        "printable_h_in": printable_h_in,
        "section_args": {
            "page_size": page_size,
            "orientation": orientation,
            "custom_w_mm": custom_w_mm,
            "custom_h_mm": custom_h_mm,
            "margins_mm": margins_mm,
            "show_header": show_header,
            "header_text": header_text,
            "show_footer": show_footer,
            "footer_text": footer_text,
            "page_num_pos": page_num_pos,
            "columns": columns,
            "different_first_page": different_first_page,
            "layout_archetype": layout_archetype,
            "accent_hex": accent_hex,
        },
    }


def _compute_spec_hash(block_type: str, raw_spec: dict[str, Any]) -> str | None:
    try:
        if block_type == "chart":
            validated: Any = ChartSpecSchema.model_validate(raw_spec)
        elif block_type in ("flowchart", "diagram", "timeline"):
            validated = DiagramSpecSchema.model_validate(raw_spec)
        else:
            return None
        return hashlib.sha256(json.dumps(validated.model_dump(), sort_keys=True).encode("utf-8")).hexdigest()
    except Exception:
        return None


def _resolve_visual_png_bytes(block: DocumentBlockSchema, doc: Document) -> bytes | None:
    spec_hash = _compute_spec_hash(block.type, block.visual_spec) if block.visual_spec else None
    if block.visual_id:
        gv = GeneratedVisual.objects.filter(pk=block.visual_id, document=doc).first()
        if gv and gv.png_storage_key and (not spec_hash or gv.spec_hash == spec_hash):
            if storage_exists(gv.png_storage_key):
                return read_bytes(gv.png_storage_key)
    if block.visual_spec:
        prefs: dict[str, Any] = doc.preferences_json or {}
        raw_fmt = prefs.get("formatting_settings")
        fmt_settings: dict[str, Any] = raw_fmt if isinstance(raw_fmt, dict) else {}
        accent = str(fmt_settings.get("accent_color") or prefs.get("accent_color") or "#3525CD")
        if block.type == "chart":
            return render_chart_assets(block.visual_spec, accent_hex=accent).png_bytes
        if block.type in ("flowchart", "diagram", "timeline"):
            rendered = render_diagram_assets(block.visual_spec, accent_hex=accent)
            return read_bytes(rendered.png_storage_key)
    return None


def build_pre_export_checklist(doc: Document, version: DocumentVersion) -> list[dict[str, str]]:
    """Inspect current DocumentVersion and return actionable checklist items including capability fallbacks."""
    parsed = DocumentContentSchema.model_validate(version.content_json)
    warnings: list[dict[str, str]] = []
    prefs: dict[str, Any] = doc.preferences_json or {}
    raw_fmt = prefs.get("formatting_settings")
    fmt_settings: dict[str, Any] = raw_fmt if isinstance(raw_fmt, dict) else {}

    # Warn if unfilled smart-field placeholders remain in content
    raw_blocks = [b.model_dump() for b in parsed.blocks]
    smart_map = resolve_smart_fields_map(
        title=doc.title,
        extra_fields=prefs.get("smart_fields") if isinstance(prefs.get("smart_fields"), dict) else None,
    )
    rendered_blocks = copy.deepcopy(raw_blocks)
    for rb in rendered_blocks:
        if rb.get("text"):
            rb["text"] = substitute_smart_fields(str(rb["text"]), smart_map)
        if rb.get("caption"):
            rb["caption"] = substitute_smart_fields(str(rb["caption"]), smart_map)
    unfilled = find_unfilled_placeholders(
        rendered_blocks,
        substitute_smart_fields(str(fmt_settings.get("header_text") or ""), smart_map),
        substitute_smart_fields(str(fmt_settings.get("footer_text") or ""), smart_map),
    )
    if unfilled:
        warnings.append(
            {
                "code": "unfilled_placeholders",
                "block_id": "",
                "message": f"Template has unfilled placeholders ({', '.join(unfilled)}). Update smart fields before final export.",
            }
        )

    for b in parsed.blocks:
        txt = b.text or " ".join(b.items or [])
        if "[Add:" in txt:
            warnings.append(
                {
                    "code": "ai_placeholder_unfilled",
                    "block_id": b.id,
                    "message": "A section draft contains an '[Add: ...]' placeholder that still needs your information before final export.",
                }
            )

    # Surface DOCX capability fallback notices declared by the active template
    fallbacks = fmt_settings.get("export_fallbacks")
    if not isinstance(fallbacks, list) and fmt_settings.get("layout_archetype"):
        fallbacks = compute_export_fallbacks(
            {
                "layout": {
                    "archetype": fmt_settings.get("layout_archetype"),
                    "columns": fmt_settings.get("columns", 1),
                    "titleBlock": fmt_settings.get("title_block_style", "left-rule"),
                }
            }
        )
    for fb in fallbacks or []:
        if isinstance(fb, dict) and fb.get("note"):
            warnings.append(
                {
                    "code": "docx_capability_fallback",
                    "block_id": "",
                    "message": f"DOCX Export Fallback ({fb.get('feature', 'Layout')}): {fb['note']}",
                }
            )

    for idx, b in enumerate(parsed.blocks, start=1):
        if b.type in ("image", "table", "chart", "flowchart", "diagram", "timeline"):
            if b.render_status == "failed":
                warnings.append(
                    {
                        "code": "render_failed",
                        "block_id": b.id,
                        "message": f"Block #{idx} ({b.type}) failed to render and needs attention.",
                    }
                )
            elif not b.is_confirmed:
                warnings.append(
                    {
                        "code": "unconfirmed_visual",
                        "block_id": b.id,
                        "message": f"Block #{idx} ({b.type}) has not been individually confirmed yet.",
                    }
                )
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


def _render_bespoke_cover(
    word_doc: Any,
    *,
    layout_id: str,
    title: str,
    subtitle: str,
    heading_font: str,
    body_font: str,
    accent_rgb: RGBColor,
    printable_w_in: float,
    smart_map: dict[str, str],
) -> bool:
    """Render distinct cover layouts in native editable Word XML matching the bespoke UI modules."""
    art_png = render_template_artwork_png(layout_id)
    if layout_id == "modern-corporate":
        # Top-left tiny address, top-right 24pt light title (borderless 2-col Word table)
        top_tbl = word_doc.add_table(rows=1, cols=2)
        top_tbl.autofit = False
        c0, c1 = top_tbl.rows[0].cells[0], top_tbl.rows[0].cells[1]
        c0.width = Inches(round(printable_w_in * 0.42, 2))
        c1.width = Inches(round(printable_w_in * 0.58, 2))
        p0 = c0.paragraphs[0]
        r0 = p0.add_run(f"{smart_map.get('organisation', 'ARCHITECTURE STUDIO')}\nBENGALURU · INDIA")
        r0.font.size = Pt(7.5)
        r0.font.color.rgb = RGBColor(0x6B, 0x6E, 0x76)
        _set_run_font_with_devanagari(r0, body_font)

        p1 = c1.paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r1 = p1.add_run(title)
        r1.font.size = Pt(24)
        r1.font.color.rgb = RGBColor(0x1C, 0x1E, 0x24)
        _set_run_font_with_devanagari(r1, heading_font)

        spacer = word_doc.add_paragraph()
        spacer.paragraph_format.space_before = Pt(140)
        p_prep = word_doc.add_paragraph()
        rp = p_prep.add_run(f"Prepared for\n{subtitle}")
        rp.font.size = Pt(10)
        _set_run_font_with_devanagari(rp, body_font)
        if art_png:
            ap = word_doc.add_paragraph()
            ap.paragraph_format.space_before = Pt(24)
            ap.add_run().add_picture(io.BytesIO(art_png), width=Inches(round(printable_w_in, 2)))
        word_doc.add_page_break()
        return True

    if layout_id == "creative-editorial":
        mp = word_doc.add_paragraph()
        mr = mp.add_run(title.upper())
        mr.bold = True
        mr.font.size = Pt(34)
        mr.font.color.rgb = RGBColor(0x2B, 0x2D, 0x42)
        _set_run_font_with_devanagari(mr, heading_font)
        sp = word_doc.add_paragraph()
        sr = sp.add_run(f"ISSUE · {subtitle}")
        sr.font.size = Pt(9.5)
        sr.font.color.rgb = RGBColor(0x63, 0x55, 0xA4)
        _set_run_font_with_devanagari(sr, body_font)
        if art_png:
            ap = word_doc.add_paragraph()
            ap.paragraph_format.space_before = Pt(18)
            ap.add_run().add_picture(io.BytesIO(art_png), width=Inches(round(printable_w_in, 2)))
        word_doc.add_page_break()
        return True

    if layout_id == "swiss-grid":
        if art_png:
            ap = word_doc.add_paragraph()
            ap.add_run().add_picture(io.BytesIO(art_png), width=Inches(1.8))
        tp = word_doc.add_paragraph()
        tp.paragraph_format.space_before = Pt(24)
        tr = tp.add_run(title.upper())
        tr.bold = True
        tr.font.size = Pt(32)
        tr.font.color.rgb = RGBColor(0x11, 0x11, 0x11)
        _set_run_font_with_devanagari(tr, heading_font)
        word_doc.add_page_break()
        return True

    if layout_id == "pure-minimal":
        tp = word_doc.add_paragraph()
        tr = tp.add_run(title)
        tr.font.size = Pt(14)
        _set_run_font_with_devanagari(tr, heading_font)
        dp = word_doc.add_paragraph()
        dp.paragraph_format.space_before = Pt(380)
        dr = dp.add_run(smart_map.get("date", ""))
        dr.font.size = Pt(9)
        dr.font.color.rgb = RGBColor(0x71, 0x71, 0x7A)
        _set_run_font_with_devanagari(dr, body_font)
        word_doc.add_page_break()
        return True

    return False


def export_document_to_docx_bytes(doc: Document, version: DocumentVersion) -> bytes:
    """Render canonical DocumentVersion content_json into an editable Word .docx."""
    parsed = DocumentContentSchema.model_validate(version.content_json)
    word_doc = DocxDocument()
    cfg = _configure_styles(word_doc, doc)
    heading_font: str = cfg["heading_font"]
    body_font: str = cfg["body_font"]
    accent_rgb: RGBColor = cfg["accent_rgb"]
    heading_rgb: RGBColor = cfg["heading_rgb"]
    text_rgb: RGBColor = cfg["text_rgb"]
    table_header_bg: str = cfg["table_header_bg"]
    callout_bg: str = cfg["callout_bg"]
    default_body_pt: float = cfg["body_pt"]
    title_pt: float = float(cfg.get("title_pt") or 28.0)
    default_lh: float = cfg["line_height"]
    default_space_after: float = cfg["space_after_pt"]
    default_table_border: str = cfg["default_table_border"]
    default_table_align: str = cfg["default_table_align"]
    caption_italic: bool = cfg["caption_italic"]
    caption_pt: float = cfg["caption_pt"]
    active_printable_w_in: float = float(cfg.get("printable_w_in") or 6.2)
    active_printable_h_in: float = float(cfg.get("printable_h_in") or 9.0)
    section_args: dict[str, Any] = cfg["section_args"]
    heading_numbering: str = str(cfg.get("heading_numbering") or "none")
    smart_map: dict[str, str] = cfg.get("smart_map") or {}
    layout_id: str = str(cfg.get("layout_id") or "")
    h_counters = [0, 0, 0, 0]

    has_cover = any(b.type == "cover_page" for b in parsed.blocks)
    if cfg.get("include_cover_page") and not has_cover:
        cov_title = substitute_smart_fields(parsed.title or doc.title, smart_map)
        cov_sub = str((doc.preferences_json or {}).get("audience") or "Prepared with Docrift")
        if not _render_bespoke_cover(
            word_doc,
            layout_id=layout_id,
            title=cov_title,
            subtitle=cov_sub,
            heading_font=heading_font,
            body_font=body_font,
            accent_rgb=accent_rgb,
            printable_w_in=active_printable_w_in,
            smart_map=smart_map,
        ):
            cov_p = word_doc.add_paragraph()
            cov_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            cov_p.paragraph_format.space_before = Pt(72)
            cov_p.paragraph_format.space_after = Pt(16)
            cov_run = cov_p.add_run(cov_title)
            cov_run.bold = True
            cov_run.font.size = Pt(28)
            cov_run.font.color.rgb = accent_rgb
            _set_run_font_with_devanagari(cov_run, heading_font)
            sub_p = word_doc.add_paragraph()
            sub_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            sub_r = sub_p.add_run(cov_sub)
            _set_run_font_with_devanagari(sub_r, body_font)
            sub_r.font.size = Pt(12)
            sub_r.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
            word_doc.add_page_break()

    for block in parsed.blocks:
        if smart_map:
            block = block.model_copy(
                update={
                    "text": substitute_smart_fields(block.text, smart_map),
                    "caption": substitute_smart_fields(block.caption, smart_map),
                }
            )
        meta: dict[str, Any] = block.meta or {}
        raw_pf = meta.get("paragraph_format")
        para_fmt: dict[str, Any] = raw_pf if isinstance(raw_pf, dict) else {}
        raw_es = meta.get("element_style")
        el_style: dict[str, Any] = raw_es if isinstance(raw_es, dict) else {}
        role = str(para_fmt.get("semantic_role") or "")

        if block.type == "heading":
            if role == "title":
                p = word_doc.add_paragraph(style="Title")
                _append_rich_runs(
                    p,
                    block,
                    fallback_font=heading_font,
                    fallback_color=heading_rgb,
                    fallback_pt=title_pt,
                    default_bold=True,
                )
            else:
                lvl = min(max(block.level or 1, 1), 4)
                rendered_block = block
                if heading_numbering in ("decimal", "roman-decimal") and block.text and not block.text[0].isdigit():
                    h_counters[lvl - 1] += 1
                    for k in range(lvl, 4):
                        h_counters[k] = 0
                    prefix = ".".join(str(h_counters[k]) for k in range(lvl)) + " "
                    rendered_block = block.model_copy(update={"text": f"{prefix}{block.text}"})
                p = word_doc.add_heading("", level=lvl)
                _append_rich_runs(
                    p,
                    rendered_block,
                    fallback_font=heading_font,
                    fallback_color=accent_rgb if lvl == 1 else heading_rgb,
                )
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.keep_together = True
            _apply_paragraph_format(
                p,
                para_fmt,
                default_line_height=default_lh,
                default_space_after_pt=-1.0,
            )

        elif block.type == "paragraph":
            style_name = "Subtitle" if role == "subtitle" else "Normal"
            p = word_doc.add_paragraph(style=style_name)
            is_caption_role = role == "caption"
            _append_rich_runs(
                p,
                block,
                fallback_font=body_font,
                fallback_color=RGBColor(0x46, 0x45, 0x55) if is_caption_role else text_rgb,
                fallback_pt=caption_pt if is_caption_role else default_body_pt,
                default_italic=caption_italic if is_caption_role else role == "quote",
            )
            _apply_paragraph_format(
                p,
                para_fmt,
                default_line_height=default_lh,
                default_space_after_pt=default_space_after,
            )

        elif block.type == "bullet_list":
            raw_levels = para_fmt.get("item_levels")
            levels: list[Any] = raw_levels if isinstance(raw_levels, list) else []
            for idx, item in enumerate(block.items):
                lvl = min(max(int(levels[idx]) if idx < len(levels) else 0, 0), 2)
                preferred_style = "List Bullet" if lvl == 0 else f"List Bullet {lvl + 1}"
                style_to_use = preferred_style if preferred_style in word_doc.styles else "List Bullet"
                p = word_doc.add_paragraph(style=style_to_use)
                if lvl > 0:
                    p.paragraph_format.left_indent = Pt(18 * (lvl + 1))
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(4)
                p.paragraph_format.line_spacing = round(min(2.0, max(1.05, default_lh)), 2)
                run = p.add_run(item)
                _set_run_font_with_devanagari(run, body_font)
                run.font.size = Pt(default_body_pt)
                run.font.color.rgb = text_rgb

        elif block.type == "numbered_list":
            raw_levels_num = para_fmt.get("item_levels")
            levels_num: list[Any] = raw_levels_num if isinstance(raw_levels_num, list) else []
            for idx, item in enumerate(block.items):
                lvl = min(max(int(levels_num[idx]) if idx < len(levels_num) else 0, 0), 2)
                preferred_style = "List Number" if lvl == 0 else f"List Number {lvl + 1}"
                style_to_use = preferred_style if preferred_style in word_doc.styles else "List Number"
                p = word_doc.add_paragraph(style=style_to_use)
                if lvl > 0:
                    p.paragraph_format.left_indent = Pt(18 * (lvl + 1))
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(4)
                p.paragraph_format.line_spacing = round(min(2.0, max(1.05, default_lh)), 2)
                run = p.add_run(item)
                _set_run_font_with_devanagari(run, body_font)
                run.font.size = Pt(default_body_pt)
                run.font.color.rgb = text_rgb

        elif block.type == "table" and block.rows:
            cols = max(len(r) for r in block.rows)
            if cols > 0:
                tbl = word_doc.add_table(rows=len(block.rows), cols=cols)
                tbl.autofit = False
                border_mode = str(el_style.get("table_border_style") or default_table_border)
                tbl.style = "Table Grid" if border_mode == "grid" else "Normal Table"
                col_w = Inches(round(active_printable_w_in / cols, 3))
                cell_align = _ALIGN_MAP.get(
                    str(el_style.get("table_cell_align") or default_table_align),
                    WD_ALIGN_PARAGRAPH.LEFT,
                )
                for r_idx, row in enumerate(block.rows):
                    tbl_row = tbl.rows[r_idx]
                    _mark_row_cant_split(tbl_row)
                    if r_idx == 0 and block.has_header:
                        _mark_row_repeat_header(tbl_row)
                    for c_idx in range(cols):
                        val = row[c_idx] if c_idx < len(row) else ""
                        cell = tbl_row.cells[c_idx]
                        cell.width = col_w
                        cell.text = ""
                        cp = cell.paragraphs[0]
                        cp.alignment = cell_align
                        if r_idx == 0 and block.has_header:
                            cp.paragraph_format.keep_with_next = True
                        run = cp.add_run(val)
                        _set_run_font_with_devanagari(run, body_font)
                        run.font.size = Pt(max(9.0, default_body_pt - 0.5))
                        if r_idx == 0 and block.has_header:
                            run.bold = True
                            _set_cell_shading(cell, table_header_bg)

        elif block.type == "callout":
            tbl = word_doc.add_table(rows=1, cols=1)
            tbl.autofit = False
            _mark_row_cant_split(tbl.rows[0])
            cell = tbl.rows[0].cells[0]
            cell.width = Inches(round(active_printable_w_in, 3))
            _set_cell_shading(cell, callout_bg)
            cp = cell.paragraphs[0]
            if block.caption:
                title_run = cp.add_run(f"{block.caption}\n")
                title_run.bold = True
                title_run.font.color.rgb = accent_rgb
                _set_run_font_with_devanagari(title_run, heading_font)
            _append_rich_runs(cp, block, fallback_font=body_font, fallback_pt=default_body_pt)

        elif block.type == "image" and block.asset_id:
            asset = UploadedAsset.objects.filter(pk=block.asset_id, document=doc).first()
            if asset and storage_exists(asset.storage_key):
                img_bytes = read_bytes(asset.storage_key)
                width_in = _bounded_image_width_in(
                    io.BytesIO(img_bytes),
                    float(block.width_pct),
                    active_printable_w_in,
                    max(2.0, active_printable_h_in - 0.7),
                )
                img_align = _ALIGN_MAP.get(str(el_style.get("align") or "center"), WD_ALIGN_PARAGRAPH.CENTER)
                p = word_doc.add_paragraph()
                p.alignment = img_align
                p.paragraph_format.keep_together = True
                shape = p.add_run().add_picture(io.BytesIO(img_bytes), width=Inches(width_in))
                _set_alt_text(shape, block.alt_text or asset.alt_text)
                if block.caption or asset.caption:
                    p.paragraph_format.keep_with_next = True
                    cap_p = word_doc.add_paragraph()
                    cap_p.alignment = img_align
                    cap_run = cap_p.add_run(block.caption or asset.caption)
                    cap_run.italic = caption_italic
                    cap_run.font.size = Pt(caption_pt)
                    cap_run.font.color.rgb = RGBColor(0x46, 0x45, 0x55)

        elif block.type in ("chart", "flowchart", "diagram", "timeline"):
            png_bytes = _resolve_visual_png_bytes(block, doc)
            if png_bytes:
                width_in = _bounded_image_width_in(
                    io.BytesIO(png_bytes),
                    float(block.width_pct),
                    active_printable_w_in,
                    max(2.0, active_printable_h_in - 0.7),
                )
                vis_align = _ALIGN_MAP.get(str(el_style.get("align") or "center"), WD_ALIGN_PARAGRAPH.CENTER)
                p = word_doc.add_paragraph()
                p.alignment = vis_align
                p.paragraph_format.keep_together = True
                shape = p.add_run().add_picture(io.BytesIO(png_bytes), width=Inches(width_in))
                _set_alt_text(shape, block.alt_text or block.text)
                if block.caption:
                    p.paragraph_format.keep_with_next = True
                    cap_p = word_doc.add_paragraph()
                    cap_p.alignment = vis_align
                    cap_run = cap_p.add_run(block.caption)
                    cap_run.italic = caption_italic
                    cap_run.font.size = Pt(caption_pt)
                    cap_run.font.color.rgb = RGBColor(0x46, 0x45, 0x55)

        elif block.type == "page_break":
            sec_orient = str(meta.get("section_orientation") or "").lower()
            if sec_orient in ("portrait", "landscape"):
                new_sec = word_doc.add_section(WD_SECTION.NEW_PAGE)
                active_printable_w_in, active_printable_h_in = _apply_section_layout(
                    new_sec,
                    **{**section_args, "orientation": sec_orient},
                )
            else:
                word_doc.add_page_break()

        elif block.type == "cover_page":
            cov_title = block.text or doc.title
            cov_sub = block.caption or "Prepared with Docrift"
            if not _render_bespoke_cover(
                word_doc,
                layout_id=layout_id,
                title=cov_title,
                subtitle=cov_sub,
                heading_font=heading_font,
                body_font=body_font,
                accent_rgb=accent_rgb,
                printable_w_in=active_printable_w_in,
                smart_map=smart_map,
            ):
                p = word_doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.space_before = Pt(64)
                p.paragraph_format.space_after = Pt(12)
                r = p.add_run(cov_title)
                r.bold = True
                r.font.size = Pt(28)
                r.font.color.rgb = accent_rgb
                _set_run_font_with_devanagari(r, heading_font)
                if block.caption:
                    sub = word_doc.add_paragraph()
                    sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    sr = sub.add_run(block.caption)
                    sr.font.size = Pt(11.5)
                    sr.font.color.rgb = RGBColor(0x46, 0x45, 0x55)
                    _set_run_font_with_devanagari(sr, body_font)
                word_doc.add_page_break()

        elif block.type == "table_of_contents":
            word_doc.add_heading("Table of Contents", level=1)
            toc_field = word_doc.add_paragraph()
            fld_simple = OxmlElement("w:fldSimple")
            fld_simple.set(qn("w:instr"), 'TOC \\o "1-3" \\h \\z \\u')
            toc_field._p.append(fld_simple)
            for b in parsed.blocks:
                if b.type == "heading" and b.text:
                    tp = word_doc.add_paragraph()
                    indent = "  " * max((b.level or 1) - 1, 0)
                    tr = tp.add_run(f"{indent}• {substitute_smart_fields(b.text, smart_map)}")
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
            _set_run_font_with_devanagari(fr, body_font)
            fr.font.size = Pt(9)
            fr.font.color.rgb = RGBColor(0x46, 0x45, 0x55)

    out = io.BytesIO()
    word_doc.save(out)
    return out.getvalue()
