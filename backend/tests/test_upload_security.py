"""Upload security validation tests (zip bomb, macros, encrypted, XXE, MIME, EXIF)."""

from __future__ import annotations

import io
import zipfile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User
from config.exceptions import DocuPolishError
from services.validation.upload_validator import (
    validate_and_sanitize_image,
    validate_document_upload,
)


def _minimal_docx_bytes(extra_files: dict[str, bytes] | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
        )
        zf.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>",
        )
        if extra_files:
            for k, v in extra_files.items():
                zf.writestr(k, v)
    return buf.getvalue()


def test_rejects_macro_enabled_docx() -> None:
    malicious = _minimal_docx_bytes({"word/vbaProject.bin": b"VBA_STUB"})
    with pytest.raises(DocuPolishError) as exc:
        validate_document_upload("report.docx", malicious)
    assert exc.value.error_code == "macro_enabled_rejected"


def test_rejects_encrypted_ole_docx() -> None:
    ole_header = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 512
    with pytest.raises(DocuPolishError) as exc:
        validate_document_upload("secret.docx", ole_header)
    assert exc.value.error_code == "encrypted_or_legacy_doc_rejected"


def test_rejects_zip_path_traversal() -> None:
    malicious = _minimal_docx_bytes({"../../evil.txt": b"boom"})
    with pytest.raises(DocuPolishError) as exc:
        validate_document_upload("traversal.docx", malicious)
    assert exc.value.error_code == "zip_path_traversal"


def test_rejects_xxe_in_docx_xml() -> None:
    xxe_doc = _minimal_docx_bytes(
        {
            "word/document.xml": (
                b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
                b"<w:document><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>"
            )
        }
    )
    with pytest.raises(DocuPolishError) as exc:
        validate_document_upload("xxe.docx", xxe_doc)
    assert exc.value.error_code == "unsafe_or_invalid_xml"


def test_rejects_exe_renamed_to_docx_and_oversized() -> None:
    with pytest.raises(DocuPolishError):
        validate_document_upload("fake.docx", b"MZ\x90\x00\x03\x00\x00\x00")
    with pytest.raises(DocuPolishError) as exc:
        validate_document_upload("huge.txt", b"A" * (11 * 1024 * 1024))
    assert exc.value.error_code == "file_too_large"


def test_image_exif_stripped_and_gps_removed() -> None:
    img = Image.new("RGB", (64, 64), color=(53, 37, 205))
    exif = Image.Exif()
    exif[0x010F] = "TestCamera"
    exif[0x0110] = "DocuCam"
    exif[0x8825] = {1: "N", 2: (37.0, 12.0, 0.0)}  # GPSInfo
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)

    sanitized = validate_and_sanitize_image("photo.jpg", buf.getvalue())
    assert sanitized.width_px == 64
    with Image.open(io.BytesIO(sanitized.data)) as out:
        assert len(out.getexif()) == 0


@pytest.mark.django_db
def test_asset_upload_and_private_streaming_respects_ownership() -> None:
    u1 = User.objects.create_user(email="u1@example.com", password="StrongPassword123!")
    u2 = User.objects.create_user(email="u2@example.com", password="StrongPassword123!")

    c1 = APIClient()
    c1.force_authenticate(user=u1)
    doc_id = c1.post("/api/documents/", {"use_sample": True}, format="json").json()["document"]["id"]

    img_buf = io.BytesIO()
    Image.new("RGB", (32, 32), color=(0, 128, 0)).save(img_buf, format="PNG")
    up_file = SimpleUploadedFile("hub.png", img_buf.getvalue(), content_type="image/png")

    res = c1.post(f"/api/documents/{doc_id}/assets/", {"files": [up_file]}, format="multipart")
    assert res.status_code == 201
    asset_url = res.json()["assets"][0]["file_url"]

    assert c1.get(asset_url).status_code == 200
    c2 = APIClient()
    c2.force_authenticate(user=u2)
    assert c2.get(asset_url).status_code == 403
