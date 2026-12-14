"""Document lifecycle, versioned content JSON SSOT, and DocumentBlock index sync."""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any

from django.db import transaction
from rest_framework import status

from apps.accounts.models import User, UserPreference
from apps.documents.models import Document, DocumentBlock, DocumentTheme, DocumentVersion
from apps.visuals.models import UploadedAsset
from config.exceptions import DocuPolishError
from schemas.document import DocumentContentSchema
from services.extraction.extractor import (
    ExtractionResult,
    document_content_to_dict,
    extract_docx_bytes,
    extract_plain_text,
)
from services.extraction.pdf_extractor import extract_pdf_bytes
from services.storage import delete_storage_key, write_bytes
from services.validation.upload_validator import (
    validate_and_sanitize_image,
    validate_document_upload,
)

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
        blk_uuid = blk.get("id") or str(uuid.uuid4())
        blk["id"] = blk_uuid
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
                block_uuid=uuid.UUID(blk_uuid),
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

    # Store any images extracted from DOCX into private UploadedAsset storage
    for ext_img in extraction.extracted_images:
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
    merged_prefs = {
        "style": prefs_obj.default_style,
        "audience": prefs_obj.default_audience,
        "density": prefs_obj.default_density,
        "page_size": prefs_obj.default_page_size,
        "allowed_visual_types": prefs_obj.allowed_visual_types,
        "ai_mode": prefs_obj.ai_mode,
        "accent_color": "#3525CD",
    }
    if preferences:
        merged_prefs.update({k: v for k, v in preferences.items() if v is not None})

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


@transaction.atomic
def ingest_uploaded_file(document: Document, owner: User, filename: str, data: bytes) -> DocumentVersion:
    validated = validate_document_upload(filename, data)
    key, sha = write_bytes("originals", validated.extension, validated.data)

    # Clear existing v1 if re-uploading before edits
    document.versions.all().delete()
    document.original_storage_key = key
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

    if validated.source_type == "docx":
        extraction = extract_docx_bytes(validated.data, filename=validated.filename)
    elif validated.source_type == "pdf":
        extraction = extract_pdf_bytes(validated.data, filename=validated.filename)
    else:
        text = validated.data.decode("utf-8", errors="replace")
        extraction = extract_plain_text(text, title=document.title, source_type="txt")

    return _persist_extraction(document, owner, extraction)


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
