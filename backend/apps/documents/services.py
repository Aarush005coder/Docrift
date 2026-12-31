"""Document lifecycle, versioned content JSON SSOT, and DocumentBlock index sync."""

from __future__ import annotations

import hashlib
import json
import logging
import mimetypes
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any

from django.db import transaction
from rest_framework import status

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document, DocumentBlock, DocumentTheme, DocumentVersion
from apps.visuals.models import UploadedAsset
from config.exceptions import DocuPolishError
from schemas.document import DocumentContentSchema
from services.analysis.audience_profiles import normalize_audience_profile
from services.extraction.extractor import (
    ExtractionResult,
    document_content_to_dict,
    extract_docx_bytes,
    extract_plain_text,
)
from services.extraction.pdf_extractor import extract_pdf_bytes
from services.storage import delete_storage_key, read_bytes, write_bytes
from services.validation.upload_validator import (
    validate_and_sanitize_image,
    validate_document_upload,
)

logger = logging.getLogger(__name__)

SAMPLE_REPORT_TEXT = (
    "Northstar Logistics — Q3 Sustainability & Operations Report\n\n"
    "1. Executive Summary\n"
    "Northstar Logistics completed solar retrofits across two regional hubs and expanded "
    "electric last-mile delivery routes by 24% during Q3 2026, lowering per-shipment "
    "emissions while maintaining 99.2% on-time performance.\n\n"
    "2. Supply Chain Emissions\n"
    "Regional fulfillment centers reduced grid electricity draw by 18.4% during Q3 following "
    "rooftop solar commissioning in Denver and Portland. Combined facility throughput rose 11% "
    "over the same period without adding peak-hour diesel backup.\n\n"
    "2.1 Facility Energy Mix\n"
    "Quarterly solar generation grew from 140 MWh in Q1 2026 to 210 MWh in Q2 2026 and "
    "280 MWh in Q3 2026, while grid draw dropped from 410 MWh in Q1 to 385 MWh in Q2 and "
    "334 MWh in Q3.\n"
    "Portland Hub reached 62% solar share with 1.42 kWh per pallet; Denver Hub reached "
    "54% solar share with 1.58 kWh per pallet.\n\n"
    "Automated Dispatch Workflow\n"
    "Step 1: Route Audit evaluates payload weight and hub battery charge.\n"
    "Step 2: EV Assignment matches electric cargo vans to regional routes under 180 miles.\n"
    "Step 3: Carbon Ledger logs verified kWh and tailpipe savings per manifest.\n\n"
    "3. Fleet Electrification\n"
    "Urban delivery vans averaged 168 miles per charge across 42 routes, outperforming "
    "baseline range projections by 9% even with summer climate-control loads. Cargo EV "
    "range reached 215 miles compared to 170 miles for electric box trucks.\n\n"
    "4. Q4 Rollout Plan\n"
    "In October 2026, charger commissioning completes in Seattle; November 2026 transitions "
    "18 regional vans to overnight off-peak charging; December 2026 publishes the audited "
    "annual carbon ledger.\n"
)


def compute_content_hash(content_json: dict[str, Any]) -> str:
    serialized = json.dumps(content_json, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def ensure_default_theme(style_key: str = "professional") -> DocumentTheme:
    slug = style_key.lower() if style_key else "professional"
    theme = DocumentTheme.objects.filter(slug=slug, is_system_preset=True).first()
    if theme:
        return theme
    theme, _ = DocumentTheme.objects.get_or_create(
        slug="professional",
        defaults={
            "name": "Professional",
            "is_system_preset": True,
            "style_key": DocumentTheme.StyleKey.PROFESSIONAL,
            "tokens_json": {
                "heading_font": "Mulish",
                "body_font": "Radio Canada Big",
                "accent_color": "#3525CD",
                "margin_mm": 20,
            },
        },
    )
    return theme


def rebuild_block_index(version: DocumentVersion) -> list[DocumentBlock]:
    """Rebuild DocumentBlock index rows atomically from canonical content_json."""
    DocumentBlock.objects.filter(version=version).delete()
    blocks_data = version.content_json.get("blocks", [])
    created: list[DocumentBlock] = []
    for idx, blk in enumerate(blocks_data):
        raw_blk_id = str(blk.get("id") or "")
        try:
            parsed_blk_uuid = uuid.UUID(raw_blk_id) if raw_blk_id else uuid.uuid4()
        except ValueError:
            parsed_blk_uuid = uuid.uuid5(uuid.NAMESPACE_DNS, raw_blk_id)
        blk["id"] = str(parsed_blk_uuid)
        text_parts = [str(blk.get("text", ""))]
        if blk.get("items"):
            text_parts.extend(str(item) for item in blk["items"])
        if blk.get("rows"):
            for row in blk["rows"]:
                text_parts.extend(str(c) for c in row)
        source_id = blk.get("source_block_id")
        try:
            parsed_source = uuid.UUID(source_id) if source_id else None
        except ValueError:
            parsed_source = None

        created.append(
            DocumentBlock(
                block_uuid=parsed_blk_uuid,
                document=version.document,
                version=version,
                position=idx,
                block_type=str(blk.get("type", "paragraph")),
                heading_level=blk.get("level"),
                text_content=" ".join(p for p in text_parts if p).strip(),
                source_block_id=parsed_source,
                metadata_json={
                    k: v for k, v in blk.items() if k not in {"id", "type", "text", "level", "source_block_id"}
                },
            )
        )
    if created:
        DocumentBlock.objects.bulk_create(created)
    return created


def _persist_extraction(
    document: Document,
    owner: User,
    extraction: ExtractionResult,
) -> DocumentVersion:
    """Persist extracted blocks, any embedded DOCX images, and create immutable v1."""
    content_dict = document_content_to_dict(extraction.content)

    # Store any images extracted from DOCX/PDF into private UploadedAsset storage
    failed_image_ids: set[str] = set()
    for ext_img in extraction.extracted_images:
        try:
            sanitized = validate_and_sanitize_image(ext_img.filename, ext_img.data)
            storage_key, _ = write_bytes("assets", sanitized.extension, sanitized.data)
            asset = UploadedAsset.objects.create(
                document=document,
                owner=owner,
                original_filename=sanitized.filename,
                mime_type=sanitized.mime_type,
                storage_key=storage_key,
                width_px=sanitized.width_px,
                height_px=sanitized.height_px,
                file_size_bytes=sanitized.size_bytes,
                alt_text=ext_img.alt_text,
                caption=ext_img.caption,
                exif_stripped=True,
            )
            for blk in content_dict.get("blocks", []):
                if blk.get("id") == ext_img.placeholder_block_id:
                    blk["asset_id"] = str(asset.id)
                    blk.setdefault("meta", {})["asset_filename"] = asset.original_filename
        except Exception:
            if ext_img.placeholder_block_id:
                failed_image_ids.add(ext_img.placeholder_block_id)
    if failed_image_ids:
        content_dict["blocks"] = [
            blk for blk in content_dict.get("blocks", []) if blk.get("id") not in failed_image_ids
        ]

    version = DocumentVersion.objects.create(
        document=document,
        version_number=1,
        kind=DocumentVersion.Kind.ORIGINAL,
        summary="Initial document extraction",
        content_json=content_dict,
        import_report_json=extraction.import_report.model_dump(),
        content_hash=compute_content_hash(content_dict),
        created_by=owner,
    )
    rebuild_block_index(version)
    document.current_version = 1
    document.word_count = extraction.import_report.word_count
    if extraction.content.title and document.title in ("", "Untitled Document"):
        document.title = extraction.content.title[:255]
    document.save(update_fields=["current_version", "word_count", "title", "updated_at"])
    return version


@transaction.atomic
def create_document_from_text_or_sample(
    owner: User,
    *,
    title: str = "",
    text_content: str = "",
    use_sample: bool = False,
    preferences: dict[str, Any] | None = None,
) -> Document:
    prefs_obj, _ = UserPreference.objects.get_or_create(user=owner)
    doc_defaults = prefs_obj.document_defaults_json if isinstance(prefs_obj.document_defaults_json, dict) else {}
    gen_settings = prefs_obj.general_settings_json if isinstance(prefs_obj.general_settings_json, dict) else {}
    merged_prefs: dict[str, Any] = {
        "style": prefs_obj.default_style,
        "audience": prefs_obj.default_audience,
        "density": doc_defaults.get("visual_density") or prefs_obj.default_density,
        "page_size": doc_defaults.get("page_size") or prefs_obj.default_page_size,
        "page_margins": doc_defaults.get("page_margins") or "standard",
        "allowed_visual_types": prefs_obj.allowed_visual_types,
        "ai_mode": prefs_obj.ai_mode,
        "auto_enhance": gen_settings.get("default_processing_mode", "auto") == "auto",
        "accent_color": "#3525CD",
    }
    if doc_defaults:
        merged_prefs["formatting_settings"] = {
            "style": prefs_obj.default_style,
            "default_font_family": doc_defaults.get("default_font_family", "Radio Canada Big"),
            "heading_font_family": doc_defaults.get("heading_font_family", "Mulish"),
            "body_font_size_pt": doc_defaults.get("body_font_size_pt", 11),
            "heading_color": doc_defaults.get("heading_color", "#1B1B24"),
            "default_line_height": doc_defaults.get("line_spacing", 1.35),
            "paragraph_spacing_pt": doc_defaults.get("paragraph_spacing_pt", 8),
            "page_size": doc_defaults.get("page_size", prefs_obj.default_page_size),
            "custom_page_width_mm": doc_defaults.get("custom_page_width_mm", 210),
            "custom_page_height_mm": doc_defaults.get("custom_page_height_mm", 297),
            "page_margins": doc_defaults.get("page_margins", "standard"),
            "custom_margins_mm": doc_defaults.get(
                "custom_margins_mm", {"top": 20, "bottom": 20, "left": 20, "right": 20}
            ),
        }
        merged_prefs["document_defaults"] = dict(doc_defaults)
    if prefs_obj.audience_profile_json:
        merged_prefs["audience_profile"] = prefs_obj.audience_profile_json
    if preferences:
        merged_prefs.update({k: v for k, v in preferences.items() if v is not None})

    raw_aud = merged_prefs.get("audience_profile")
    aud_keys = (
        "audience_type",
        "class_level",
        "stream",
        "academic_field",
        "professional_document_type",
    )
    if isinstance(raw_aud, dict) or any(k in merged_prefs for k in aud_keys):
        aud_input = raw_aud if isinstance(raw_aud, dict) else merged_prefs
        norm_aud = normalize_audience_profile(aud_input)
        fp = norm_aud["formatting_profile"]
        merged_prefs["audience_profile"] = norm_aud
        merged_prefs["audience"] = norm_aud["audience_label"]
        merged_prefs["audience_type"] = norm_aud["audience_type"]
        merged_prefs["class_level"] = norm_aud["class_level"]
        merged_prefs["stream"] = norm_aud["stream"]
        merged_prefs["academic_field"] = norm_aud["academic_field"]
        merged_prefs["professional_document_type"] = norm_aud["professional_document_type"]
        merged_prefs["complexity_level"] = fp["complexity_level"]
        merged_prefs["text_density"] = fp["text_density"]
        merged_prefs.setdefault("density", fp["visual_density"])
        merged_prefs.setdefault("body_font_size", fp["body_font_size"])
        merged_prefs.setdefault("section_spacing", fp["section_spacing"])
        merged_prefs.setdefault("heading_scale", fp["heading_scale"])
        merged_prefs.setdefault("line_height", fp["line_height"])

    theme = ensure_default_theme(str(merged_prefs.get("style", "professional")))

    if use_sample:
        doc_title = title or "Q3_Operations_Report_Sample"
        doc = Document.objects.create(
            owner=owner,
            title=doc_title,
            original_filename="Q3_Operations_Report_Sample.txt",
            source_type=Document.SourceType.SAMPLE,
            theme=theme,
            preferences_json=merged_prefs,
            is_sample=True,
            status=Document.Status.UPLOADED,
        )
        extraction = extract_plain_text(SAMPLE_REPORT_TEXT, title=doc_title, source_type="sample")
        _persist_extraction(doc, owner, extraction)
        return doc

    source_type = Document.SourceType.PASTE if text_content else Document.SourceType.DOCX
    doc = Document.objects.create(
        owner=owner,
        title=title or "Untitled Document",
        source_type=source_type,
        theme=theme,
        preferences_json=merged_prefs,
        status=Document.Status.UPLOADED,
    )
    if text_content.strip():
        raw_bytes = text_content.encode("utf-8")
        key, sha = write_bytes("originals", ".txt", raw_bytes)
        doc.original_storage_key = key
        doc.original_sha256 = sha
        doc.file_size_bytes = len(raw_bytes)
        doc.original_filename = f"{doc.title[:60]}.txt"
        doc.save(
            update_fields=[
                "original_storage_key",
                "original_sha256",
                "file_size_bytes",
                "original_filename",
            ]
        )
        extraction = extract_plain_text(text_content, title=doc.title, source_type="paste")
        _persist_extraction(doc, owner, extraction)
    return doc


def _classify_upload_failure_stage(exc: DocuPolishError, default_stage: str) -> str:
    details = exc.details if isinstance(exc.details, dict) else {}
    explicit_stage = str(details.get("stage") or "").strip()
    if explicit_stage:
        return explicit_stage
    code = exc.error_code
    if code in {"unsupported_file_type", "mime_mismatch", "invalid_docx_magic", "invalid_pdf_magic"}:
        return "UNSUPPORTED_FORMAT"
    if code in {"empty_file", "empty_document", "empty_pdf_pages", "empty_pdf_text"}:
        return "EMPTY_DOCUMENT_CONTENT"
    if code == "ocr_timeout":
        return "PROCESSING_TIMEOUT"
    if code in {"ocr_failed", "ocr_unavailable", "ocr_language_unavailable"}:
        return "OCR_FAILED"
    if code in {"corrupt_pdf"}:
        return "PDF_EXTRACTION_FAILED"
    if code in {"corrupt_docx", "invalid_docx_structure", "unsafe_or_invalid_xml"}:
        return "DOCX_EXTRACTION_FAILED"
    return default_stage


def _with_stage_details(exc: DocuPolishError, *, stage: str, ext: str, mime_type: str) -> DocuPolishError:
    details = dict(exc.details) if isinstance(exc.details, dict) else {}
    details.setdefault("stage", stage)
    details.setdefault("file_extension", ext)
    details.setdefault("mime_type", mime_type)
    exc.details = details
    return exc


@transaction.atomic
def ingest_uploaded_file(document: Document, owner: User, filename: str, data: bytes) -> DocumentVersion:
    started_at = time.monotonic()
    ext = Path(filename or "").suffix.lower()
    mime_type = mimetypes.guess_type(filename or "")[0] or "application/octet-stream"
    file_size = len(data or b"")
    current_stage = "FILE_VALIDATION_FAILED"
    uploaded_key = ""

    try:
        validated = validate_document_upload(filename, data)
        ext = validated.extension
        file_size = validated.size_bytes

        current_stage = "STORAGE_UPLOAD_FAILED"
        uploaded_key, sha = write_bytes("originals", validated.extension, validated.data)

        current_stage = "STORAGE_DOWNLOAD_FAILED"
        try:
            downloaded_bytes = read_bytes(uploaded_key)
        except DocuPolishError:
            raise
        except Exception as exc:
            raise DocuPolishError(
                "Uploaded document could not be retrieved from storage for extraction.",
                code="storage_read_failed",
                status_code=502,
                details={"stage": "STORAGE_DOWNLOAD_FAILED"},
            ) from exc

        if len(downloaded_bytes) != validated.size_bytes or hashlib.sha256(downloaded_bytes).hexdigest() != sha:
            raise DocuPolishError(
                "Uploaded document integrity check failed after storage transfer. Please retry.",
                code="storage_integrity_failed",
                status_code=502,
                details={"stage": "STORAGE_DOWNLOAD_FAILED"},
            )

        current_stage = "TEMP_FILE_CREATION_FAILED"
        temp_path = ""
        try:
            with tempfile.NamedTemporaryFile(
                suffix=validated.extension,
                prefix="docrift_ingest_",
                delete=False,
            ) as tmp_file:
                tmp_file.write(downloaded_bytes)
                tmp_file.flush()
                temp_path = tmp_file.name
            if not temp_path or not os.path.isfile(temp_path) or os.path.getsize(temp_path) != len(downloaded_bytes):
                raise OSError("Temporary file verification failed")
            extract_bytes = Path(temp_path).read_bytes()
        except DocuPolishError:
            raise
        except Exception as exc:
            raise DocuPolishError(
                "Unable to stage temporary document file for extraction.",
                code="temp_file_failed",
                status_code=500,
                details={"stage": "TEMP_FILE_CREATION_FAILED"},
            ) from exc
        finally:
            if temp_path and os.path.exists(temp_path):
                try:
                    os.unlink(temp_path)
                except OSError:
                    logger.warning("Failed to remove temporary ingestion file for doc=%s", document.id)

        if validated.source_type == "docx":
            current_stage = "DOCX_EXTRACTION_FAILED"
            extraction = extract_docx_bytes(extract_bytes, filename=validated.filename)
        elif validated.source_type == "pdf":
            current_stage = "PDF_EXTRACTION_FAILED"
            prefs = dict(document.preferences_json or {})
            preferred_ocr_lang = str(prefs.get("ocr_language") or "auto")
            extraction = extract_pdf_bytes(
                extract_bytes,
                filename=validated.filename,
                ocr_language=preferred_ocr_lang,
            )
            prefs["source_pdf_metadata"] = {
                "original_filename": validated.filename,
                "file_size_bytes": validated.size_bytes,
                "page_count": extraction.import_report.page_count,
                "page_dimensions_mm": extraction.import_report.page_dimensions_mm[:10],
                "is_scanned": extraction.import_report.is_scanned,
                "ocr_used": extraction.import_report.ocr_used,
                "ocr_available": extraction.import_report.ocr_available,
                "scanned_page_count": extraction.import_report.scanned_page_count,
                "ocr_page_count": extraction.import_report.ocr_page_count,
                "ocr_pages": extraction.import_report.ocr_pages[:25],
                "ocr_languages_used": extraction.import_report.ocr_languages_used,
                "ocr_status": extraction.import_report.ocr_status,
                "multi_column_suspected": extraction.import_report.multi_column_suspected,
                "source_pdf_preserved": True,
            }
            document.preferences_json = prefs
        else:
            current_stage = "EMPTY_DOCUMENT_CONTENT"
            text = extract_bytes.decode("utf-8", errors="replace")
            extraction = extract_plain_text(text, title=document.title, source_type="txt")

        has_usable_content = bool(extraction.content.blocks) or bool(extraction.extracted_images)
        if not has_usable_content:
            raise DocuPolishError(
                "No readable text, tables, or images were found in this document.",
                code="empty_document",
                status_code=400,
                details={"stage": "EMPTY_DOCUMENT_CONTENT"},
            )

        # Clear existing versions only after validation, storage roundtrip, and non-empty extraction succeed
        document.versions.all().delete()
        document.original_storage_key = uploaded_key
        document.original_sha256 = sha
        document.original_filename = validated.filename
        document.file_size_bytes = validated.size_bytes
        document.source_type = (
            Document.SourceType.DOCX
            if validated.source_type == "docx"
            else Document.SourceType.PDF
            if validated.source_type == "pdf"
            else Document.SourceType.TXT
        )
        if not document.title or document.title == "Untitled Document":
            document.title = validated.filename.rsplit(".", 1)[0][:255]
        document.status = Document.Status.UPLOADED
        document.save()

        version = _persist_extraction(document, owner, extraction)
        duration_ms = int((time.monotonic() - started_at) * 1000)
        logger.info(
            "Document ingested successfully (doc_id=%s ext=%s mime=%s stage=EXTRACTION_OK size=%s duration_ms=%s blocks=%s)",
            document.id,
            ext,
            mime_type,
            file_size,
            duration_ms,
            len(extraction.content.blocks),
        )
        return version
    except DocuPolishError as exc:
        if uploaded_key:
            delete_storage_key(uploaded_key)
        resolved_stage = _classify_upload_failure_stage(exc, current_stage)
        _with_stage_details(exc, stage=resolved_stage, ext=ext, mime_type=mime_type)
        duration_ms = int((time.monotonic() - started_at) * 1000)
        logger.warning(
            "Document ingestion failed (doc_id=%s ext=%s mime=%s stage=%s exception=%s code=%s size=%s duration_ms=%s error=%s)",
            document.id,
            ext,
            mime_type,
            resolved_stage,
            type(exc).__name__,
            exc.error_code,
            file_size,
            duration_ms,
            exc.user_message[:160],
        )
        raise
    except Exception as exc:
        if uploaded_key:
            delete_storage_key(uploaded_key)
        duration_ms = int((time.monotonic() - started_at) * 1000)
        logger.warning(
            "Unexpected document ingestion error (doc_id=%s ext=%s mime=%s stage=%s exception=%s size=%s duration_ms=%s)",
            document.id,
            ext,
            mime_type,
            current_stage,
            type(exc).__name__,
            file_size,
            duration_ms,
        )
        raise DocuPolishError(
            "Unable to process uploaded document right now. Please try again.",
            code="extraction_failed",
            status_code=500,
            details={"stage": current_stage, "file_extension": ext, "mime_type": mime_type},
        ) from exc


@transaction.atomic
def save_document_version(
    document: Document,
    user: User,
    *,
    expected_version: int,
    content_json: dict[str, Any],
    kind: str = DocumentVersion.Kind.MANUAL_EDIT,
    summary: str = "Edited document",
) -> DocumentVersion:
    """Save a new DocumentVersion with optimistic locking (409 on stale version)."""
    locked_doc = Document.objects.select_for_update().get(pk=document.pk)
    if expected_version != locked_doc.current_version:
        raise DocuPolishError(
            "This document changed since you last loaded it. Reload the latest version before saving.",
            code="version_conflict",
            status_code=status.HTTP_409_CONFLICT,
            details={
                "expected_version": expected_version,
                "current_version": locked_doc.current_version,
            },
        )

    validated = DocumentContentSchema.model_validate(content_json)
    normalized = validated.model_dump()
    next_version = locked_doc.current_version + 1

    latest_prev = locked_doc.versions.order_by("-version_number").first()
    import_report = latest_prev.import_report_json if latest_prev else {}

    new_ver = DocumentVersion.objects.create(
        document=locked_doc,
        version_number=next_version,
        kind=kind,
        summary=summary[:255],
        content_json=normalized,
        import_report_json=import_report,
        content_hash=compute_content_hash(normalized),
        created_by=user,
    )
    rebuild_block_index(new_ver)
    locked_doc.current_version = next_version
    locked_doc.title = validated.title[:255] or locked_doc.title
    word_count = sum(
        len(b.text.split()) + sum(len(i.split()) for i in b.items) + sum(len(c.split()) for r in b.rows for c in r)
        for b in validated.blocks
    )
    locked_doc.word_count = word_count
    locked_doc.save(update_fields=["current_version", "title", "word_count", "updated_at"])
    return new_ver


@transaction.atomic
def duplicate_document(document: Document, owner: User, title: str | None = None) -> Document:
    latest = document.versions.order_by("-version_number").first()
    new_doc = Document.objects.create(
        owner=owner,
        title=(title or f"{document.title} (Copy)")[:255],
        original_filename=document.original_filename,
        source_type=document.source_type,
        word_count=document.word_count,
        status=Document.Status.READY if latest else Document.Status.UPLOADED,
        theme=document.theme,
        preferences_json=dict(document.preferences_json),
        current_version=1,
        is_sample=False,
    )
    if latest:
        ver = DocumentVersion.objects.create(
            document=new_doc,
            version_number=1,
            kind=DocumentVersion.Kind.ORIGINAL,
            summary=f"Duplicated from {document.title}",
            content_json=latest.content_json,
            import_report_json=latest.import_report_json,
            content_hash=latest.content_hash,
            created_by=owner,
        )
        rebuild_block_index(ver)
    return new_doc


def purge_document_files(document: Document) -> None:
    """Cleanly delete stored files associated with a document before hard purge."""
    delete_storage_key(document.original_storage_key)
    for asset in document.assets.all():
        delete_storage_key(asset.storage_key)
    for vis in document.generated_visuals.all():
        delete_storage_key(vis.svg_storage_key)
        delete_storage_key(vis.png_storage_key)
    for exp in document.export_jobs.all():
        delete_storage_key(exp.output_storage_key)
