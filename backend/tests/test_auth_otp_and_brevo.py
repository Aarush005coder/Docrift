"""Tests for real Brevo STARTTLS SMTP delivery, hashed OTP lifecycle, cooldowns, expiry, and forgot-password."""

from __future__ import annotations

import base64
import contextlib
import io
import ipaddress
import re
import smtplib
import socket
import ssl
import threading
from datetime import timedelta
from email.parser import BytesParser
from email.policy import default as email_policy
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from django.core import mail
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import EmailOTP, User


def _write_self_signed_cert(cert_dir: Path) -> tuple[Path, Path]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")])
    now = timezone.now()
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=2))
        .add_extension(
            x509.SubjectAlternativeName(
                [x509.DNSName("localhost"), x509.IPAddress(ipaddress.IPv4Address("127.0.0.1"))]
            ),
            critical=False,
        )
        .sign(key, hashes.SHA256())
    )
    cert_path = cert_dir / "smtp_cert.pem"
    key_path = cert_dir / "smtp_key.pem"
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key_path.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.TraditionalOpenSSL,
            serialization.NoEncryption(),
        )
    )
    return cert_path, key_path


class _StartTlsCaptureSmtpServer:
    """Minimal real RFC-5321 + STARTTLS + AUTH PLAIN/LOGIN SMTP capture server for tests."""

    def __init__(self, cert_path: Path, key_path: Path, expected_user: str, expected_pass: str) -> None:
        self.ssl_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.ssl_ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
        self.expected_user = expected_user
        self.expected_pass = expected_pass
        self.messages: list[bytes] = []
        self.auth_used = False
        self.tls_upgraded = False
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._sock.bind(("127.0.0.1", 0))
        self.port = self._sock.getsockname()[1]
        self._sock.listen(5)
        self._stop = False
        self._thread = threading.Thread(target=self._serve, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop = True
        with contextlib.suppress(OSError):
            self._sock.close()

    def _serve(self) -> None:
        while not self._stop:
            try:
                conn, _ = self._sock.accept()
            except OSError:
                break
            threading.Thread(target=self._handle_client, args=(conn,), daemon=True).start()

    def _handle_client(self, sock: socket.socket) -> None:
        stream: socket.socket = sock
        authed = False
        tls_up = False
        try:
            stream.sendall(b"220 127.0.0.1 ESMTP DocuPolish-Test-Relay\r\n")
            buf = b""
            while True:
                chunk = stream.recv(4096)
                if not chunk:
                    break
                buf += chunk
                while b"\r\n" in buf:
                    line_b, buf = buf.split(b"\r\n", 1)
                    line = line_b.decode("utf-8", errors="replace")
                    upper = line.upper()
                    if upper.startswith("EHLO") or upper.startswith("HELO"):
                        caps = [b"250-127.0.0.1"]
                        if not tls_up:
                            caps.append(b"250-STARTTLS")
                        caps.append(b"250 AUTH PLAIN LOGIN")
                        stream.sendall(b"\r\n".join(caps) + b"\r\n")
                    elif upper == "STARTTLS":
                        stream.sendall(b"220 Ready to start TLS\r\n")
                        stream = self.ssl_ctx.wrap_socket(stream, server_side=True)
                        tls_up = True
                        self.tls_upgraded = True
                    elif upper.startswith("AUTH PLAIN"):
                        parts = line.split(" ", 2)
                        token = parts[2] if len(parts) > 2 else ""
                        decoded = base64.b64decode(token).decode("utf-8", errors="replace").split("\x00")
                        if len(decoded) >= 3 and decoded[1] == self.expected_user and decoded[2] == self.expected_pass:
                            authed = True
                            self.auth_used = True
                            stream.sendall(b"235 Authentication successful\r\n")
                        else:
                            stream.sendall(b"535 Authentication failed\r\n")
                    elif upper.startswith("AUTH LOGIN"):
                        stream.sendall(b"334 VXNlcm5hbWU6\r\n")
                        u_b = stream.recv(1024).split(b"\r\n")[0]
                        stream.sendall(b"334 UGFzc3dvcmQ6\r\n")
                        p_b = stream.recv(1024).split(b"\r\n")[0]
                        u = base64.b64decode(u_b).decode("utf-8", errors="replace")
                        p = base64.b64decode(p_b).decode("utf-8", errors="replace")
                        if u == self.expected_user and p == self.expected_pass:
                            authed = True
                            self.auth_used = True
                            stream.sendall(b"235 Authentication successful\r\n")
                        else:
                            stream.sendall(b"535 Authentication failed\r\n")
                    elif upper.startswith("MAIL FROM:"):
                        if not authed:
                            stream.sendall(b"530 Must issue AUTH first\r\n")
                        else:
                            stream.sendall(b"250 Ok\r\n")
                    elif upper.startswith("RCPT TO:"):
                        stream.sendall(b"250 Ok\r\n")
                    elif upper == "DATA":
                        stream.sendall(b"354 End data with <CR><LF>.<CR><LF>\r\n")
                        raw_data = buf
                        while b"\r\n.\r\n" not in raw_data:
                            more = stream.recv(4096)
                            if not more:
                                break
                            raw_data += more
                        body, buf = raw_data.split(b"\r\n.\r\n", 1)
                        self.messages.append(body)
                        stream.sendall(b"250 Queued\r\n")
                    elif upper == "QUIT":
                        stream.sendall(b"221 Bye\r\n")
                        return
                    else:
                        stream.sendall(b"250 Ok\r\n")
        finally:
            with contextlib.suppress(OSError):
                stream.close()


@pytest.mark.django_db
def test_missing_and_invalid_brevo_smtp_never_fakes_success(settings: Any) -> None:
    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.BREVO_SMTP_HOST = "smtp-relay.brevo.com"
    settings.BREVO_SMTP_PORT = 587
    settings.BREVO_SMTP_LOGIN = ""
    settings.BREVO_SMTP_KEY = ""
    settings.RAW_FROM_EMAIL = ""

    client = APIClient()
    res = client.post(
        "/api/auth/register/",
        {
            "email": "nosmtp@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "full_name": "No SMTP",
            "accept_terms": True,
        },
        format="json",
    )
    assert res.status_code == 503
    assert res.json()["code"] == "smtp_not_configured"
    assert not User.objects.filter(email="nosmtp@example.com").exists()

    # Invalid SMTP auth also fails loudly without leaving active account
    settings.BREVO_SMTP_LOGIN = "bad-login"
    settings.BREVO_SMTP_KEY = "bad-key"
    settings.RAW_FROM_EMAIL = "noreply@docupolish.test"
    with patch(
        "django.core.mail.EmailMessage.send",
        side_effect=smtplib.SMTPAuthenticationError(535, b"Invalid SMTP key"),
    ):
        auth_fail = client.post(
            "/api/auth/register/",
            {
                "email": "badauth@example.com",
                "password": "StrongPassword123!",
                "confirm_password": "StrongPassword123!",
                "full_name": "Bad Auth",
                "accept_terms": True,
            },
            format="json",
        )
    assert auth_fail.status_code == 502
    assert auth_fail.json()["code"] == "smtp_auth_failed"
    assert not User.objects.filter(email="badauth@example.com").exists()


@pytest.mark.django_db
def test_real_starttls_smtp_otp_delivery_and_management_command(
    settings: Any, tmp_path: Path, monkeypatch: Any
) -> None:
    cert_path, key_path = _write_self_signed_cert(tmp_path)
    srv = _StartTlsCaptureSmtpServer(cert_path, key_path, "brevo-login", "brevo-smtp-key")
    srv.start()
    monkeypatch.setenv("SSL_CERT_FILE", str(cert_path))

    try:
        settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
        settings.BREVO_SMTP_HOST = "127.0.0.1"
        settings.BREVO_SMTP_PORT = srv.port
        settings.BREVO_SMTP_LOGIN = "brevo-login"
        settings.BREVO_SMTP_KEY = "brevo-smtp-key"
        settings.RAW_FROM_EMAIL = "noreply@docupolish.test"
        settings.DEFAULT_FROM_NAME = "Docrift"

        # 1. Verify management command succeeds cleanly over STARTTLS
        out = io.StringIO()
        call_command("test_brevo_smtp", to="wirecheck@example.com", stdout=out)
        assert "STARTTLS handshake & Brevo SMTP authentication succeeded" in out.getvalue()
        assert len(srv.messages) == 1

        # 2. Full register -> real SMTP HTML+text email -> verify OTP
        client = APIClient()
        reg = client.post(
            "/api/auth/register/",
            {
                "email": "WireUser@Example.com",
                "password": "StrongPassword123!",
                "confirm_password": "StrongPassword123!",
                "full_name": "Wire Tester",
                "accept_terms": True,
            },
            format="json",
        )
        assert reg.status_code == 201
        assert srv.tls_upgraded is True
        assert srv.auth_used is True
        assert len(srv.messages) == 2

        parsed_msg = BytesParser(policy=email_policy).parsebytes(srv.messages[1])
        assert parsed_msg["Subject"] == "Verify Your Docrift Account"
        plain_part = parsed_msg.get_body(preferencelist=("plain",))
        html_part = parsed_msg.get_body(preferencelist=("html",))
        assert plain_part is not None and html_part is not None
        plain_text = plain_part.get_content()
        html_text = html_part.get_content()
        assert "Wire Tester" in html_text
        assert "Do not share this code with anyone" in html_text

        match = re.search(r"\b(\d{6})\b", plain_text)
        assert match is not None
        otp_code = match.group(1)

        # Verify OTP stored ONLY as salted hash (never plain-text)
        rec = EmailOTP.objects.get(email="wireuser@example.com", purpose=EmailOTP.Purpose.REGISTER)
        assert rec.otp_hash != otp_code
        assert otp_code not in rec.otp_hash

        verify = client.post(
            "/api/auth/verify-otp/",
            {"email": "wireuser@example.com", "otp": otp_code, "purpose": "register"},
            format="json",
        )
        assert verify.status_code == 200
        assert verify.json()["user"]["email_verified"] is True
        assert User.objects.get(email="wireuser@example.com").is_active is True
    finally:
        srv.stop()


@pytest.mark.django_db
def test_otp_expiry_attempts_resend_invalidation_and_forgot_password(settings: Any) -> None:
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    mail.outbox = []
    client = APIClient()

    reg = client.post(
        "/api/auth/register/",
        {
            "email": "security@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "full_name": "Sec Tester",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    otp_1_match = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert otp_1_match is not None
    otp_1 = otp_1_match.group(1)

    # Cooldown prevents immediate resend within 30s
    quick_resend = client.post(
        "/api/auth/resend-otp/",
        {"email": "security@example.com", "purpose": "register"},
        format="json",
    )
    assert quick_resend.status_code == 429
    assert quick_resend.json()["code"] == "otp_cooldown"

    # Simulate 31s elapsed -> resend issues new OTP and invalidates old OTP
    rec_1 = EmailOTP.objects.get(email="security@example.com", purpose=EmailOTP.Purpose.REGISTER)
    rec_1.last_sent_at = timezone.now() - timedelta(seconds=35)
    rec_1.save(update_fields=["last_sent_at"])

    resend = client.post(
        "/api/auth/resend-otp/",
        {"email": "security@example.com", "purpose": "register"},
        format="json",
    )
    assert resend.status_code == 200
    otp_2_match = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert otp_2_match is not None
    otp_2 = otp_2_match.group(1)

    # Old OTP no longer works
    old_try = client.post(
        "/api/auth/verify-otp/",
        {"email": "security@example.com", "otp": otp_1 if otp_1 != otp_2 else "000000", "purpose": "register"},
        format="json",
    )
    assert old_try.status_code == 400

    # Expired OTP rejected cleanly
    rec_2 = EmailOTP.objects.filter(
        email="security@example.com", purpose=EmailOTP.Purpose.REGISTER, invalidated_at__isnull=True
    ).first()
    assert rec_2 is not None
    rec_2.expires_at = timezone.now() - timedelta(seconds=10)
    rec_2.save(update_fields=["expires_at"])

    exp_try = client.post(
        "/api/auth/verify-otp/",
        {"email": "security@example.com", "otp": otp_2, "purpose": "register"},
        format="json",
    )
    assert exp_try.status_code == 400
    assert exp_try.json()["code"] == "otp_expired"

    # Issue fresh valid OTP -> verify wrong attempts lock out after 5 attempts
    rec_2.last_sent_at = timezone.now() - timedelta(seconds=35)
    rec_2.save(update_fields=["last_sent_at"])
    client.post("/api/auth/resend-otp/", {"email": "security@example.com", "purpose": "register"}, format="json")
    otp_3 = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert otp_3 is not None
    wrong_guess = "999998" if otp_3.group(1) != "999998" else "111112"
    for attempt in range(4):
        bad_try = client.post(
            "/api/auth/verify-otp/",
            {"email": "security@example.com", "otp": wrong_guess, "purpose": "register"},
            format="json",
        )
        assert bad_try.status_code == 400, f"attempt {attempt}"
    locked = client.post(
        "/api/auth/verify-otp/",
        {"email": "security@example.com", "otp": wrong_guess, "purpose": "register"},
        format="json",
    )
    assert locked.status_code == 429
    assert locked.json()["code"] == "otp_attempts_exceeded"

    # Resend & activate properly
    rec_3 = EmailOTP.objects.filter(
        email="security@example.com", purpose=EmailOTP.Purpose.REGISTER, invalidated_at__isnull=True
    ).first()
    assert rec_3 is not None
    rec_3.last_sent_at = timezone.now() - timedelta(seconds=35)
    rec_3.save(update_fields=["last_sent_at"])
    client.post("/api/auth/resend-otp/", {"email": "security@example.com", "purpose": "register"}, format="json")
    otp_4 = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert otp_4 is not None
    ok_reg = client.post(
        "/api/auth/verify-otp/",
        {"email": "security@example.com", "otp": otp_4.group(1), "purpose": "register"},
        format="json",
    )
    assert ok_reg.status_code == 200
    client.post("/api/auth/logout/")

    # Forgot password returns identical calm 202 for unknown and registered emails (no enumeration)
    unknown_fp = client.post("/api/auth/forgot-password/", {"email": "nobody@example.com"}, format="json")
    known_fp = client.post("/api/auth/forgot-password/", {"email": "security@example.com"}, format="json")
    assert unknown_fp.status_code == 202 and known_fp.status_code == 202
    assert unknown_fp.json()["message"] == known_fp.json()["message"]

    reset_otp = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert reset_otp is not None
    v_reset = client.post(
        "/api/auth/verify-otp/",
        {"email": "security@example.com", "otp": reset_otp.group(1), "purpose": "password_reset"},
        format="json",
    )
    assert v_reset.status_code == 200
    reset_token = v_reset.json()["reset_token"]

    complete_reset = client.post(
        "/api/auth/reset-password/",
        {
            "email": "security@example.com",
            "reset_token": reset_token,
            "new_password": "BrandNewPassword123!",
            "confirm_password": "BrandNewPassword123!",
        },
        format="json",
    )
    assert complete_reset.status_code == 200

    # Old password rejected, new password succeeds
    old_login = client.post(
        "/api/auth/login/",
        {"email": "security@example.com", "password": "StrongPassword123!"},
        format="json",
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/api/auth/login/",
        {"email": "security@example.com", "password": "BrandNewPassword123!"},
        format="json",
    )
    assert new_login.status_code == 200


@pytest.mark.django_db
def test_m4_terms_persistence_iso_timestamps_generic_login_and_password_similarity(settings: Any) -> None:
    """Verify M4 security audit fixes: terms tracking, ISO OTP deadlines, generic login errors, similarity validator, replay guard."""
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    mail.outbox.clear()
    client = APIClient()

    # Reject password overly similar to email/name
    weak_sim = client.post(
        "/api/auth/register/",
        {
            "full_name": "Priya Verma",
            "email": "priya.verma@example.com",
            "password": "priya.verma@example.com",
            "confirm_password": "priya.verma@example.com",
            "accept_terms": True,
        },
        format="json",
    )
    assert weak_sim.status_code == 400

    # Valid registration persists terms acceptance & returns ISO timestamps
    reg = client.post(
        "/api/auth/register/",
        {
            "full_name": "Priya Verma",
            "email": "priya.verma@example.com",
            "password": "GalaxyNebula!9482",
            "confirm_password": "GalaxyNebula!9482",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    reg_json = reg.json()
    assert reg_json["expires_at"]
    assert reg_json["resend_available_at"]

    user = User.objects.get(email="priya.verma@example.com")
    assert user.terms_accepted_at is not None
    assert user.terms_policy_version == User.CURRENT_TERMS_VERSION

    # Generic login error for both unknown email and wrong password
    unknown_login = client.post(
        "/api/auth/login/",
        {"email": "missing@example.com", "password": "GalaxyNebula!9482"},
        format="json",
    )
    wrong_pw_unverified = client.post(
        "/api/auth/login/",
        {"email": "priya.verma@example.com", "password": "WrongPassword999!"},
        format="json",
    )
    assert unknown_login.status_code == 401
    assert wrong_pw_unverified.status_code == 401
    assert unknown_login.json()["message"] == "Incorrect email or password."
    assert wrong_pw_unverified.json()["message"] == "Incorrect email or password."

    # Correct credentials on unverified account explicitly returns 403 email_not_verified
    unverified_login = client.post(
        "/api/auth/login/",
        {"email": "priya.verma@example.com", "password": "GalaxyNebula!9482"},
        format="json",
    )
    assert unverified_login.status_code == 403
    assert unverified_login.json()["code"] == "email_not_verified"

    # Activate via OTP & check session cookies + duplicate-email rule (per decision)
    otp_match = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert otp_match is not None
    ver = client.post(
        "/api/auth/verify-otp/",
        {"email": "priya.verma@example.com", "otp": otp_match.group(1), "purpose": "register"},
        format="json",
    )
    assert ver.status_code == 200
    assert ver.json()["user"]["terms_policy_version"] == User.CURRENT_TERMS_VERSION
    assert ver.cookies["sessionid"]["httponly"] is True

    dup = client.post(
        "/api/auth/register/",
        {
            "full_name": "Priya Verma",
            "email": "priya.verma@example.com",
            "password": "AnotherStrongPass!91",
            "confirm_password": "AnotherStrongPass!91",
            "accept_terms": True,
        },
        format="json",
    )
    assert dup.status_code == 400
    assert "already exists" in str(dup.json()).lower()

    # Forgot password returns ISO timestamps + single-use reset_token cannot replay
    client.post("/api/auth/logout/")
    fp = client.post("/api/auth/forgot-password/", {"email": "priya.verma@example.com"}, format="json")
    assert fp.status_code == 202
    assert fp.json()["expires_at"]
    assert fp.json()["resend_available_at"]
    reset_otp = re.search(r"\b(\d{6})\b", str(mail.outbox[-1].body))
    assert reset_otp is not None
    v_res = client.post(
        "/api/auth/verify-otp/",
        {"email": "priya.verma@example.com", "otp": reset_otp.group(1), "purpose": "password_reset"},
        format="json",
    )
    assert v_res.status_code == 200
    rtok = v_res.json()["reset_token"]

    reset1 = client.post(
        "/api/auth/reset-password/",
        {
            "email": "priya.verma@example.com",
            "reset_token": rtok,
            "new_password": "QuantumHorizon!8821",
            "confirm_password": "QuantumHorizon!8821",
        },
        format="json",
    )
    assert reset1.status_code == 200
    reset_replay = client.post(
        "/api/auth/reset-password/",
        {
            "email": "priya.verma@example.com",
            "reset_token": rtok,
            "new_password": "QuantumHorizon!9999",
            "confirm_password": "QuantumHorizon!9999",
        },
        format="json",
    )
    assert reset_replay.status_code == 400


@pytest.mark.django_db
def test_brevo_https_api_delivery_retries_auth_and_rate_limits(settings: Any, monkeypatch: Any) -> None:
    import httpx

    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_TRANSPORT = "brevo_api"
    settings.BREVO_API_KEY = "xkeysib-fake-api-key"
    settings.BREVO_API_BASE_URL = "https://api.brevo.com/v3"
    settings.RAW_FROM_EMAIL = "noreply@docrift.test"
    settings.DEFAULT_FROM_NAME = "Docrift"

    monkeypatch.setattr("apps.accounts.otp_service.time.sleep", lambda _s: None)

    recorded_posts: list[dict[str, Any]] = []
    responses: list[Any] = [
        httpx.Response(502, json={"message": "temporary upstream gateway error"}),
        httpx.Response(201, json={"messageId": "<msg-brevo-1@docrift.test>"}),
    ]

    class _FakeHttpClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        def __enter__(self) -> "_FakeHttpClient":
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            recorded_posts.append({"url": url, "json": json, "headers": dict(headers)})
            nxt = responses.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

        def get(self, url: str, *, headers: dict[str, str]) -> httpx.Response:
            assert headers["api-key"] == "xkeysib-fake-api-key"
            return httpx.Response(200, json={"email": "noreply@docrift.test"})

    monkeypatch.setattr("apps.accounts.otp_service.httpx.Client", _FakeHttpClient)
    monkeypatch.setattr("apps.accounts.management.commands.test_brevo_smtp.httpx.Client", _FakeHttpClient)

    # 1. Transient 502 retries once cleanly using the exact same idempotency key
    client = APIClient()
    reg = client.post(
        "/api/auth/register/",
        {
            "full_name": "Brevo API User",
            "email": "brevoapi@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    assert len(recorded_posts) == 2
    assert recorded_posts[0]["headers"]["X-Docrift-Idempotency-Key"] == recorded_posts[1]["headers"]["X-Docrift-Idempotency-Key"]
    assert recorded_posts[1]["headers"]["api-key"] == "xkeysib-fake-api-key"
    assert recorded_posts[1]["json"]["sender"]["email"] == "noreply@docrift.test"

    # 2. Management command verifies HTTPS API + real send without exposing API key
    responses.append(httpx.Response(201, json={"messageId": "<cmd-1@docrift.test>"}))
    out = io.StringIO()
    call_command("test_brevo_smtp", transport="brevo_api", to="check@example.com", stdout=out)
    cmd_txt = out.getvalue()
    assert "Brevo HTTPS API authentication succeeded" in cmd_txt
    assert "Delivered real test email via Brevo API" in cmd_txt
    assert "xkeysib-fake-api-key" not in cmd_txt

    # 3. 401 fails loudly without retrying and never activates user
    recorded_posts.clear()
    responses.extend([httpx.Response(401, json={"message": "Key not found"})])
    res_401 = client.post(
        "/api/auth/register/",
        {
            "full_name": "Bad Brevo Key",
            "email": "brevo401@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert res_401.status_code == 502
    assert res_401.json()["code"] == "brevo_auth_failed"
    assert len(recorded_posts) == 1
    assert not User.objects.filter(email="brevo401@example.com").exists()

    # 4. 429 rate limit surfaces cleanly after bounded retries
    recorded_posts.clear()
    responses.extend([httpx.Response(429), httpx.Response(429), httpx.Response(429)])
    res_429 = client.post(
        "/api/auth/register/",
        {
            "full_name": "Rate Limited",
            "email": "brevo429@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert res_429.status_code == 429
    assert res_429.json()["code"] == "email_rate_limited"
    assert len(recorded_posts) == 3

    # 5. Persistent network timeout fails cleanly without faking success
    recorded_posts.clear()
    responses.extend([
        httpx.ReadTimeout("timeout 1"),
        httpx.ReadTimeout("timeout 2"),
        httpx.ReadTimeout("timeout 3"),
    ])
    res_timeout = client.post(
        "/api/auth/register/",
        {
            "full_name": "Timeout User",
            "email": "brevotimeout@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert res_timeout.status_code == 502
    assert res_timeout.json()["code"] == "email_delivery_failed"
    assert len(recorded_posts) == 3


@pytest.mark.django_db
def test_brevo_api_key_validation_sender_fallback_and_diagnostics(settings: Any, monkeypatch: Any, caplog: Any) -> None:
    import httpx
    from config.settings import _clean_env_str
    from apps.accounts.otp_service import run_brevo_api_diagnostics

    assert _clean_env_str('  "xkeysib-quoted"  ') == "xkeysib-quoted"
    assert _clean_env_str("  'sender@docrift.test' ") == "sender@docrift.test"

    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_TRANSPORT = "brevo_api"
    settings.BREVO_API_KEY = '  "xkeysib-clean-key-secret-value"  '
    settings.BREVO_API_BASE_URL = "https://api.brevo.com/v3"
    settings.RAW_FROM_EMAIL = ""
    settings.DEFAULT_FROM_EMAIL = ""
    settings.BREVO_SENDER_EMAIL = '"verified@docrift.test"'
    settings.DEFAULT_FROM_NAME = ""
    settings.BREVO_SENDER_NAME = '"Docrift Auth"'

    monkeypatch.setattr("apps.accounts.otp_service.time.sleep", lambda _s: None)

    recorded_posts: list[dict[str, Any]] = []
    sender_rows = [{"email": "verified@docrift.test", "active": True}]
    account_status = 200
    account_json: dict[str, Any] = {"email": "owner@docrift.test"}
    post_responses: list[httpx.Response] = [
        httpx.Response(201, json={"messageId": "<msg-clean-1@docrift.test>"}),
    ]

    class _FakeClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        def __enter__(self) -> "_FakeClient":
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            recorded_posts.append({"url": url, "json": json, "headers": dict(headers)})
            return post_responses.pop(0)

        def get(self, url: str, *, headers: dict[str, str]) -> httpx.Response:
            assert headers["api-key"] == "xkeysib-clean-key-secret-value"
            if url.endswith("/senders"):
                return httpx.Response(200, json={"senders": sender_rows})
            return httpx.Response(account_status, json=account_json)

    monkeypatch.setattr("apps.accounts.otp_service.httpx.Client", _FakeClient)
    monkeypatch.setattr("apps.accounts.management.commands.test_brevo_smtp.httpx.Client", _FakeClient)

    client = APIClient()

    # 1. Quoted key + BREVO_SENDER_EMAIL fallback + Forgot Password works in brevo_api mode even without SMTP creds
    settings.BREVO_SMTP_LOGIN = ""
    settings.BREVO_SMTP_KEY = ""
    user = User.objects.create_user(email="brevo.flow@example.com", password="StrongPassword123!", full_name="Flow User")
    user.email_verified = True
    user.is_active = True
    user.save()

    fp = client.post("/api/auth/forgot-password/", {"email": "brevo.flow@example.com"}, format="json")
    assert fp.status_code == 202
    fp_body = fp.json()
    assert fp_body["masked_email"] == "br***@example.com"
    assert fp_body["expires_in_seconds"] == 300
    assert fp_body["resend_cooldown_seconds"] == 30
    assert fp_body["expires_at"]
    assert fp_body["resend_available_at"]
    assert "if an account is registered" in fp_body["message"].lower()
    assert len(recorded_posts) == 1
    assert recorded_posts[0]["headers"]["api-key"] == "xkeysib-clean-key-secret-value"
    assert recorded_posts[0]["json"]["sender"] == {"name": "Docrift Auth", "email": "verified@docrift.test"}

    # Expire/clear the sent password_reset OTP before testing error-path send-otp calls
    EmailOTP.objects.filter(email="brevo.flow@example.com").update(invalidated_at=timezone.now())

    # 2. Diagnostics verifies /v3/account AND active sender in /v3/senders
    diag_ok = run_brevo_api_diagnostics()
    assert diag_ok["account_ok"] is True
    assert diag_ok["sender_verified"] is True
    assert diag_ok["sender_email"] == "verified@docrift.test"

    out = io.StringIO()
    call_command("test_brevo_smtp", transport="brevo_api", stdout=out)
    assert "Verified active Brevo sender: verified@docrift.test" in out.getvalue()
    assert "xkeysib-clean-key-secret-value" not in out.getvalue()

    # 3. Unverified sender is flagged clearly in diagnostics
    sender_rows.clear()
    sender_rows.append({"email": "verified@docrift.test", "active": False})
    diag_inactive = run_brevo_api_diagnostics()
    assert diag_inactive["account_ok"] is True
    assert diag_inactive["sender_verified"] is False
    assert any("not active" in w for w in diag_inactive["warnings"])

    # 4. 401 Unrecognised IP error returns accurate actionable message without leaking key in logs
    recorded_posts.clear()
    post_responses.append(httpx.Response(401, json={"code": "unauthorized", "message": "Unrecognised IP address 1.2.3.4"}))
    caplog.clear()
    resend_res = client.post(
        "/api/auth/send-otp/",
        {"email": "brevo.flow@example.com", "purpose": "password_reset"},
        format="json",
    )
    assert resend_res.status_code == 502
    assert resend_res.json()["code"] == "brevo_auth_failed"
    assert "Authorized IPs" in resend_res.json()["message"]
    assert resend_res.json()["details"]["category"] == "ip_restricted"
    assert resend_res.json()["details"]["brevo_status"] == 401
    assert "xkeysib-clean-key-secret-value" not in caplog.text

    # 5. 403 sender/permission and 400 payload rejections differentiate cleanly
    post_responses.append(httpx.Response(403, json={"code": "permission_denied", "message": "Sender not allowed"}))
    res_403 = client.post(
        "/api/auth/send-otp/",
        {"email": "brevo.flow@example.com", "purpose": "password_reset"},
        format="json",
    )
    assert res_403.status_code == 502
    assert res_403.json()["code"] == "brevo_sender_unauthorized"
    assert res_403.json()["details"]["category"] == "unverified_sender"

    post_responses.append(httpx.Response(403, json={"code": "permission_denied", "message": "Insufficient API key scopes"}))
    res_403_perm = client.post(
        "/api/auth/send-otp/",
        {"email": "brevo.flow@example.com", "purpose": "password_reset"},
        format="json",
    )
    assert res_403_perm.status_code == 502
    assert res_403_perm.json()["code"] == "brevo_permission_denied"
    assert res_403_perm.json()["details"]["category"] == "permission_denied"

    post_responses.append(httpx.Response(400, json={"code": "invalid_parameter", "message": "subject cannot be empty"}))
    res_400 = client.post(
        "/api/auth/send-otp/",
        {"email": "brevo.flow@example.com", "purpose": "password_reset"},
        format="json",
    )
    assert res_400.status_code == 502
    assert res_400.json()["code"] == "email_delivery_failed"
    assert res_400.json()["details"]["category"] == "invalid_payload"

    # 6. SMTP key (xsmtpsib-*) mistakenly pasted into BREVO_API_KEY is detected locally without HTTP call
    settings.BREVO_API_KEY = "xsmtpsib-wrong-key-type-secret"
    recorded_posts.clear()
    res_smtp_prefix = client.post(
        "/api/auth/send-otp/",
        {"email": "brevo.flow@example.com", "purpose": "password_reset"},
        format="json",
    )
    assert res_smtp_prefix.status_code == 502
    assert res_smtp_prefix.json()["code"] == "brevo_auth_failed"
    assert "SMTP key" in res_smtp_prefix.json()["message"]
    assert len(recorded_posts) == 0

    diag_smtp_key = run_brevo_api_diagnostics()
    assert diag_smtp_key["account_ok"] is False
    assert diag_smtp_key["error_code"] == "brevo_smtp_key_in_api_mode"

    # 7. Missing BREVO_API_KEY in explicit brevo_api mode raises email_not_configured (503)
    settings.BREVO_API_KEY = ""
    res_missing = client.post("/api/auth/forgot-password/", {"email": "brevo.flow@example.com"}, format="json")
    assert res_missing.status_code == 503
    assert res_missing.json()["code"] == "email_not_configured"


@pytest.mark.django_db
def test_brevo_missing_vars_aliases_and_safe_diagnostics(settings: Any, monkeypatch: Any) -> None:
    import httpx
    from apps.accounts.otp_service import _get_brevo_sender_settings, get_email_config_diagnostics

    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_TRANSPORT = "brevo_api"
    settings.BREVO_API_BASE_URL = "https://api.brevo.com/v3"

    client = APIClient()

    # 1. Missing BREVO_API_KEY only
    settings.BREVO_API_KEY = ""
    settings.RAW_FROM_EMAIL = "sender@docrift.test"
    settings.DEFAULT_FROM_EMAIL = "Docrift <sender@docrift.test>"
    settings.BREVO_SENDER_EMAIL = ""
    settings.BREVO_FROM_EMAIL = ""
    settings.EMAIL_HOST_USER = ""

    diag_no_key = get_email_config_diagnostics()
    assert diag_no_key["brevo_api_key_present"] is False
    assert diag_no_key["resolved_sender_email_present"] is True
    assert diag_no_key["missing_fields"] == ["BREVO_API_KEY"]
    assert diag_no_key["email_configured"] is False

    res_no_key = client.post(
        "/api/auth/register/",
        {
            "full_name": "Missing Key",
            "email": "missingkey@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert res_no_key.status_code == 503
    assert res_no_key.json()["code"] == "email_not_configured"
    assert "BREVO_API_KEY" in res_no_key.json()["message"]

    # 2. Missing sender email only (with BREVO_API_KEY set)
    settings.BREVO_API_KEY = "xkeysib-secret-never-exposed"
    settings.RAW_FROM_EMAIL = ""
    settings.DEFAULT_FROM_EMAIL = ""
    diag_no_sender = get_email_config_diagnostics()
    assert diag_no_sender["brevo_api_key_present"] is True
    assert diag_no_sender["resolved_sender_email_present"] is False
    assert diag_no_sender["missing_fields"] == ["DEFAULT_FROM_EMAIL"]

    res_no_sender = client.post(
        "/api/auth/register/",
        {
            "full_name": "Missing Sender",
            "email": "missingsender@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert res_no_sender.status_code == 503
    assert res_no_sender.json()["code"] == "email_not_configured"
    assert "DEFAULT_FROM_EMAIL" in res_no_sender.json()["message"]

    # 3. Missing both BREVO_API_KEY and sender email
    settings.BREVO_API_KEY = ""
    diag_both = get_email_config_diagnostics()
    assert diag_both["missing_fields"] == ["BREVO_API_KEY", "DEFAULT_FROM_EMAIL"]

    # 4. Alias resolution: BREVO_FROM_EMAIL & non-SMTP EMAIL_HOST_USER vs @smtp-brevo.com rejection
    settings.EMAIL_HOST_USER = "8a1234001@smtp-brevo.com"
    assert _get_brevo_sender_settings()[0] == ""
    settings.EMAIL_HOST_USER = "verified@docrift.test"
    assert _get_brevo_sender_settings()[0] == "verified@docrift.test"
    settings.BREVO_FROM_EMAIL = "from-alias@docrift.test"
    assert _get_brevo_sender_settings()[0] == "from-alias@docrift.test"

    # 5. Successful config uses Brevo HTTPS API (not SMTP) and exposes presence-only flags safely
    settings.BREVO_API_KEY = "xkeysib-secret-never-exposed"
    settings.RAW_FROM_EMAIL = "sender@docrift.test"
    settings.DEFAULT_FROM_EMAIL = "Docrift <sender@docrift.test>"

    called_urls: list[str] = []

    class _SuccessClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        def __enter__(self) -> "_SuccessClient":
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            called_urls.append(url)
            return httpx.Response(201, json={"messageId": "<ok@docrift.test>"})

    monkeypatch.setattr("apps.accounts.otp_service.httpx.Client", _SuccessClient)
    monkeypatch.setattr("smtplib.SMTP", lambda *a, **kw: (_ for _ in ()).throw(AssertionError("SMTP must not be used")))

    reg_ok = client.post(
        "/api/auth/register/",
        {
            "full_name": "HTTPS API User",
            "email": "httpsapi@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg_ok.status_code == 201
    assert called_urls == ["https://api.brevo.com/v3/smtp/email"]

    health = client.get("/api/health/")
    assert health.status_code == 200
    hdata = health.json()
    assert hdata["email_transport"] == "brevo_api"
    assert hdata["email_configured"] is True
    assert hdata["brevo_api_key_set"] is True
    assert hdata["default_from_email_set"] is True
    assert "xkeysib-secret-never-exposed" not in str(hdata)
    assert "sender@docrift.test" not in str(hdata)

    out = io.StringIO()
    call_command("check_production_readiness", profile="free", stdout=out)
    diag_txt = out.getvalue()
    assert "BREVO_API_KEY Set       : True" in diag_txt
    assert "DEFAULT_FROM_EMAIL Set  : True" in diag_txt
    assert "xkeysib-secret-never-exposed" not in diag_txt
    assert "sender@docrift.test" not in diag_txt


@pytest.mark.django_db
def test_health_brevo_auth_diagnostic_and_full_registration_otp_verification(settings: Any, monkeypatch: Any) -> None:
    import httpx
    import re
    from apps.accounts.otp_service import run_brevo_api_diagnostics

    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_TRANSPORT = "brevo_api"
    settings.BREVO_API_BASE_URL = "https://api.brevo.com/v3"
    settings.RAW_FROM_EMAIL = "noreply@docrift.test"
    settings.DEFAULT_FROM_EMAIL = "Docrift <noreply@docrift.test>"
    settings.DEFAULT_FROM_NAME = "Docrift"

    client = APIClient()

    # 1. Public /api/health/ exposes only non-secret config booleans and never runs live Brevo diagnostics publicly
    settings.BREVO_API_KEY = ""
    h_missing = client.get("/api/health/?check_brevo=1")
    assert h_missing.status_code == 200
    assert h_missing.json()["email_configured"] is False
    assert h_missing.json()["brevo_api_key_set"] is False
    assert h_missing.json()["default_from_email_set"] is True
    assert "brevo_auth_status" not in h_missing.json()
    assert "brevo_sender_verified" not in h_missing.json()

    diag_missing = run_brevo_api_diagnostics()
    assert diag_missing["account_ok"] is False
    assert diag_missing["auth_status"] == "not_configured"

    # 2. Internal /v3/account + /v3/senders diagnostic handles 200, /senders 403, 401 invalid key, 403 restriction, 503 error, and network timeout
    settings.BREVO_API_KEY = "xkeysib-health-secret-key"
    get_outcomes: list[Any] = [
        httpx.Response(200, json={"email": "owner@docrift.test"}),
        httpx.Response(200, json={"senders": [{"email": "noreply@docrift.test", "active": True}]}),
        httpx.Response(200, json={"email": "owner@docrift.test"}),
        httpx.Response(403, json={"code": "permission_denied", "message": "Sender API not permitted"}),
        httpx.Response(401, json={"code": "unauthorized", "message": "Key not found"}),
        httpx.Response(403, json={"code": "permission_denied", "message": "IP restricted"}),
        httpx.Response(503, json={"message": "upstream maintenance"}),
        httpx.ConnectError("DNS lookup failed"),
    ]
    post_outcomes: list[Any] = [
        httpx.Response(201, json={"messageId": "<reg-otp-1@docrift.test>"}),
        httpx.Response(403, json={"code": "permission_denied", "message": "Sender not authorized"}),
    ]
    sent_payloads: list[dict[str, Any]] = []

    class _HealthAndOtpClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        def __enter__(self) -> "_HealthAndOtpClient":
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def get(self, url: str, *, headers: dict[str, str]) -> httpx.Response:
            assert headers["api-key"] == "xkeysib-health-secret-key"
            nxt = get_outcomes.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

        def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            sent_payloads.append({"url": url, "json": json, "headers": dict(headers)})
            nxt = post_outcomes.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

    monkeypatch.setattr("apps.accounts.otp_service.httpx.Client", _HealthAndOtpClient)

    # Health endpoint remains non-secret & does not invoke external get_outcomes
    h_configured = client.get("/api/health/?check_brevo=1")
    assert h_configured.status_code == 200
    assert h_configured.json()["email_configured"] is True
    assert h_configured.json()["brevo_api_key_set"] is True
    assert "brevo_auth_status" not in h_configured.json()
    assert len(get_outcomes) == 8

    for expected_ok, expected_status, expected_http, expected_sender in (
        (True, "ok", 200, True),
        (True, "ok", 200, None),
        (False, "invalid_api_key", 401, None),
        (False, "forbidden_or_ip_restricted", 403, None),
        (False, "service_error", 503, None),
        (False, "network_error", None, None),
    ):
        diag = run_brevo_api_diagnostics()
        assert diag["account_ok"] is expected_ok
        assert diag["auth_status"] == expected_status
        assert diag["account_status"] == expected_http
        assert diag["sender_verified"] is expected_sender

    # 3. Full registration -> Brevo HTTPS API payload + OTP verification activates account
    reg = client.post(
        "/api/auth/register/",
        {
            "full_name": "End To End User",
            "email": "e2ebrevo@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    assert reg.json()["requires_verification"] is True
    assert len(sent_payloads) == 1
    assert sent_payloads[0]["url"] == "https://api.brevo.com/v3/smtp/email"
    assert sent_payloads[0]["headers"]["api-key"] == "xkeysib-health-secret-key"
    assert sent_payloads[0]["json"]["sender"] == {"name": "Docrift", "email": "noreply@docrift.test"}
    assert sent_payloads[0]["json"]["to"] == [{"email": "e2ebrevo@example.com", "name": "End To End User"}]

    match = re.search(r"Your 6-digit verification code:\s*(\d{6})", str(sent_payloads[0]["json"]["textContent"]))
    assert match is not None
    otp_code = match.group(1)

    user_before = User.objects.get(email="e2ebrevo@example.com")
    assert user_before.is_active is False
    assert user_before.email_verified is False

    verify = client.post(
        "/api/auth/verify-otp/",
        {"email": "e2ebrevo@example.com", "otp": otp_code, "purpose": "register"},
        format="json",
    )
    assert verify.status_code == 200
    assert verify.json()["verified"] is True

    user_after = User.objects.get(email="e2ebrevo@example.com")
    assert user_after.is_active is True
    assert user_after.email_verified is True

    # 4. Registration fails cleanly on Brevo 403 sender authorization error without leaving user active
    reg_fail = client.post(
        "/api/auth/register/",
        {
            "full_name": "Blocked Sender User",
            "email": "blockedreg@example.com",
            "password": "StrongPassword123!",
            "confirm_password": "StrongPassword123!",
            "accept_terms": True,
        },
        format="json",
    )
    assert reg_fail.status_code == 502
    assert reg_fail.json()["code"] == "brevo_sender_unauthorized"
    assert reg_fail.json()["details"]["category"] == "unverified_sender"
    assert not User.objects.filter(email="blockedreg@example.com").exists()

