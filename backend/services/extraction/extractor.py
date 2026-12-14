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

from schemas.document import (
    DocumentBlockSchema,
    DocumentContentSchema,
    ImportReportSchema,
    ImportWarningSchema,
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


def extract_plain_text(text: str, title: str = "Untitled Document", source_type: str = "txt") -> ExtractionResult:
    """Extract structured blocks with stable UUIDs from plain TXT or pasted text."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    blocks: list[DocumentBlockSchema] = []

    i = 0
    n = len(lines)
    list_buffer: list[str] = []
    list_kind: str | None = None

    def flush_list() -> None:
        nonlocal list_buffer, list_kind
        if list_buffer and list_kind:
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="bullet_list" if list_kind == "bullet" else "numbered_list",
                    items=list(list_buffer),
                    origin="original",
                )
            )
        list_buffer = []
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

        if bullet_match:
            if list_kind not in (None, "bullet"):
                flush_list()
            list_kind = "bullet"
            list_buffer.append(bullet_match.group(1).strip())
            i += 1
            continue

        if num_match and not (_NUMBERED_HEADING_RE.match(stripped) and prev_blank and next_blank):
            if list_kind not in (None, "numbered"):
                flush_list()
            list_kind = "numbered"
            list_buffer.append(num_match.group(1).strip())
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
            level = 1 if not blocks else 2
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
            # Merge consecutive non-blank lines into a paragraph
            para_lines = [stripped]
            while i + 1 < n and lines[i + 1].strip():
                nxt = lines[i + 1].strip()
                if _BULLET_LINE_RE.match(lines[i + 1]) or _NUMBERED_LIST_RE.match(lines[i + 1]):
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
    report = ImportReportSchema(
        source_type=source_type,
        paragraph_count=sum(1 for b in blocks if b.type == "paragraph"),
        heading_count=sum(1 for b in blocks if b.type == "heading"),
        list_count=sum(1 for b in blocks if b.type in ("bullet_list", "numbered_list")),
        word_count=_count_words(blocks),
        has_unicode_non_ascii=_has_non_ascii(full_text),
        has_devanagari=_has_devanagari(full_text),
    )
    return ExtractionResult(
        content=DocumentContentSchema(title=title, blocks=blocks),
        import_report=report,
    )


def _extract_docx_footnotes_and_hyperlinks(
    data: bytes,
) -> tuple[list[str], int, list[ImportWarningSchema]]:
    footnotes: list[str] = []
    hyperlink_count = 0
    warnings: list[ImportWarningSchema] = []
    with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
        names = set(zf.namelist())
        if "word/document.xml" in names:
            root = DefusedET.fromstring(zf.read("word/document.xml"))
            w_ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            hyperlink_count = len(root.findall(f".//{w_ns}hyperlink"))
            if root.findall(".//{http://schemas.openxmlformats.org/drawingml/2006/chart}chart"):
                warnings.append(
                    ImportWarningSchema(
                        element_type="embedded_ooxml_chart",
                        location="document.xml",
                        reason=("Native Word charts were detected; consider recreating them via DocuPolish Charts."),
                    )
                )
            if root.findall(f".//{w_ns}txbxContent"):
                warnings.append(
                    ImportWarningSchema(
                        element_type="text_box",
                        location="document.xml",
                        reason=("Floating Word text boxes are not directly editable as canvas boxes."),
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
    return footnotes, hyperlink_count, warnings


def extract_docx_bytes(data: bytes, filename: str = "document.docx") -> ExtractionResult:
    """Extract blocks, tables, embedded images, footnotes, and ImportReport from DOCX."""
    doc = DocxDocument(io.BytesIO(data))
    blocks: list[DocumentBlockSchema] = []
    extracted_images: list[ExtractedImage] = []
    warnings: list[ImportWarningSchema] = []

    footnotes, hyperlink_count, xml_warnings = _extract_docx_footnotes_and_hyperlinks(data)
    warnings.extend(xml_warnings)

    # Map body children in true document order (paragraphs + tables)
    para_map = {p._element: p for p in doc.paragraphs}
    table_map = {t._element: t for t in doc.tables}

    list_buffer: list[str] = []
    list_kind: str | None = None

    def flush_list() -> None:
        nonlocal list_buffer, list_kind
        if list_buffer and list_kind:
            blocks.append(
                DocumentBlockSchema(
                    id=str(uuid.uuid4()),
                    type="bullet_list" if list_kind == "bullet" else "numbered_list",
                    items=list(list_buffer),
                    origin="original",
                )
            )
        list_buffer = []
        list_kind = None

    for child in doc.element.body:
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
                    except Exception:
                        warnings.append(
                            ImportWarningSchema(
                                element_type="unsupported_image",
                                location=img_name,
                                reason=("Embedded image format could not be imported (only PNG/JPG/WebP supported)."),
                            )
                        )

            if not text:
                continue

            if style_name.startswith("Heading") or style_name == "Title":
                flush_list()
                level = 1
                if style_name != "Title":
                    try:
                        level = min(max(int(style_name.split()[-1]), 1), 6)
                    except ValueError:
                        level = 2
                blocks.append(
                    DocumentBlockSchema(
                        id=str(uuid.uuid4()),
                        type="heading",
                        level=level,
                        text=text,
                        origin="original",
                    )
                )
            elif "List Bullet" in style_name or (
                child.find(f".//{qn('w:numPr')}") is not None and "Number" not in style_name
            ):
                if list_kind not in (None, "bullet"):
                    flush_list()
                list_kind = "bullet"
                list_buffer.append(text)
            elif "List Number" in style_name:
                if list_kind not in (None, "numbered"):
                    flush_list()
                list_kind = "numbered"
                list_buffer.append(text)
            else:
                flush_list()
                # Check for explicit page break in runs
                has_page_break = bool(child.findall(f".//{qn('w:br')}[@{qn('w:type')}='page']"))
                blocks.append(
                    DocumentBlockSchema(
                        id=str(uuid.uuid4()),
                        type="paragraph",
                        text=text,
                        origin="original",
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
            for row in tbl.rows:
                rows_data.append([cell.text.strip().replace("\n", " ") for cell in row.cells])
            if rows_data:
                blocks.append(
                    DocumentBlockSchema(
                        id=str(uuid.uuid4()),
                        type="table",
                        rows=rows_data,
                        has_header=len(rows_data) > 1,
                        origin="original",
                    )
                )

    flush_list()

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
        warnings=warnings,
    )

    return ExtractionResult(
        content=DocumentContentSchema(title=title, blocks=blocks),
        import_report=report,
        extracted_images=extracted_images,
    )


def document_content_to_dict(content: DocumentContentSchema) -> dict[str, Any]:
    return content.model_dump()
