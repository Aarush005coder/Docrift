"""Documents API views: CRUD, upload, duplicate, restore, themes."""

from __future__ import annotations

from typing import Any

from django.db.models import F, Q, QuerySet
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.activity import mark_document_opened, record_activity
from apps.documents.models import ActivityLog, Document, DocumentTheme
from apps.documents.services import (
    create_document_from_text_or_sample,
    duplicate_document,
    ensure_default_theme,
    ingest_uploaded_file,
)
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from config.urls import is_libreoffice_available
from services.analysis.audience_profiles import normalize_audience_profile
from services.extraction.import_report import sanitize_import_report_for_client


class DocumentThemeSerializer(serializers.ModelSerializer[DocumentTheme]):
    class Meta:
        model = DocumentTheme
        fields = ["id", "slug", "name", "style_key", "tokens_json", "is_system_preset"]


class DocumentSummarySerializer(serializers.ModelSerializer[Document]):
    theme = DocumentThemeSerializer(read_only=True)

    class Meta:
        model = Document
        fields = [
            "id",
            "title",
            "original_filename",
            "source_type",
            "file_size_bytes",
            "word_count",
            "status",
            "theme",
            "preferences_json",
            "current_version",
            "is_sample",
            "last_opened_at",
            "deleted_at",
            "created_at",
            "updated_at",
        ]


class CreateDocumentSerializer(serializers.Serializer[dict[str, Any]]):
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    text_content = serializers.CharField(required=False, allow_blank=True)
    use_sample = serializers.BooleanField(required=False, default=False)
    template_id = serializers.UUIDField(required=False, allow_null=True)
    preferences = serializers.DictField(required=False)


class UpdateDocumentSerializer(serializers.Serializer[dict[str, Any]]):
    title = serializers.CharField(max_length=255, required=False)
    theme_slug = serializers.SlugField(required=False)
    preferences_json = serializers.DictField(required=False)


class DocumentListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def _get_queryset(self, request: Request) -> QuerySet[Document]:
        assert isinstance(request.user, User)
        include_trash = request.query_params.get("trash") == "true"
        qs = Document.objects.filter(owner=request.user).select_related("theme")
        qs = qs.filter(deleted_at__isnull=False) if include_trash else qs.filter(deleted_at__isnull=True)

        q = request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(original_filename__icontains=q))

        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)

        allowed_sorts = {"-updated_at", "updated_at", "title", "-title", "-created_at", "-last_opened_at"}
        sort = request.query_params.get("sort", "-updated_at")
        if sort == "-last_opened_at":
            return qs.order_by(F("last_opened_at").desc(nulls_last=True), "-updated_at")
        if sort not in allowed_sorts:
            sort = "-updated_at"
        return qs.order_by(sort)

    def get(self, request: Request) -> Response:
        from rest_framework.pagination import PageNumberPagination

        qs = self._get_queryset(request)
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        serializer = DocumentSummarySerializer(page if page is not None else qs, many=True)
        if page is not None:
            return paginator.get_paginated_response(serializer.data)
        return Response({"count": qs.count(), "results": serializer.data})

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        serializer = CreateDocumentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        extra_prefs = dict(data.get("preferences") or {})
        tpl_id = data.get("template_id")
        doc = create_document_from_text_or_sample(
            request.user,
            title=data.get("title", ""),
            text_content=data.get("text_content", ""),
            use_sample=bool(data.get("use_sample", False)),
            preferences=extra_prefs,
        )
        if tpl_id:
            from apps.documents.models import Template
            from services.templates.applicator import apply_template_to_document

            tpl = Template.objects.filter(
                Q(owner=request.user) | Q(owner__isnull=True),
                pk=tpl_id,
            ).first()
            if tpl:
                apply_template_to_document(doc, request.user, tpl, mode="all")
                doc.refresh_from_db()
        mark_document_opened(doc)
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_CREATED,
            f"Created {doc.title}",
            document=doc,
            metadata={"source_type": doc.source_type, "is_sample": doc.is_sample},
        )
        return Response(
            {"document": DocumentSummarySerializer(doc).data},
            status=status.HTTP_201_CREATED,
        )


class DocumentDetailView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def _get_doc(self, request: Request, doc_id: str) -> Document:
        doc = get_object_or_404(Document.objects.select_related("theme"), pk=doc_id)
        self.check_object_permissions(request, doc)
        return doc

    def get(self, request: Request, doc_id: str) -> Response:
        doc = self._get_doc(request, doc_id)
        if doc.deleted_at is None:
            mark_document_opened(doc)
        latest = doc.versions.order_by("-version_number").first()
        return Response(
            {
                "document": DocumentSummarySerializer(doc).data,
                "import_report": latest.import_report_json if latest else {},
                "capabilities": {
                    "pdf_export_available": is_libreoffice_available(),
                },
            }
        )

    def patch(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = self._get_doc(request, doc_id)
        prev_title = doc.title
        serializer = UpdateDocumentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if "title" in data:
            doc.title = data["title"].strip() or doc.title
        if "theme_slug" in data:
            doc.theme = ensure_default_theme(data["theme_slug"])
        if "preferences_json" in data:
            merged = dict(doc.preferences_json)
            incoming = data["preferences_json"]
            merged.update(incoming)
            if isinstance(incoming.get("audience_profile"), dict) or any(
                k in incoming
                for k in ("audience_type", "class_level", "stream", "academic_field", "professional_document_type")
            ):
                aud_input = (
                    incoming["audience_profile"] if isinstance(incoming.get("audience_profile"), dict) else merged
                )
                norm_aud = normalize_audience_profile(aud_input)
                fp = norm_aud["formatting_profile"]
                merged["audience_profile"] = norm_aud
                merged["audience"] = norm_aud["audience_label"]
                merged["audience_type"] = norm_aud["audience_type"]
                merged["class_level"] = norm_aud["class_level"]
                merged["stream"] = norm_aud["stream"]
                merged["academic_field"] = norm_aud["academic_field"]
                merged["professional_document_type"] = norm_aud["professional_document_type"]
                merged["complexity_level"] = fp["complexity_level"]
                merged["text_density"] = fp["text_density"]
                if "density" not in incoming:
                    merged["density"] = fp["visual_density"]
                if "body_font_size" not in incoming:
                    merged["body_font_size"] = fp["body_font_size"]
                if "section_spacing" not in incoming:
                    merged["section_spacing"] = fp["section_spacing"]
                merged["heading_scale"] = fp["heading_scale"]
                merged["line_height"] = fp["line_height"]
            doc.preferences_json = merged
            if "style" in data["preferences_json"]:
                doc.theme = ensure_default_theme(str(data["preferences_json"]["style"]))
        doc.save()
        if "title" in data and doc.title != prev_title:
            record_activity(
                request.user,
                ActivityLog.ActivityType.DOCUMENT_RENAMED,
                f"Renamed '{prev_title}' to '{doc.title}'",
                document=doc,
                metadata={"previous_title": prev_title, "new_title": doc.title},
            )
        elif "theme_slug" in data or "preferences_json" in data:
            record_activity(
                request.user,
                ActivityLog.ActivityType.SETTINGS_UPDATED,
                f"Updated formatting settings for {doc.title}",
                document=doc,
                metadata={"section": "document_formatting"},
            )
        return Response({"document": DocumentSummarySerializer(doc).data})

    def delete(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = self._get_doc(request, doc_id)
        doc.deleted_at = timezone.now()
        doc.save(update_fields=["deleted_at", "updated_at"])
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_DELETED,
            f"Moved '{doc.title}' to Trash",
            document=doc,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class DocumentUploadView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]
    parser_classes = [MultiPartParser, FormParser]
    throttle_scope = "upload"

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        uploaded = request.FILES.get("file")
        if uploaded is None:
            raise DocuPolishError(
                "Please attach a .docx, .pdf, or .txt file to upload.",
                code="missing_file",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        raw_bytes = uploaded.read()
        ocr_lang = str(request.data.get("ocr_language") or "").strip()
        if ocr_lang:
            prefs = dict(doc.preferences_json or {})
            prefs["ocr_language"] = ocr_lang
            doc.preferences_json = prefs
            doc.save(update_fields=["preferences_json", "updated_at"])
        version = ingest_uploaded_file(doc, request.user, uploaded.name or "document.docx", raw_bytes)
        doc.refresh_from_db()
        mark_document_opened(doc)
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_UPLOADED,
            f"Uploaded {doc.original_filename or doc.title}",
            document=doc,
            metadata={"source_type": doc.source_type, "word_count": doc.word_count},
        )
        return Response(
            {
                "document": DocumentSummarySerializer(doc).data,
                "word_count": doc.word_count,
                "import_report": sanitize_import_report_for_client(version.import_report_json),
            },
            status=status.HTTP_200_OK,
        )


class SingleStepDocumentUploadView(APIView):
    """Single-step upload endpoint (POST /api/documents/upload/) supporting DOCX, PDF, and TXT."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_scope = "upload"

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        uploaded = request.FILES.get("file")
        if uploaded is None:
            raise DocuPolishError(
                "Please attach a .docx, .pdf, or .txt file to upload.",
                code="missing_file",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        raw_name = uploaded.name or "document.pdf"
        raw_title = str(request.data.get("title") or "").strip()
        if not raw_title:
            raw_title = raw_name.rsplit(".", 1)[0][:255] or "Uploaded Document"

        extra_prefs: dict[str, Any] = {}
        for key in (
            "style",
            "audience",
            "density",
            "page_size",
            "ai_mode",
            "ocr_language",
            "audience_type",
            "class_level",
            "stream",
            "academic_field",
            "professional_document_type",
        ):
            val = request.data.get(key)
            if val is not None and val != "":
                extra_prefs[key] = val

        doc = create_document_from_text_or_sample(
            request.user,
            title=raw_title,
            text_content="",
            use_sample=False,
            preferences=extra_prefs,
        )
        raw_bytes = uploaded.read()
        try:
            version = ingest_uploaded_file(doc, request.user, raw_name, raw_bytes)
        except Exception:
            doc.delete()
            raise

        doc.refresh_from_db()
        mark_document_opened(doc)
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_UPLOADED,
            f"Uploaded {doc.original_filename or doc.title}",
            document=doc,
            metadata={"source_type": doc.source_type, "word_count": doc.word_count},
        )
        return Response(
            {
                "document": DocumentSummarySerializer(doc).data,
                "word_count": doc.word_count,
                "import_report": sanitize_import_report_for_client(version.import_report_json),
            },
            status=status.HTTP_201_CREATED,
        )


class DocumentImportNotesView(APIView):
    """Update extraction note states (mark_reviewed, dismiss, dismiss_banner, restore_banner)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content version.", code="no_content")

        req_data = request.data if isinstance(request.data, dict) else {}
        action = str(req_data.get("action") or "").strip()
        note_id = str(req_data.get("note_id") or "").strip()

        report = sanitize_import_report_for_client(latest.import_report_json)
        notes = list(report.get("extraction_notes") or [])

        # Re-hydrate server technical strings from stored copy so technical isn't erased
        stored_notes_by_id = {
            str(n.get("id")): n.get("technical", "")
            for n in (latest.import_report_json or {}).get("extraction_notes", [])
            if isinstance(n, dict) and n.get("id")
        }

        if action == "dismiss_banner":
            report["banner_dismissed"] = True
        elif action == "restore_banner":
            report["banner_dismissed"] = False
        elif action in {"mark_reviewed", "dismiss"} and note_id:
            for item in notes:
                if str(item.get("id")) == note_id:
                    if action == "mark_reviewed":
                        item["reviewed"] = True
                    elif action == "dismiss":
                        item["dismissed"] = True
        else:
            raise DocuPolishError("Invalid import note action.", code="invalid_action")

        stored_copy = dict(report)
        stored_notes = []
        for item in notes:
            it = dict(item)
            it["technical"] = stored_notes_by_id.get(str(it.get("id")), "")
            stored_notes.append(it)
        stored_copy["extraction_notes"] = stored_notes

        latest.import_report_json = stored_copy
        latest.save(update_fields=["import_report_json"])

        return Response({"import_report": sanitize_import_report_for_client(stored_copy)})


class DocumentDuplicateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        title = request.data.get("title") if isinstance(request.data, dict) else None
        copy = duplicate_document(doc, request.user, title=title)
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_DUPLICATED,
            f"Duplicated '{doc.title}' as '{copy.title}'",
            document=copy,
            metadata={"source_document_id": str(doc.id)},
        )
        return Response(
            {"document": DocumentSummarySerializer(copy).data},
            status=status.HTTP_201_CREATED,
        )


class DocumentRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id)
        self.check_object_permissions(request, doc)
        doc.deleted_at = None
        doc.save(update_fields=["deleted_at", "updated_at"])
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_RESTORED,
            f"Restored '{doc.title}' from Trash",
            document=doc,
        )
        return Response({"document": DocumentSummarySerializer(doc).data})


class ThemeListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        themes = DocumentTheme.objects.filter(Q(is_system_preset=True) | Q(owner=request.user))
        return Response({"results": DocumentThemeSerializer(themes, many=True).data})
