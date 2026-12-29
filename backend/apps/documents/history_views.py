"""Persistent Activity History & Recently Opened Documents API views."""

from __future__ import annotations

from datetime import datetime, time, timedelta

from django.db.models import F, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.activity import mark_document_opened
from apps.documents.models import ActivityLog, Document
from apps.documents.views import DocumentSummarySerializer
from config.permissions import IsObjectOwner


class ActivityLogSerializer(serializers.ModelSerializer[ActivityLog]):
    document_id = serializers.UUIDField(read_only=True, allow_null=True)
    document_name = serializers.SerializerMethodField()
    document_deleted = serializers.SerializerMethodField()
    activity_label = serializers.CharField(source="get_activity_type_display", read_only=True)

    class Meta:
        model = ActivityLog
        fields = [
            "id",
            "activity_type",
            "activity_label",
            "title",
            "document_id",
            "document_name",
            "document_deleted",
            "metadata_json",
            "created_at",
        ]

    def get_document_name(self, obj: ActivityLog) -> str:
        if obj.document is not None:
            return obj.document.title
        return obj.document_title_snapshot

    def get_document_deleted(self, obj: ActivityLog) -> bool:
        return bool(obj.document and obj.document.deleted_at is not None)


class HistoryPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _parse_bound(raw: str, *, end_of_day: bool = False) -> datetime | None:
    clean = raw.strip()
    if not clean:
        return None
    dt = parse_datetime(clean)
    if dt is not None:
        return timezone.make_aware(dt) if timezone.is_naive(dt) else dt
    d = parse_date(clean)
    if d is not None:
        combined = datetime.combine(d, time.max if end_of_day else time.min)
        return timezone.make_aware(combined)
    return None


class ActivityHistoryListView(APIView):
    """Owner-isolated persistent Activity History, filtering, and recently opened documents."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        qs = ActivityLog.objects.filter(user=request.user).select_related("document")

        q = request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(
                Q(title__icontains=q)
                | Q(document_title_snapshot__icontains=q)
                | Q(document__title__icontains=q)
                | Q(activity_type__icontains=q)
            )

        act_type = request.query_params.get("type", "").strip()
        if act_type and act_type != "all":
            types = [t.strip() for t in act_type.split(",") if t.strip()]
            if types:
                qs = qs.filter(activity_type__in=types)

        doc_id = request.query_params.get("document_id", "").strip()
        if doc_id:
            qs = qs.filter(document_id=doc_id)

        date_range = request.query_params.get("range", "").strip().lower()
        now = timezone.now()
        if date_range == "today":
            start_dt = now.replace(hour=0, minute=0, second=0, microsecond=0)
            qs = qs.filter(created_at__gte=start_dt)
        elif date_range == "7d":
            qs = qs.filter(created_at__gte=now - timedelta(days=7))
        elif date_range == "30d":
            qs = qs.filter(created_at__gte=now - timedelta(days=30))

        date_from = _parse_bound(request.query_params.get("date_from", ""), end_of_day=False)
        if date_from is not None:
            qs = qs.filter(created_at__gte=date_from)
        date_to = _parse_bound(request.query_params.get("date_to", ""), end_of_day=True)
        if date_to is not None:
            qs = qs.filter(created_at__lte=date_to)

        sort_param = request.query_params.get("sort", "-created_at").strip()
        qs = qs.order_by("created_at" if sort_param == "created_at" else "-created_at")

        paginator = HistoryPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        serialized = ActivityLogSerializer(page if page is not None else qs, many=True).data

        recent_docs = (
            Document.objects.filter(owner=request.user, deleted_at__isnull=True)
            .select_related("theme")
            .order_by(F("last_opened_at").desc(nulls_last=True), "-updated_at")[:6]
        )

        if page is not None:
            resp = paginator.get_paginated_response(serialized)
            if isinstance(resp.data, dict):
                resp.data["recently_opened"] = DocumentSummarySerializer(recent_docs, many=True).data
                resp.data["total_entries"] = ActivityLog.objects.filter(user=request.user).count()
            return resp

        return Response(
            {
                "count": qs.count(),
                "total_entries": ActivityLog.objects.filter(user=request.user).count(),
                "results": serialized,
                "recently_opened": DocumentSummarySerializer(recent_docs, many=True).data,
            }
        )


class DocumentOpenRecordView(APIView):
    """Explicit endpoint to record when a user opens an owned document."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        opened_at = mark_document_opened(doc, request.user, log_open=True)
        return Response(
            {
                "document_id": str(doc.id),
                "last_opened_at": opened_at.isoformat(),
            }
        )
