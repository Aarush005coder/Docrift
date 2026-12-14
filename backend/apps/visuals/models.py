"""Visuals models: UploadedAsset, VisualSuggestion, SuggestionFeedback, GeneratedVisual."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class UploadedAsset(models.Model):
    """User-uploaded image asset sanitized and linked to a document."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey("documents.Document", on_delete=models.CASCADE, related_name="assets")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="uploaded_assets",
    )
    original_filename = models.CharField(max_length=255)
    mime_type = models.CharField(max_length=64)
    storage_key = models.CharField(max_length=512)
    width_px = models.PositiveIntegerField(default=0)
    height_px = models.PositiveIntegerField(default=0)
    file_size_bytes = models.PositiveIntegerField(default=0)
    alt_text = models.CharField(max_length=500, blank=True)
    caption = models.CharField(max_length=500, blank=True)
    exif_stripped = models.BooleanField(default=True)
    recommended_section_block_id = models.UUIDField(null=True, blank=True)
    recommendation_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["document", "owner"]),
        ]


class VisualSuggestion(models.Model):
    """Grounded AI or rule-based suggestion awaiting or reflecting user review."""

    class VisualType(models.TextChoices):
        CHART = "chart", "Chart"
        FLOWCHART = "flowchart", "Flowchart"
        DIAGRAM = "diagram", "Diagram"
        TIMELINE = "timeline", "Timeline"
        TABLE = "table", "Table"
        CALLOUT = "callout", "Callout"
        IMAGE_PLACEMENT = "image_placement", "Image Placement"
        VISUAL_SUMMARY = "visual_summary", "Visual Summary"

    class ReviewStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"
        EDITED = "edited", "Edited & Accepted"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey("documents.Document", on_delete=models.CASCADE, related_name="suggestions")
    analysis_job = models.ForeignKey(
        "processing.ProcessingJob",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="suggestions",
    )
    visual_type = models.CharField(max_length=24, choices=VisualType.choices)
    title = models.CharField(max_length=255, blank=True)
    source_block_ids = models.JSONField(default=list)
    insertion_position = models.JSONField(default=dict)
    recommendation_reason = models.TextField()
    visual_content = models.JSONField(default=dict)
    confidence_score = models.FloatField(default=0.75)
    review_status = models.CharField(max_length=16, choices=ReviewStatus.choices, default=ReviewStatus.PENDING)
    grounding_passed = models.BooleanField(default=False)
    grounding_issues = models.JSONField(default=list)
    provider_used = models.CharField(max_length=64, default="no_ai")
    content_hash = models.CharField(max_length=64, blank=True)
    applied_block_uuid = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-confidence_score", "created_at"]
        indexes = [
            models.Index(fields=["document", "review_status"]),
        ]


class SuggestionFeedback(models.Model):
    """Audit trail of user decisions on AI/rule-based suggestions."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    suggestion = models.ForeignKey(VisualSuggestion, on_delete=models.CASCADE, related_name="feedback")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="suggestion_feedback",
    )
    action = models.CharField(max_length=32)
    reason_code = models.CharField(max_length=64, blank=True)
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)


class GeneratedVisual(models.Model):
    """Rendered chart/diagram artifact synchronized between preview and export."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey("documents.Document", on_delete=models.CASCADE, related_name="generated_visuals")
    suggestion = models.OneToOneField(
        VisualSuggestion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="generated_visual",
    )
    visual_type = models.CharField(max_length=32)
    spec_json = models.JSONField(default=dict)
    svg_storage_key = models.CharField(max_length=512, blank=True)
    png_storage_key = models.CharField(max_length=512, blank=True)
    spec_hash = models.CharField(max_length=64, db_index=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)
