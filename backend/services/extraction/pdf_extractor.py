"""[V1] Hardened PDF extraction via pdfplumber/pypdf with Windows-aware Tesseract OCR & reading order."""

from __future__ import annotations

import gc
import io
import logging
import os
import re
import shutil
import uuid
from pathlib import Path
from typing import Any

import pdfplumber
from django.conf import settings
from pypdf import PdfReader

from config.exceptions import DocuPolishError
from services.async_runner import heavy_resource_guard
from schemas.document import (
    DocumentBlockSchema,
    DocumentContentSchema,
    ExtractionNoteSchema,
    ImportReportSchema,
)
from services.extraction.extractor import (
    ExtractedImage,
    ExtractionResult,
    _count_words,
    _has_devanagari,
    _has_non_ascii,
    extract_plain_text,
)
from services.extraction.import_report import (
    build_extraction_note,
    compute_import_state,
    notes_to_legacy_warnings,
)
from services.validation.upload_validator import validate_and_sanitize_image

logger = logging.getLogger(__name__)

_WINDOWS_TESSERACT_CANDIDATES = (
    r"C:\Program Files\Tesseract-OCR\tesseract.exe",
    r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
)
_WINDOWS_TESSDATA_CANDIDATES = (
    r"C:\Program Files\Tesseract-OCR\tessdata",
    r"C:\Program Files (x86)\Tesseract-OCR\tessdata",
)
MAX_EXTRACTED_PDF_IMAGES = 12
_CID_RE = re.compile(r"\(cid:\d+\)")
_BOILERPLATE_PAGE_RE = re.compile(r"\b(?:page|pg\.?|पृष्ठ)\s*\d+(?:\s*(?:of|/)\s*\d+)?\b", re.IGNORECASE)
_MEANINGFUL_CHAR_RE = re.compile(r"[A-Za-z0-9\u0900-\u097F]")
_LATIN_WORD_RE = re.compile(r"[A-Za-z]{2,}")
_DEVANAGARI_CHAR_RE = re.compile(r"[\u0900-\u097F]")
_SUPPORTED_OCR_LANGUAGES = {"auto", "eng", "hin", "hin+eng", "eng+hin"}


def is_pdf_extractor_available() -> bool:
    """Return True when pypdf and pdfplumber are available in the runtime."""
    return pdfplumber is not None and PdfReader is not None


def resolve_tesseract_cmd() -> str | None:
    """Resolve installed Tesseract binary across settings, env, PATH, and standard Windows locations."""
    for candidate in (
        str(getattr(settings, "TESSERACT_CMD", "") or "").strip(),
        str(getattr(settings, "TESSERACT_PATH", "") or "").strip(),
        os.environ.get("TESSERACT_CMD", "").strip(),
        os.environ.get("TESSERACT_PATH", "").strip(),
    ):
        if candidate and os.path.isfile(candidate):
            return candidate
    found = shutil.which("tesseract")
    if found:
        return found
    for candidate in _WINDOWS_TESSERACT_CANDIDATES:
        if os.path.isfile(candidate):
            return candidate
    return None


def resolve_tessdata_dir(tesseract_cmd: str | None = None) -> str | None:
    """Resolve tessdata directory containing trained language models."""
    candidates: list[str] = [
        str(getattr(settings, "TESSDATA_DIR", "") or "").strip(),
        os.environ.get("TESSDATA_DIR", "").strip(),
        os.environ.get("TESSDATA_PREFIX", "").strip(),
    ]
    if tesseract_cmd:
        candidates.append(str(Path(tesseract_cmd).resolve().parent / "tessdata"))
    candidates.extend(_WINDOWS_TESSDATA_CANDIDATES)
    for cand in candidates:
        if cand and os.path.isdir(cand):
            return cand
    return None


def _build_tesseract_config(tessdata_dir: str | None) -> str:
    if tessdata_dir:
        os.environ["TESSDATA_PREFIX"] = str(Path(tessdata_dir))
    return "--psm 3"


def get_available_tesseract_languages(
    tesseract_cmd: str | None = None,
    tessdata_dir: str | None = None,
) -> list[str]:
    """Inspect language models installed for the resolved Tesseract executable."""
    cmd = tesseract_cmd or resolve_tesseract_cmd()
    if not cmd:
        return []
    tdata = tessdata_dir or resolve_tessdata_dir(cmd)
    if tdata:
        os.environ["TESSDATA_PREFIX"] = str(Path(tdata))
    try:
        import pytesseract

        pytesseract.pytesseract.tesseract_cmd = cmd
        langs = pytesseract.get_languages(config="")
        cleaned = sorted({str(l).strip() for l in langs if str(l).strip()})
        if cleaned:
            return cleaned
    except Exception as exc:
        logger.debug("Failed querying Tesseract languages via CLI: %s", exc)

    if tdata and os.path.isdir(tdata):
        return sorted({p.stem for p in Path(tdata).glob("*.traineddata") if p.stem})
    return []


def get_tesseract_diagnostics(*, run_smoke_ocr: bool = False) -> dict[str, Any]:
    """Verify configured Tesseract binary, version, tessdata models, and optional smoke OCR."""
    cmd = resolve_tesseract_cmd()
    tdata = resolve_tessdata_dir(cmd) if cmd else None
    version_str: str | None = None
    langs: list[str] = []
    error_msg = ""
    if cmd:
        try:
            import pytesseract

            pytesseract.pytesseract.tesseract_cmd = cmd
            version_str = str(pytesseract.get_tesseract_version())
            langs = get_available_tesseract_languages(cmd, tdata)
        except Exception as exc:
            error_msg = f"{type(exc).__name__}: {exc}"

    info: dict[str, Any] = {
        "tesseract_available": bool(cmd and version_str),
        "tesseract_cmd": cmd or "",
        "tessdata_dir": tdata or "",
        "version": version_str or "",
        "languages": langs,
        "eng_available": "eng" in langs,
        "hin_available": "hin" in langs,
        "osd_available": "osd" in langs,
        "error": error_msg,
    }
    if run_smoke_ocr and cmd and version_str:
        info["smoke_tests"] = _run_tesseract_language_smoke_tests(cmd, tdata, langs)
    return info


def _run_tesseract_language_smoke_tests(
    cmd: str,
    tdata: str | None,
    available_langs: list[str],
) -> dict[str, dict[str, Any]]:
    """Run minimal synthetic OCR smoke tests for installed eng/hin models."""
    import pytesseract
    from PIL import Image, ImageDraw, ImageFont

    pytesseract.pytesseract.tesseract_cmd = cmd
    cfg = _build_tesseract_config(tdata)
    timeout_sec = max(5, int(getattr(settings, "OCR_PAGE_TIMEOUT_SECONDS", 30) or 30))
    results: dict[str, dict[str, Any]] = {}

    def _pick_font(need_devanagari: bool):
        candidates = (
            [r"C:\Windows\Fonts\Nirmala.ttc", r"C:\Windows\Fonts\mangal.ttf", r"C:\Windows\Fonts\arialuni.ttf"]
            if need_devanagari
            else [r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\DejaVuSans.ttf"]
        )
        for fp in candidates:
            if os.path.isfile(fp):
                try:
                    return ImageFont.truetype(fp, 44)
                except Exception:
                    continue
        return ImageFont.load_default()

    cases = [
        ("eng", "Docrift OCR Check 2026", "Docrift", False),
        ("hin", "भारत परीक्षण 2026", "भारत", True),
        ("hin+eng", "Docrift भारत 2026", "Docrift", True),
    ]
    for lang, sample_text, expected_token, needs_dev in cases:
        req_parts = lang.split("+")
        if not all(p in available_langs for p in req_parts):
            results[lang] = {"ok": False, "skipped": True, "reason": "language_model_missing"}
            continue
        img = Image.new("RGB", (980, 180), "white")
        draw = ImageDraw.Draw(img)
        draw.text((36, 54), sample_text, fill="black", font=_pick_font(needs_dev))
        try:
            out = pytesseract.image_to_string(img, lang=lang, config=cfg, timeout=timeout_sec).strip()
            matched = expected_token.lower() in out.lower() or (needs_dev and bool(_DEVANAGARI_CHAR_RE.search(out)))
            results[lang] = {"ok": bool(out and matched), "output": out[:120]}
        except Exception as exc:
            results[lang] = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
    return results


def _is_inside_any_bbox(word_obj: dict[str, Any], bboxes: list[tuple[float, float, float, float]]) -> bool:
    if not bboxes:
        return False
    x0 = float(word_obj.get("x0", 0))
    x1 = float(word_obj.get("x1", 0))
    top = float(word_obj.get("top", 0))
    bottom = float(word_obj.get("bottom", 0))
    cx = (x0 + x1) / 2.0
    cy = (top + bottom) / 2.0
    for bx0, btop, bx1, bbottom in bboxes:
        if bx0 - 1.0 <= cx <= bx1 + 1.0 and btop - 1.0 <= cy <= bbottom + 1.0:
            return True
    return False


def _detect_multi_column_split(words: list[dict[str, Any]], page_width: float) -> bool:
    """Detect whether text words consistently populate separate left and right columns."""
    if page_width <= 0 or len(words) < 16:
        return False
    mid_low = page_width * 0.44
    mid_high = page_width * 0.56
    left_ys: set[int] = set()
    right_ys: set[int] = set()
    crossing = 0
    for w in words:
        x0 = float(w.get("x0", 0))
        x1 = float(w.get("x1", 0))
        y_bucket = int(round(float(w.get("top", 0)) / 8.0))
        if x1 <= mid_low:
            left_ys.add(y_bucket)
        elif x0 >= mid_high:
            right_ys.add(y_bucket)
        elif x0 < mid_low and x1 > mid_high:
            crossing += 1
    overlap = len(left_ys & right_ys)
    return overlap >= 3 and len(left_ys) >= 4 and len(right_ys) >= 4 and crossing <= max(2, len(words) // 15)


def _extract_page_text_respecting_tables_and_columns(
    page: Any,
    table_bboxes: list[tuple[float, float, float, float]],
) -> tuple[str, bool]:
    """Extract clean page text avoiding duplicated table text and untangling two-column pages."""
    filtered_page = page
    if table_bboxes:
        try:
            filtered_page = page.filter(
                lambda obj: obj.get("object_type") not in ("char", "anno")
                or not _is_inside_any_bbox(obj, table_bboxes)
            )
        except Exception:
            filtered_page = page

    try:
        words = filtered_page.extract_words() or []
    except Exception:
        words = []

    is_multi_col = _detect_multi_column_split(words, float(page.width or 0))
    if is_multi_col:
        mid_x = float(page.width) * 0.5
        try:
            left_txt = (filtered_page.crop((0, 0, mid_x, float(page.height))).extract_text() or "").strip()
            right_txt = (filtered_page.crop((mid_x, 0, float(page.width), float(page.height))).extract_text() or "").strip()
            combined = "\n\n".join(part for part in (left_txt, right_txt) if part)
            if combined.strip():
                return combined, True
        except Exception:
            pass

    text = (filtered_page.extract_text() or "").strip()
    if not text and table_bboxes:
        text = ""
    return text, is_multi_col


def _extract_embedded_images_from_page(
    page: Any,
    page_idx: int,
    remaining_quota: int,
) -> tuple[list[DocumentBlockSchema], list[ExtractedImage]]:
    """Safely extract significant raster regions on a PDF page into sanitized ExtractedImage items."""
    if remaining_quota <= 0:
        return [], []
    raw_imgs = getattr(page, "images", None) or []
    if not raw_imgs:
        return [], []

    blocks: list[DocumentBlockSchema] = []
    images: list[ExtractedImage] = []
    try:
        page_width = float(page.width or 1)
        page_height = float(page.height or 1)
        rendered = page.to_image(resolution=150).original
        rx = rendered.width / page_width
        ry = rendered.height / page_height
    except Exception:
        return [], []

    for img_idx, meta in enumerate(raw_imgs[:remaining_quota], start=1):
        try:
            x0 = max(0.0, float(meta.get("x0", 0)))
            x1 = min(page_width, float(meta.get("x1", 0)))
            top = max(0.0, float(meta.get("top", 0)))
            bottom = min(page_height, float(meta.get("bottom", 0)))
            if (x1 - x0) < 36 or (bottom - top) < 36:
                continue
            crop_box = (
                max(0, int(round(x0 * rx))),
                max(0, int(round(top * ry))),
                min(rendered.width, int(round(x1 * rx))),
                min(rendered.height, int(round(bottom * ry))),
            )
            if crop_box[2] - crop_box[0] < 48 or crop_box[3] - crop_box[1] < 48:
                continue
            cropped = rendered.crop(crop_box)
            buf = io.BytesIO()
            cropped.save(buf, format="PNG")
            img_bytes = buf.getvalue()
            fname = f"pdf_p{page_idx}_fig{img_idx}.png"
            # Validate immediately so malformed/unsupported crops never break ingestion
            validate_and_sanitize_image(fname, img_bytes)
            block_id = str(uuid.uuid4())
            caption = f"Figure from PDF page {page_idx}"
            blocks.append(
                DocumentBlockSchema(
                    id=block_id,
                    type="image",
                    caption=caption,
                    alt_text=f"Extracted figure from page {page_idx}",
                    origin="original",
                    meta={"page_number": page_idx, "source": "pdf_embedded"},
                )
            )
            images.append(
                ExtractedImage(
                    filename=fname,
                    data=img_bytes,
                    alt_text=f"Extracted figure from page {page_idx}",
                    caption=caption,
                    placeholder_block_id=block_id,
                )
            )
        except Exception as exc:
            logger.debug("Skipping embedded PDF image crop on page %s: %s", page_idx, exc)
            continue

    return blocks, images


def _count_meaningful_chars(text: str) -> int:
    """Count real letters/digits excluding (cid:N) font-map noise and page-number footers."""
    if not text:
        return 0
    cleaned = _CID_RE.sub(" ", text)
    cleaned = _BOILERPLATE_PAGE_RE.sub(" ", cleaned)
    return len(_MEANINGFUL_CHAR_RE.findall(cleaned))


def _max_image_coverage_ratio(page: Any) -> float:
    """Return the fraction of page area covered by the largest raster image (0.0..1.0)."""
    page_w = float(getattr(page, "width", 0) or 0)
    page_h = float(getattr(page, "height", 0) or 0)
    page_area = page_w * page_h
    raw_imgs = getattr(page, "images", None) or []
    if page_area <= 0 or not raw_imgs:
        return 0.0
    max_ratio = 0.0
    for im in raw_imgs:
        try:
            x0 = max(0.0, float(im.get("x0", 0)))
            x1 = min(page_w, float(im.get("x1", 0)))
            top = max(0.0, float(im.get("top", 0)))
            bottom = min(page_h, float(im.get("bottom", 0)))
            area = max(0.0, x1 - x0) * max(0.0, bottom - top)
            max_ratio = max(max_ratio, min(1.0, area / page_area))
        except Exception:
            continue
    return max_ratio


def _page_needs_ocr(page: Any, page_text: str, raw_tables: list[Any]) -> tuple[bool, str]:
    """Detect pages with zero or insufficient selectable text that require OCR."""
    meaningful_chars = _count_meaningful_chars(page_text)
    table_chars = sum(
        _count_meaningful_chars(str(cell))
        for tbl in raw_tables
        for row in tbl
        for cell in row
        if cell
    )
    if meaningful_chars == 0 and table_chars == 0:
        return True, "no_selectable_text"

    img_cov = _max_image_coverage_ratio(page)
    if meaningful_chars < 40 and table_chars == 0 and img_cov >= 0.25:
        return True, "insufficient_selectable_text"
    return False, ""


def _normalize_ocr_language(raw_lang: str) -> str:
    val = str(raw_lang or "auto").strip().lower().replace(",", "+").replace(" ", "")
    aliases = {"en": "eng", "english": "eng", "hi": "hin", "hindi": "hin", "eng+hin": "hin+eng"}
    val = aliases.get(val, val)
    return val if val in _SUPPORTED_OCR_LANGUAGES else "auto"


def _resolve_requested_ocr_lang(
    preferred: str,
    context_text: str,
    available_langs: list[str],
) -> tuple[str, list[str], bool]:
    """Choose effective Tesseract language string plus any missing requested models."""
    text_models = [l for l in available_langs if l != "osd"]
    if not text_models:
        return "", [preferred] if preferred != "auto" else ["eng"], False

    explicit = _normalize_ocr_language(preferred)
    used_auto_guess = False
    if explicit == "auto":
        has_dev = bool(_DEVANAGARI_CHAR_RE.search(context_text))
        latin_words = _LATIN_WORD_RE.findall(context_text)
        has_latin = len(latin_words) >= 3
        if has_dev and has_latin:
            desired = "hin+eng"
        elif has_dev:
            desired = "hin"
        else:
            desired = "eng"
            used_auto_guess = not has_latin
    else:
        desired = explicit

    req_parts = [p for p in desired.split("+") if p]
    usable = [p for p in req_parts if p in text_models]
    missing = [p for p in req_parts if p not in text_models]

    if not usable:
        fallback = "eng" if "eng" in text_models else text_models[0]
        usable = [fallback]
    return "+".join(usable), missing, used_auto_guess


def _reconstruct_text_from_tesseract_data(data: dict[str, Any]) -> tuple[str, float]:
    """Rebuild structured multi-paragraph lines and mean confidence from image_to_data."""
    texts = data.get("text")
    confs = data.get("conf")
    if not isinstance(texts, list) or not isinstance(confs, list):
        return "", 0.0

    blocks = data.get("block_num") or [1] * len(texts)
    pars = data.get("par_num") or [1] * len(texts)
    lines = data.get("line_num") or [1] * len(texts)

    grouped: dict[tuple[int, int, int], list[str]] = {}
    par_breaks: list[tuple[int, int, int]] = []
    valid_confs: list[float] = []

    for idx, raw_tok in enumerate(texts):
        tok = str(raw_tok or "").strip()
        if not tok:
            continue
        try:
            c_val = float(confs[idx])
        except Exception:
            c_val = -1.0
        if c_val >= 0:
            valid_confs.append(c_val)
        key = (
            int(blocks[idx]) if idx < len(blocks) else 1,
            int(pars[idx]) if idx < len(pars) else 1,
            int(lines[idx]) if idx < len(lines) else 1,
        )
        if key not in grouped:
            grouped[key] = []
            par_breaks.append(key)
        grouped[key].append(tok)

    if not grouped:
        return "", 0.0

    out_lines: list[str] = []
    prev_par: tuple[int, int] | None = None
    for key in sorted(par_breaks):
        par_key = (key[0], key[1])
        if prev_par is not None and par_key != prev_par:
            out_lines.append("")
        out_lines.append(" ".join(grouped[key]))
        prev_par = par_key

    mean_conf = (sum(valid_confs) / len(valid_confs)) if valid_confs else 0.0
    return "\n".join(out_lines).strip(), mean_conf


def _run_tesseract_ocr_on_image(
    pil_img: Any,
    *,
    preferred_mode: str,
    primary_lang: str,
    available_langs: list[str],
    tessdata_dir: str | None,
    allow_auto_script_retry: bool,
    timeout_sec: int,
) -> tuple[str, str]:
    """Run Tesseract OCR on one rendered page image with language adaptation and timeout safety."""
    import pytesseract

    cfg = _build_tesseract_config(tessdata_dir)
    if pil_img.mode not in ("RGB", "L"):
        pil_img = pil_img.convert("RGB")

    # Fast path when explicitly chosen or single-language confident OCR
    def _ocr_single(lang_code: str) -> tuple[str, float]:
        try:
            data = pytesseract.image_to_data(
                pil_img,
                lang=lang_code,
                config=cfg,
                timeout=timeout_sec,
                output_type=pytesseract.Output.DICT,
            )
            if isinstance(data, dict) and isinstance(data.get("text"), list) and "conf" in data:
                txt, conf = _reconstruct_text_from_tesseract_data(data)
                if txt or conf > 0:
                    return txt, conf
        except RuntimeError:
            raise
        except pytesseract.TesseractError:
            raise
        except Exception:
            pass
        fallback_txt = str(
            pytesseract.image_to_string(pil_img, lang=lang_code, config=cfg, timeout=timeout_sec) or ""
        ).strip()
        return fallback_txt, 85.0 if fallback_txt else 0.0

    best_text, best_conf = _ocr_single(primary_lang)
    chosen_lang = primary_lang

    # In auto mode on unknown script scans, retry with hin+eng / hin if eng confidence is low
    if (
        preferred_mode == "auto"
        and allow_auto_script_retry
        and primary_lang == "eng"
        and "hin" in available_langs
        and (best_conf < 80.0 or not best_text)
    ):
        cand_order = ["hin+eng", "hin"] if "eng" in available_langs else ["hin"]
        for cand in cand_order:
            cand_txt, cand_conf = _ocr_single(cand)
            if not cand_txt:
                continue
            cand_has_dev = bool(_DEVANAGARI_CHAR_RE.search(cand_txt))
            if cand_has_dev and (cand_conf > best_conf + 3.0 or best_conf < 65.0):
                best_text, best_conf = cand_txt, cand_conf
                chosen_lang = cand
                if cand == "hin+eng" and _LATIN_WORD_RE.search(cand_txt):
                    break

    return best_text, chosen_lang


def extract_pdf_bytes(
    data: bytes,
    filename: str = "document.pdf",
    *,
    ocr_language: str = "auto",
) -> ExtractionResult:
    """Extract ordered blocks, tables, figures, page dimensions, and selective OCR from a PDF."""
    if not data.startswith(b"%PDF-"):
        raise DocuPolishError(
            "Uploaded file does not have a valid PDF signature.",
            code="invalid_pdf_magic",
            status_code=400,
        )

    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as exc:
        raise DocuPolishError(
            "The uploaded PDF file appears corrupted or unreadable.",
            code="corrupt_pdf",
            status_code=400,
        ) from exc

    if reader.is_encrypted:
        raise DocuPolishError(
            "Password-protected PDF files are not supported.",
            code="encrypted_pdf_rejected",
            status_code=400,
        )

    notes: list[ExtractionNoteSchema] = []
    all_blocks: list[DocumentBlockSchema] = []
    extracted_images: list[ExtractedImage] = []
    page_dimensions_mm: list[dict[str, float]] = []

    tesseract_cmd = resolve_tesseract_cmd()
    ocr_available = tesseract_cmd is not None
    tessdata_dir = resolve_tessdata_dir(tesseract_cmd) if ocr_available else None
    available_langs = (
        get_available_tesseract_languages(tesseract_cmd, tessdata_dir) if ocr_available else []
    )
    ocr_timeout = max(5, int(getattr(settings, "OCR_PAGE_TIMEOUT_SECONDS", 30) or 30))

    scanned_pages = 0
    ocr_pages_succeeded = 0
    ocr_pages_list: list[int] = []
    ocr_langs_used: list[str] = []
    multi_column_suspected = False
    base_title = filename.rsplit(".", 1)[0] or "PDF Document"
    first_heading_candidate: str | None = None

    try:
        pdf_ctx = pdfplumber.open(io.BytesIO(data))
    except Exception as exc:
        raise DocuPolishError(
            "Could not parse PDF layout. Ensure the file is a valid PDF document.",
            code="corrupt_pdf",
            status_code=400,
        ) from exc

    with pdf_ctx as pdf:
        page_count = len(pdf.pages)
        if page_count == 0:
            raise DocuPolishError(
                "The uploaded PDF has no readable pages.",
                code="empty_pdf_pages",
                status_code=400,
            )

        # Pass 1: Extract lightweight selectable text & table structure without rasterizing pages
        staged_pages: list[dict[str, Any]] = []
        selectable_context_parts: list[str] = [base_title]
        for page_idx, page in enumerate(pdf.pages, start=1):
            w_mm = round(float(page.width or 595.28) * 25.4 / 72.0, 1)
            h_mm = round(float(page.height or 841.89) * 25.4 / 72.0, 1)
            page_dimensions_mm.append({"page": float(page_idx), "width_mm": w_mm, "height_mm": h_mm})

            found_tables = []
            try:
                found_tables = page.find_tables() or []
            except Exception:
                found_tables = []
            table_bboxes = [tuple(t.bbox) for t in found_tables if getattr(t, "bbox", None)]

            page_text, page_multi_col = _extract_page_text_respecting_tables_and_columns(page, table_bboxes)
            if page_multi_col:
                multi_column_suspected = True

            raw_tables = []
            if found_tables:
                for t in found_tables:
                    try:
                        extracted_rows = t.extract()
                        if extracted_rows:
                            raw_tables.append(extracted_rows)
                    except Exception:
                        continue
            else:
                try:
                    raw_tables = page.extract_tables() or []
                except Exception:
                    raw_tables = []

            if not page_text and not raw_tables:
                page_text = (page.extract_text() or "").strip()

            needs_ocr, ocr_reason = _page_needs_ocr(page, page_text, raw_tables)
            if not needs_ocr and page_text:
                selectable_context_parts.append(page_text)

            staged_pages.append(
                {
                    "page_idx": page_idx,
                    "page": page,
                    "page_text": page_text,
                    "raw_tables": raw_tables,
                    "page_multi_col": page_multi_col,
                    "needs_ocr": needs_ocr,
                    "ocr_reason": ocr_reason,
                }
            )

        norm_pref = _normalize_ocr_language(ocr_language)
        doc_primary_lang = ""
        missing_requested_langs: list[str] = []
        allow_auto_script_retry = False
        if ocr_available and any(sp["needs_ocr"] for sp in staged_pages):
            doc_primary_lang, missing_requested_langs, allow_auto_script_retry = _resolve_requested_ocr_lang(
                norm_pref,
                "\n".join(selectable_context_parts),
                available_langs,
            )

        # Pass 2: Build ordered content blocks across pages 1..N; render ONLY pages needing OCR
        for sp in staged_pages:
            page_idx = sp["page_idx"]
            page = sp["page"]
            page_text = sp["page_text"]
            raw_tables = sp["raw_tables"]
            page_multi_col = sp["page_multi_col"]
            needs_ocr = sp["needs_ocr"]
            ocr_reason = sp["ocr_reason"]

            page_ocr_note: ExtractionNoteSchema | None = None
            page_is_scanned = needs_ocr
            page_used_ocr = False
            page_ocr_lang = ""

            if needs_ocr:
                scanned_pages += 1
                if not tesseract_cmd:
                    notes.append(
                        build_extraction_note(
                            "ocr_unavailable",
                            severity="error",
                            category="not_extracted",
                            page_number=page_idx,
                            location_label=f"Page {page_idx}",
                            technical="tesseract_binary_missing",
                        )
                    )
                elif not doc_primary_lang:
                    notes.append(
                        build_extraction_note(
                            "ocr_language_unavailable",
                            severity="error",
                            category="not_extracted",
                            page_number=page_idx,
                            location_label=f"Page {page_idx}",
                            element_label=f"OCR language ({norm_pref})",
                            technical=f"missing_langs={missing_requested_langs}",
                        )
                    )
                else:
                    if missing_requested_langs and page_idx == next(
                        p["page_idx"] for p in staged_pages if p["needs_ocr"]
                    ):
                        notes.append(
                            build_extraction_note(
                                "ocr_language_unavailable",
                                severity="warning",
                                category="needs_review",
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                element_label=f"OCR model(s): {', '.join(missing_requested_langs)}",
                                technical=f"fallback_lang={doc_primary_lang};missing={missing_requested_langs}",
                            )
                        )
                    try:
                        import pytesseract

                        pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
                        # Render ONLY this scanned/insufficient-text page at 200 DPI under shared memory lock
                        with heavy_resource_guard("pdf_ocr"):
                            page_img_obj = page.to_image(resolution=200)
                            pil_img = page_img_obj.original
                            try:
                                ocr_text, chosen_lang = _run_tesseract_ocr_on_image(
                                    pil_img,
                                    preferred_mode=norm_pref,
                                    primary_lang=doc_primary_lang,
                                    available_langs=available_langs,
                                    tessdata_dir=tessdata_dir,
                                    allow_auto_script_retry=allow_auto_script_retry,
                                    timeout_sec=ocr_timeout,
                                )
                            finally:
                                pil_img = None
                                page_img_obj = None
                                gc.collect()
                        if ocr_text:
                            tiny_selectable = (page_text or "").strip()
                            if (
                                ocr_reason == "insufficient_selectable_text"
                                and tiny_selectable
                                and _count_meaningful_chars(tiny_selectable) >= 4
                                and tiny_selectable.lower() not in ocr_text.lower()
                            ):
                                page_text = f"{tiny_selectable}\n{ocr_text}".strip()
                            else:
                                page_text = ocr_text
                            ocr_pages_succeeded += 1
                            ocr_pages_list.append(page_idx)
                            page_used_ocr = True
                            page_ocr_lang = chosen_lang
                            if chosen_lang and chosen_lang not in ocr_langs_used:
                                ocr_langs_used.append(chosen_lang)
                            page_ocr_note = build_extraction_note(
                                "ocr_page",
                                severity="warning",
                                category="needs_review",
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                technical=f"tesseract_ocr_chars={len(ocr_text)};lang={chosen_lang};reason={ocr_reason}",
                            )
                        else:
                            notes.append(
                                build_extraction_note(
                                    "scanned_page_no_text",
                                    severity="error",
                                    category="not_extracted",
                                    page_number=page_idx,
                                    location_label=f"Page {page_idx}",
                                    technical="ocr_returned_empty_text",
                                )
                            )
                    except DocuPolishError:
                        raise
                    except RuntimeError as exc:
                        is_timeout = "timeout" in str(exc).lower()
                        code = "ocr_timeout" if is_timeout else "ocr_failed"
                        logger.warning("OCR %s on PDF page %s", code, page_idx)
                        notes.append(
                            build_extraction_note(
                                code,
                                severity="error",
                                category="needs_review",
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                technical=f"ocr_exception={type(exc).__name__}",
                            )
                        )
                    except Exception as exc:
                        err_lower = str(exc).lower()
                        if "error opening data file" in err_lower or "failed loading language" in err_lower:
                            code = "ocr_language_unavailable"
                        else:
                            code = "ocr_failed"
                        logger.warning("OCR failed on PDF page %s (%s)", page_idx, code)
                        notes.append(
                            build_extraction_note(
                                code,
                                severity="error",
                                category="needs_review",
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                technical=f"ocr_exception={type(exc).__name__}",
                            )
                        )

            page_first_block_id: str | None = None
            if page_text:
                parsed_page = extract_plain_text(page_text, title=base_title, source_type="pdf")
                for blk in parsed_page.content.blocks:
                    blk_meta = dict(blk.meta or {})
                    blk_meta["page_number"] = page_idx
                    blk_meta["extraction_source"] = "ocr" if page_used_ocr else "selectable"
                    if page_used_ocr and page_ocr_lang:
                        blk_meta["ocr_language"] = page_ocr_lang
                    blk.meta = blk_meta
                    all_blocks.append(blk)
                    if page_first_block_id is None:
                        page_first_block_id = blk.id
                if (
                    first_heading_candidate is None
                    and page_idx == 1
                    and parsed_page.content.title
                    and parsed_page.content.title != base_title
                ):
                    first_heading_candidate = parsed_page.content.title

            if page_ocr_note is not None:
                page_ocr_note.block_id = page_first_block_id
                notes.append(page_ocr_note)

            if page_multi_col:
                notes.append(
                    build_extraction_note(
                        "reading_order_uncertain",
                        severity="warning",
                        category="needs_review",
                        block_id=page_first_block_id,
                        page_number=page_idx,
                        location_label=f"Page {page_idx}",
                        technical="multi_column_split_detected",
                    )
                )

            for table_rows in raw_tables:
                cleaned_rows = [
                    [str(c or "").strip() for c in row]
                    for row in table_rows
                    if row and any(str(c or "").strip() for c in row)
                ]
                if cleaned_rows:
                    tbl_id = str(uuid.uuid4())
                    all_blocks.append(
                        DocumentBlockSchema(
                            id=tbl_id,
                            type="table",
                            rows=cleaned_rows,
                            has_header=len(cleaned_rows) > 1,
                            origin="original",
                            meta={"page_number": page_idx, "extraction_source": "selectable"},
                        )
                    )
                    row_non_empty = [sum(1 for c in r if c) for r in cleaned_rows]
                    if len(set(row_non_empty)) > 1 or any(len(r) != len(cleaned_rows[0]) for r in cleaned_rows):
                        notes.append(
                            build_extraction_note(
                                "table_degraded",
                                severity="warning",
                                category="needs_review",
                                block_id=tbl_id,
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                technical=f"pdf_table_irregular_cols={row_non_empty[:6]}",
                            )
                        )

            # Extract embedded figures ONLY from non-scanned pages (fixes per-page vs doc-wide check)
            if len(extracted_images) < MAX_EXTRACTED_PDF_IMAGES and not page_is_scanned:
                img_blocks, page_imgs = _extract_embedded_images_from_page(
                    page,
                    page_idx,
                    MAX_EXTRACTED_PDF_IMAGES - len(extracted_images),
                )
                raw_page_imgs = getattr(page, "images", None) or []
                if raw_page_imgs and len(page_imgs) < min(len(raw_page_imgs), MAX_EXTRACTED_PDF_IMAGES - len(extracted_images)):
                    big_raw = [
                        im
                        for im in raw_page_imgs
                        if abs(float(im.get("x1", 0)) - float(im.get("x0", 0))) >= 36
                        and abs(float(im.get("bottom", 0)) - float(im.get("top", 0))) >= 36
                    ]
                    if len(big_raw) > len(page_imgs):
                        notes.append(
                            build_extraction_note(
                                "image_not_extracted",
                                severity="warning",
                                category="not_extracted",
                                block_id=page_first_block_id,
                                page_number=page_idx,
                                location_label=f"Page {page_idx}",
                                technical=f"pdf_page_images={len(big_raw)} extracted={len(page_imgs)}",
                            )
                        )
                all_blocks.extend(img_blocks)
                extracted_images.extend(page_imgs)

    if not all_blocks:
        has_ocr_timeout = any(n.code == "ocr_timeout" for n in notes)
        has_ocr_error = any(
            n.code in {"ocr_failed", "ocr_unavailable", "ocr_language_unavailable", "scanned_page_no_text"}
            for n in notes
        )
        if has_ocr_timeout:
            stage = "PROCESSING_TIMEOUT"
            code = "ocr_timeout"
        elif has_ocr_error:
            stage = "OCR_FAILED"
            code = "empty_pdf_text"
        else:
            stage = "EMPTY_DOCUMENT_CONTENT"
            code = "empty_pdf_text"
        msg = (
            "This PDF appears to be a scanned image with no selectable text and OCR could not extract text."
            if scanned_pages > 0
            else "No readable text, tables, or content blocks were found in this PDF."
        )
        raise DocuPolishError(
            msg,
            code=code,
            status_code=400,
            details={"stage": stage, "scanned_pages": scanned_pages, "page_count": page_count},
        )

    all_text = "\n".join(
        " ".join(filter(None, [b.text, *b.items, *(" ".join(r) for r in b.rows)])) for b in all_blocks
    )
    resolved_title = first_heading_candidate or base_title

    if scanned_pages == 0:
        ocr_status = "not_needed"
    elif ocr_pages_succeeded == scanned_pages:
        ocr_status = "applied"
    elif ocr_pages_succeeded > 0:
        ocr_status = "partial"
    elif not ocr_available:
        ocr_status = "unavailable"
    else:
        ocr_status = "failed"

    report = ImportReportSchema(
        source_type="pdf",
        import_state=compute_import_state(notes, has_usable_blocks=bool(all_blocks)),
        paragraph_count=sum(1 for b in all_blocks if b.type == "paragraph"),
        heading_count=sum(1 for b in all_blocks if b.type == "heading"),
        list_count=sum(1 for b in all_blocks if b.type in ("bullet_list", "numbered_list")),
        table_count=sum(1 for b in all_blocks if b.type == "table"),
        image_count=len(extracted_images),
        word_count=_count_words(all_blocks),
        has_unicode_non_ascii=_has_non_ascii(all_text),
        has_devanagari=_has_devanagari(all_text),
        page_count=page_count,
        page_dimensions_mm=page_dimensions_mm,
        is_scanned=scanned_pages > 0,
        ocr_used=ocr_pages_succeeded > 0,
        ocr_available=ocr_available,
        scanned_page_count=scanned_pages,
        ocr_page_count=ocr_pages_succeeded,
        ocr_pages=ocr_pages_list,
        ocr_languages_used=ocr_langs_used,
        ocr_available_languages=[l for l in available_langs if l != "osd"],
        ocr_status=ocr_status,
        multi_column_suspected=multi_column_suspected,
        extraction_notes=notes,
        warnings=notes_to_legacy_warnings(notes),
    )
    return ExtractionResult(
        content=DocumentContentSchema(title=resolved_title, blocks=all_blocks),
        import_report=report,
        extracted_images=extracted_images,
    )
