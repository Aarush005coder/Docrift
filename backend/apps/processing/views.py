"""Processing API views: analyze, cancel, and status polling."""

from __future__ import annotations

import uuid

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document
from apps.processing.models import ProcessingJob
from apps.processing.tasks import run_document_analysis_task
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner


class ProcessingJobSerializer(serializers.ModelSerializer[ProcessingJob]):
    class Meta:
        model = ProcessingJob
        fields = [
            "id",
            "document_id",
            "status",
            "current_stage",
            "stages_json",
            "ai_notice",
            "provider_used",
            "error_code",
            "error_message",
            "started_at",
            "finished_at",
            "created_at",
        ]


class DocumentAnalyzeView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]
    throttle_scope = "analyze"

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        if not doc.versions.exists():
            raise DocuPolishError(
                "Upload or paste document text before starting analysis.",
                code="no_document_content",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Idempotent reuse if already queued/running
        active = doc.processing_jobs.filter(
            status__in=[ProcessingJob.Status.QUEUED, ProcessingJob.Status.RUNNING]
        ).first()
        if active and not (isinstance(request.data, dict) and request.data.get("force_refresh")):
            return Response(
                ProcessingJobSerializer(active).data,
                status=status.HTTP_202_ACCEPTED,
            )

        if isinstance(request.data, dict) and request.data.get("ai_mode"):
            prefs = dict(doc.preferences_json or {})
            prefs["ai_mode"] = str(request.data["ai_mode"])
            doc.preferences_json = prefs
            doc.save(update_fields=["preferences_json", "updated_at"])

        job = ProcessingJob.objects.create(
            document=doc,
            owner=request.user,
            idempotency_key=uuid.uuid4().hex,
            status=ProcessingJob.Status.QUEUED,
        )
        res = run_document_analysis_task(str(job.id))
        if hasattr(res, "id"):
            job.huey_task_id = str(res.id)
            job.save(update_fields=["huey_task_id"])

        job.refresh_from_db()
        return Response(ProcessingJobSerializer(job).data, status=status.HTTP_202_ACCEPTED)


class DocumentCancelProcessingView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        job = doc.processing_jobs.order_by("-created_at").first()
        if not job:
            raise DocuPolishError(
                "No processing job exists for this document.",
                code="no_processing_job",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        job.cancel_requested = True
        if job.status == ProcessingJob.Status.QUEUED:
            job.status = ProcessingJob.Status.CANCELLED
        job.save(update_fields=["cancel_requested", "status"])
        return Response(ProcessingJobSerializer(job).data)


class DocumentProcessingStatusView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        job = doc.processing_jobs.order_by("-created_at").first()
        if not job:
            return Response(
                {
                    "document_id": str(doc.id),
                    "status": doc.status,
                    "current_stage": "reading",
                    "stages_json": [],
                }
            )
        return Response(ProcessingJobSerializer(job).data)
