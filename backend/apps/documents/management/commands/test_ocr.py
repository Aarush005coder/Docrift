"""Django management command to verify configured Tesseract OCR binary and language models."""

from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from services.extraction.pdf_extractor import get_tesseract_diagnostics


class Command(BaseCommand):
    help = "Verify Tesseract OCR binary, tessdata language models (eng, hin, osd), and minimal OCR execution."

    def handle(self, *args, **options) -> None:
        diag = get_tesseract_diagnostics(run_smoke_ocr=True)
        self.stdout.write(f"1. Tesseract available : {diag['tesseract_available']}")
        self.stdout.write(f"2. Resolved executable : {diag['tesseract_cmd'] or '(not found)'}")
        self.stdout.write(f"3. Resolved tessdata   : {diag['tessdata_dir'] or '(not found)'}")
        self.stdout.write(f"4. Tesseract version   : {diag['version'] or '(unknown)'}")
        self.stdout.write(f"5. Installed languages : {diag['languages']}")
        self.stdout.write(
            f"6. Required models     : eng={diag['eng_available']}, hin={diag['hin_available']}, osd={diag['osd_available']}"
        )

        if not diag["tesseract_available"]:
            raise CommandError(f"Tesseract OCR executable unavailable: {diag.get('error') or 'not found'}")

        smoke = diag.get("smoke_tests") or {}
        for lang_key in ("eng", "hin", "hin+eng"):
            entry = smoke.get(lang_key) or {}
            status_lbl = "PASS" if entry.get("ok") else ("SKIPPED" if entry.get("skipped") else "FAIL")
            detail = entry.get("output") or entry.get("reason") or entry.get("error") or ""
            self.stdout.write(f"7. Smoke OCR [{lang_key:7s}] : {status_lbl} ({detail})")

        if not (diag["eng_available"] and diag["hin_available"]):
            raise CommandError("Both 'eng' and 'hin' Tesseract traineddata models are required.")
        if not all((smoke.get(k) or {}).get("ok") for k in ("eng", "hin", "hin+eng")):
            raise CommandError("One or more Tesseract smoke OCR tests failed.")
        self.stdout.write(self.style.SUCCESS("Tesseract OCR verification succeeded cleanly."))
