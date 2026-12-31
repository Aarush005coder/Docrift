"""Extraction service for DOCX, TXT, and pasted text with stable UUIDs & ImportReport."""

from __future__ import annotations

import io
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from typing import Any

import defusedxml.ElementTree as DefusedET
from docx import Document as DocxDocument
from docx.oxml.ns import qn

from config.exceptions import DocuPolishError
from schemas.document import (
    DocumentBlockSchema,
    DocumentContentSchema,
    ExtractionNoteSchema,
    ImportReportSchema,
)
from services.extraction.import_report import (
    build_extraction_note,
    compute_import_state,
    notes_to_legacy_warnings,
)
from services.validation.upload_validator import validate_and_sanitize_image

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_NUMBERED_HEADING_RE = re.compile(r"^(?:\d+(?:\.\d+){0,3}\.?)\s+[A-Z\u0900-\u097F].{1,90}$")
_BULLET_LINE_RE = re.compile(r"^\s*[-*•]\s+(.+)$")
_NUMBERED_LIST_RE = re.compile(r"^\s*\d+[.)]\s+(.+)$")


@dataclass
class ExtractedImage:
    filename: str
    data: bytes
    alt_text: str = ""
    caption: str = ""
    placeholder_block_id: str = ""


@dataclass
class ExtractionResult:
    content: DocumentContentSchema
    import_report: ImportReportSchema
    extracted_images: list[ExtractedImage] = field(default_factory=list)


def _has_devanagari(text: str) -> bool:
    return bool(_DEVANAGARI_RE.search(text))


def _has_non_ascii(text: str) -> bool:
    return any(ord(ch) > 127 for ch in text)


def _count_words(blocks: list[DocumentBlockSchema]) -> int:
    total = 0
    for b in blocks:
        if b.text:
            total += len(b.text.split())
        for item in b.items:
            total += len(item.split())
        for row in b.rows:
            for cell in row:
                total += len(cell.split())
    return total


def _looks_like_heading(line: str, prev_blank: bool, next_blank: bool) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 95:
        return False
    if _BULLET_LINE_RE.match(stripped) or _NUMBERED_LIST_RE.match(stripped):
        return bool(_NUMBERED_HEADING_RE.match(stripped) and len(stripped.split()) <= 10 and not stripped.endswith("."))
    if stripped.startswith("#"):
        return True
    if _NUMBERED_HEADING_RE.match(stripped) and not stripped.endswith("."):
        return True
    if stripped.isupper() and 2 <= len(stripped.split()) <= 10:
        return True
    return bool(prev_blank and next_blank and len(stripped.split()) <= 9 and stripped[-1] not in ".!?;,")


def _numbered_heading_level(line: str, is_first_block: bool) -> int:
    """Infer 1..4 heading depth from multi-level numbering or chapter cues."""
    stripped = line.strip()
    m_multi = re.match(r"^(\d+(?:\.\d+){1,3})\.?\s+", stripped)
    if m_multi:
        return min(m_multi.group(1).count(".") + 1, 4)
    if re.match(r"^(?:chapter|part|unit|module)\s+\d+", stripped, re.IGNORECASE):
        return 1
    if is_first_block:
        return 1
    return 1 if re.match(r"^\d+\.\s+", stripped) else 2


def _extract_docx_para_hints(para: Any) -> dict[str, Any]:
    """Extract font size, bold dominance, and optional rich inline runs from a python-docx paragraph."""
    sizes: list[tuple[float, int]] = []
    non_empty_runs = [r for r in para.runs if r.text and r.text.strip()]
    all_bold = bool(non_empty_runs) and all(bool(r.bold) for r in non_empty_runs)
    has_mixed_formatting = False
    rich_runs: list[dict[str, Any]] = []

    if non_empty_runs:
        styles_seen: set[tuple[bool, bool, bool]] = set()
        for r in para.runs:
            txt = r.text or ""
            if not txt:
                continue
            b = bool(r.bold)
            it = bool(r.italic)
            ul = bool(r.underline)
            if txt.strip():
                styles_seen.add((b, it, ul))
                if r.font and r.font.size and getattr(r.font.size, "pt", None):
                    sizes.append((float(r.font.size.pt), len(txt)))
            rich_runs.append(
                {
                    "text": txt,
                    **({"bold": True} if b else {}),
                    **({"italic": True} if it else {}),
                    **({"underline": True} if ul else {}),
                }
            )
        has_mixed_formatting = len(styles_seen) > 1

    hints: dict[str, Any] = {}
    if sizes:
        dominant_pt = max(sizes, key=lambda pair: pair[1])[0]
        hints["docx_font_size_pt"] = round(dominant_pt, 1)
    if all_bold:
        hints["docx_all_bold"] = True
    if has_mixed_formatting and rich_runs:
        hints["rich_runs"] = rich_runs
    return hints


def extract_plain_text(text: str, title: str = "Untitled Document", source_type: str = "txt") -> ExtractionResult:
    """Extract structured blocks with stable UUIDs from plain TXT or pasted text."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    blocks: list[DocumentBlockSchema] = []

    i = 0
    n = len(lines)
    list_buffer: list[str] = []
    list_levels: list[int] = []
    list_kind: str | None = None

    def flush_list() -> None:
        nonlocal list_buffer, list_levels, list_kind
        if list_buffer and list_kind:
            min_lvl = min(list_levels) if list_levels else 0
            normalized_levels = [max(0, min(2, lvl - min_lvl)) for lvl in list_levels]
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="bullet_list" if list_kind == "bullet" else "numbered_list",
                    items=list(list_buffer),
                    origin="original",
                    meta={"paragraph_format": {"item_levels": normalized_levels}},
                )
            )
        list_buffer = []
        list_levels = []
        list_kind = None

    while i < n:
        raw = lines[i]
        stripped = raw.strip()
        prev_blank = i == 0 or not lines[i - 1].strip()
        next_blank = i == n - 1 or not lines[i + 1].strip()

        if not stripped:
            flush_list()
            i += 1
            continue

        bullet_match = _BULLET_LINE_RE.match(raw)
        num_match = _NUMBERED_LIST_RE.match(raw)
        indent_spaces = len(raw[: len(raw) - len(raw.lstrip(" \t"))].replace("\t", "    "))
        item_lvl = min(2, indent_spaces // 2)

        if bullet_match:
            if list_kind not in (None, "bullet"):
                flush_list()
            list_kind = "bullet"
            list_buffer.append(bullet_match.group(1).strip())
            list_levels.append(item_lvl)
            i += 1
            continue

        # Numbered headings (e.g. "1. Introduction" or "1.1 Background")
        # followed by prose are headings, not 1-item lists
        is_numbered_section_heading = False
        if num_match and _NUMBERED_HEADING_RE.match(stripped) and not stripped.endswith(".") and not list_buffer:
            j = i + 1
            while j < n and not lines[j].strip():
                j += 1
            next_non_blank = lines[j] if j < n else ""
            if not _NUMBERED_LIST_RE.match(next_non_blank):
                is_numbered_section_heading = True

        if (
            num_match
            and not is_numbered_section_heading
            and not (_NUMBERED_HEADING_RE.match(stripped) and prev_blank and next_blank)
        ):
            if list_kind not in (None, "numbered"):
                flush_list()
            list_kind = "numbered"
            list_buffer.append(num_match.group(1).strip())
            list_levels.append(item_lvl)
            i += 1
            continue

        flush_list()

        if stripped.startswith("#"):
            hashes = len(stripped) - len(stripped.lstrip("#"))
            level = min(max(hashes, 1), 6)
            heading_text = stripped.lstrip("#").strip()
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="heading",
                    level=level,
                    text=heading_text,
                    origin="original",
                )
            )
        elif _looks_like_heading(stripped, prev_blank, next_blank):
            level = _numbered_heading_level(stripped, is_first_block=not blocks)
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="heading",
                    level=level,
                    text=stripped,
                    origin="original",
                )
            )
        else:
            # Merge only true soft-wrapped lines into a paragraph;
            # keep distinct headings, cues, and crisp single-line items separate
            para_lines = [stripped]
            while i + 1 < n and lines[i + 1].strip():
                nxt_raw = lines[i + 1]
                nxt = nxt_raw.strip()
                prev_line = para_lines[-1]
                if (
                    _BULLET_LINE_RE.match(nxt_raw)
                    or _NUMBERED_LIST_RE.match(nxt_raw)
                    or nxt.startswith("#")
                    or (_NUMBERED_HEADING_RE.match(nxt) and not nxt.endswith("."))
                    or re.match(r"^(?:note|important|tip|warning|definition|example|figure|fig\.|table)\b", nxt, re.I)
                ):
                    break
                # Stop after a standalone short title/cue line before its body/points
                if (
                    len(para_lines) == 1
                    and len(prev_line.split()) <= 9
                    and prev_line[-1] not in ",;-"
                    and (prev_line.endswith(":") or prev_line[-1] not in ".!?")
                ):
                    break
                # Preserve stacked single-sentence lines (e.g., pasted point lists or notes) as distinct blocks
                if (
                    prev_line[-1] in ".!?"
                    and len(prev_line.split()) <= 26
                    and len(nxt.split()) <= 26
                    and nxt[:1].isupper()
                ):
                    break
                para_lines.append(nxt)
                i += 1
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="paragraph",
                    text=" ".join(para_lines),
                    origin="original",
                )
            )
        i += 1

    flush_list()

    if not title or title == "Untitled Document":
        for b in blocks:
            if b.type == "heading" and b.text:
                title = b.text[:180]
                break

    full_text = "\n".join(b.text + " " + " ".join(b.items) for b in blocks)
    notes: list[ExtractionNoteSchema] = []
    if "\ufffd" in full_text:
        affected_block = next(
            (b for b in blocks if "\ufffd" in b.text or any("\ufffd" in i for i in b.items)),
            None,
        )
        notes.append(
            build_extraction_note(
                "encoding_issue",
                severity="warning",
                category="needs_review",
                block_id=affected_block.id if affected_block else None,
                page_number=None,
                location_label="Imported text",
                technical="utf8_replacement_char_detected",
            )
        )
    report = ImportReportSchema(
        source_type=source_type,
        import_state=compute_import_state(notes, has_usable_blocks=bool(blocks)),
        paragraph_count=sum(1 for b in blocks if b.type == "paragraph"),
        heading_count=sum(1 for b in blocks if b.type == "heading"),
        list_count=sum(1 for b in blocks if b.type in ("bullet_list", "numbered_list")),
        word_count=_count_words(blocks),
        has_unicode_non_ascii=_has_non_ascii(full_text),
        has_devanagari=_has_devanagari(full_text),
        extraction_notes=notes,
        warnings=notes_to_legacy_warnings(notes),
    )
    return ExtractionResult(
        content=DocumentContentSchema(title=title, blocks=blocks),
        import_report=report,
    )


def _extract_docx_footnotes_and_hyperlinks(
    data: bytes,
) -> tuple[list[str], int, list[ExtractionNoteSchema]]:
    footnotes: list[str] = []
    hyperlink_count = 0
    notes: list[ExtractionNoteSchema] = []
    with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
        names = set(zf.namelist())
        if "word/document.xml" in names:
            root = DefusedET.fromstring(zf.read("word/document.xml"))
            w_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            hyperlink_count = len(root.findall(f".//{w_ns}hyperlink"))
            if root.findall(".//{http://schemas.openxmlformats.org/drawingml/2006/chart}chart"):
                notes.append(
                    build_extraction_note(
                        "unsupported_element",
                        severity="info",
                        category="not_extracted",
                        page_number=None,
                        location_label="Document body",
                        element_label="Embedded Word chart",
                        technical="word/document.xml drawingml chart",
                    )
                )
            if root.findall(f".//{w_ns}txbxContent"):
                notes.append(
                    build_extraction_note(
                        "unsupported_element",
                        severity="info",
                        category="not_extracted",
                        page_number=None,
                        location_label="Document body",
                        element_label="Floating Word text box",
                        technical="word/document.xml w:txbxContent",
                    )
                )
        if "word/footnotes.xml" in names:
            fn_root = DefusedET.fromstring(zf.read("word/footnotes.xml"))
            w_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            for fn in fn_root.findall(f".//{w_ns}footnote"):
                fn_type = fn.attrib.get(f"{w_ns}type", "")
                if fn_type in {"separator", "continuationSeparator"}:
                    continue
                txt = "".join(t.text or "" for t in fn.findall(f".//{w_ns}t")).strip()
                if txt:
                    footnotes.append(txt)
    return footnotes, hyperlink_count, notes


def is_docx_parser_available() -> bool:
    """Return True when python-docx is available in the runtime."""
    return DocxDocument is not None


def extract_docx_bytes(data: bytes, filename: str = "document.docx") -> ExtractionResult:
    """Extract blocks, tables, embedded images, footnotes, and structured ImportReport from DOCX."""
    try:
        doc = DocxDocument(io.BytesIO(data))
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded DOCX file could not be opened or appears corrupted.",
            code="corrupt_docx",
            status_code=400,
            details={"stage": "DOCX_EXTRACTION_FAILED", "error_type": type(exc).__name__},
        ) from exc

    blocks: list[DocumentBlockSchema] = []
    extracted_images: list[ExtractedImage] = []
    notes: list[ExtractionNoteSchema] = []

    try:
        footnotes, hyperlink_count, xml_notes = _extract_docx_footnotes_and_hyperlinks(data)
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded DOCX XML metadata could not be parsed cleanly.",
            code="corrupt_docx",
            status_code=400,
            details={"stage": "DOCX_EXTRACTION_FAILED", "error_type": type(exc).__name__},
        ) from exc
    notes.extend(xml_notes)

    # Map body children in true document order (paragraphs + tables)
    try:
        para_map = {p._element: p for p in doc.paragraphs}
        table_map = {t._element: t for t in doc.tables}
        body_children = list(doc.element.body)
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded DOCX body structure is corrupted or unreadable.",
            code="corrupt_docx",
            status_code=400,
            details={"stage": "DOCX_EXTRACTION_FAILED", "error_type": type(exc).__name__},
        ) from exc
    current_section = "Document opening"

    list_buffer: list[str] = []
    list_levels: list[int] = []
    list_kind: str | None = None

    def flush_list() -> None:
        nonlocal list_buffer, list_levels, list_kind
        if list_buffer and list_kind:
            min_lvl = min(list_levels) if list_levels else 0
            normalized_levels = [max(0, min(2, lvl - min_lvl)) for lvl in list_levels]
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="bullet_list" if list_kind == "bullet" else "numbered_list",
                    items=list(list_buffer),
                    origin="original",
                    meta={"paragraph_format": {"item_levels": normalized_levels}},
                )
            )
        list_buffer = []
        list_levels = []
        list_kind = None

    for child in body_children:
        if child in para_map:
            para = para_map[child]
            text = para.text.strip()
            style_name = (para.style.name if para.style else "") or ""

            # Check embedded inline images in this paragraph
            blips = child.findall(".//{http://schemas.openxmlformats.org/drawingml/2006/main}blip")
            for blip in blips:
                r_id = blip.attrib.get(qn("r:embed"))
                if r_id and r_id in doc.part.related_parts:
                    rel_part = doc.part.related_parts[r_id]
                    img_name = getattr(rel_part, "partname", "image.png").split("/")[-1]
                    try:
                        sanitized = validate_and_sanitize_image(img_name, rel_part.blob)
                        blk_id = str(uuid.uuid4())
                        extracted_images.append(
                            ExtractedImage(
                                filename=sanitized.filename,
                                data=sanitized.data,
                                alt_text=text[:200] if text else sanitized.filename,
                                placeholder_block_id=blk_id,
                            )
                        )
                        flush_list()
                        blocks.append(
                            DocumentBlockSchema(
                                id=blk_id,
                                type="image",
                                caption=text[:200] if text.lower().startswith("figure") else "",
                                alt_text=sanitized.filename,
                                origin="original",
                                meta={"pending_asset_filename": sanitized.filename},
                            )
                        )
                    except Exception as exc:
                        notes.append(
                            build_extraction_note(
                                "image_not_extracted",
                                severity="error",
                                category="not_extracted",
                                block_id=blocks[-1].id if blocks else None,
                                page_number=None,
                                location_label=current_section,
                                technical=f"docx_image={img_name}: {exc}",
                            )
                        )

            if not text:
                continue

            if style_name.startswith("Heading") or style_name in ("Title", "Subtitle"):
                flush_list()
                current_section = f'Section "{text[:60]}"'
                if style_name == "Title":
                    level = 1
                    h_meta: dict[str, Any] = {
                        "is_docx_title": True,
                        "paragraph_format": {"semantic_role": "title"},
                    }
                elif style_name == "Subtitle":
                    level = 2
                    h_meta = {
                        "paragraph_format": {"semantic_role": "subtitle"},
                    }
                else:
                    try:
                        level = min(max(int(style_name.split()[-1]), 1), 6)
                    except ValueError:
                        level = 2
                    h_meta = {
                        "docx_heading_level": min(level, 4),
                        "paragraph_format": {"semantic_role": f"h{min(level, 4)}"},
                    }
                blocks.append(
                    DocumentBlockSchema(
                        id=str(uuid.uuid4()),
                        type="heading",
                        level=level,
                        text=text,
                        origin="original",
                        meta=h_meta,
                    )
                )
            elif "List Bullet" in style_name or (
                child.find(f".//{qn('w:numPr')}") is not None
                and "Number" not in style_name
                and not re.match(r"^\s*\d+[.)]\s+", text)
            ):
                if list_kind not in (None, "bullet"):
                    flush_list()
                list_kind = "bullet"
                ilvl_el = child.find(f".//{qn('w:ilvl')}")
                ilvl = 0
                if ilvl_el is not None:
                    try:
                        ilvl = min(max(int(ilvl_el.attrib.get(qn("w:val"), 0)), 0), 2)
                    except (TypeError, ValueError):
                        ilvl = 0
                list_buffer.append(text)
                list_levels.append(ilvl)
            elif "List Number" in style_name or (
                child.find(f".//{qn('w:numPr')}") is not None
                and ("Number" in style_name or re.match(r"^\s*\d+[.)]\s+", text))
            ):
                if list_kind not in (None, "numbered"):
                    flush_list()
                list_kind = "numbered"
                ilvl_el = child.find(f".//{qn('w:ilvl')}")
                ilvl = 0
                if ilvl_el is not None:
                    try:
                        ilvl = min(max(int(ilvl_el.attrib.get(qn("w:val"), 0)), 0), 2)
                    except (TypeError, ValueError):
                        ilvl = 0
                list_buffer.append(text)
                list_levels.append(ilvl)
            else:
                flush_list()
                # Check for explicit page break in runs
                has_page_break = bool(child.findall(f".//{qn('w:br')}[@{qn('w:type')}='page']"))
                p_hints = _extract_docx_para_hints(para)
                blocks.append(
                    DocumentBlockSchema(
                        id=str(uuid.uuid4()),
                        type="paragraph",
                        text=text,
                        origin="original",
                        meta=p_hints,
                    )
                )
                if has_page_break:
                    blocks.append(
                        DocumentBlockSchema(
                            id=str(uuid.uuid4()),
                            type="page_break",
                            origin="original",
                        )
                    )

        elif child in table_map:
            flush_list()
            tbl = table_map[child]
            rows_data: list[list[str]] = []
            has_merged = bool(child.findall(f".//{qn('w:gridSpan')}") or child.findall(f".//{qn('w:vMerge')}"))
            for row in tbl.rows:
                rows_data.append([cell.text.strip().replace("\n", " ") for cell in row.cells])
            if rows_data:
                tbl_id = str(uuid.uuid4())
                blocks.append(
                    DocumentBlockSchema(
                        id=tbl_id,
                        type="table",
                        rows=rows_data,
                        has_header=len(rows_data) > 1,
                        origin="original",
                    )
                )
                if has_merged:
                    notes.append(
                        build_extraction_note(
                            "table_degraded",
                            severity="warning",
                            category="needs_review",
                            block_id=tbl_id,
                            page_number=None,
                            location_label=current_section,
                            technical="docx_merged_table_cells",
                        )
                    )

    flush_list()

    if not blocks and not extracted_images and not footnotes:
        raise DocuPolishError(
            "No readable text, tables, or images were found in this DOCX file.",
            code="empty_document",
            status_code=400,
            details={"stage": "EMPTY_DOCUMENT_CONTENT"},
        )

    if footnotes:
        blocks.append(
            DocumentBlockSchema(
                id=str(uuid.uuid4()),
                type="callout",
                callout_kind="info",
                text="Footnotes preserved from source:\n" + "\n".join(f"• {fn}" for fn in footnotes),
                origin="original",
                meta={"source_footnotes": True},
            )
        )

    title = filename.rsplit(".", 1)[0]
    for b in blocks:
        if b.type == "heading" and b.text:
            title = b.text[:180]
            break

    all_text = " ".join(
        [b.text for b in blocks]
        + [" ".join(b.items) for b in blocks]
        + [" ".join(c for r in b.rows for c in r) for b in blocks]
    )

    report = ImportReportSchema(
        source_type="docx",
        import_state=compute_import_state(notes, has_usable_blocks=bool(blocks)),
        paragraph_count=sum(1 for b in blocks if b.type == "paragraph"),
        heading_count=sum(1 for b in blocks if b.type == "heading"),
        list_count=sum(1 for b in blocks if b.type in ("bullet_list", "numbered_list")),
        table_count=sum(1 for b in blocks if b.type == "table"),
        image_count=len(extracted_images),
        hyperlink_count=hyperlink_count,
        footnote_count=len(footnotes),
        word_count=_count_words(blocks),
        has_unicode_non_ascii=_has_non_ascii(all_text),
        has_devanagari=_has_devanagari(all_text),
        extraction_notes=notes,
        warnings=notes_to_legacy_warnings(notes),
    )

    return ExtractionResult(
        content=DocumentContentSchema(title=title, blocks=blocks),
        import_report=report,
        extracted_images=extracted_images,
    )


def document_content_to_dict(content: DocumentContentSchema) -> dict[str, Any]:
    return content.model_dump()
