"""LibreOffice headless DOCX -> PDF converter with explicit availability, cleanup & page validation."""

from __future__ import annotations

import io
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from django.conf import settings
from pypdf import PdfReader

from config.exceptions import DocuPolishError
from services.async_runner import heavy_resource_guard

PT_TO_MM = 25.4 / 72.0


@dataclass(frozen=True)
class PdfPageDimension:
    page_number: int
    width_mm: float
    height_mm: float


@dataclass
class PdfValidationResult:
    valid: bool
    page_count: int
    pages: list[PdfPageDimension] = field(default_factory=list)
    mismatched_pages: list[PdfPageDimension] = field(default_factory=list)
    reason: str = ""


def validate_pdf_bytes(
    pdf_bytes: bytes,
    *,
    expected_dimensions_mm: list[tuple[float, float]] | None = None,
    tolerance_mm: float = 1.5,
) -> PdfValidationResult:
    """Inspect every PDF page box in mm and reject mixed or off-spec page dimensions."""
    if not pdf_bytes or not pdf_bytes.startswith(b"%PDF-"):
        raise DocuPolishError(
            "Generated PDF failed structural header validation.",
            code="invalid_pdf_output",
            status_code=500,
        )

    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
    except Exception as exc:
        raise DocuPolishError(
            "Generated PDF could not be parsed for dimension validation.",
            code="invalid_pdf_output",
            status_code=500,
        ) from exc

    total = len(reader.pages)
    if total == 0:
        raise DocuPolishError(
            "Generated PDF contains zero pages.",
            code="empty_pdf_output",
            status_code=500,
        )

    expected_list = expected_dimensions_mm or [(210.0, 297.0)]
    measured: list[PdfPageDimension] = []
    mismatched: list[PdfPageDimension] = []

    for idx, page in enumerate(reader.pages, start=1):
        box = page.cropbox if page.cropbox is not None else page.mediabox
        w_pt = float(box.width)
        h_pt = float(box.height)
        rotate = int(page.get("/Rotate", 0) or 0) % 360
        if rotate in (90, 270):
            w_pt, h_pt = h_pt, w_pt
        w_mm = round(w_pt * PT_TO_MM, 2)
        h_mm = round(h_pt * PT_TO_MM, 2)
        dim = PdfPageDimension(page_number=idx, width_mm=w_mm, height_mm=h_mm)
        measured.append(dim)

        matches_any = any(
            abs(w_mm - exp_w) <= tolerance_mm and abs(h_mm - exp_h) <= tolerance_mm
            for exp_w, exp_h in expected_list
        )
        if not matches_any:
            mismatched.append(dim)

    # Reject inconsistent mixed page sizes when uniform single-section layout was expected
    if len(expected_list) == 1 and not mismatched and total > 1:
        widths = [p.width_mm for p in measured]
        heights = [p.height_mm for p in measured]
        if (max(widths) - min(widths)) > 1.2 or (max(heights) - min(heights)) > 1.2:
            mismatched.extend(measured[1:])

    if mismatched:
        first_bad = mismatched[0]
        exp_desc = ", ".join(f"{w:.0f}x{h:.0f}mm" for w, h in expected_list)
        raise DocuPolishError(
            f"PDF page {first_bad.page_number} has inconsistent dimensions "
            f"({first_bad.width_mm:.1f}x{first_bad.height_mm:.1f}mm; expected {exp_desc}).",
            code="pdf_dimension_mismatch",
            status_code=500,
            details={
                "expected_mm": expected_list,
                "mismatched_pages": [
                    {"page": p.page_number, "width_mm": p.width_mm, "height_mm": p.height_mm}
                    for p in mismatched[:10]
                ],
            },
        )

    return PdfValidationResult(
        valid=True,
        page_count=total,
        pages=measured,
    )


def resolve_libreoffice_binary() -> str | None:
    configured = getattr(settings, "LIBREOFFICE_PATH", "")
    if configured and Path(configured).exists():
        return str(configured)
    return shutil.which("soffice") or shutil.which("libreoffice")


def convert_docx_bytes_to_pdf(docx_bytes: bytes, base_name: str = "document") -> bytes:
    """Convert DOCX bytes to authoritative PDF via headless LibreOffice."""
    soffice = resolve_libreoffice_binary()
    if not soffice:
        raise DocuPolishError(
            "PDF export is unavailable because LibreOffice is not configured on this server. "
            "Download DOCX instead or configure LIBREOFFICE_PATH.",
            code="pdf_engine_unavailable",
            status_code=400,
        )

    temp_root = Path(settings.STORAGE_ROOT) / "temp"
    temp_root.mkdir(parents=True, exist_ok=True)
    with heavy_resource_guard("libreoffice_pdf"):
        with tempfile.TemporaryDirectory(dir=str(temp_root)) as workdir:
            work_path = Path(workdir)
            lo_profile = work_path / "lo_profile"
            lo_profile.mkdir(parents=True, exist_ok=True)
            in_docx = work_path / f"{base_name}.docx"
            out_pdf = work_path / f"{base_name}.pdf"
            in_docx.write_bytes(docx_bytes)

            proc = subprocess.run(
                [
                    soffice,
                    "--headless",
                    "--invisible",
                    "--nodefault",
                    "--nolockcheck",
                    "--norestore",
                    f"-env:UserInstallation={lo_profile.as_uri()}",
                    "--convert-to",
                    "pdf",
                    "--outdir",
                    str(work_path),
                    str(in_docx),
                ],
                capture_output=True,
                text=True,
                timeout=90,
                check=False,
            )
            if proc.returncode != 0 or not out_pdf.exists():
                raise DocuPolishError(
                    "LibreOffice could not convert the document to PDF.",
                    code="pdf_conversion_failed",
                    status_code=500,
                )
            pdf_bytes = out_pdf.read_bytes()
            if not pdf_bytes.startswith(b"%PDF-"):
                raise DocuPolishError(
                    "Generated PDF failed validation.",
                    code="invalid_pdf_output",
                    status_code=500,
                )
            return pdf_bytes
