"""Multi-layer security validation for document and image uploads."""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass
from pathlib import Path

import defusedxml.ElementTree as DefusedET
import filetype
from django.conf import settings
from PIL import Image, ImageOps
from pypdf import PdfReader

from config.exceptions import DocuPolishError

ALLOWED_DOC_EXTS = {".docx", ".txt", ".pdf"}
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp"}
MAX_ZIP_ENTRIES = 1000
MAX_COMPRESSION_RATIO = 100
MAX_PDF_PAGES = 250
_UNSAFE_PDF_ACTIONS = {"/JavaScript", "/JS", "/Launch", "/RichMedia", "/SubmitForm", "/ImportData"}

Image.MAX_IMAGE_PIXELS = 25_000_000


@dataclass
class ValidatedDocumentUpload:
    filename: str
    extension: str
    source_type: str
    data: bytes
    size_bytes: int


@dataclass
class SanitizedImageUpload:
    filename: str
    mime_type: str
    extension: str
    data: bytes
    width_px: int
    height_px: int
    size_bytes: int


def _validate_docx_archive(data: bytes) -> None:
    if len(data) < 4 or not data.startswith(b"PK"):
        raise DocuPolishError(
            "This file does not appear to be a valid DOCX document.",
            code="invalid_docx_magic",
            status_code=400,
        )

    try:
        zf = zipfile.ZipFile(io.BytesIO(data), "r")
    except zipfile.BadZipFile as exc:
        raise DocuPolishError(
            "The uploaded DOCX archive is corrupted or unreadable.",
            code="corrupt_docx",
            status_code=400,
        ) from exc

    with zf:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise DocuPolishError(
                "The DOCX archive exceeds the maximum allowed internal entry count.",
                code="zip_bomb_entries",
                status_code=400,
            )

        names = set()
        total_uncompressed = 0
        for info in infos:
            name = info.filename
            if name.startswith("/") or name.startswith("\\") or ".." in Path(name).parts:
                raise DocuPolishError(
                    "The DOCX archive contains unsafe path entries.",
                    code="zip_path_traversal",
                    status_code=400,
                )
            lower_name = name.lower()
            is_vba = "vbaproject.bin" in lower_name or (lower_name.endswith(".bin") and "vba" in lower_name)
            if is_vba:
                raise DocuPolishError(
                    "Macro-enabled Word documents are not supported for security reasons.",
                    code="macro_enabled_rejected",
                    status_code=400,
                )
            if lower_name in {"encryptedpackage", "encryptioninfo"}:
                raise DocuPolishError(
                    "Password-protected or encrypted documents are not supported.",
                    code="encrypted_docx_rejected",
                    status_code=400,
                )

            total_uncompressed += info.file_size
            if total_uncompressed > settings.MAX_DOCX_UNCOMPRESSED_BYTES:
                raise DocuPolishError(
                    "The DOCX file expands beyond the permitted size limit.",
                    code="zip_bomb_size",
                    status_code=400,
                )
            if info.compress_size > 0 and (info.file_size / info.compress_size) > MAX_COMPRESSION_RATIO:
                raise DocuPolishError(
                    "The DOCX archive compression ratio triggered a safety check.",
                    code="zip_bomb_ratio",
                    status_code=400,
                )
            names.add(name)

        if "word/document.xml" not in names or "[Content_Types].xml" not in names:
            # Check OLE encrypted wrapper or missing OOXML parts
            raise DocuPolishError(
                "The uploaded file is missing required Word document structure.",
                code="invalid_docx_structure",
                status_code=400,
            )

        # XXE-safe parse of core XML entries
        for xml_member in ("word/document.xml", "[Content_Types].xml"):
            try:
                raw_xml = zf.read(xml_member)
                DefusedET.fromstring(raw_xml)
            except Exception as exc:
                raise DocuPolishError(
                    "The DOCX XML structure could not be safely parsed.",
                    code="unsafe_or_invalid_xml",
                    status_code=400,
                ) from exc

        # Check Content_Types for macro-enabled MIME
        ct_xml = zf.read("[Content_Types].xml").decode("utf-8", errors="ignore").lower()
        if "macroenabled" in ct_xml or "vba" in ct_xml:
            raise DocuPolishError(
                "Macro-enabled documents are rejected.",
                code="macro_enabled_rejected",
                status_code=400,
            )


def _pdf_obj_has_unsafe_action(obj: object, visited: set[int] | None = None, depth: int = 0) -> bool:
    """Inspect resolved PDF catalog/action objects for embedded JavaScript or Launch actions."""
    if depth > 6:
        return False
    if visited is None:
        visited = set()
    try:
        resolved = obj.get_object() if hasattr(obj, "get_object") else obj
    except Exception:
        return False
    obj_id = id(resolved)
    if obj_id in visited:
        return False
    visited.add(obj_id)

    if isinstance(resolved, dict):
        action_type = str(resolved.get("/S", ""))
        if action_type in _UNSAFE_PDF_ACTIONS:
            return True
        for key in ("/JS", "/JavaScript", "/Launch"):
            if key in resolved:
                return True
        for key in ("/OpenAction", "/AA", "/A", "/Names", "/Next"):
            if key in resolved and _pdf_obj_has_unsafe_action(resolved[key], visited, depth + 1):
                return True
    elif isinstance(resolved, (list, tuple)):
        for item in resolved[:40]:
            if _pdf_obj_has_unsafe_action(item, visited, depth + 1):
                return True
    return False


def _validate_pdf_structure(data: bytes) -> None:
    """Verify PDF parses cleanly, is not encrypted, stays within page bounds, and lacks scripts."""
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded PDF file is corrupted or unreadable.",
            code="corrupt_pdf",
            status_code=400,
        ) from exc

    if reader.is_encrypted:
        raise DocuPolishError(
            "Password-protected PDF files are not supported.",
            code="encrypted_pdf_rejected",
            status_code=400,
        )

    try:
        root = reader.trailer.get("/Root")
        if root is not None and _pdf_obj_has_unsafe_action(root):
            raise DocuPolishError(
                "PDF files containing embedded scripts or launch actions are rejected for security.",
                code="unsafe_pdf_action",
                status_code=400,
            )
    except DocuPolishError:
        raise
    except Exception:
        pass

    try:
        page_count = len(reader.pages)
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded PDF structure could not be read.",
            code="corrupt_pdf",
            status_code=400,
        ) from exc

    if page_count == 0:
        raise DocuPolishError(
            "The uploaded PDF contains no pages.",
            code="empty_pdf_pages",
            status_code=400,
        )
    if page_count > MAX_PDF_PAGES:
        raise DocuPolishError(
            f"PDF exceeds the maximum supported limit of {MAX_PDF_PAGES} pages.",
            code="pdf_too_many_pages",
            status_code=400,
        )

    for page in reader.pages[: min(page_count, 30)]:
        try:
            annots = page.get("/Annots")
            if annots and _pdf_obj_has_unsafe_action(annots):
                raise DocuPolishError(
                    "PDF annotations with embedded scripts or launch actions are rejected for security.",
                    code="unsafe_pdf_action",
                    status_code=400,
                )
        except DocuPolishError:
            raise
        except Exception:
            continue


def _validate_txt_content(data: bytes) -> None:
    if not data.strip():
        raise DocuPolishError(
            "The uploaded text file is empty.",
            code="empty_document",
            status_code=400,
        )
    if b"\x00" in data[:4096]:
        raise DocuPolishError(
            "The uploaded file appears to be binary rather than plain text.",
            code="invalid_txt_binary",
            status_code=400,
        )
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        try:
            data.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise DocuPolishError(
                "Text files must be UTF-8 or UTF-16 encoded.",
                code="invalid_text_encoding",
                status_code=400,
            ) from exc


def validate_document_upload(filename: str, data: bytes) -> ValidatedDocumentUpload:
    """Validate document extension, size, magic bytes, and OOXML/XXE safety."""
    if not filename:
        raise DocuPolishError("Missing file name.", code="missing_filename", status_code=400)

    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_DOC_EXTS:
        raise DocuPolishError(
            "Unsupported file type. Upload a .docx, .pdf, or .txt document.",
            code="unsupported_file_type",
            status_code=400,
        )

    size_bytes = len(data)
    if size_bytes == 0:
        raise DocuPolishError("The uploaded file is empty.", code="empty_file", status_code=400)
    if size_bytes > settings.MAX_UPLOAD_BYTES:
        max_mb = settings.MAX_UPLOAD_BYTES // (1024 * 1024)
        raise DocuPolishError(
            f"File exceeds the {max_mb} MB upload limit.",
            code="file_too_large",
            status_code=400,
        )

    # Detect encrypted OLE2 compound file (password-protected DOCX uses OLE2 CFBF header)
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        raise DocuPolishError(
            "Password-protected or legacy binary Word documents are not supported.",
            code="encrypted_or_legacy_doc_rejected",
            status_code=400,
        )

    if ext == ".docx":
        kind = filetype.guess(data[:4096])
        if kind is not None and kind.mime not in {
            "application/zip",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }:
            raise DocuPolishError(
                "The file content does not match a DOCX archive.",
                code="mime_mismatch",
                status_code=400,
            )
        _validate_docx_archive(data)
        return ValidatedDocumentUpload(
            filename=Path(filename).name,
            extension=ext,
            source_type="docx",
            data=data,
            size_bytes=size_bytes,
        )

    if ext == ".pdf":
        kind = filetype.guess(data[:4096])
        if not data.startswith(b"%PDF-") or (kind is not None and kind.mime != "application/pdf"):
            raise DocuPolishError(
                "The uploaded file content does not match a valid PDF document.",
                code="invalid_pdf_magic",
                status_code=400,
            )
        _validate_pdf_structure(data)
        return ValidatedDocumentUpload(
            filename=Path(filename).name,
            extension=ext,
            source_type="pdf",
            data=data,
            size_bytes=size_bytes,
        )

    # .txt
    kind = filetype.guess(data[:4096])
    if kind is not None:
        raise DocuPolishError(
            "The uploaded file content does not match plain text.",
            code="mime_mismatch",
            status_code=400,
        )
    _validate_txt_content(data)
    return ValidatedDocumentUpload(
        filename=Path(filename).name,
        extension=ext,
        source_type="txt",
        data=data,
        size_bytes=size_bytes,
    )


def validate_and_sanitize_image(filename: str, data: bytes) -> SanitizedImageUpload:
    """Validate image magic bytes, strip all EXIF/GPS metadata, and re-encode."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise DocuPolishError(
            "Unsupported image format. Upload PNG, JPG, or WebP images.",
            code="unsupported_image_type",
            status_code=400,
        )
    if not data or len(data) > settings.MAX_IMAGE_BYTES:
        raise DocuPolishError(
            "Image must be non-empty and under 5 MB.",
            code="invalid_image_size",
            status_code=400,
        )

    kind = filetype.guess(data[:4096])
    if kind is None or kind.mime not in ALLOWED_IMAGE_MIMES:
        raise DocuPolishError(
            "Image content does not match an allowed PNG, JPG, or WebP format.",
            code="invalid_image_mime",
            status_code=400,
        )

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
        with Image.open(io.BytesIO(data)) as img2:
            # Apply EXIF orientation to pixels, then drop all EXIF/GPS metadata
            transposed = ImageOps.exif_transpose(img2)
            out_buf = io.BytesIO()
            if kind.mime == "image/png":
                if transposed.mode not in ("RGB", "RGBA", "L"):
                    transposed = transposed.convert("RGBA")
                transposed.save(out_buf, format="PNG", optimize=True)
                out_ext = ".png"
            elif kind.mime == "image/webp":
                if transposed.mode not in ("RGB", "RGBA"):
                    transposed = transposed.convert("RGBA")
                transposed.save(out_buf, format="WEBP", quality=90)
                out_ext = ".webp"
            else:
                if transposed.mode != "RGB":
                    transposed = transposed.convert("RGB")
                transposed.save(out_buf, format="JPEG", quality=90, optimize=True)
                out_ext = ".jpg"
            clean_bytes = out_buf.getvalue()
            width_px, height_px = transposed.size
    except DocuPolishError:
        raise
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded image could not be decoded safely.",
            code="corrupt_image",
            status_code=400,
        ) from exc

    return SanitizedImageUpload(
        filename=Path(filename).name,
        mime_type=kind.mime,
        extension=out_ext,
        data=clean_bytes,
        width_px=width_px,
        height_px=height_px,
        size_bytes=len(clean_bytes),
    )
