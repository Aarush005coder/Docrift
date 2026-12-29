"""Deterministic ImportReport note factory, state resolver, and client sanitizer."""

from __future__ import annotations

import copy
import uuid
from typing import Any, Literal

from schemas.document import ExtractionNoteSchema, ImportWarningSchema

Severity = Literal["info", "warning", "error"]
NoteCategory = Literal["note", "not_extracted", "needs_review"]
ImportState = Literal["clean", "notes", "partial", "failed"]

_PARTIAL_CONTENT_CODES = {
    "scanned_page_no_text",
    "ocr_unavailable",
    "ocr_empty",
    "ocr_failed",
    "ocr_timeout",
    "image_not_extracted",
}


def format_extraction_message(
    code: str,
    *,
    page_number: int | None = None,
    location_label: str | None = None,
    element_label: str = "",
) -> str:
    """Build deterministic user-facing message strictly from code and real location."""
    if page_number is not None:
        loc = f"Page {page_number}"
    elif location_label:
        loc = location_label
    else:
        loc = "this document"

    if code == "table_degraded":
        if page_number is not None:
            return f"Page {page_number} contains a table whose original formatting could not be fully preserved."
        return f"A table near {loc} had complex formatting that was simplified."
    if code == "scanned_page_no_text":
        return (
            f"Page {page_number} appears to be a scanned image without selectable text and needs OCR."
            if page_number is not None
            else "A page appears to be a scanned image without selectable text and needs OCR."
        )
    if code == "ocr_unavailable":
        return (
            f"Page {page_number} appears scanned and needs OCR, which is not enabled on this server."
            if page_number is not None
            else "A scanned page needs OCR, which is not enabled on this server."
        )
    if code == "ocr_timeout":
        return (
            f"OCR timed out on scanned Page {page_number}. Try a clearer scan or smaller file."
            if page_number is not None
            else "OCR timed out on a scanned page. Try a clearer scan or smaller file."
        )
    if code == "ocr_language_unavailable":
        label = element_label or "Requested OCR language"
        return (
            f"{label} is not installed on this server for scanned Page {page_number}; fallback OCR was applied where available."
            if page_number is not None
            else f"{label} is not installed on this server; fallback OCR was applied where available."
        )
    if code in {"ocr_empty", "ocr_failed"}:
        return (
            f"Text on scanned Page {page_number} could not be read reliably and needs manual review."
            if page_number is not None
            else "Text on a scanned page could not be read reliably and needs manual review."
        )
    if code == "ocr_page":
        return (
            f"Text on Page {page_number} was read from a scanned image. Check spelling and numbers carefully."
            if page_number is not None
            else "Text on a scanned page was read from an image. Check spelling and numbers carefully."
        )
    if code == "image_not_extracted":
        suffix = f" on Page {page_number}" if page_number is not None else (f" near {location_label}" if location_label else "")
        return f"An embedded image{suffix} could not be imported (supported formats: PNG, JPG, WebP)."
    if code == "reading_order_uncertain":
        if page_number is not None:
            return f"Page {page_number} uses multiple columns; check that paragraphs follow the intended reading order."
        return "Multi-column text was combined into single reading order; verify paragraph order."
    if code == "unsupported_element":
        label = element_label or "An embedded element"
        return f"{label} near {loc} could not be imported as an editable element."
    if code == "encoding_issue":
        return f"Some characters near {loc} could not be decoded cleanly and were replaced."
    return f"An extraction adjustment occurred near {loc}."


def build_extraction_note(
    code: str,
    *,
    severity: Severity = "warning",
    category: NoteCategory = "note",
    block_id: str | None = None,
    page_number: int | None = None,
    location_label: str | None = None,
    element_label: str = "",
    technical: str = "",
) -> ExtractionNoteSchema:
    """Create a validated ExtractionNoteSchema with no fabricated page numbers."""
    msg = format_extraction_message(
        code,
        page_number=page_number,
        location_label=location_label,
        element_label=element_label,
    )
    return ExtractionNoteSchema(
        id=str(uuid.uuid4()),
        code=code,
        severity=severity,
        category=category,
        block_id=block_id,
        page_number=page_number,
        location_label=location_label,
        message=msg,
        technical=technical[:500],
    )


def compute_import_state(
    notes: list[ExtractionNoteSchema],
    *,
    has_usable_blocks: bool = True,
    failed: bool = False,
) -> ImportState:
    """Compute mutually exclusive clean | notes | partial | failed state."""
    if failed or not has_usable_blocks:
        return "failed"
    if any(
        n.severity == "error" or (n.severity != "info" and n.code in _PARTIAL_CONTENT_CODES)
        for n in notes
    ):
        return "partial"
    if any(n.severity == "warning" for n in notes):
        return "notes"
    # Clean (zero notes, or harmless info-only notes shown quietly without attention alert)
    return "clean"


def legacy_warnings_to_extraction_notes(
    warnings: list[dict[str, Any]],
    *,
    source_type: str,
) -> list[ExtractionNoteSchema]:
    """Synthesize structured ExtractionNote dicts lazily for older documents lacking extraction_notes."""
    synthesized: list[ExtractionNoteSchema] = []
    for idx, w in enumerate(warnings):
        el_type = str(w.get("element_type") or "")
        loc = str(w.get("location") or "").strip()
        page_num: int | None = None
        loc_label: str | None = loc or None
        if source_type == "pdf" and loc.lower().startswith("page "):
            try:
                page_num = int(loc.split()[1])
                loc_label = f"Page {page_num}"
            except (IndexError, ValueError):
                page_num = None
        if el_type == "unsupported_image":
            synthesized.append(
                build_extraction_note(
                    "image_not_extracted",
                    severity="error",
                    category="not_extracted",
                    page_number=page_num,
                    location_label=None if page_num else (loc_label or "Document body"),
                )
            )
        elif el_type in {"embedded_ooxml_chart", "text_box"}:
            synthesized.append(
                build_extraction_note(
                    "unsupported_element",
                    severity="info",
                    category="not_extracted",
                    page_number=None,
                    location_label=loc_label or "Document body",
                    element_label="Native Word chart" if el_type == "embedded_ooxml_chart" else "Floating text box",
                )
            )
        elif el_type == "scanned_page_no_ocr":
            synthesized.append(
                build_extraction_note(
                    "ocr_unavailable",
                    severity="error",
                    category="not_extracted",
                    page_number=page_num,
                    location_label=loc_label,
                )
            )
        elif el_type in {"ocr_empty", "ocr_failed"}:
            synthesized.append(
                build_extraction_note(
                    el_type,
                    severity="error",
                    category="needs_review",
                    page_number=page_num,
                    location_label=loc_label,
                )
            )
        elif el_type == "ocr_page":
            synthesized.append(
                build_extraction_note(
                    "ocr_page",
                    severity="warning",
                    category="needs_review",
                    page_number=page_num,
                    location_label=loc_label,
                )
            )
        elif el_type == "multi_column_pdf":
            synthesized.append(
                build_extraction_note(
                    "reading_order_uncertain",
                    severity="warning",
                    category="needs_review",
                    page_number=page_num,
                    location_label=loc_label or "Multi-column section",
                )
            )
        else:
            synthesized.append(
                build_extraction_note(
                    el_type or f"note_{idx}",
                    severity="warning",
                    category="note",
                    page_number=page_num,
                    location_label=loc_label,
                )
            )
    return synthesized


def sanitize_import_report_for_client(report: dict[str, Any] | None) -> dict[str, Any]:
    """Strip server-only technical field and backfill structured notes cleanly."""
    if not isinstance(report, dict):
        return {"source_type": "unknown", "import_state": "clean", "extraction_notes": [], "warnings": []}

    cleaned = copy.deepcopy(report)
    src_type = str(cleaned.get("source_type") or "")
    raw_notes = cleaned.get("extraction_notes")
    if not isinstance(raw_notes, list) or (not raw_notes and cleaned.get("warnings")):
        synthesized = legacy_warnings_to_extraction_notes(
            list(cleaned.get("warnings") or []),
            source_type=src_type,
        )
        raw_notes = [n.model_dump() for n in synthesized]

    sanitized_notes: list[dict[str, Any]] = []
    parsed_for_state: list[ExtractionNoteSchema] = []
    for item in raw_notes or []:
        if not isinstance(item, dict):
            continue
        item_copy = dict(item)
        item_copy.pop("technical", None)
        # Enforce Part 1.2 rule: DOCX/TXT never receive invented page numbers
        if src_type != "pdf":
            item_copy["page_number"] = None
        sanitized_notes.append(item_copy)
        try:
            parsed_for_state.append(ExtractionNoteSchema.model_validate(item_copy))
        except Exception:
            continue

    cleaned["extraction_notes"] = sanitized_notes
    if not cleaned.get("import_state"):
        cleaned["import_state"] = compute_import_state(parsed_for_state, has_usable_blocks=True)
    return cleaned


def notes_to_legacy_warnings(notes: list[ExtractionNoteSchema]) -> list[ImportWarningSchema]:
    """Keep legacy ImportReport.warnings populated cleanly for compatibility."""
    out: list[ImportWarningSchema] = []
    for n in notes:
        loc = f"Page {n.page_number}" if n.page_number is not None else (n.location_label or "Document")
        out.append(
            ImportWarningSchema(
                element_type=n.code,
                location=loc,
                reason=n.message,
                count=1,
            )
        )
    return out
