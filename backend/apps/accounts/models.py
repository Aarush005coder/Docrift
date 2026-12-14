"""Accounts models: custom User, UserPreference, and ConsentRecord."""

from __future__ import annotations

import uuid
from typing import Any, ClassVar

from django.contrib.auth.base_user import BaseUserManager
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone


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

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    full_name = models.CharField(max_length=150, blank=True)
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
    """Per-user defaults for document formatting and AI privacy mode."""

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

    class UIThemeChoice(models.TextChoices):
        LIGHT = "light", "Light"
        DARK = "dark", "Dark"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="preferences")
    default_style = models.CharField(max_length=24, choices=StyleChoice.choices, default=StyleChoice.PROFESSIONAL)
    default_audience = models.CharField(max_length=80, default="General readers")
    default_density = models.CharField(max_length=16, choices=DensityChoice.choices, default=DensityChoice.BALANCED)
    default_page_size = models.CharField(max_length=16, choices=PageSizeChoice.choices, default=PageSizeChoice.A4)
    allowed_visual_types = models.JSONField(default=list)
    ai_mode = models.CharField(max_length=32, choices=AIModeChoice.choices, default=AIModeChoice.NONE)
    ui_theme = models.CharField(max_length=16, choices=UIThemeChoice.choices, default=UIThemeChoice.LIGHT)
    onboarding_completed = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self.allowed_visual_types:
            self.allowed_visual_types = list(DEFAULT_ALLOWED_VISUALS)
        super().save(*args, **kwargs)


class ConsentRecord(models.Model):
    """Explicit auditable user consent for sending document text to external AI."""

    CONSENT_TEXT_VERSION = "2026-12-v1"
    POLICY_SUMMARY = (
        "Free cloud AI model providers may log or train on submitted inputs if a "
        "zero-collection route is unavailable. DocuPolish requests data_collection: 'deny' "
        "and falls back to rule-based analysis when no compliant route exists."
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="consent_records")
    consent_type = models.CharField(max_length=48, default="cloud_ai_processing")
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
