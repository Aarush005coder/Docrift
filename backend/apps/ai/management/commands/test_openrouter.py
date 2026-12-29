"""Django management command to verify OpenRouter free-only configuration cleanly."""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand, CommandError

from providers.openrouter import run_openrouter_diagnostics


class Command(BaseCommand):
    help = "Validate OpenRouter configuration, free-model allowlist, zero pricing, and live API connectivity."

    def handle(self, *args: Any, **options: Any) -> None:
        diag = run_openrouter_diagnostics(send_completion=True)
        self.stdout.write(f"1. OpenRouter enabled : {diag['openrouter_enabled']}")
        self.stdout.write(f"2. API key loaded     : {diag['api_key_loaded']}")
        self.stdout.write(f"3. Base URL           : {diag['base_url']}")
        self.stdout.write(f"4. Configured model   : {diag['configured_model'] or '(unset)'}")
        self.stdout.write(f"5. Allowlisted        : {diag['allowlisted']}")
        self.stdout.write(f"6. Pricing verified $0: {diag['pricing_verified_free']}")
        self.stdout.write(f"7. Returned model     : {diag['returned_model'] or '(none)'}")
        self.stdout.write(f"8. Response valid JSON: {diag['response_valid']}")

        if diag["status"] == "success":
            self.stdout.write(self.style.SUCCESS(f"SUCCESS: {diag['reason']}"))
            return

        self.stderr.write(self.style.ERROR(f"FAILED: {diag['reason']}"))
        raise CommandError(diag["reason"])
