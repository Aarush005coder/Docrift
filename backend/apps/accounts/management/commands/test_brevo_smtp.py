"""Django management command to verify Brevo HTTPS API or STARTTLS SMTP delivery."""

from __future__ import annotations

import smtplib
import ssl

import httpx
from django.conf import settings
from django.core.management.base import BaseCommand, CommandParser

from apps.accounts.otp_service import (
    _clean_config_str,
    _get_brevo_sender_settings,
    resolve_email_transport,
    run_brevo_api_diagnostics,
    send_transactional_email,
)
from config.exceptions import DocuPolishError


class Command(BaseCommand):
    help = "Verify Brevo email configuration (HTTPS v3 API or STARTTLS SMTP) and optional live test delivery."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--to",
            type=str,
            default="",
            help="Optional recipient email address to deliver a real test email.",
        )
        parser.add_argument(
            "--transport",
            type=str,
            default="",
            choices=["", "auto", "brevo_api", "smtp"],
            help="Optional override transport ('auto', 'brevo_api', or 'smtp').",
        )

    def handle(self, *args: object, **options: object) -> None:
        explicit_transport = str(options.get("transport") or "").strip() or None
        try:
            active_transport = resolve_email_transport(explicit_transport)
        except DocuPolishError as exc:
            self.stderr.write(self.style.ERROR(exc.user_message))
            raise SystemExit(1) from exc

        raw_from, _ = _get_brevo_sender_settings()
        recipient = str(options.get("to") or "").strip()
        api_key = _clean_config_str(getattr(settings, "BREVO_API_KEY", ""))
        host = _clean_config_str(getattr(settings, "BREVO_SMTP_HOST", ""))
        port = int(getattr(settings, "BREVO_SMTP_PORT", 587) or 587)
        login_user = _clean_config_str(getattr(settings, "BREVO_SMTP_LOGIN", ""))
        smtp_key = _clean_config_str(getattr(settings, "BREVO_SMTP_KEY", ""))

        self.stdout.write(f"EMAIL_TRANSPORT   : {active_transport}")
        self.stdout.write(f"BREVO_API_KEY     : {'<CONFIGURED>' if api_key else '<MISSING>'}")
        self.stdout.write(f"BREVO_SMTP_HOST   : {host or '<MISSING>'} ({port})")
        self.stdout.write(f"BREVO_SMTP_LOGIN  : {'<CONFIGURED>' if login_user else '<MISSING>'}")
        self.stdout.write(f"BREVO_SMTP_KEY    : {'<CONFIGURED>' if smtp_key else '<MISSING>'}")
        self.stdout.write(f"DEFAULT_FROM_EMAIL: {raw_from or '<MISSING>'}")

        if active_transport == "brevo_api":
            diag = run_brevo_api_diagnostics(client_cls=httpx.Client)
            self.stdout.write(f"BREVO_SENDER_EMAIL: {diag.get('sender_email') or '<MISSING>'}")
            if not diag["api_key_configured"] or not diag["sender_email_configured"]:
                self.stderr.write(
                    self.style.ERROR(
                        "Missing Brevo HTTPS API settings. Set BREVO_API_KEY and DEFAULT_FROM_EMAIL (or BREVO_SENDER_EMAIL)."
                    )
                )
                raise SystemExit(1)
            if not diag["account_ok"]:
                self.stderr.write(
                    self.style.ERROR(
                        f"Brevo HTTPS API diagnostic failed (auth_status={diag.get('auth_status')}, "
                        f"http_status={diag.get('account_status')}, code={diag.get('error_code') or 'unknown'}): "
                        f"{diag.get('error_message') or 'Authentication failed.'}"
                    )
                )
                raise SystemExit(1)
            self.stdout.write(
                self.style.SUCCESS(
                    f"Brevo HTTPS API authentication succeeded (/v3/account, HTTP {diag.get('account_status')})."
                )
            )
            if diag.get("sender_verified") is True:
                self.stdout.write(self.style.SUCCESS(f"Verified active Brevo sender: {diag.get('sender_email')}."))
            elif diag.get("sender_verified") is False:
                for warning in diag.get("warnings") or []:
                    self.stderr.write(self.style.WARNING(warning))
            else:
                for warning in diag.get("warnings") or []:
                    self.stderr.write(self.style.WARNING(warning))

            try:
                if recipient:
                    msg_id = send_transactional_email(
                        recipient_email=recipient,
                        recipient_name="Docrift Verification",
                        subject="Docrift Brevo HTTPS API Connectivity Test",
                        plain_text="This real email confirms Docrift Brevo HTTPS API delivery is operational.",
                        html_body="<p>This real email confirms Docrift Brevo HTTPS API delivery is operational.</p>",
                        transport="brevo_api",
                    )
                    suffix = f" (messageId={msg_id})" if msg_id else ""
                    self.stdout.write(self.style.SUCCESS(f"Delivered real test email via Brevo API to {recipient}{suffix}."))
            except DocuPolishError as exc:
                self.stderr.write(self.style.ERROR(f"Brevo HTTPS API delivery failed ({exc.error_code}): {exc.user_message}"))
                raise SystemExit(1) from exc
            except Exception as exc:
                self.stderr.write(self.style.ERROR(f"Brevo HTTPS API check failed ({type(exc).__name__}): {exc}"))
                raise SystemExit(1) from exc
            return

        if not host or not login_user or not smtp_key or not raw_from:
            self.stderr.write(
                self.style.ERROR(
                    "Missing required Brevo SMTP configuration. Set BREVO_SMTP_LOGIN, BREVO_SMTP_KEY, "
                    "and DEFAULT_FROM_EMAIL before testing SMTP delivery."
                )
            )
            raise SystemExit(1)

        try:
            with smtplib.SMTP(host=host, port=port, timeout=15) as server:
                server.ehlo()
                context = ssl.create_default_context()
                server.starttls(context=context)
                server.ehlo()
                server.login(login_user, smtp_key)
                self.stdout.write(self.style.SUCCESS("STARTTLS handshake & Brevo SMTP authentication succeeded."))

            if recipient:
                send_transactional_email(
                    recipient_email=recipient,
                    recipient_name="Docrift Verification",
                    subject="Docrift Brevo SMTP Connectivity Test",
                    plain_text="This real email confirms Docrift Brevo SMTP STARTTLS delivery is operational.",
                    html_body="<p>This real email confirms Docrift Brevo SMTP STARTTLS delivery is operational.</p>",
                    transport="smtp",
                )
                self.stdout.write(self.style.SUCCESS(f"Delivered real test email to {recipient}."))
        except Exception as exc:
            self.stderr.write(self.style.ERROR(f"Brevo SMTP test failed ({type(exc).__name__}): {exc}"))
            raise SystemExit(1) from exc
