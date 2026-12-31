"""Export Huey task and API views (checklist, DOCX, PDF, status, download, history)."""

from __future__ import annotations

import io
import logging
import zipfile

from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from huey.contrib.djhuey import task
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document
from apps.exports.models import ExportJob
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from services.async_runner import dispatch_background_job, reconcile_stale_jobs
from services.document_generation.docx_exporter import (
    build_pre_export_checklist,
    export_document_to_docx_bytes,
    resolve_expected_section_dimensions_mm,
)
from services.pdf_conversion.libreoffice import (
    convert_docx_bytes_to_pdf,
    resolve_libreoffice_binary,
    validate_pdf_bytes,
)
from services.storage import (
    generate_signed_download_url,
    open_storage_file,
    sanitize_filename,
    write_bytes,
)

logger = logging.getLogger(__name__)


class ExportJobSerializer(serializers.ModelSerializer[ExportJob]):
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = ExportJob
        fields = [
            "id",
            "document_id",
            "version_number",
            "export_format",
            "status",
            "output_filename",
            "file_size_bytes",
            "checklist_warnings_json",
            "error_code",
            "error_message",
            "download_url",
            "created_at",
            "finished_at",
        ]

    def get_download_url(self, obj: ExportJob) -> str | None:
        if obj.status == ExportJob.Status.COMPLETED and obj.output_storage_key:
            return f"/api/exports/{obj.id}/download/"
        return None


def execute_export_job(export_id: str) -> None:
    job = ExportJob.objects.select_related("document", "document__theme").filter(pk=export_id).first()
    if not job or job.status == ExportJob.Status.COMPLETED:
        return

    job.status = ExportJob.Status.RUNNING
    job.save(update_fields=["status"])

    try:
        doc = job.document
        version = doc.versions.filter(version_number=job.version_number).first()
        if not version:
            version = doc.versions.order_by("-version_number").first()
        if not version:
            raise ValueError("No document version available to export.")

        docx_bytes = export_document_to_docx_bytes(doc, version)
        # Validate DOCX ZIP integrity
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Generated DOCX missing document.xml")

        safe_base = sanitize_filename(doc.title, fallback="DocuPolish_Document")
        if job.export_format == ExportJob.Format.DOCX:
            out_bytes = docx_bytes
            ext = ".docx"
            out_name = f"{safe_base}_Polished.docx"
        else:
            out_bytes = convert_docx_bytes_to_pdf(docx_bytes, base_name="export")
            expected_dims = resolve_expected_section_dimensions_mm(doc, version)
            validate_pdf_bytes(out_bytes, expected_dimensions_mm=expected_dims)
            ext = ".pdf"
            out_name = f"{safe_base}_Polished.pdf"

        key, _ = write_bytes("exports", ext, out_bytes)
        job.output_storage_key = key
        job.output_filename = out_name
        job.file_size_bytes = len(out_bytes)
        job.status = ExportJob.Status.COMPLETED
        job.finished_at = timezone.now()
        job.save(
            update_fields=[
                "output_storage_key",
                "output_filename",
                "file_size_bytes",
                "status",
                "finished_at",
            ]
        )
        record_activity(
            job.owner,
            ActivityLog.ActivityType.DOCUMENT_EXPORTED,
            f"Exported '{doc.title}' as {job.export_format.upper()}",
            document=doc,
            metadata={
                "export_format": job.export_format,
                "version_number": job.version_number,
                "filename": job.output_filename,
            },
        )
    except DocuPolishError as exc:
        job.status = ExportJob.Status.FAILED
        job.error_code = exc.error_code
        job.error_message = exc.user_message
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error_code", "error_message", "finished_at"])
    except Exception:
        logger.exception("Export job %s failed", export_id)
        job.status = ExportJob.Status.FAILED
        job.error_code = "export_failed"
        job.error_message = "Document export failed. Please check your visuals and try again."
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "error_code", "error_message", "finished_at"])


@task(retries=2, retry_delay=10)
def run_export_job_task(export_id: str) -> None:
    execute_export_job(export_id)


class DocumentExportChecklistView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")
        warnings = build_pre_export_checklist(doc, latest)
        return Response(
            {
                "pdf_available": resolve_libreoffice_binary() is not None,
                "warnings": warnings,
            }
        )


class DocumentExportCreateListView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]
    throttle_scope = "export"

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        jobs = doc.export_jobs.all()[:20]
        return Response({"count": doc.export_jobs.count(), "results": ExportJobSerializer(jobs, many=True).data})

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        req_data = request.data if isinstance(request.data, dict) else {}
        fmt = str(req_data.get("format", "docx")).lower()
        if fmt not in (ExportJob.Format.DOCX, ExportJob.Format.PDF):
            raise DocuPolishError("Format must be 'docx' or 'pdf'.", code="invalid_export_format")

        if fmt == ExportJob.Format.PDF and resolve_libreoffice_binary() is None:
            raise DocuPolishError(
                "PDF export is currently unavailable because LibreOffice is not installed. "
                "You can download the editable DOCX file now.",
                code="pdf_engine_unavailable",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content to export.", code="no_content")

        reconcile_stale_jobs(document=doc)

        # Idempotent deduplication: reuse active queued/running job for same version & format
        active_job = doc.export_jobs.filter(
            version_number=latest.version_number,
            export_format=fmt,
            status__in=[ExportJob.Status.QUEUED, ExportJob.Status.RUNNING],
        ).first()
        if active_job:
            return Response(ExportJobSerializer(active_job).data, status=status.HTTP_202_ACCEPTED)

        warnings = build_pre_export_checklist(doc, latest)
        job = ExportJob.objects.create(
            document=doc,
            owner=request.user,
            version_number=latest.version_number,
            export_format=fmt,
            checklist_warnings_json=warnings,
            status=ExportJob.Status.QUEUED,
        )
        dispatch_background_job(
            "export",
            str(job.id),
            huey_task=run_export_job_task,
            executor_fn=execute_export_job,
        )
        job.refresh_from_db()
        return Response(ExportJobSerializer(job).data, status=status.HTTP_202_ACCEPTED)


class ExportStatusView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, export_id: str) -> Response:
        job = get_object_or_404(ExportJob, pk=export_id)
        self.check_object_permissions(request, job)
        reconcile_stale_jobs(export_job=job)
        job.refresh_from_db()
        return Response(ExportJobSerializer(job).data)


class ExportDownloadView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, export_id: str) -> FileResponse | Response:
        from django.http import HttpResponseRedirect

        job = get_object_or_404(ExportJob, pk=export_id)
        self.check_object_permissions(request, job)
        if job.status != ExportJob.Status.COMPLETED or not job.output_storage_key:
            raise DocuPolishError(
                "Export file is not ready yet.",
                code="export_not_ready",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        mime = (
            "application/pdf"
            if job.export_format == ExportJob.Format.PDF
            else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        )
        safe_filename = sanitize_filename(
            job.output_filename or f"export.{job.export_format}",
            fallback=f"export.{job.export_format}",
        )

        try:
            stream = open_storage_file(job.output_storage_key)
        except FileNotFoundError as exc:
            raise DocuPolishError(
                "Exported file was not found in storage. Please export the document again.",
                code="export_file_missing",
                status_code=status.HTTP_404_NOT_FOUND,
            ) from exc

        if request.query_params.get("redirect") == "1":
            signed = generate_signed_download_url(
                job.output_storage_key,
                filename=safe_filename,
                content_type=mime,
            )
            if signed:
                return HttpResponseRedirect(signed)

        resp = FileResponse(
            stream,
            as_attachment=True,
            filename=safe_filename,
            content_type=mime,
        )
        resp["X-Content-Type-Options"] = "nosniff"
        resp["Cache-Control"] = "private, no-store"
        return resp
