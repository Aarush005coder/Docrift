"""Documents models: DocumentTheme, Template, Document, DocumentVersion, DocumentBlock."""

from __future__ import annotations

import uuid
from typing import Any

from django.conf import settings
from django.db import models
from django.utils import timezone


class DocumentTheme(models.Model):
    """Preset or custom theme styling applied to document preview and export."""

    class StyleKey(models.TextChoices):
        PROFESSIONAL = "professional", "Professional"
        ACADEMIC = "academic", "Academic"
        MINIMAL = "minimal", "Minimal"
        CREATIVE = "creative", "Creative"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=64, unique=True)
    name = models.CharField(max_length=80)
    is_system_preset = models.BooleanField(default=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="custom_themes",
    )
    style_key = models.CharField(max_length=24, choices=StyleKey.choices, default=StyleKey.PROFESSIONAL)
    tokens_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["slug"]

    def __str__(self) -> str:
        return self.name


class Template(models.Model):
    """Reusable built-in or user-owned document template specification."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=80, unique=True, null=True, blank=True)
    version = models.CharField(max_length=16, default="1.0.0")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="templates",
    )
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=255, blank=True)
    category = models.CharField(max_length=48, default="professional", db_index=True)
    document_type = models.CharField(max_length=32, default="general", db_index=True)
    audience_type = models.CharField(max_length=32, default="professional", db_index=True)
    orientation = models.CharField(max_length=16, default="portrait", db_index=True)
    columns = models.PositiveSmallIntegerField(default=1, db_index=True)
    ats_friendly = models.BooleanField(default=False, db_index=True)
    is_builtin = models.BooleanField(default=False, db_index=True)
    theme = models.ForeignKey(DocumentTheme, on_delete=models.PROTECT, related_name="templates")
    brand_kit_json = models.JSONField(default=dict)
    config_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_builtin", "-updated_at", "name"]


class TemplateVersion(models.Model):
    """Immutable versioned snapshot of a Template configuration."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(Template, on_delete=models.CASCADE, related_name="versions")
    version = models.CharField(max_length=16)
    schema_version = models.PositiveSmallIntegerField(default=1)
    config_json = models.JSONField(default=dict)
    changelog = models.CharField(max_length=255, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_template_versions",
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at", "-version"]
        constraints = [
            models.UniqueConstraint(fields=["template", "version"], name="uniq_template_version"),
        ]


class TemplateFavourite(models.Model):
    """Per-user favourite template bookmark."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="template_favourites",
    )
    template = models.ForeignKey(Template, on_delete=models.CASCADE, related_name="favourited_by")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "template"], name="uniq_user_template_favourite"),
        ]


class TemplateUsage(models.Model):
    """Real tracked usage event when a user applies or creates a document from a template."""

    class Action(models.TextChoices):
        APPLY = "apply", "Applied to Existing Document"
        USE_NEW = "use_new", "Created New Document"
        REVERT = "revert", "Reverted Template"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="template_usages",
    )
    template = models.ForeignKey(Template, on_delete=models.CASCADE, related_name="usages")
    template_version = models.ForeignKey(
        TemplateVersion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="usages",
    )
    document = models.ForeignKey(
        "Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="template_usages",
    )
    action = models.CharField(max_length=16, choices=Action.choices, default=Action.APPLY)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["template", "-created_at"], name="doc_tpl_usage_tpl_idx"),
            models.Index(fields=["user", "-created_at"], name="doc_tpl_usage_user_idx"),
        ]


class Document(models.Model):
    """Primary user-owned document entity with soft-delete support."""

    class SourceType(models.TextChoices):
        DOCX = "docx", "DOCX"
        TXT = "txt", "TXT"
        PASTE = "paste", "Pasted Text"
        SAMPLE = "sample", "Sample Document"
        PDF = "pdf", "PDF (V1)"

    class Status(models.TextChoices):
        UPLOADED = "uploaded", "Uploaded"
        PROCESSING = "processing", "Processing"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="documents",
    )
    title = models.CharField(max_length=255)
    original_filename = models.CharField(max_length=255, blank=True)
    source_type = models.CharField(max_length=16, choices=SourceType.choices, default=SourceType.DOCX)
    original_storage_key = models.CharField(max_length=512, blank=True)
    original_sha256 = models.CharField(max_length=64, blank=True)
    file_size_bytes = models.PositiveBigIntegerField(default=0)
    word_count = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.UPLOADED)
    theme = models.ForeignKey(
        DocumentTheme,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="documents",
    )
    preferences_json = models.JSONField(default=dict)
    current_version = models.PositiveIntegerField(default=1)
    is_sample = models.BooleanField(default=False)
    last_opened_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        indexes = [
            models.Index(fields=["owner", "deleted_at", "updated_at"]),
            models.Index(fields=["owner", "deleted_at", "last_opened_at"]),
            models.Index(fields=["owner", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.title} ({self.id})"


class DocumentVersion(models.Model):
    """Canonical single source of truth for document content at a version."""

    class Kind(models.TextChoices):
        ORIGINAL = "original", "Original Immutable"
        AUTO_ENHANCED = "auto_enhanced", "Auto Enhanced"
        MANUAL_EDIT = "manual_edit", "Manual Edit"
        RESTORE = "restore", "Restored Version"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="versions")
    version_number = models.PositiveIntegerField()
    kind = models.CharField(max_length=24, choices=Kind.choices, default=Kind.ORIGINAL)
    summary = models.CharField(max_length=255, blank=True)
    content_json = models.JSONField(default=dict)
    import_report_json = models.JSONField(default=dict)
    content_hash = models.CharField(max_length=64, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_versions",
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-version_number"]
        constraints = [
            models.UniqueConstraint(
                fields=["document", "version_number"],
                name="uniq_document_version_number",
            )
        ]


class DocumentBlock(models.Model):
    """Derived relational index built from a DocumentVersion's content_json."""

    class BlockType(models.TextChoices):
        HEADING = "heading", "Heading"
        PARAGRAPH = "paragraph", "Paragraph"
        BULLET_LIST = "bullet_list", "Bullet List"
        NUMBERED_LIST = "numbered_list", "Numbered List"
        IMAGE = "image", "Image"
        TABLE = "table", "Table"
        CHART = "chart", "Chart"
        FLOWCHART = "flowchart", "Flowchart"
        DIAGRAM = "diagram", "Diagram"
        TIMELINE = "timeline", "Timeline"
        CALLOUT = "callout", "Callout"
        PAGE_BREAK = "page_break", "Page Break"
        COVER_PAGE = "cover_page", "Cover Page (V1)"
        TABLE_OF_CONTENTS = "table_of_contents", "Table of Contents (V1)"
        LIST_OF_FIGURES = "list_of_figures", "List of Figures (V1)"
        FOOTNOTE = "footnote", "Footnote (V1)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    block_uuid = models.UUIDField(db_index=True)
    document = models.ForeignKey(Document, on_delete=models.CASCADE, related_name="blocks")
    version = models.ForeignKey(DocumentVersion, on_delete=models.CASCADE, related_name="blocks")
    position = models.PositiveIntegerField()
    block_type = models.CharField(max_length=24, choices=BlockType.choices)
    heading_level = models.PositiveSmallIntegerField(null=True, blank=True)
    text_content = models.TextField(blank=True)
    source_block_id = models.UUIDField(null=True, blank=True)
    metadata_json = models.JSONField(default=dict)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["version", "position"], name="uniq_version_block_position"),
            models.UniqueConstraint(fields=["version", "block_uuid"], name="uniq_version_block_uuid"),
        ]
        indexes = [
            models.Index(fields=["document", "version", "position"]),
        ]

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self.block_uuid:
            self.block_uuid = uuid.uuid4()
        super().save(*args, **kwargs)


class ActivityLog(models.Model):
    """Owner-scoped persistent user & document activity audit entry (never stores body text)."""

    class ActivityType(models.TextChoices):
        DOCUMENT_CREATED = "document_created", "Document Created"
        DOCUMENT_UPLOADED = "document_uploaded", "Document Uploaded"
        DOCUMENT_OPENED = "document_opened", "Document Opened"
        DOCUMENT_ENHANCED = "document_enhanced", "Document Enhanced"
        TEXT_EDITED = "text_edited", "Text Edited"
        IMAGE_MODIFIED = "image_modified", "Image Inserted or Modified"
        TABLE_UPDATED = "table_updated", "Table Created or Updated"
        CHART_UPDATED = "chart_updated", "Chart Added or Modified"
        FLOWCHART_UPDATED = "flowchart_updated", "Flowchart Added or Modified"
        DOCUMENT_RENAMED = "document_renamed", "Document Renamed"
        DOCUMENT_EXPORTED = "document_exported", "Document Exported"
        DOCUMENT_RESTORED = "document_restored", "Document Restored"
        DOCUMENT_DELETED = "document_deleted", "Document Moved to Trash"
        DOCUMENT_DUPLICATED = "document_duplicated", "Document Duplicated"
        TEMPLATE_APPLIED = "template_applied", "Template Applied"
        TEMPLATE_REVERTED = "template_reverted", "Template Reverted"
        SETTINGS_UPDATED = "settings_updated", "Settings Updated"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="activity_logs",
    )
    document = models.ForeignKey(
        Document,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity_logs",
    )
    document_title_snapshot = models.CharField(max_length=255, blank=True)
    activity_type = models.CharField(
        max_length=32,
        choices=ActivityType.choices,
        db_index=True,
    )
    title = models.CharField(max_length=255)
    metadata_json = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="documents_act_user_created_idx"),
            models.Index(
                fields=["user", "activity_type", "-created_at"],
                name="documents_act_user_type_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.activity_type}: {self.title}"
