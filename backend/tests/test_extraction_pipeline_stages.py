"""End-to-end verification tests for upload, Supabase S3 roundtrip, temp cleanup, extraction stages, and errors."""

from __future__ import annotations

import hashlib
import io
import os
import zipfile
from pathlib import Path
from unittest.mock import MagicMock

import docx
import pytest
from botocore.exceptions import ClientError
from django.test import override_settings
from PIL import Image, ImageDraw
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.documents.models import Document
from services import storage


def _make_docx_bytes(paragraphs: list[str] | None = None, *, with_table: bool = False) -> bytes:
    d = docx.Document()
    if paragraphs is None:
        d.add_heading("Project Overview", level=1)
        d.add_paragraph("Operational efficiency improved by 18% across regional centers.")
    else:
        for idx, text in enumerate(paragraphs):
            if idx == 0 and text:
                d.add_heading(text, level=1)
            else:
                d.add_paragraph(text)
    if with_table:
        tbl = d.add_table(rows=2, cols=2)
        tbl.rows[0].cells[0].text = "Metric"
        tbl.rows[0].cells[1].text = "Value"
        tbl.rows[1].cells[0].text = "Throughput"
        tbl.rows[1].cells[1].text = "420 units/hr"
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _make_text_pdf_bytes(text: str = "Quarterly Revenue Summary 2026 reached 240 MWh.") -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=595.28, height=841.89)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 12 Tf 60 750 Td ({text}) Tj ET".encode("latin-1"))
    page[NameObject("/Contents")] = writer._add_object(stream)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _make_scanned_pdf_bytes(text: str = "SCANNED OCR FALLBACK 2026") -> bytes:
    img = Image.new("RGB", (1200, 320), color="white")
    draw = ImageDraw.Draw(img)
    draw.text((40, 100), text, fill="black", font_size=40)
    out = io.BytesIO()
    img.save(out, format="PDF", resolution=150.0)
    return out.getvalue()


def _install_mock_s3(monkeypatch):
    store: dict[str, tuple[bytes, str, dict[str, str]]] = {}
    client = MagicMock()

    def _put_object(**kwargs):
        store[kwargs["Key"]] = (
            bytes(kwargs["Body"]),
            str(kwargs.get("ContentType") or "application/octet-stream"),
            dict(kwargs.get("Metadata") or {}),
        )
        return {"ETag": '"etag"'}

    def _get_object(**kwargs):
        key = kwargs["Key"]
        if key not in store:
            raise ClientError(
                {"Error": {"Code": "NoSuchKey", "Message": "Not found"}, "ResponseMetadata": {"HTTPStatusCode": 404}},
                "GetObject",
            )
        body, ctype, meta = store[key]
        return {"Body": io.BytesIO(body), "ContentType": ctype, "Metadata": meta}

    def _delete_object(**kwargs):
        store.pop(kwargs["Key"], None)

    client.put_object.side_effect = _put_object
    client.get_object.side_effect = _get_object
    client.delete_object.side_effect = _delete_object
    client.head_bucket.return_value = {}
    monkeypatch.setattr(storage, "is_object_storage_enabled", lambda: True)
    monkeypatch.setattr(storage, "_get_s3_client_and_bucket", lambda: (client, "docrift-private"))
    return store, client


@pytest.mark.django_db
def test_s3_roundtrip_temp_cleanup_and_successful_pdf_docx_enhance(monkeypatch, tmp_path):
    store, fake_s3 = _install_mock_s3(monkeypatch)
    user = User.objects.create_user(email="pipeok@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    monkeypatch.setattr("apps.documents.services.tempfile.gettempdir", lambda: str(tmp_path))

    # 1. PDF upload -> Supabase S3 roundtrip -> temp cleanup -> enhancement
    pdf_bytes = _make_text_pdf_bytes()
    pdf_file = io.BytesIO(pdf_bytes)
    pdf_file.name = "solar_ops.pdf"
    res_pdf = client.post("/api/documents/upload/", {"file": pdf_file}, format="multipart")
    assert res_pdf.status_code == 201, res_pdf.json()
    pdf_doc_id = res_pdf.json()["document"]["id"]
    assert res_pdf.json()["word_count"] >= 5

    pdf_doc = Document.objects.get(pk=pdf_doc_id)
    assert pdf_doc.original_sha256 == hashlib.sha256(pdf_bytes).hexdigest()
    assert f"docrift/{pdf_doc.original_storage_key}" in store
    assert fake_s3.put_object.call_count >= 1
    assert fake_s3.get_object.call_count >= 1
    assert list(tmp_path.glob("docrift_ingest_*")) == []

    enh = client.post(
        f"/api/documents/{pdf_doc_id}/analyze/",
        {"ai_mode": "none", "auto_enhance": True},
        format="json",
    )
    assert enh.status_code == 202

    # 2. DOCX upload -> Supabase S3 roundtrip -> temp cleanup
    docx_bytes = _make_docx_bytes(with_table=True)
    docx_file = io.BytesIO(docx_bytes)
    docx_file.name = "ops_table.docx"
    res_docx = client.post("/api/documents/upload/", {"file": docx_file}, format="multipart")
    assert res_docx.status_code == 201
    assert res_docx.json()["import_report"]["table_count"] == 1
    assert list(tmp_path.glob("docrift_ingest_*")) == []


@pytest.mark.django_db
def test_missing_storage_object_and_upload_failure_preserve_existing_content(monkeypatch, tmp_path):
    store, _ = _install_mock_s3(monkeypatch)
    user = User.objects.create_user(email="preserve@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    # First upload succeeds cleanly
    good = io.BytesIO(_make_docx_bytes(["Keep Title", "Keep existing content intact."]))
    good.name = "keep.docx"
    res1 = client.post("/api/documents/upload/", {"file": good}, format="multipart")
    assert res1.status_code == 201
    doc_id = res1.json()["document"]["id"]
    orig_version_count = Document.objects.get(pk=doc_id).versions.count()

    # Subsequent re-upload fails at STORAGE_DOWNLOAD_FAILED (object missing in S3 after write)
    monkeypatch.setattr("apps.documents.services.read_bytes", lambda _k: (_ for _ in ()).throw(FileNotFoundError("missing")))
    bad_retry = io.BytesIO(_make_docx_bytes(["New Title", "Replacement content."]))
    bad_retry.name = "retry.docx"
    res_fail = client.post(f"/api/documents/{doc_id}/upload/", {"file": bad_retry}, format="multipart")
    assert res_fail.status_code == 502
    assert res_fail.json()["details"]["stage"] == "STORAGE_DOWNLOAD_FAILED"

    # Existing content version was NOT overwritten or wiped
    doc = Document.objects.get(pk=doc_id)
    assert doc.versions.count() == orig_version_count
    content = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]
    assert any("Keep existing content intact." in b.get("text", "") for b in content["blocks"])

    # Empty DOCX re-upload fails with EMPTY_DOCUMENT_CONTENT and leaves existing content intact
    monkeypatch.setattr("apps.documents.services.read_bytes", storage.read_bytes)
    empty_docx = io.BytesIO(_make_docx_bytes(["", "   "]))
    empty_docx.name = "empty.docx"
    res_empty = client.post(f"/api/documents/{doc_id}/upload/", {"file": empty_docx}, format="multipart")
    assert res_empty.status_code == 400
    assert res_empty.json()["code"] == "empty_document"
    assert res_empty.json()["details"]["stage"] == "EMPTY_DOCUMENT_CONTENT"
    content_after = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]
    assert any("Keep existing content intact." in b.get("text", "") for b in content_after["blocks"])


@pytest.mark.django_db
def test_corrupted_pdf_corrupted_docx_unsupported_format_and_scanned_ocr_fallback(monkeypatch, tmp_path):
    store, _ = _install_mock_s3(monkeypatch)
    monkeypatch.setattr("apps.documents.services.tempfile.gettempdir", lambda: str(tmp_path))

    user = User.objects.create_user(email="errors@example.com", password="StrongPassword123!")
    client = APIClient()
    client.force_authenticate(user=user)

    # 1. Corrupted PDF
    bad_pdf = io.BytesIO(b"%PDF-1.7\nbroken pdf content without xref")
    bad_pdf.name = "broken.pdf"
    r_pdf = client.post("/api/documents/upload/", {"file": bad_pdf}, format="multipart")
    assert r_pdf.status_code == 400
    assert r_pdf.json()["code"] in {"corrupt_pdf", "empty_pdf_pages"}
    assert r_pdf.json()["details"]["stage"] in {"PDF_EXTRACTION_FAILED", "FILE_VALIDATION_FAILED", "EMPTY_DOCUMENT_CONTENT"}
    assert list(tmp_path.glob("docrift_ingest_*")) == []

    # 2. Corrupted DOCX (valid ZIP + XML markers, but malformed OOXML body triggering python-docx failure)
    corrupt_docx_buf = io.BytesIO()
    with zipfile.ZipFile(corrupt_docx_buf, "w") as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
        )
        zf.writestr("word/document.xml", '<?xml version="1.0"?><invalid_root/>')
    corrupt_docx_buf.seek(0)
    corrupt_docx_buf.name = "broken.docx"
    r_docx = client.post("/api/documents/upload/", {"file": corrupt_docx_buf}, format="multipart")
    assert r_docx.status_code == 400
    assert r_docx.json()["code"] == "corrupt_docx"
    assert r_docx.json()["details"]["stage"] == "DOCX_EXTRACTION_FAILED"
    assert len(store) == 0  # Rolled back object deleted cleanly from storage

    # 3. Unsupported format
    exe = io.BytesIO(b"MZ\x90\x00binary")
    exe.name = "malware.exe"
    r_unsup = client.post("/api/documents/upload/", {"file": exe}, format="multipart")
    assert r_unsup.status_code == 400
    assert r_unsup.json()["code"] == "unsupported_file_type"
    assert r_unsup.json()["details"]["stage"] == "UNSUPPORTED_FORMAT"

    # 4. Scanned PDF triggers OCR fallback (mocked Tesseract so runs deterministically anywhere)
    monkeypatch.setattr("services.extraction.pdf_extractor.resolve_tesseract_cmd", lambda: "/usr/bin/tesseract")
    monkeypatch.setattr("services.extraction.pdf_extractor.resolve_tessdata_dir", lambda _cmd=None: "/usr/share/tessdata")
    monkeypatch.setattr("services.extraction.pdf_extractor.get_available_tesseract_languages", lambda *_a: ["eng", "hin", "osd"])
    monkeypatch.setattr(
        "services.extraction.pdf_extractor._run_tesseract_ocr_on_image",
        lambda *_a, **_kw: ("Scanned PDF content recognized via OCR.", "eng"),
    )
    scanned = io.BytesIO(_make_scanned_pdf_bytes())
    scanned.name = "scan_fallback.pdf"
    r_ocr = client.post("/api/documents/upload/", {"file": scanned}, format="multipart")
    assert r_ocr.status_code == 201, r_ocr.json()
    assert r_ocr.json()["import_report"]["is_scanned"] is True
    assert r_ocr.json()["import_report"]["ocr_used"] is True
    assert "recognized via OCR" in " ".join(
        b.get("text", "") for b in client.get(f"/api/documents/{r_ocr.json()['document']['id']}/content/").json()["content_json"]["blocks"]
    )


@pytest.mark.django_db
def test_health_endpoint_exposes_parser_and_storage_capabilities_without_secrets(monkeypatch):
    _install_mock_s3(monkeypatch)
    client = APIClient()
    with override_settings(STORAGE_BACKEND="supabase_s3"):
        res = client.get("/api/health/")
    assert res.status_code == 200
    body = res.json()
    assert body["storage_backend"] == "supabase_s3"
    assert body["storage_ok"] is True
    assert body["pdf_extractor_available"] is True
    assert body["docx_parser_available"] is True
    assert "tesseract_available" in body
    assert "ocr_languages" in body
    assert "libreoffice_available" in body
