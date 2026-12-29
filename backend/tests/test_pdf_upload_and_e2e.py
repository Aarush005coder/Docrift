"""Comprehensive PDF upload, OCR fallback, security validation, and E2E export tests."""

from __future__ import annotations

import io
import zipfile

import pytest
from django.test import override_settings
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, TextStringObject

from apps.accounts.models import User
from config.urls import is_libreoffice_available
from services.extraction.pdf_extractor import resolve_tesseract_cmd


def _add_font_to_page(page) -> None:
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    fonts = DictionaryObject({NameObject("/F1"): font})
    res = page.get("/Resources")
    if isinstance(res, DictionaryObject):
        res[NameObject("/Font")] = fonts
    else:
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): fonts})


def _build_rich_pdf_bytes() -> bytes:
    """Create a real 2-page A4 selectable-text PDF with headings, paragraphs, and a table."""
    writer = PdfWriter()

    # Page 1: Title, Heading 1, paragraph, and a lined 4x3 table
    p1 = writer.add_blank_page(width=595.28, height=841.89)
    _add_font_to_page(p1)
    ops1 = [
        "BT /F1 18 Tf 60 770 Td (Annual Solar Operations Review) Tj ET",
        "BT /F1 14 Tf 60 735 Td (1. Executive Summary) Tj ET",
        "BT /F1 11 Tf 60 710 Td (Solar arrays generated 280 MWh across three regional facilities.) Tj ET",
        # Draw ruled gridlines for 4 rows x 3 cols so pdfplumber find_tables() detects the table cleanly
        # Outer box x=60..450, y=570..670
        "0.8 w 60 570 390 100 re S",
        # Horizontal row dividers: y=645, 620, 595
        "60 645 m 450 645 l S",
        "60 620 m 450 620 l S",
        "60 595 m 450 595 l S",
        # Vertical column dividers: x=200, 330
        "200 570 m 200 670 l S",
        "330 570 m 330 670 l S",
        # Table text
        "BT /F1 10 Tf 68 654 Td (Facility) Tj ET",
        "BT /F1 10 Tf 208 654 Td (Output MWh) Tj ET",
        "BT /F1 10 Tf 338 654 Td (Efficiency) Tj ET",
        "BT /F1 10 Tf 68 629 Td (North Plant) Tj ET",
        "BT /F1 10 Tf 208 629 Td (92) Tj ET",
        "BT /F1 10 Tf 338 629 Td (94%) Tj ET",
        "BT /F1 10 Tf 68 604 Td (East Plant) Tj ET",
        "BT /F1 10 Tf 208 604 Td (110) Tj ET",
        "BT /F1 10 Tf 338 604 Td (96%) Tj ET",
        "BT /F1 10 Tf 68 579 Td (West Plant) Tj ET",
        "BT /F1 10 Tf 208 579 Td (78) Tj ET",
        "BT /F1 10 Tf 338 579 Td (91%) Tj ET",
    ]
    s1 = DecodedStreamObject()
    s1.set_data("\n".join(ops1).encode("latin-1"))
    p1[NameObject("/Contents")] = writer._add_object(s1)

    # Page 2: Second section
    p2 = writer.add_blank_page(width=595.28, height=841.89)
    _add_font_to_page(p2)
    ops2 = [
        "BT /F1 14 Tf 60 760 Td (2. Maintenance Recommendations) Tj ET",
        "BT /F1 11 Tf 60 730 Td (Quarterly inverter inspections keep peak output steady across every site.) Tj ET",
    ]
    s2 = DecodedStreamObject()
    s2.set_data("\n".join(ops2).encode("latin-1"))
    p2[NameObject("/Contents")] = writer._add_object(s2)

    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _build_scanned_image_pdf_bytes(text: str = "DOCRIFT SCANNED INVOICE 2026") -> bytes:
    """Create a real image-only PDF (no selectable text layer) to exercise Tesseract OCR."""
    img = Image.new("RGB", (1400, 400), color="white")
    draw = ImageDraw.Draw(img)
    # Draw large crisp text at scale so Tesseract recognizes reliably without external TTF files
    draw.text((60, 120), text, fill="black", font_size=48)
    pdf_buf = io.BytesIO()
    img.save(pdf_buf, format="PDF", resolution=150.0)
    return pdf_buf.getvalue()


def _build_js_action_pdf_bytes() -> bytes:
    """Create a valid PDF carrying an unsafe /OpenAction JavaScript dictionary."""
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    js_action = DictionaryObject(
        {
            NameObject("/S"): NameObject("/JavaScript"),
            NameObject("/JS"): TextStringObject("app.alert('xss');"),
        }
    )
    writer._root_object.update({NameObject("/OpenAction"): js_action})
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.django_db
def test_single_step_pdf_upload_extracts_blocks_tables_and_metadata(client):
    user = User.objects.create_user(email="pdfuser@example.com", password="Password123!")
    client.force_login(user)

    pdf_bytes = _build_rich_pdf_bytes()
    upload = io.BytesIO(pdf_bytes)
    upload.name = "solar_review.pdf"

    resp = client.post(
        "/api/documents/upload/",
        {"file": upload, "style": "professional", "density": "balanced"},
    )
    assert resp.status_code == 201, resp.json()
    data = resp.json()
    doc_id = data["document"]["id"]
    report = data["import_report"]

    assert data["document"]["source_type"] == "pdf"
    assert report["source_type"] == "pdf"
    assert report["page_count"] == 2
    assert len(report["page_dimensions_mm"]) == 2
    assert report["page_dimensions_mm"][0]["width_mm"] == pytest.approx(210.0, abs=1.0)
    assert report["page_dimensions_mm"][0]["height_mm"] == pytest.approx(297.0, abs=1.0)
    assert report["table_count"] >= 1
    assert data["word_count"] > 15

    content_resp = client.get(f"/api/documents/{doc_id}/content/")
    assert content_resp.status_code == 200
    blocks = content_resp.json()["content_json"]["blocks"]
    assert any(b["type"] == "table" for b in blocks)
    assert any("280 MWh" in b.get("text", "") for b in blocks)
    assert any((b.get("meta") or {}).get("page_number") == 2 for b in blocks)


@pytest.mark.django_db
def test_scanned_pdf_uses_tesseract_ocr_and_flags_warning(client):
    if resolve_tesseract_cmd() is None:
        pytest.skip("Tesseract OCR binary not installed on host")

    user = User.objects.create_user(email="ocruser@example.com", password="Password123!")
    client.force_login(user)

    scanned_bytes = _build_scanned_image_pdf_bytes("DOCRIFT OCR TEST 42")
    upload = io.BytesIO(scanned_bytes)
    upload.name = "scanned_scan.pdf"

    resp = client.post("/api/documents/upload/", {"file": upload})
    assert resp.status_code == 201, resp.json()
    report = resp.json()["import_report"]
    assert report["is_scanned"] is True
    assert report["ocr_used"] is True
    assert report["ocr_available"] is True
    assert any(w["element_type"] == "ocr_page" for w in report["warnings"])

    doc_id = resp.json()["document"]["id"]
    content_resp = client.get(f"/api/documents/{doc_id}/content/")
    combined = " ".join(b.get("text", "") for b in content_resp.json()["content_json"]["blocks"])
    assert "DOCRIFT" in combined.upper() or "OCR" in combined.upper()


@pytest.mark.django_db
def test_pdf_security_validations_and_ownership_isolation(client):
    owner = User.objects.create_user(email="ownerpdf@example.com", password="Password123!")
    attacker = User.objects.create_user(email="otherpdf@example.com", password="Password123!")
    client.force_login(owner)

    # 1. Fake .pdf (plain text spoofed extension)
    fake_pdf = io.BytesIO(b"Not really a PDF document at all.")
    fake_pdf.name = "fake.pdf"
    r1 = client.post("/api/documents/upload/", {"file": fake_pdf})
    assert r1.status_code == 400
    assert r1.json()["code"] == "invalid_pdf_magic"

    # 2. Corrupted PDF payload after %PDF- signature
    corrupt_pdf = io.BytesIO(b"%PDF-1.7\ncorrupted trailer bytes without xref or root")
    corrupt_pdf.name = "corrupt.pdf"
    r2 = client.post("/api/documents/upload/", {"file": corrupt_pdf})
    assert r2.status_code == 400
    assert r2.json()["code"] in {"corrupt_pdf", "empty_pdf_pages"}

    # 3. Encrypted PDF rejection
    enc_writer = PdfWriter()
    enc_writer.add_blank_page(width=595, height=842)
    enc_writer.encrypt("secret123")
    enc_buf = io.BytesIO()
    enc_writer.write(enc_buf)
    enc_buf.seek(0)
    enc_buf.name = "locked.pdf"
    r3 = client.post("/api/documents/upload/", {"file": enc_buf})
    assert r3.status_code == 400
    assert r3.json()["code"] == "encrypted_pdf_rejected"

    # 4. Unsafe JavaScript /OpenAction PDF rejection
    js_buf = io.BytesIO(_build_js_action_pdf_bytes())
    js_buf.name = "scripted.pdf"
    r4 = client.post("/api/documents/upload/", {"file": js_buf})
    assert r4.status_code == 400
    assert r4.json()["code"] == "unsafe_pdf_action"

    # 5. Oversized file limit enforcement
    with override_settings(MAX_UPLOAD_BYTES=512):
        big_buf = io.BytesIO(_build_rich_pdf_bytes())
        big_buf.name = "big.pdf"
        r5 = client.post("/api/documents/upload/", {"file": big_buf})
        assert r5.status_code == 400
        assert r5.json()["code"] == "file_too_large"

    # 6. Ownership isolation across users
    valid_buf = io.BytesIO(_build_rich_pdf_bytes())
    valid_buf.name = "private_report.pdf"
    r_ok = client.post("/api/documents/upload/", {"file": valid_buf})
    assert r_ok.status_code == 201
    private_doc_id = r_ok.json()["document"]["id"]

    client.force_login(attacker)
    assert client.get(f"/api/documents/{private_doc_id}/").status_code in {403, 404}
    assert client.get(f"/api/documents/{private_doc_id}/content/").status_code in {403, 404}
    assert (
        client.post(f"/api/documents/{private_doc_id}/process/", {}, content_type="application/json").status_code
        in {403, 404}
    )


@pytest.mark.django_db
def test_e2e_pdf_upload_enhance_edit_reload_and_export_a4(client):
    user = User.objects.create_user(email="e2epdf@example.com", password="Password123!")
    client.force_login(user)

    upload = io.BytesIO(_build_rich_pdf_bytes())
    upload.name = "e2e_ops.pdf"
    up_resp = client.post("/api/documents/upload/", {"file": upload, "style": "professional"})
    assert up_resp.status_code == 201
    doc_id = up_resp.json()["document"]["id"]

    # Process through /process/ alias & verify /processing-status/ alias
    proc_resp = client.post(
        f"/api/documents/{doc_id}/process/",
        {"ai_mode": "none", "auto_enhance": True},
        content_type="application/json",
    )
    assert proc_resp.status_code == 202

    status_resp = client.get(f"/api/documents/{doc_id}/processing-status/")
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "completed"
    assert len(status_resp.json()["stages_json"]) == 7

    # Load enhanced content, edit paragraph text, save new version, verify persistence across reload
    c_resp = client.get(f"/api/documents/{doc_id}/content/")
    assert c_resp.status_code == 200
    c_data = c_resp.json()
    content_json = dict(c_data["content_json"])
    blocks = list(content_json["blocks"])
    edited_marker = "Edited Q3 solar verification paragraph for E2E export."
    blocks.append({"id": "e2e-edited-p", "type": "paragraph", "text": edited_marker})
    content_json["blocks"] = blocks

    patch_resp = client.put(
        f"/api/documents/{doc_id}/content/",
        {"version_number": c_data["version_number"], "content_json": content_json},
        content_type="application/json",
    )
    assert patch_resp.status_code == 200, patch_resp.json()

    # Reload from DB via fresh API call
    reloaded = client.get(f"/api/documents/{doc_id}/content/").json()
    assert any(b.get("text") == edited_marker for b in reloaded["content_json"]["blocks"])

    # Export editable DOCX and verify edited text + valid zip structure
    docx_export = client.post(
        f"/api/documents/{doc_id}/export/",
        {"format": "docx"},
        content_type="application/json",
    )
    assert docx_export.status_code in (200, 201, 202), docx_export.json()
    export_id = docx_export.json()["id"]
    dl_docx = client.get(f"/api/exports/{export_id}/download/")
    assert dl_docx.status_code == 200
    docx_bytes = b"".join(dl_docx.streaming_content)
    assert docx_bytes[:2] == b"PK"
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        xml_text = zf.read("word/document.xml").decode("utf-8", errors="ignore")
        assert edited_marker in xml_text

    # Export uniform A4 PDF when LibreOffice is available
    if is_libreoffice_available():
        pdf_export = client.post(
            f"/api/documents/{doc_id}/export/",
            {"format": "pdf"},
            content_type="application/json",
        )
        assert pdf_export.status_code in (200, 201, 202), pdf_export.json()
        pdf_export_id = pdf_export.json()["id"]
        dl_pdf = client.get(f"/api/exports/{pdf_export_id}/download/")
        assert dl_pdf.status_code == 200
        pdf_bytes = b"".join(dl_pdf.streaming_content)
        assert pdf_bytes.startswith(b"%PDF-")
        reader = PdfReader(io.BytesIO(pdf_bytes))
        assert len(reader.pages) >= 1
        for page in reader.pages:
            w_pt = float(page.mediabox.width)
            h_pt = float(page.mediabox.height)
            assert abs(w_pt - 595.28) < 3.0
            assert abs(h_pt - 841.89) < 3.0


def _pick_test_font(need_devanagari: bool = False):
    import os
    from PIL import ImageFont

    candidates = (
        [r"C:\Windows\Fonts\Nirmala.ttc", r"C:\Windows\Fonts\mangal.ttf", r"C:\Windows\Fonts\arialuni.ttf"]
        if need_devanagari
        else [r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\DejaVuSans.ttf"]
    )
    for fp in candidates:
        if os.path.isfile(fp):
            try:
                return ImageFont.truetype(fp, 38)
            except Exception:
                continue
    return None


def _render_text_png_image(lines: list[str], *, need_devanagari: bool = False, size=(1300, 500)) -> Image.Image:
    img = Image.new("RGB", size, color="white")
    draw = ImageDraw.Draw(img)
    font = _pick_test_font(need_devanagari=need_devanagari)
    y = 48
    for line in lines:
        if font is not None:
            draw.text((48, y), line, fill="black", font=font)
        else:
            draw.text((48, y), line, fill="black", font_size=38)
        y += 66
    return img


def _build_multipage_scanned_pdf_bytes(page_specs: list[tuple[list[str], bool]]) -> bytes:
    imgs = [_render_text_png_image(lines, need_devanagari=need_dev) for lines, need_dev in page_specs]
    out = io.BytesIO()
    imgs[0].save(out, format="PDF", resolution=150.0, save_all=True, append_images=imgs[1:])
    return out.getvalue()


@pytest.mark.django_db
def test_ocr_english_hindi_and_mixed_scanned_pdfs_with_diagnostics(client):
    from services.extraction.pdf_extractor import get_tesseract_diagnostics

    diag = get_tesseract_diagnostics()
    if not diag["tesseract_available"]:
        pytest.skip("Tesseract OCR binary not installed on host")
    if not (diag["eng_available"] and diag["hin_available"]):
        pytest.skip("Both eng and hin Tesseract models required")

    user = User.objects.create_user(email="ocr_langs@example.com", password="Password123!")
    client.force_login(user)

    # 1. Pure English scanned PDF preserves exact currency & digits
    en_pdf = _build_multipage_scanned_pdf_bytes(
        [
            (["Quarterly Financial Summary Q3 2026", "Operating Revenue: $1,842,500 (+14.2% YoY)"], False),
        ]
    )
    f_en = io.BytesIO(en_pdf)
    f_en.name = "english_scan.pdf"
    r_en = client.post("/api/documents/upload/", {"file": f_en, "ocr_language": "auto"})
    assert r_en.status_code == 201, r_en.json()
    rep_en = r_en.json()["import_report"]
    assert rep_en["is_scanned"] is True
    assert rep_en["ocr_used"] is True
    assert rep_en["ocr_status"] == "applied"
    assert rep_en["ocr_pages"] == [1]
    assert "eng" in rep_en["ocr_languages_used"]
    en_doc_id = r_en.json()["document"]["id"]
    en_blocks = client.get(f"/api/documents/{en_doc_id}/content/").json()["content_json"]["blocks"]
    en_text = " ".join(b.get("text", "") for b in en_blocks)
    assert "Quarterly Financial Summary" in en_text
    assert "1,842,500" in en_text
    assert all((b.get("meta") or {}).get("page_number") == 1 for b in en_blocks)

    # 2. Hindi Devanagari scanned PDF
    if _pick_test_font(need_devanagari=True) is None:
        pytest.skip("No Devanagari system font available to render Hindi scan fixture")

    hi_pdf = _build_multipage_scanned_pdf_bytes(
        [
            (["भारत डिजिटल दस्तावेज़ प्रणाली 2026", "वार्षिक ऊर्जा उत्पादन में वृद्धि दर्ज की गई।"], True),
        ]
    )
    f_hi = io.BytesIO(hi_pdf)
    f_hi.name = "hindi_scan.pdf"
    r_hi = client.post("/api/documents/upload/", {"file": f_hi, "ocr_language": "hin"})
    assert r_hi.status_code == 201, r_hi.json()
    rep_hi = r_hi.json()["import_report"]
    assert rep_hi["ocr_used"] is True
    assert rep_hi["has_devanagari"] is True
    assert "hin" in rep_hi["ocr_languages_used"]
    hi_doc_id = r_hi.json()["document"]["id"]
    hi_blocks = client.get(f"/api/documents/{hi_doc_id}/content/").json()["content_json"]["blocks"]
    hi_text = " ".join(b.get("text", "") for b in hi_blocks)
    assert "भारत" in hi_text

    # 3. Mixed bilingual Hindi + English multi-page scanned PDF
    mix_pdf = _build_multipage_scanned_pdf_bytes(
        [
            (["Annual Solar Report 2026", "वार्षिक ऊर्जा उत्पादन 280 MWh रहा।"], True),
            (["Regional Grid Appendix", "क्षेत्रीय दक्षता 96 प्रतिशत रही।"], True),
        ]
    )
    f_mix = io.BytesIO(mix_pdf)
    f_mix.name = "mixed_multipage.pdf"
    r_mix = client.post("/api/documents/upload/", {"file": f_mix, "ocr_language": "hin+eng"})
    assert r_mix.status_code == 201, r_mix.json()
    rep_mix = r_mix.json()["import_report"]
    assert rep_mix["page_count"] == 2
    assert rep_mix["scanned_page_count"] == 2
    assert rep_mix["ocr_page_count"] == 2
    assert rep_mix["ocr_pages"] == [1, 2]
    assert "hin+eng" in rep_mix["ocr_languages_used"]
    mix_doc_id = r_mix.json()["document"]["id"]
    mix_blocks = client.get(f"/api/documents/{mix_doc_id}/content/").json()["content_json"]["blocks"]
    assert any((b.get("meta") or {}).get("page_number") == 1 for b in mix_blocks)
    assert any((b.get("meta") or {}).get("page_number") == 2 for b in mix_blocks)
    mix_text = " ".join(b.get("text", "") for b in mix_blocks)
    assert "Solar Report" in mix_text
    assert any("\u0900" <= ch <= "\u097F" for ch in mix_text)


@pytest.mark.django_db
def test_mixed_selectable_and_insufficient_text_pdf_renders_only_scanned_pages(client, monkeypatch):
    from apps.documents.models import Document
    from services.extraction import pdf_extractor
    from services.storage import get_storage_path

    if pdf_extractor.resolve_tesseract_cmd() is None:
        pytest.skip("Tesseract OCR binary not installed on host")

    # Build a 3-page hybrid PDF:
    # Page 1: rich selectable text
    # Page 2: scanned full-page image WITH a tiny selectable watermark ("Page 2") -> insufficient selectable text!
    # Page 3: rich selectable text
    scan_p2_bytes = _build_scanned_image_pdf_bytes("HYBRID SCAN PAGE TWO VERIFIED")
    scan_p2_reader = PdfReader(io.BytesIO(scan_p2_bytes))
    writer = PdfWriter()

    p1 = writer.add_blank_page(width=595.28, height=841.89)
    _add_font_to_page(p1)
    s1 = DecodedStreamObject()
    s1.set_data(
        b"BT /F1 16 Tf 60 760 Td (1. Selectable Executive Opening) Tj ET\n"
        b"BT /F1 11 Tf 60 730 Td (All primary metrics on page one are stored directly as selectable PDF vector text.) Tj ET"
    )
    p1[NameObject("/Contents")] = writer._add_object(s1)

    p2_src = scan_p2_reader.pages[0]
    p2 = writer.add_page(p2_src)
    # Append tiny selectable watermark ("Page 2") onto the scanned page to test insufficient-text trigger
    _add_font_to_page(p2)
    watermark_stream = DecodedStreamObject()
    watermark_stream.set_data(b"BT /F1 9 Tf 40 20 Td (Page 2) Tj ET")
    existing_contents = p2.get("/Contents")
    if isinstance(existing_contents, list):
        p2[NameObject("/Contents")].append(writer._add_object(watermark_stream))
    elif existing_contents is not None:
        from pypdf.generic import ArrayObject

        p2[NameObject("/Contents")] = ArrayObject([existing_contents, writer._add_object(watermark_stream)])

    p3 = writer.add_blank_page(width=595.28, height=841.89)
    _add_font_to_page(p3)
    s3 = DecodedStreamObject()
    s3.set_data(
        b"BT /F1 16 Tf 60 760 Td (3. Selectable Closing Summary) Tj ET\n"
        b"BT /F1 11 Tf 60 730 Td (Closing recommendations on page three remain crisp selectable vector text.) Tj ET"
    )
    p3[NameObject("/Contents")] = writer._add_object(s3)

    hybrid_buf = io.BytesIO()
    writer.write(hybrid_buf)
    hybrid_bytes = hybrid_buf.getvalue()

    rendered_pages: list[int] = []
    orig_ocr_fn = pdf_extractor._run_tesseract_ocr_on_image

    def _spy_ocr(pil_img, **kwargs):
        rendered_pages.append(1)
        return orig_ocr_fn(pil_img, **kwargs)

    monkeypatch.setattr(pdf_extractor, "_run_tesseract_ocr_on_image", _spy_ocr)

    user = User.objects.create_user(email="hybridpdf@example.com", password="Password123!")
    client.force_login(user)

    up = io.BytesIO(hybrid_bytes)
    up.name = "hybrid_report.pdf"
    resp = client.post("/api/documents/upload/", {"file": up, "ocr_language": "eng"})
    assert resp.status_code == 201, resp.json()

    # Only the 1 scanned page (page 2) was sent to Tesseract OCR
    assert len(rendered_pages) == 1

    rep = resp.json()["import_report"]
    assert rep["page_count"] == 3
    assert rep["is_scanned"] is True
    assert rep["scanned_page_count"] == 1
    assert rep["ocr_page_count"] == 1
    assert rep["ocr_pages"] == [2]
    assert rep["ocr_status"] == "applied"

    doc_id = resp.json()["document"]["id"]
    doc_obj = Document.objects.get(pk=doc_id)
    stored_original = get_storage_path(doc_obj.original_storage_key).read_bytes()
    assert stored_original == hybrid_bytes

    blocks = client.get(f"/api/documents/{doc_id}/content/").json()["content_json"]["blocks"]
    p1_idx = [i for i, b in enumerate(blocks) if (b.get("meta") or {}).get("page_number") == 1]
    p2_idx = [i for i, b in enumerate(blocks) if (b.get("meta") or {}).get("page_number") == 2]
    p3_idx = [i for i, b in enumerate(blocks) if (b.get("meta") or {}).get("page_number") == 3]
    assert p1_idx and p2_idx and p3_idx
    assert max(p1_idx) < min(p2_idx)
    assert max(p2_idx) < min(p3_idx)
    p2_text = " ".join(blocks[i].get("text", "") for i in p2_idx)
    assert "HYBRID SCAN" in p2_text.upper()

    # Verify Stage 1 of processing job surfaces OCR applied detail honestly
    proc = client.post(f"/api/documents/{doc_id}/analyze/", {}, content_type="application/json")
    assert proc.status_code == 202
    st_json = client.get(f"/api/documents/{doc_id}/status/").json()
    assert "OCR applied to 1 scanned page(s)" in st_json["stages_json"][0]["detail"]


def test_ocr_graceful_handling_for_missing_language_timeout_and_failure(monkeypatch):
    from services.extraction import pdf_extractor

    scanned_pdf = _build_scanned_image_pdf_bytes("DOCRIFT ERROR HANDLING TEST")

    # 1. Missing requested language model (e.g., hin requested, only eng installed) -> graceful fallback + note
    monkeypatch.setattr(pdf_extractor, "resolve_tesseract_cmd", lambda: r"C:\Program Files\Tesseract-OCR\tesseract.exe")
    monkeypatch.setattr(pdf_extractor, "resolve_tessdata_dir", lambda _cmd=None: None)
    monkeypatch.setattr(pdf_extractor, "get_available_tesseract_languages", lambda *_a, **_kw: ["eng"])
    monkeypatch.setattr(
        pdf_extractor,
        "_run_tesseract_ocr_on_image",
        lambda *_a, **kw: ("Recovered via eng fallback", kw["primary_lang"]),
    )
    res_lang = pdf_extractor.extract_pdf_bytes(scanned_pdf, filename="missing_hin.pdf", ocr_language="hin+eng")
    assert any(n.code == "ocr_language_unavailable" for n in res_lang.import_report.extraction_notes)
    assert res_lang.import_report.ocr_languages_used == ["eng"]

    # 2. Timeout during OCR alongside a selectable page -> keeps selectable content & records ocr_timeout
    hybrid_writer = PdfWriter()
    p1 = hybrid_writer.add_blank_page(width=595.28, height=841.89)
    _add_font_to_page(p1)
    s1 = DecodedStreamObject()
    s1.set_data(b"BT /F1 14 Tf 60 760 Td (Page 1 selectable intro remains intact.) Tj ET")
    p1[NameObject("/Contents")] = hybrid_writer._add_object(s1)
    hybrid_writer.add_page(PdfReader(io.BytesIO(scanned_pdf)).pages[0])
    hybrid_buf = io.BytesIO()
    hybrid_writer.write(hybrid_buf)

    def _raise_timeout(*_a, **_kw):
        raise RuntimeError("Tesseract process timeout")

    monkeypatch.setattr(pdf_extractor, "_run_tesseract_ocr_on_image", _raise_timeout)
    res_timeout = pdf_extractor.extract_pdf_bytes(hybrid_buf.getvalue(), filename="timeout_mix.pdf")
    assert res_timeout.import_report.ocr_status == "failed"
    assert any(n.code == "ocr_timeout" for n in res_timeout.import_report.extraction_notes)
    assert any("Page 1 selectable intro" in b.text for b in res_timeout.content.blocks)

    # 3. Missing Tesseract binary -> honest ocr_unavailable status & selectable pages preserved
    monkeypatch.setattr(pdf_extractor, "resolve_tesseract_cmd", lambda: None)
    res_unavail = pdf_extractor.extract_pdf_bytes(hybrid_buf.getvalue(), filename="no_tess.pdf")
    assert res_unavail.import_report.ocr_available is False
    assert res_unavail.import_report.ocr_status == "unavailable"
    assert any(n.code == "ocr_unavailable" for n in res_unavail.import_report.extraction_notes)
