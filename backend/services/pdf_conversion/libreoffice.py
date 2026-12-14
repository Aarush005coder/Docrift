"""LibreOffice headless DOCX -> PDF converter with explicit availability & temp cleanup."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from django.conf import settings

from config.exceptions import DocuPolishError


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
    with tempfile.TemporaryDirectory(dir=str(temp_root)) as workdir:
        work_path = Path(workdir)
        in_docx = work_path / f"{base_name}.docx"
        out_pdf = work_path / f"{base_name}.pdf"
        in_docx.write_bytes(docx_bytes)

        proc = subprocess.run(
            [
                soffice,
                "--headless",
                "--norestore",
                "--convert-to",
                "pdf",
                "--outdir",
                str(work_path),
                str(in_docx),
            ],
            capture_output=True,
            text=True,
            timeout=60,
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
