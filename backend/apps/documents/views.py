"""Documents API views: CRUD, upload, duplicate, restore, themes."""

from __future__ import annotations

from typing import Any

from django.db.models import Q, QuerySet
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document, DocumentTheme
from apps.documents.services import (
    create_document_from_text_or_sample,
    duplicate_document,
    ensure_default_theme,
    ingest_uploaded_file,
)
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from config.urls import is_libreoffice_available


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
            "deleted_at",
            "created_at",
            "updated_at",
        ]


class CreateDocumentSerializer(serializers.Serializer[dict[str, Any]]):
    title = serializers.CharField(max_length=255, required=False, allow_blank=True)
    text_content = serializers.CharField(required=False, allow_blank=True)
    use_sample = serializers.BooleanField(required=False, default=False)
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

        allowed_sorts = {"-updated_at", "updated_at", "title", "-title", "-created_at"}
        sort = request.query_params.get("sort", "-updated_at")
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
        doc = create_document_from_text_or_sample(
            request.user,
            title=data.get("title", ""),
            text_content=data.get("text_content", ""),
            use_sample=bool(data.get("use_sample", False)),
            preferences=data.get("preferences"),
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
        doc = self._get_doc(request, doc_id)
        serializer = UpdateDocumentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if "title" in data:
            doc.title = data["title"].strip() or doc.title
        if "theme_slug" in data:
            doc.theme = ensure_default_theme(data["theme_slug"])
        if "preferences_json" in data:
            merged = dict(doc.preferences_json)
            merged.update(data["preferences_json"])
            doc.preferences_json = merged
            if "style" in data["preferences_json"]:
                doc.theme = ensure_default_theme(str(data["preferences_json"]["style"]))
        doc.save()
        return Response({"document": DocumentSummarySerializer(doc).data})

    def delete(self, request: Request, doc_id: str) -> Response:
        doc = self._get_doc(request, doc_id)
        doc.deleted_at = timezone.now()
        doc.save(update_fields=["deleted_at", "updated_at"])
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
                "Please attach a .docx or .txt file to upload.",
                code="missing_file",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        raw_bytes = uploaded.read()
        version = ingest_uploaded_file(doc, request.user, uploaded.name or "document.docx", raw_bytes)
        doc.refresh_from_db()
        return Response(
            {
                "document": DocumentSummarySerializer(doc).data,
                "word_count": doc.word_count,
                "import_report": version.import_report_json,
            },
            status=status.HTTP_200_OK,
        )


class DocumentDuplicateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        title = request.data.get("title") if isinstance(request.data, dict) else None
        copy = duplicate_document(doc, request.user, title=title)
        return Response(
            {"document": DocumentSummarySerializer(copy).data},
            status=status.HTTP_201_CREATED,
        )


class DocumentRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id)
        self.check_object_permissions(request, doc)
        doc.deleted_at = None
        doc.save(update_fields=["deleted_at", "updated_at"])
        return Response({"document": DocumentSummarySerializer(doc).data})


class ThemeListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        themes = DocumentTheme.objects.filter(Q(is_system_preset=True) | Q(owner=request.user))
        return Response({"results": DocumentThemeSerializer(themes, many=True).data})
