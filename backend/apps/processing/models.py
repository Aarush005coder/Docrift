"""Processing models: ProcessingJob tracking the 5 real backend stages."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


def default_processing_stages() -> list[dict[str, str]]:
    return [
        {
            "key": "reading",
            "label": "Reading document",
            "status": "pending",
            "detail": "Waiting to inspect document structure",
        },
        {
            "key": "understanding",
            "label": "Understanding content",
            "status": "pending",
            "detail": "Waiting to map headings, numbers, and sequences",
        },
        {
            "key": "formatting",
            "label": "Applying audience-based formatting",
            "status": "pending",
            "detail": "Waiting to configure audience typography and hierarchy",
        },
        {
            "key": "identifying",
            "label": "Identifying visual opportunities",
            "status": "pending",
            "detail": "Waiting to evaluate charts, diagrams, illustrations, and image placements",
        },
        {
            "key": "generating",
            "label": "Generating visual elements",
            "status": "pending",
            "detail": "Waiting to render grounded charts, diagrams, and illustrations",
        },
        {
            "key": "inserting",
            "label": "Inserting visuals into document",
            "status": "pending",
            "detail": "Waiting to place approved visuals into editable draft",
        },
        {
            "key": "preparing",
            "label": "Preparing final preview",
            "status": "pending",
            "detail": "Waiting to assemble enhanced editable workspace",
        },
    ]


class ProcessingJob(models.Model):
    """Persisted background processing state supporting cancel, retry, and reload."""

    class Status(models.TextChoices):
        QUEUED = "queued", "Queued"
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey("documents.Document", on_delete=models.CASCADE, related_name="processing_jobs")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="processing_jobs",
    )
    huey_task_id = models.CharField(max_length=128, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.QUEUED)
    current_stage = models.CharField(max_length=32, default="reading")
    stages_json = models.JSONField(default=default_processing_stages)
    cancel_requested = models.BooleanField(default=False)
    ai_notice = models.CharField(max_length=500, blank=True)
    provider_used = models.CharField(max_length=64, default="no_ai")
    error_code = models.CharField(max_length=64, blank=True)
    error_message = models.TextField(blank=True)
    idempotency_key = models.CharField(max_length=64, db_index=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["document", "created_at"]),
        ]
