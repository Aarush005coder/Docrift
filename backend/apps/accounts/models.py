"""Accounts models: custom User, UserPreference, and ConsentRecord."""

from __future__ import annotations

import uuid
from typing import Any, ClassVar

from django.contrib.auth.base_user import BaseUserManager
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone


def default_general_settings() -> dict[str, Any]:
    return {
        "default_language": "en",
        "default_landing_page": "/dashboard",
        "default_processing_mode": "auto",
        "autosave_enabled": True,
        "confirm_before_delete": True,
    }


def default_document_defaults() -> dict[str, Any]:
    return {
        "page_size": "A4",
        "custom_page_width_mm": 210,
        "custom_page_height_mm": 297,
        "page_margins": "standard",
        "custom_margins_mm": {"top": 20, "bottom": 20, "left": 20, "right": 20},
        "default_font_family": "Radio Canada Big",
        "body_font_size_pt": 11,
        "heading_font_family": "Mulish",
        "heading_color": "#1B1B24",
        "default_text_color": "#1B1B24",
        "line_spacing": 1.35,
        "paragraph_spacing_pt": 8,
        "heading_spacing_pt": 14,
        "auto_add_visuals": True,
        "auto_insert_illustrations": True,
        "generate_flowcharts": True,
        "generate_charts_numeric_only": True,
        "suggest_comparison_tables": True,
        "allow_timelines": True,
        "use_uploaded_images_first": True,
        "visual_density": "balanced",
        "preserve_original_wording": True,
        "allow_grammar_improvements": False,
        "allow_text_simplification": False,
    }


def default_appearance_settings() -> dict[str, Any]:
    return {
        "theme_mode": "light",
        "layout_density": "comfortable",
        "sidebar_collapsed_default": False,
        "interface_scale": 100,
        "reduced_motion": False,
    }


def default_notification_settings() -> dict[str, Any]:
    return {
        "processing_completed": True,
        "processing_failed": True,
        "export_completed": True,
        "export_failed": True,
        "autosave_failure": True,
        "ai_limit_reached": True,
        "security_alerts": True,
        "email_notifications_enabled": False,
    }


class UserManager(BaseUserManager["User"]):
    """Email-based manager for DocuPolish custom User."""

    use_in_migrations = True

    def _create_user(self, email: str, password: str | None, **extra_fields: Any) -> User:
        if not email:
            raise ValueError("An email address is required.")
        normalized = self.normalize_email(email).lower()
        user = self.model(email=normalized, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email: str, password: str | None = None, **extra_fields: Any) -> User:
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email: str, password: str, **extra_fields: Any) -> User:
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        return self._create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    """Custom UUID-keyed user model with email login."""

    CURRENT_TERMS_VERSION = "2026-12-v1"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=150, blank=True)
    avatar_storage_key = models.CharField(max_length=255, blank=True)
    last_password_changed_at = models.DateTimeField(null=True, blank=True)
    email_verified = models.BooleanField(default=False)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    terms_policy_version = models.CharField(max_length=32, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_guest = models.BooleanField(default=False)
    guest_expires_at = models.DateTimeField(null=True, blank=True)
    date_joined = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    objects: ClassVar[UserManager] = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: ClassVar[list[str]] = []

    class Meta:
        ordering = ["-date_joined"]

    def __str__(self) -> str:
        return self.email


DEFAULT_ALLOWED_VISUALS = [
    "chart",
    "flowchart",
    "diagram",
    "timeline",
    "table",
    "callout",
    "image_placement",
    "visual_summary",
]


class UserPreference(models.Model):
    """Per-user defaults for document formatting, appearance, notifications, and AI privacy mode."""

    class StyleChoice(models.TextChoices):
        PROFESSIONAL = "professional", "Professional"
        ACADEMIC = "academic", "Academic"
        MINIMAL = "minimal", "Minimal"
        CREATIVE = "creative", "Creative"

    class DensityChoice(models.TextChoices):
        LIGHT = "light", "Light"
        BALANCED = "balanced", "Balanced"
        RICH = "rich", "Rich"

    class PageSizeChoice(models.TextChoices):
        A4 = "A4", "A4"
        LETTER = "Letter", "Letter"

    class AIModeChoice(models.TextChoices):
        NONE = "none", "Rule-based only (No AI)"
        LOCAL_ONLY = "local_only", "Local AI only (Ollama)"
        CLOUD_WITH_CONSENT = "cloud_with_consent", "Cloud AI (OpenRouter Free with consent)"
        LOCAL_WITH_CLOUD_FALLBACK = (
            "local_with_cloud_fallback",
            "Local AI with approved free cloud fallback",
        )

    class UIThemeChoice(models.TextChoices):
        LIGHT = "light", "Light"
        DARK = "dark", "Dark"
        SYSTEM = "system", "System"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="preferences")
    default_style = models.CharField(max_length=24, choices=StyleChoice.choices, default=StyleChoice.PROFESSIONAL)
    default_audience = models.CharField(max_length=80, default="General readers")
    audience_profile_json = models.JSONField(default=dict)
    default_density = models.CharField(max_length=16, choices=DensityChoice.choices, default=DensityChoice.BALANCED)
    default_page_size = models.CharField(max_length=16, choices=PageSizeChoice.choices, default=PageSizeChoice.A4)
    allowed_visual_types = models.JSONField(default=list)
    ai_mode = models.CharField(max_length=32, choices=AIModeChoice.choices, default=AIModeChoice.NONE)
    default_selected_openrouter_model = models.CharField(max_length=128, blank=True)
    default_selected_ollama_model = models.CharField(max_length=128, blank=True)
    ui_theme = models.CharField(max_length=16, choices=UIThemeChoice.choices, default=UIThemeChoice.LIGHT)
    general_settings_json = models.JSONField(default=default_general_settings)
    document_defaults_json = models.JSONField(default=default_document_defaults)
    appearance_json = models.JSONField(default=default_appearance_settings)
    notifications_json = models.JSONField(default=default_notification_settings)
    brand_kit_json = models.JSONField(default=dict)
    onboarding_completed = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self.allowed_visual_types:
            self.allowed_visual_types = list(DEFAULT_ALLOWED_VISUALS)
        super().save(*args, **kwargs)


class ConsentRecord(models.Model):
    """Explicit auditable user consent for sending document text to external AI."""

    CONSENT_TEXT_VERSION = "2026-12-v2"
    POLICY_SUMMARY = (
        "Your document content is processed by the configured cloud AI provider. Free cloud model "
        "providers may log prompts or use them to improve their models. Docrift requests "
        "data_collection: 'deny', and you can cancel or choose local or basic checks instead."
    )
    NVIDIA_DATA_USE_NOTICE = (
        "Optional NVIDIA free endpoints carry a separate provider data-use notice. "
        "They remain disabled for private documents unless explicitly enabled by the server "
        "and separately authorized by your consent."
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="consent_records")
    consent_type = models.CharField(max_length=48, default="cloud_ai_processing")
    provider_name = models.CharField(max_length=32, default="openrouter", blank=True)
    model_id = models.CharField(max_length=128, blank=True)
    granted = models.BooleanField(default=False)
    consent_text_version = models.CharField(max_length=32, default=CONSENT_TEXT_VERSION)
    policy_summary = models.TextField(default=POLICY_SUMMARY)
    granted_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ["-granted_at"]
        indexes = [
            models.Index(fields=["user", "consent_type", "granted_at"]),
        ]


class EmailOTP(models.Model):
    """Hashed, short-lived 6-digit OTP for email verification and password reset."""

    class Purpose(models.TextChoices):
        REGISTER = "register", "Account Verification"
        PASSWORD_RESET = "password_reset", "Password Reset"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(db_index=True)
    purpose = models.CharField(max_length=24, choices=Purpose.choices, default=Purpose.REGISTER)
    otp_hash = models.CharField(max_length=255)
    reset_token_hash = models.CharField(max_length=255, blank=True)
    pending_full_name = models.CharField(max_length=150, blank=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    is_used = models.BooleanField(default=False)
    verified_at = models.DateTimeField(null=True, blank=True)
    invalidated_at = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(default=timezone.now)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["email", "purpose", "created_at"]),
            models.Index(fields=["ip_address", "purpose", "created_at"]),
        ]
