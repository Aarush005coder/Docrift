"""Django management command to diagnose Brevo SMTP STARTTLS configuration and delivery."""

from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

from django.conf import settings
from django.core.management.base import BaseCommand, CommandParser


class Command(BaseCommand):
    help = "Verify Brevo SMTP settings, STARTTLS handshake, authentication, and optional real test email."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--to",
            type=str,
            default="",
            help="Optional recipient email address to deliver a real test email via Brevo SMTP.",
        )

    def handle(self, *args: object, **options: object) -> None:
        host = str(getattr(settings, "BREVO_SMTP_HOST", "") or "").strip()
        port = int(getattr(settings, "BREVO_SMTP_PORT", 587) or 587)
        login_user = str(getattr(settings, "BREVO_SMTP_LOGIN", "") or "").strip()
        smtp_key = str(getattr(settings, "BREVO_SMTP_KEY", "") or "").strip()
        raw_from = str(getattr(settings, "RAW_FROM_EMAIL", "") or "").strip()
        from_name = str(getattr(settings, "DEFAULT_FROM_NAME", "Docrift") or "Docrift").strip()
        recipient = str(options.get("to") or "").strip()

        self.stdout.write(f"BREVO_SMTP_HOST: {host or '<MISSING>'}")
        self.stdout.write(f"BREVO_SMTP_PORT: {port}")
        self.stdout.write(f"BREVO_SMTP_LOGIN: {'<CONFIGURED>' if login_user else '<MISSING>'}")
        self.stdout.write(f"BREVO_SMTP_KEY: {'<CONFIGURED>' if smtp_key else '<MISSING>'}")
        self.stdout.write(f"DEFAULT_FROM_EMAIL: {raw_from or '<MISSING>'}")

        if not host or not login_user or not smtp_key or not raw_from:
            self.stderr.write(
                self.style.ERROR(
                    "Missing required Brevo SMTP configuration. Set BREVO_SMTP_LOGIN, BREVO_SMTP_KEY, "
                    "and DEFAULT_FROM_EMAIL in .env before testing live delivery."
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
                    msg = EmailMessage()
                    msg["Subject"] = "Docrift Brevo SMTP Connectivity Test"
                    msg["From"] = formataddr((from_name, raw_from))
                    msg["To"] = recipient
                    msg.set_content(
                        "This real email confirms Docrift Brevo SMTP STARTTLS delivery is operational."
                    )
                    server.send_message(msg)
                    self.stdout.write(self.style.SUCCESS(f"Delivered real test email to {recipient}."))
        except Exception as exc:
            self.stderr.write(self.style.ERROR(f"Brevo SMTP test failed ({type(exc).__name__}): {exc}"))
            raise SystemExit(1) from exc
