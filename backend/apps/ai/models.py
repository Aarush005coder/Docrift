"""AI models: AIProviderConfiguration, UsageRecord, and AnalysisCache."""

from __future__ import annotations

import uuid
from typing import Any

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


DEFAULT_AI_REVIEW_STAGES: tuple[tuple[str, str], ...] = (
    ("queued", "Queued"),
    ("analyzing_sections", "Analyzing sections"),
    ("whole_doc_check", "Checking document consistency"),
    ("validating_suggestions", "Checking suggestions"),
    ("preparing_results", "Preparing results"),
)


def default_ai_review_stages() -> list[dict[str, Any]]:
    """Return initial 8-stage checklist for real-time honest backend progress reporting."""
    return [
        {"key": key, "label": label, "status": "pending", "detail": ""}
        for key, label in DEFAULT_AI_REVIEW_STAGES
    ]


class AIReview(models.Model):
    """Persisted Enhance with AI content review pinned to a specific saved document version."""

    class Status(models.TextChoices):
        QUEUED = "queued", "Queued"
        RUNNING = "running", "Running"
        VALIDATING = "validating", "Validating"
        COMPLETED = "completed", "Completed"
        PARTIAL = "partial", "Partial Results"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.CASCADE,
        related_name="ai_reviews",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="ai_reviews",
    )
    version_number = models.PositiveIntegerField(default=1)
    content_hash = models.CharField(max_length=64, db_index=True)
    options_json = models.JSONField(default=dict)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.QUEUED)
    progress_message = models.CharField(max_length=255, default="Queued")
    current_stage = models.CharField(max_length=40, default="queued")
    stages_json = models.JSONField(default=default_ai_review_stages)
    sections_total = models.PositiveIntegerField(default=0)
    sections_analyzed = models.PositiveIntegerField(default=0)
    chunks_total = models.PositiveIntegerField(default=0)
    chunks_completed = models.PositiveIntegerField(default=0)
    sections_skipped_json = models.JSONField(default=list)
    failed_chunks_json = models.JSONField(default=list)
    summary_json = models.JSONField(default=dict)
    overall_assessment = models.TextField(blank=True)
    provider_used = models.CharField(max_length=32, default="no_ai")
    model_id = models.CharField(max_length=128, blank=True)
    request_count = models.PositiveIntegerField(default=0)
    estimated_requests = models.PositiveIntegerField(default=0)
    error_code = models.CharField(max_length=64, blank=True)
    error_message = models.CharField(max_length=500, blank=True)
    request_id = models.CharField(max_length=64, blank=True)
    huey_task_id = models.CharField(max_length=128, blank=True)
    cancel_requested = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["document", "version_number", "created_at"]),
            models.Index(fields=["owner", "status"]),
        ]


class AISuggestion(models.Model):
    """Validated AI (or basic NoAI) content suggestion or missing-content opportunity."""

    class IssueType(models.TextChoices):
        GRAMMAR = "grammar", "Grammar"
        CLARITY = "clarity", "Clarity"
        CONTENT = "content", "Content Quality"
        STRUCTURE = "structure", "Structure"
        CONSISTENCY = "consistency", "Consistency"
        MISSING_CONTENT = "missing_content", "Content Opportunity"

    class Priority(models.TextChoices):
        HIGH = "high", "High"
        MEDIUM = "medium", "Medium"
        LOW = "low", "Low"

    class ChangeType(models.TextChoices):
        REPLACE = "replace", "Replace"
        DELETE = "delete", "Delete"
        INSERT = "insert", "Insert"
        RESTRUCTURE = "restructure", "Restructure"
        ADD_SECTION = "add_section", "Add Section"
        FLAG_ONLY = "flag_only", "Flag Only"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPLIED = "applied", "Applied"
        IGNORED = "ignored", "Ignored"
        STALE = "stale", "Stale"
        NEEDS_INPUT = "needs_input", "Needs Input"
        REVERTED = "reverted", "Reverted"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    review = models.ForeignKey(AIReview, on_delete=models.CASCADE, related_name="suggestions")
    document = models.ForeignKey(
        "documents.Document",
        on_delete=models.CASCADE,
        related_name="ai_content_suggestions",
    )
    block_id = models.CharField(max_length=64, db_index=True)
    section_title = models.CharField(max_length=255, blank=True)
    page_number = models.PositiveIntegerField(null=True, blank=True)
    block_position = models.PositiveIntegerField(default=0)
    issue_type = models.CharField(max_length=24, choices=IssueType.choices, default=IssueType.CLARITY)
    priority = models.CharField(max_length=16, choices=Priority.choices, default=Priority.MEDIUM)
    change_type = models.CharField(max_length=24, choices=ChangeType.choices, default=ChangeType.REPLACE)
    original_text = models.TextField(blank=True)
    match_start = models.IntegerField(null=True, blank=True)
    match_end = models.IntegerField(null=True, blank=True)
    suggested_text = models.TextField(blank=True)
    explanation = models.TextField(blank=True)
    why_better = models.TextField(blank=True)
    confidence = models.CharField(max_length=16, default="medium")
    requires_user_information = models.BooleanField(default=False)
    evidence_checked = models.TextField(blank=True)
    suggested_outline_json = models.JSONField(default=list)
    extraction_warning = models.TextField(blank=True)
    has_conflict = models.BooleanField(default=False)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    edited_text = models.TextField(blank=True)
    edited_by_user = models.BooleanField(default=False)
    applied_in_version = models.PositiveIntegerField(null=True, blank=True)
    original_block_hash = models.CharField(max_length=64, blank=True)
    chunk_index = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["block_position", "created_at"]
        indexes = [
            models.Index(fields=["review", "status", "priority"]),
            models.Index(fields=["document", "block_id"]),
        ]
