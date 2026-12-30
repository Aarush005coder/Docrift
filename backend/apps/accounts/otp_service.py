"""Secure 6-digit email OTP engine and Brevo SMTP delivery service."""

from __future__ import annotations

import html
import logging
import secrets
import smtplib
import time
from datetime import timedelta
from email.utils import formataddr

import httpx
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.mail import EmailMultiAlternatives, get_connection
from django.utils import timezone

from apps.accounts.models import EmailOTP
from config.exceptions import DocuPolishError

logger = logging.getLogger(__name__)

OTP_TTL_SECONDS = 300
RESEND_COOLDOWN_SECONDS = 30
MAX_OTP_ATTEMPTS = 5
RATE_WINDOW_MINUTES = 15
MAX_EMAIL_SENDS_PER_WINDOW = 6
MAX_IP_SENDS_PER_WINDOW = 20


def mask_email(email: str) -> str:
    """Return privacy-preserving masked email like al***@example.com."""
    clean = email.strip().lower()
    if "@" not in clean:
        return "***"
    local, domain = clean.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def generate_secure_otp() -> str:
    """Generate a cryptographically random 6-digit numeric OTP."""
    return f"{secrets.randbelow(1_000_000):06d}"


def extract_client_ip(request: object) -> str | None:
    meta = getattr(request, "META", {}) or {}
    xff = str(meta.get("HTTP_X_FORWARDED_FOR", "") or "").strip()
    if xff:
        return xff.split(",")[0].strip()[:45]
    remote = str(meta.get("REMOTE_ADDR", "") or "").strip()
    return remote[:45] if remote else None


def _build_otp_email_bodies(
    *,
    full_name: str,
    otp_code: str,
    purpose: str,
) -> tuple[str, str, str]:
    greeting_name = html.escape(full_name.strip() or "there")
    safe_name_plain = full_name.strip() or "there"

    if purpose == EmailOTP.Purpose.PASSWORD_RESET:
        subject = "Reset Your Docrift Password"
        headline = "Reset your Docrift password"
        intro = "Use the 6-digit security code below to verify your email and choose a new password."
        action_note = "If you did not request a password reset, you can safely ignore this email."
    else:
        subject = "Verify Your Docrift Account"
        headline = "Verify your Docrift email address"
        intro = "Welcome to Docrift. Enter the 6-digit verification code below to activate your account."
        action_note = "If you did not create a Docrift account, no further action is required."

    plain_text = (
        f"Docrift\n\n"
        f"Hi {safe_name_plain},\n\n"
        f"{intro}\n\n"
        f"Your 6-digit verification code: {otp_code}\n\n"
        f"This code expires in 5 minutes.\n"
        f"Security notice: Do not share this code with anyone. Docrift will never ask for your code.\n\n"
        f"{action_note}\n\n"
        f"— Docrift Security Team"
    )

    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FCF8FF;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#1B1B24;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FCF8FF;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
               style="max-width:520px;background:#FFFFFF;border:1px solid #E3E0F4;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:20px 28px;border-bottom:1px solid #F0ECF9;background:#FCF8FF;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="width:28px;height:28px;border-radius:6px;background:#3525CD;color:#FFF;
                             font-weight:700;font-size:14px;text-align:center;line-height:28px;">D</td>
                  <td style="padding-left:10px;font-size:18px;font-weight:700;color:#1B1B24;">Docrift</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:700;color:#1B1B24;">
                {html.escape(headline)}
              </h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#464555;">Hi {greeting_name},</p>
              <p style="margin:0 0 22px 0;font-size:15px;line-height:1.6;color:#464555;">{html.escape(intro)}</p>
              <div style="margin:0 0 22px 0;padding:18px 20px;border-radius:10px;background:#F5F2FF;
                          border:1px solid #DAD7FF;text-align:center;">
                <span style="display:block;font-size:11px;font-weight:600;text-transform:uppercase;
                             letter-spacing:0.08em;color:#58579B;margin-bottom:6px;">
                  One-Time Verification Code
                </span>
                <span style="display:inline-block;font-family:Consolas,Menlo,monospace;font-size:32px;
                             font-weight:700;letter-spacing:8px;color:#3525CD;">{otp_code}</span>
              </div>
              <p style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:#464555;">
                <strong>Expires in 5 minutes.</strong> Enter this code on the verification screen to continue.
              </p>
              <div style="margin:0 0 18px 0;padding:12px 14px;border-radius:8px;background:#FEF3C7;
                          border-left:3px solid #92400E;font-size:13px;line-height:1.5;color:#78350F;">
                <strong>Security notice:</strong> Do not share this code with anyone.
                Docrift support will never ask you for your verification code.
              </div>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#777587;">{html.escape(action_note)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #F0ECF9;background:#FCF8FF;
                       font-size:12px;color:#777587;text-align:center;">
              Docrift · AI-Powered Document Transformation
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return subject, plain_text, html_body


def resolve_email_transport(explicit: str | None = None) -> str:
    """Resolve active transactional email transport ('brevo_api' or 'smtp')."""
    raw = str(explicit or getattr(settings, "EMAIL_TRANSPORT", "auto") or "auto").strip().lower()
    if raw == "auto":
        return "brevo_api" if str(getattr(settings, "BREVO_API_KEY", "") or "").strip() else "smtp"
    if raw in {"brevo_api", "smtp"}:
        return raw
    raise DocuPolishError(
        f"Unsupported EMAIL_TRANSPORT '{raw}'. Expected 'auto', 'brevo_api', or 'smtp'.",
        code="email_misconfigured",
        status_code=500,
    )


def _send_via_brevo_api(
    *,
    recipient_email: str,
    recipient_name: str,
    subject: str,
    plain_text: str,
    html_body: str,
    idempotency_key: str = "",
) -> str:
    """Send transactional email via Brevo v3 HTTPS API (port 443) with bounded transient retries."""
    api_key = str(getattr(settings, "BREVO_API_KEY", "") or "").strip()
    base_url = str(getattr(settings, "BREVO_API_BASE_URL", "https://api.brevo.com/v3") or "https://api.brevo.com/v3").rstrip("/")
    raw_from = str(getattr(settings, "RAW_FROM_EMAIL", "") or "").strip()
    from_name = str(getattr(settings, "DEFAULT_FROM_NAME", "Docrift") or "Docrift").strip()

    if not api_key or not raw_from:
        raise DocuPolishError(
            "Email delivery via Brevo HTTPS API is not configured. Set BREVO_API_KEY and DEFAULT_FROM_EMAIL.",
            code="email_not_configured",
            status_code=503,
        )

    payload: dict[str, object] = {
        "sender": {"name": from_name, "email": raw_from},
        "to": [{"email": recipient_email, "name": recipient_name or recipient_email}],
        "subject": subject,
        "textContent": plain_text,
        "htmlContent": html_body,
    }
    headers = {
        "api-key": api_key,
        "accept": "application/json",
        "content-type": "application/json",
    }
    if idempotency_key:
        headers["X-Docrift-Idempotency-Key"] = idempotency_key

    retry_delays = (0.5, 1.0)
    last_exc: Exception | None = None

    with httpx.Client(timeout=15.0) as client:
        for attempt in range(len(retry_delays) + 1):
            try:
                resp = client.post(f"{base_url}/smtp/email", json=payload, headers=headers)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                if attempt < len(retry_delays):
                    time.sleep(retry_delays[attempt])
                    continue
                logger.warning("Brevo HTTPS API transport error (%s)", type(exc).__name__)
                raise DocuPolishError(
                    "Unable to deliver email through Brevo HTTPS API right now. Please try again shortly.",
                    code="email_delivery_failed",
                    status_code=502,
                ) from exc

            if resp.status_code in {200, 201, 202}:
                try:
                    body = resp.json() if resp.content else {}
                except ValueError:
                    body = {}
                message_id = str(body.get("messageId") or "").strip() if isinstance(body, dict) else ""
                if not message_id and resp.content:
                    logger.warning("Brevo HTTPS API returned success without messageId")
                return message_id

            if resp.status_code in {401, 403}:
                logger.warning("Brevo HTTPS API authentication failed (status=%s)", resp.status_code)
                raise DocuPolishError(
                    "Brevo API authentication failed. Verify BREVO_API_KEY and authorized sender.",
                    code="brevo_auth_failed",
                    status_code=502,
                )

            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt < len(retry_delays):
                    time.sleep(retry_delays[attempt])
                    continue
                if resp.status_code == 429:
                    raise DocuPolishError(
                        "Daily or per-minute email sending limit reached. Please try again later.",
                        code="email_rate_limited",
                        status_code=429,
                    )
                logger.warning("Brevo HTTPS API server failure after retries (status=%s)", resp.status_code)
                raise DocuPolishError(
                    "Brevo HTTPS API is temporarily unavailable. Please try again shortly.",
                    code="email_delivery_failed",
                    status_code=502,
                )

            logger.warning("Brevo HTTPS API rejected request (status=%s)", resp.status_code)
            raise DocuPolishError(
                "Email could not be accepted by Brevo API. Verify sender address configuration.",
                code="email_delivery_failed",
                status_code=502,
            )

    raise DocuPolishError(
        "Unable to deliver email through Brevo HTTPS API.",
        code="email_delivery_failed",
        status_code=502,
    ) from last_exc


def send_transactional_email(
    *,
    recipient_email: str,
    subject: str,
    plain_text: str,
    html_body: str,
    recipient_name: str = "",
    transport: str | None = None,
    idempotency_key: str = "",
) -> str:
    """Deliver email via Brevo HTTPS API or STARTTLS SMTP (or locmem during unit tests)."""
    backend_path = str(getattr(settings, "EMAIL_BACKEND", "") or "")
    use_locmem = backend_path.endswith("locmem.EmailBackend") and getattr(settings, "TESTING", False)
    active_transport = "locmem" if use_locmem else resolve_email_transport(transport)

    if active_transport == "brevo_api":
        return _send_via_brevo_api(
            recipient_email=recipient_email,
            recipient_name=recipient_name,
            subject=subject,
            plain_text=plain_text,
            html_body=html_body,
            idempotency_key=idempotency_key,
        )

    host = str(getattr(settings, "BREVO_SMTP_HOST", "") or "").strip()
    port = int(getattr(settings, "BREVO_SMTP_PORT", 587) or 587)
    smtp_login = str(getattr(settings, "BREVO_SMTP_LOGIN", "") or "").strip()
    smtp_key = str(getattr(settings, "BREVO_SMTP_KEY", "") or "").strip()
    raw_from = str(getattr(settings, "RAW_FROM_EMAIL", "") or "").strip()
    from_name = str(getattr(settings, "DEFAULT_FROM_NAME", "Docrift") or "Docrift").strip()

    if not use_locmem and (not host or not smtp_login or not smtp_key or not raw_from):
        raise DocuPolishError(
            "Email delivery via Brevo SMTP is not configured. Please set "
            "BREVO_SMTP_LOGIN, BREVO_SMTP_KEY, and DEFAULT_FROM_EMAIL (or BREVO_API_KEY).",
            code="smtp_not_configured",
            status_code=503,
        )

    from_header = formataddr((from_name, raw_from or "no-reply@docupolish.local"))
    msg = EmailMultiAlternatives(
        subject=subject,
        body=plain_text,
        from_email=from_header,
        to=[recipient_email],
    )
    msg.attach_alternative(html_body, "text/html")

    if use_locmem:
        conn = get_connection(backend="django.core.mail.backends.locmem.EmailBackend", fail_silently=False)
        msg.connection = conn
        msg.send()
        return "locmem"

    try:
        conn = get_connection(
            backend="django.core.mail.backends.smtp.EmailBackend",
            host=host,
            port=port,
            username=smtp_login,
            password=smtp_key,
            use_tls=True,
            use_ssl=False,
            timeout=15,
            fail_silently=False,
        )
        msg.connection = conn
        sent_count = msg.send()
        if sent_count < 1:
            raise DocuPolishError(
                "Brevo SMTP accepted the connection but did not confirm email delivery.",
                code="smtp_delivery_failed",
                status_code=502,
            )
        return "smtp"
    except DocuPolishError:
        raise
    except smtplib.SMTPAuthenticationError as exc:
        logger.warning("Brevo SMTP authentication failed (%s).", type(exc).__name__)
        raise DocuPolishError(
            "Brevo SMTP authentication failed. Check BREVO_SMTP_LOGIN and BREVO_SMTP_KEY.",
            code="smtp_auth_failed",
            status_code=502,
        ) from exc
    except (smtplib.SMTPException, OSError) as exc:
        logger.warning("Brevo SMTP delivery error (%s).", type(exc).__name__)
        raise DocuPolishError(
            "Unable to deliver verification email through Brevo SMTP right now. Please try again shortly.",
            code="smtp_delivery_failed",
            status_code=502,
        ) from exc


def send_otp_email(
    *,
    recipient_email: str,
    full_name: str,
    otp_code: str,
    purpose: str,
    idempotency_key: str = "",
) -> None:
    """Deliver an HTML + plain-text OTP email using configured Brevo HTTPS API or SMTP."""
    subject, plain_text, html_body = _build_otp_email_bodies(
        full_name=full_name,
        otp_code=otp_code,
        purpose=purpose,
    )
    send_transactional_email(
        recipient_email=recipient_email,
        recipient_name=full_name,
        subject=subject,
        plain_text=plain_text,
        html_body=html_body,
        idempotency_key=idempotency_key,
    )


def enforce_send_rate_limits(
    *,
    email: str,
    purpose: str,
    ip_address: str | None,
    bypass_cooldown: bool = False,
) -> None:
    """Enforce per-email 30s cooldown plus per-email and per-IP sliding window caps."""
    now = timezone.now()
    latest = (
        EmailOTP.objects.filter(email=email, purpose=purpose, invalidated_at__isnull=True, is_used=False)
        .order_by("-created_at")
        .first()
    )
    if latest and not bypass_cooldown:
        elapsed = (now - latest.last_sent_at).total_seconds()
        if elapsed < RESEND_COOLDOWN_SECONDS:
            wait_sec = max(1, int(RESEND_COOLDOWN_SECONDS - elapsed))
            raise DocuPolishError(
                f"Please wait {wait_sec} seconds before requesting a new verification code.",
                code="otp_cooldown",
                status_code=429,
            )

    if getattr(settings, "TESTING", False):
        return

    window_start = now - timedelta(minutes=RATE_WINDOW_MINUTES)
    email_count = EmailOTP.objects.filter(email=email, purpose=purpose, created_at__gte=window_start).count()
    if email_count >= MAX_EMAIL_SENDS_PER_WINDOW:
        raise DocuPolishError(
            "Too many verification codes requested for this email. Please wait 15 minutes and try again.",
            code="otp_rate_limited",
            status_code=429,
        )

    if ip_address:
        ip_count = EmailOTP.objects.filter(ip_address=ip_address, created_at__gte=window_start).count()
        if ip_count >= MAX_IP_SENDS_PER_WINDOW:
            raise DocuPolishError(
                "Too many verification requests from your network. Please wait and try again.",
                code="otp_rate_limited",
                status_code=429,
            )


def issue_and_send_otp(
    *,
    email: str,
    purpose: str,
    full_name: str = "",
    ip_address: str | None = None,
    bypass_cooldown: bool = False,
) -> EmailOTP:
    """Invalidate previous active OTPs, store a newly hashed OTP, and send immediately via Brevo SMTP."""
    normalized = email.strip().lower()
    enforce_send_rate_limits(
        email=normalized,
        purpose=purpose,
        ip_address=ip_address,
        bypass_cooldown=bypass_cooldown,
    )

    now = timezone.now()
    EmailOTP.objects.filter(
        email=normalized,
        purpose=purpose,
        is_used=False,
        invalidated_at__isnull=True,
    ).update(invalidated_at=now)

    raw_otp = generate_secure_otp()
    record = EmailOTP.objects.create(
        email=normalized,
        purpose=purpose,
        otp_hash=make_password(raw_otp),
        pending_full_name=full_name.strip()[:150],
        expires_at=now + timedelta(seconds=OTP_TTL_SECONDS),
        max_attempts=MAX_OTP_ATTEMPTS,
        last_sent_at=now,
        ip_address=ip_address,
    )

    try:
        send_otp_email(
            recipient_email=normalized,
            full_name=full_name,
            otp_code=raw_otp,
            purpose=purpose,
            idempotency_key=f"otp:{record.id}",
        )
    except Exception:
        record.invalidated_at = timezone.now()
        record.save(update_fields=["invalidated_at"])
        raise

    return record


def verify_otp_code(
    *,
    email: str,
    otp_code: str,
    purpose: str,
    consume_on_success: bool = True,
) -> EmailOTP:
    """Validate 6-digit OTP against latest active hashed record with expiry & attempt limits."""
    normalized = email.strip().lower()
    cleaned_code = str(otp_code or "").strip()
    if len(cleaned_code) != 6 or not cleaned_code.isdigit():
        raise DocuPolishError(
            "Enter the 6-digit numeric verification code sent to your email.",
            code="invalid_otp_format",
            status_code=400,
        )

    record = (
        EmailOTP.objects.filter(
            email=normalized,
            purpose=purpose,
            is_used=False,
            invalidated_at__isnull=True,
        )
        .order_by("-created_at")
        .first()
    )
    if not record:
        raise DocuPolishError(
            "No active verification code was found. Request a new code to continue.",
            code="otp_not_found",
            status_code=400,
        )

    now = timezone.now()
    if now > record.expires_at:
        raise DocuPolishError(
            "This verification code has expired. Please request a new 6-digit code.",
            code="otp_expired",
            status_code=400,
        )

    if record.attempts >= record.max_attempts:
        raise DocuPolishError(
            "Maximum verification attempts reached. Please request a new verification code.",
            code="otp_attempts_exceeded",
            status_code=429,
        )

    if not check_password(cleaned_code, record.otp_hash):
        record.attempts += 1
        record.save(update_fields=["attempts"])
        remaining = max(0, record.max_attempts - record.attempts)
        if remaining == 0:
            raise DocuPolishError(
                "Incorrect code. Maximum attempts reached — please request a new code.",
                code="otp_attempts_exceeded",
                status_code=429,
            )
        raise DocuPolishError(
            f"Incorrect verification code. {remaining} attempt(s) remaining.",
            code="invalid_otp",
            status_code=400,
        )

    record.verified_at = now
    if consume_on_success:
        record.is_used = True
        record.save(update_fields=["verified_at", "is_used"])
    else:
        record.save(update_fields=["verified_at"])
    return record
