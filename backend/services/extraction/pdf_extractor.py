"""[V1] PDF extraction via pdfplumber/pypdf with optional pytesseract OCR for scanned pages."""

from __future__ import annotations

import io
import shutil
import uuid

import pdfplumber
from pypdf import PdfReader

from config.exceptions import DocuPolishError
from schemas.document import (
    DocumentBlockSchema,
    DocumentContentSchema,
    ImportReportSchema,
    ImportWarningSchema,
)
from services.extraction.extractor import ExtractionResult, extract_plain_text


def extract_pdf_bytes(data: bytes, filename: str = "document.pdf") -> ExtractionResult:
    """Extract text & tables from PDF; fall back to Tesseract OCR if scanned."""
    if not data.startswith(b"%PDF-"):
        raise DocuPolishError(
            "Uploaded file does not have a valid PDF signature.",
            code="invalid_pdf_magic",
            status_code=400,
        )

    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        raise DocuPolishError(
            "Password-protected PDF files are not supported.",
            code="encrypted_pdf_rejected",
            status_code=400,
        )

    warnings: list[ImportWarningSchema] = []
    blocks: list[DocumentBlockSchema] = []
    extracted_pages_text: list[str] = []

    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page_idx, page in enumerate(pdf.pages, start=1):
            page_text = (page.extract_text() or "").strip()
            if page_text:
                extracted_pages_text.append(page_text)
            else:
                # Scanned page without selectable text
                if shutil.which("tesseract"):
                    try:
                        import pytesseract

                        pil_img = page.to_image(resolution=200).original
                        ocr_text = pytesseract.image_to_string(pil_img).strip()
                        if ocr_text:
                            extracted_pages_text.append(ocr_text)
                            warnings.append(
                                ImportWarningSchema(
                                    element_type="ocr_page",
                                    location=f"Page {page_idx}",
                                    reason="Scanned page text was extracted via OCR; verify spelling.",
                                )
                            )
                    except Exception:
                        warnings.append(
                            ImportWarningSchema(
                                element_type="ocr_failed",
                                location=f"Page {page_idx}",
                                reason="Could not run OCR on scanned page.",
                            )
                        )
                else:
                    warnings.append(
                        ImportWarningSchema(
                            element_type="scanned_page_no_ocr",
                            location=f"Page {page_idx}",
                            reason="Scanned PDF page skipped because Tesseract OCR is not installed.",
                        )
                    )

            for table in page.extract_tables() or []:
                cleaned_rows = [[str(c or "").strip() for c in row] for row in table if row]
                if cleaned_rows:
                    blocks.append(
                        DocumentBlockSchema(
                            id=str(uuid.uuid4()),
                            type="table",
                            rows=cleaned_rows,
                            has_header=len(cleaned_rows) > 1,
                            origin="original",
                        )
                    )

    combined = "\n\n".join(extracted_pages_text)
    if not combined.strip() and not blocks:
        raise DocuPolishError(
            "No readable text was found in this PDF.",
            code="empty_pdf_text",
            status_code=400,
        )

    parsed_text = extract_plain_text(combined, title=filename.rsplit(".", 1)[0], source_type="pdf")
    all_blocks = parsed_text.content.blocks + blocks
    report = ImportReportSchema(
        source_type="pdf",
        paragraph_count=sum(1 for b in all_blocks if b.type == "paragraph"),
        heading_count=sum(1 for b in all_blocks if b.type == "heading"),
        list_count=sum(1 for b in all_blocks if b.type in ("bullet_list", "numbered_list")),
        table_count=sum(1 for b in all_blocks if b.type == "table"),
        word_count=parsed_text.import_report.word_count,
        has_unicode_non_ascii=parsed_text.import_report.has_unicode_non_ascii,
        has_devanagari=parsed_text.import_report.has_devanagari,
        warnings=warnings,
    )
    return ExtractionResult(
        content=DocumentContentSchema(title=parsed_text.content.title, blocks=all_blocks),
        import_report=report,
    )
