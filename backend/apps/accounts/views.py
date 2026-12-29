"""Accounts serializers and API views (register + OTP verification, login, logout, forgot/reset password, me)."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.middleware.csrf import get_token
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import ConsentRecord, EmailOTP, User, UserPreference
from apps.accounts.otp_service import (
    OTP_TTL_SECONDS,
    RESEND_COOLDOWN_SECONDS,
    enforce_send_rate_limits,
    extract_client_ip,
    issue_and_send_otp,
    mask_email,
    verify_otp_code,
)
from config.exceptions import DocuPolishError

DUMMY_PASSWORD_HASH = make_password("docrift-timing-equalizer-placeholder")


class UserPreferenceSerializer(serializers.ModelSerializer[UserPreference]):
    class Meta:
        model = UserPreference
        fields = [
            "default_style",
            "default_audience",
            "audience_profile_json",
            "default_density",
            "default_page_size",
            "allowed_visual_types",
            "ai_mode",
            "default_selected_openrouter_model",
            "default_selected_ollama_model",
            "ui_theme",
            "general_settings_json",
            "document_defaults_json",
            "appearance_json",
            "notifications_json",
            "onboarding_completed",
        ]


class UserSerializer(serializers.ModelSerializer[User]):
    preferences = serializers.SerializerMethodField()
    cloud_consent_granted = serializers.SerializerMethodField()
    has_avatar = serializers.SerializerMethodField()
    avatar_url = serializers.SerializerMethodField()
    email_verified = serializers.SerializerMethodField()
    email_verification_note = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "is_guest",
            "date_joined",
            "last_login",
            "last_password_changed_at",
            "has_avatar",
            "avatar_url",
            "email_verified",
            "email_verification_note",
            "terms_accepted_at",
            "terms_policy_version",
            "preferences",
            "cloud_consent_granted",
        ]

    def get_preferences(self, obj: User) -> dict[str, object]:
        prefs, _ = UserPreference.objects.get_or_create(user=obj)
        return dict(UserPreferenceSerializer(prefs).data)

    def get_cloud_consent_granted(self, obj: User) -> bool:
        latest = (
            ConsentRecord.objects.filter(user=obj, consent_type="cloud_ai_processing").order_by("-granted_at").first()
        )
        return bool(latest and latest.granted and latest.revoked_at is None)

    def get_has_avatar(self, obj: User) -> bool:
        return bool(obj.avatar_storage_key)

    def get_avatar_url(self, obj: User) -> str | None:
        return "/api/settings/profile/avatar/" if obj.avatar_storage_key else None

    def get_email_verified(self, obj: User) -> bool:
        return bool(obj.email_verified)

    def get_email_verification_note(self, obj: User) -> str:
        if obj.email_verified:
            return "Verified via email OTP"
        return "Unverified email address"


class RegisterSerializer(serializers.Serializer[dict[str, Any]]):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=10)
    confirm_password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    full_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    accept_terms = serializers.BooleanField(required=False, default=True)

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        existing = User.objects.filter(email=normalized).first()
        if existing and (existing.email_verified or existing.is_active):
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except ValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        confirm = attrs.get("confirm_password")
        if confirm is not None and confirm != "" and confirm != attrs.get("password"):
            raise serializers.ValidationError({"confirm_password": ["Passwords do not match."]})
        if attrs.get("accept_terms") is False:
            raise serializers.ValidationError(
                {"accept_terms": ["Please accept the Terms and Privacy Policy to continue."]}
            )
        return attrs


class LoginSerializer(serializers.Serializer[dict[str, Any]]):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    remember_me = serializers.BooleanField(required=False, default=False)


class SendOTPSerializer(serializers.Serializer[dict[str, Any]]):
    email = serializers.EmailField()
    purpose = serializers.ChoiceField(
        choices=[EmailOTP.Purpose.REGISTER, EmailOTP.Purpose.PASSWORD_RESET],
        default=EmailOTP.Purpose.REGISTER,
    )


class VerifyOTPSerializer(serializers.Serializer[dict[str, Any]]):
    email = serializers.EmailField()
    otp = serializers.CharField(min_length=6, max_length=6)
    purpose = serializers.ChoiceField(
        choices=[EmailOTP.Purpose.REGISTER, EmailOTP.Purpose.PASSWORD_RESET],
        default=EmailOTP.Purpose.REGISTER,
    )


class PasswordResetRequestSerializer(serializers.Serializer[dict[str, str]]):
    email = serializers.EmailField()


class ResetPasswordConfirmSerializer(serializers.Serializer[dict[str, Any]]):
    email = serializers.EmailField()
    otp = serializers.CharField(required=False, allow_blank=True)
    reset_token = serializers.CharField(required=False, allow_blank=True)
    new_password = serializers.CharField(write_only=True, min_length=10)
    confirm_password = serializers.CharField(write_only=True, min_length=10)

    def validate_new_password(self, value: str) -> str:
        try:
            validate_password(value)
        except ValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": ["Passwords do not match."]})
        if not str(attrs.get("otp") or "").strip() and not str(attrs.get("reset_token") or "").strip():
            raise serializers.ValidationError({"otp": ["Enter the 6-digit verification code from your email."]})
        return attrs


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_register"

    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        normalized_email = str(data["email"]).strip().lower()
        full_name = str(data.get("full_name", "") or "").strip()
        accept_terms = bool(data.get("accept_terms", True))

        temp_user = User(email=normalized_email, full_name=full_name)
        try:
            validate_password(str(data["password"]), user=temp_user)
        except ValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc

        existing_unverified = User.objects.filter(email=normalized_email, is_active=False, email_verified=False).first()
        created_fresh = False
        now = timezone.now()
        if existing_unverified:
            user = existing_unverified
            user.full_name = full_name
            user.set_password(str(data["password"]))
            if accept_terms:
                user.terms_accepted_at = now
                user.terms_policy_version = User.CURRENT_TERMS_VERSION
            user.save(
                update_fields=[
                    "full_name",
                    "password",
                    "terms_accepted_at",
                    "terms_policy_version",
                    "updated_at",
                ]
            )
        else:
            user = User.objects.create_user(
                email=normalized_email,
                password=str(data["password"]),
                full_name=full_name,
                is_active=False,
                email_verified=False,
                terms_accepted_at=now if accept_terms else None,
                terms_policy_version=User.CURRENT_TERMS_VERSION if accept_terms else "",
            )
            created_fresh = True

        UserPreference.objects.get_or_create(user=user)
        try:
            otp_record = issue_and_send_otp(
                email=user.email,
                purpose=EmailOTP.Purpose.REGISTER,
                full_name=user.full_name,
                ip_address=extract_client_ip(request._request),
                bypass_cooldown=True,
            )
        except Exception:
            if created_fresh:
                user.delete()
            raise

        get_token(request)
        resend_at = otp_record.last_sent_at + timedelta(seconds=RESEND_COOLDOWN_SECONDS)
        return Response(
            {
                "requires_verification": True,
                "email": user.email,
                "masked_email": mask_email(user.email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "resend_cooldown_seconds": RESEND_COOLDOWN_SECONDS,
                "expires_at": otp_record.expires_at.isoformat(),
                "resend_available_at": resend_at.isoformat(),
                "message": "We've sent a verification code to your email address.",
            },
            status=status.HTTP_201_CREATED,
        )


class SendOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_otp_send"

    def post(self, request: Request) -> Response:
        serializer = SendOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = str(serializer.validated_data["email"]).strip().lower()
        purpose = str(serializer.validated_data["purpose"])
        client_ip = extract_client_ip(request._request)

        now = timezone.now()
        otp_record: EmailOTP | None = None
        user = User.objects.filter(email=email).first()
        if purpose == EmailOTP.Purpose.REGISTER:
            if user and not user.email_verified and not user.is_active:
                otp_record = issue_and_send_otp(
                    email=email,
                    purpose=purpose,
                    full_name=user.full_name,
                    ip_address=client_ip,
                )
            else:
                enforce_send_rate_limits(email=email, purpose=purpose, ip_address=client_ip)
        else:
            enforce_send_rate_limits(email=email, purpose=purpose, ip_address=client_ip)
            if user and user.is_active and not user.is_guest:
                otp_record = issue_and_send_otp(
                    email=email,
                    purpose=purpose,
                    full_name=user.full_name,
                    ip_address=client_ip,
                )

        expires_at = otp_record.expires_at if otp_record else now + timedelta(seconds=OTP_TTL_SECONDS)
        sent_at = otp_record.last_sent_at if otp_record else now
        return Response(
            {
                "masked_email": mask_email(email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "resend_cooldown_seconds": RESEND_COOLDOWN_SECONDS,
                "expires_at": expires_at.isoformat(),
                "resend_available_at": (sent_at + timedelta(seconds=RESEND_COOLDOWN_SECONDS)).isoformat(),
                "message": "We've sent a verification code to your email address.",
            },
            status=status.HTTP_200_OK,
        )


class ResendOTPView(SendOTPView):
    """Explicit /api/auth/resend-otp/ alias enforcing 30s cooldown and previous-OTP invalidation."""


class VerifyOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_otp_verify"

    def post(self, request: Request) -> Response:
        serializer = VerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = str(serializer.validated_data["email"]).strip().lower()
        otp = str(serializer.validated_data["otp"]).strip()
        purpose = str(serializer.validated_data["purpose"])

        if purpose == EmailOTP.Purpose.PASSWORD_RESET:
            record = verify_otp_code(
                email=email,
                otp_code=otp,
                purpose=EmailOTP.Purpose.PASSWORD_RESET,
                consume_on_success=False,
            )
            reset_token = secrets.token_urlsafe(32)
            record.reset_token_hash = make_password(reset_token)
            record.save(update_fields=["reset_token_hash"])
            return Response(
                {
                    "verified": True,
                    "purpose": purpose,
                    "reset_token": reset_token,
                    "message": "Code verified. Choose your new password.",
                },
                status=status.HTTP_200_OK,
            )

        verify_otp_code(
            email=email,
            otp_code=otp,
            purpose=EmailOTP.Purpose.REGISTER,
            consume_on_success=True,
        )
        user = User.objects.filter(email=email).first()
        if not user:
            raise DocuPolishError(
                "Account registration record could not be found. Please register again.",
                code="otp_account_missing",
                status_code=400,
            )
        user.is_active = True
        user.email_verified = True
        user.email_verified_at = timezone.now()
        user.save(update_fields=["is_active", "email_verified", "email_verified_at", "updated_at"])
        UserPreference.objects.get_or_create(user=user)
        login(request, user)
        get_token(request)
        return Response(
            {
                "verified": True,
                "purpose": purpose,
                "user": UserSerializer(user).data,
                "message": "Email verified successfully. Welcome to Docrift.",
            },
            status=status.HTTP_200_OK,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_login"

    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = str(serializer.validated_data["email"]).strip().lower()
        password = str(serializer.validated_data["password"])
        remember_me = bool(serializer.validated_data.get("remember_me", False))

        candidate = User.objects.filter(email=email).first()
        if candidate is None:
            # Equalize hashing work on unknown emails
            check_password(password, DUMMY_PASSWORD_HASH)
        elif (
            not candidate.is_active
            and not candidate.email_verified
            and candidate.check_password(password)
        ):
            raise DocuPolishError(
                "Please verify your email address with the 6-digit OTP code before signing in.",
                code="email_not_verified",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        user = authenticate(request._request, username=email, password=password)
        if user is None or not user.is_active:
            raise DocuPolishError(
                "Incorrect email or password.",
                code="invalid_credentials",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        login(request, user)
        request._request.session.set_expiry(14 * 24 * 3600 if remember_me else 0)
        get_token(request)
        return Response({"user": UserSerializer(user).data}, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_reset"

    def post(self, request: Request) -> Response:
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = str(serializer.validated_data["email"]).strip().lower()
        client_ip = extract_client_ip(request._request)

        # Fail loudly only if Brevo SMTP itself is unconfigured (never fake successful delivery)
        backend_path = str(getattr(settings, "EMAIL_BACKEND", "") or "")
        use_locmem = backend_path.endswith("locmem.EmailBackend") and getattr(settings, "TESTING", False)
        if not use_locmem and (
            not str(getattr(settings, "BREVO_SMTP_LOGIN", "") or "").strip()
            or not str(getattr(settings, "BREVO_SMTP_KEY", "") or "").strip()
            or not str(getattr(settings, "RAW_FROM_EMAIL", "") or "").strip()
        ):
            raise DocuPolishError(
                "Email delivery via Brevo SMTP is not configured on the server.",
                code="smtp_not_configured",
                status_code=503,
            )

        enforce_send_rate_limits(
            email=email,
            purpose=EmailOTP.Purpose.PASSWORD_RESET,
            ip_address=client_ip,
        )
        now = timezone.now()
        otp_record: EmailOTP | None = None
        user = User.objects.filter(email=email, is_active=True, is_guest=False).first()
        if user:
            otp_record = issue_and_send_otp(
                email=email,
                purpose=EmailOTP.Purpose.PASSWORD_RESET,
                full_name=user.full_name,
                ip_address=client_ip,
            )

        get_token(request)
        expires_at = otp_record.expires_at if otp_record else now + timedelta(seconds=OTP_TTL_SECONDS)
        sent_at = otp_record.last_sent_at if otp_record else now
        return Response(
            {
                "masked_email": mask_email(email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "resend_cooldown_seconds": RESEND_COOLDOWN_SECONDS,
                "expires_at": expires_at.isoformat(),
                "resend_available_at": (sent_at + timedelta(seconds=RESEND_COOLDOWN_SECONDS)).isoformat(),
                "message": "If an account is registered for that email, we've sent a 6-digit reset code.",
            },
            status=status.HTTP_202_ACCEPTED,
        )


class ResetPasswordConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_otp_verify"

    def post(self, request: Request) -> Response:
        serializer = ResetPasswordConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = str(serializer.validated_data["email"]).strip().lower()
        otp = str(serializer.validated_data.get("otp") or "").strip()
        reset_token = str(serializer.validated_data.get("reset_token") or "").strip()
        new_password = str(serializer.validated_data["new_password"])

        record = (
            EmailOTP.objects.filter(
                email=email,
                purpose=EmailOTP.Purpose.PASSWORD_RESET,
                is_used=False,
                invalidated_at__isnull=True,
            )
            .order_by("-created_at")
            .first()
        )
        if not record:
            raise DocuPolishError(
                "Invalid or expired password reset request. Please request a new reset code.",
                code="otp_not_found",
                status_code=400,
            )

        if timezone.now() > record.expires_at:
            raise DocuPolishError(
                "This reset code has expired. Please request a new code.",
                code="otp_expired",
                status_code=400,
            )

        if reset_token and record.reset_token_hash:
            if not check_password(reset_token, record.reset_token_hash):
                raise DocuPolishError(
                    "Invalid password reset token. Please verify your code again.",
                    code="invalid_reset_token",
                    status_code=400,
                )
            record.is_used = True
            record.save(update_fields=["is_used"])
        else:
            verify_otp_code(
                email=email,
                otp_code=otp,
                purpose=EmailOTP.Purpose.PASSWORD_RESET,
                consume_on_success=True,
            )

        user = User.objects.filter(email=email, is_active=True, is_guest=False).first()
        if not user:
            raise DocuPolishError(
                "Unable to complete password reset for this request.",
                code="reset_failed",
                status_code=400,
            )

        try:
            validate_password(new_password, user=user)
        except ValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)}) from exc

        user.set_password(new_password)
        user.last_password_changed_at = timezone.now()
        user.save(update_fields=["password", "last_password_changed_at", "updated_at"])
        return Response(
            {"message": "Your password has been updated. Sign in with your new password."},
            status=status.HTTP_200_OK,
        )


class CsrfTokenView(APIView):
    """Issue/return CSRF token cleanly for cross-origin SPA requests (Vercel -> Render)."""

    permission_classes = [AllowAny]

    def get(self, request: Request) -> Response:
        token = get_token(request)
        resp = Response({"csrfToken": token}, status=status.HTTP_200_OK)
        resp["X-CSRFToken"] = token
        resp["Cache-Control"] = "no-store"
        return resp


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        token = get_token(request)
        assert isinstance(request.user, User)
        resp = Response({"user": UserSerializer(request.user).data})
        resp["X-CSRFToken"] = token
        return resp
