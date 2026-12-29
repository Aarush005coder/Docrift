# Generated manually alongside ActivityLog & Document.last_opened_at model updates

import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0002_alter_template_options_template_audience_type_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="document",
            name="last_opened_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddIndex(
            model_name="document",
            index=models.Index(
                fields=["owner", "deleted_at", "last_opened_at"],
                name="documents_doc_owner_opened_idx",
            ),
        ),
        migrations.CreateModel(
            name="ActivityLog",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("document_title_snapshot", models.CharField(blank=True, max_length=255)),
                (
                    "activity_type",
                    models.CharField(
                        choices=[
                            ("document_created", "Document Created"),
                            ("document_uploaded", "Document Uploaded"),
                            ("document_opened", "Document Opened"),
                            ("document_enhanced", "Document Enhanced"),
                            ("text_edited", "Text Edited"),
                            ("image_modified", "Image Inserted or Modified"),
                            ("table_updated", "Table Created or Updated"),
                            ("chart_updated", "Chart Added or Modified"),
                            ("flowchart_updated", "Flowchart Added or Modified"),
                            ("document_renamed", "Document Renamed"),
                            ("document_exported", "Document Exported"),
                            ("document_restored", "Document Restored"),
                            ("document_deleted", "Document Moved to Trash"),
                            ("document_duplicated", "Document Duplicated"),
                            ("settings_updated", "Settings Updated"),
                        ],
                        db_index=True,
                        max_length=32,
                    ),
                ),
                ("title", models.CharField(max_length=255)),
                ("metadata_json", models.JSONField(default=dict)),
                ("created_at", models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
                (
                    "document",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="activity_logs",
                        to="documents.document",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="activity_logs",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="activitylog",
            index=models.Index(fields=["user", "-created_at"], name="documents_act_user_created_idx"),
        ),
        migrations.AddIndex(
            model_name="activitylog",
            index=models.Index(
                fields=["user", "activity_type", "-created_at"],
                name="documents_act_user_type_idx",
            ),
        ),
    ]
