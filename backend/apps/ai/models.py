"""AI models: AIProviderConfiguration, UsageRecord, and AnalysisCache."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class AIProviderConfiguration(models.Model):
    """Central server-controlled provider allowlist and pricing verification state."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    provider_name = models.CharField(max_length=32, unique=True)
    is_enabled = models.BooleanField(default=False)
    active_model_id = models.CharField(max_length=128, blank=True)
    allowlisted_models = models.JSONField(default=list)
    daily_global_limit = models.PositiveIntegerField(default=50)
    daily_per_user_limit = models.PositiveIntegerField(default=15)
    last_pricing_verified_at = models.DateTimeField(null=True, blank=True)
    pricing_verified_free = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"{self.provider_name} ({'enabled' if self.is_enabled else 'disabled'})"


class UsageRecord(models.Model):
    """Per-user and global AI request accounting to protect zero-cost free quotas."""

    class Status(models.TextChoices):
        SUCCESS = "success", "Success"
        RATE_LIMITED = "rate_limited", "Rate Limited"
        REJECTED_PAID = "rejected_paid", "Rejected Paid Model"
        ERROR = "error", "Provider Error"
        FALLBACK_NO_AI = "fallback_no_ai", "Fallback to NoAI"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="ai_usage_records",
    )
    provider_config = models.ForeignKey(
        AIProviderConfiguration,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="usage_records",
    )
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ai_usage_records",
    )
    model_id = models.CharField(max_length=128, blank=True)
    content_hash = models.CharField(max_length=64, blank=True)
    cache_hit = models.BooleanField(default=False)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.SUCCESS)
    request_count = models.PositiveIntegerField(default=1)
    usage_date = models.DateField(default=timezone.localdate, db_index=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "usage_date"]),
            models.Index(fields=["usage_date", "provider_config"]),
        ]


class AnalysisCache(models.Model):
    """Content-hash cache of validated AI analysis responses to avoid repeat calls."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    cache_key = models.CharField(max_length=128, unique=True)
    provider_name = models.CharField(max_length=32)
    model_id = models.CharField(max_length=128, blank=True)
    response_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        indexes = [
            models.Index(fields=["expires_at"]),
        ]
