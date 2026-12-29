"""Enhance with AI content review REST API endpoints (Parts 2, 3, 5, 6, 7, 8)."""

from __future__ import annotations

import re
import uuid
from typing import Any

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import ConsentRecord, User, UserPreference
from apps.ai.models import AIReview, AISuggestion, default_ai_review_stages
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document
from apps.processing.models import ProcessingJob
from config.exceptions import DocuPolishError
from config.middleware import get_current_request_id
from config.permissions import IsObjectOwner
from services.ai_review.engine import (
    ERROR_MESSAGES,
    _record_usage,
    call_openrouter_review_json,
    dispatch_ai_review_job,
    estimate_ai_review,
    fetch_verified_openrouter_meta,
    has_valid_cloud_consent,
    reconcile_stuck_review_jobs,
    remaining_daily_cloud_requests,
    resolve_configured_cloud_model,
)
from services.ai_review.no_ai_checks import block_plain_text, run_basic_content_checks
from services.ai_review.prompt import build_regenerate_prompt
from services.ai_review.schemas import AISuggestionCandidateSchema, ChunkReviewResponseSchema
from services.ai_review.validator import (
    compute_block_hash,
    compute_review_summary,
    validate_candidates,
)
from services.extraction.import_report import sanitize_import_report_for_client

_HTML_MARKUP_RE = re.compile(r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>]*)?>|javascript:|on\w+\s*=", re.IGNORECASE)


class AISuggestionSerializer(serializers.ModelSerializer[AISuggestion]):
    class Meta:
        model = AISuggestion
        fields = [
            "id",
            "review_id",
            "document_id",
            "block_id",
            "section_title",
            "page_number",
            "block_position",
            "issue_type",
            "priority",
            "change_type",
            "original_text",
            "match_start",
            "match_end",
            "suggested_text",
            "explanation",
            "why_better",
            "confidence",
            "requires_user_information",
            "evidence_checked",
            "suggested_outline_json",
            "extraction_warning",
            "has_conflict",
            "status",
            "edited_text",
            "edited_by_user",
            "applied_in_version",
            "original_block_hash",
            "chunk_index",
            "created_at",
            "updated_at",
        ]


class AIReviewSerializer(serializers.ModelSerializer[AIReview]):
    review_id = serializers.UUIDField(source="id", read_only=True)

    class Meta:
        model = AIReview
        fields = [
            "id",
            "review_id",
            "document_id",
            "version_number",
            "content_hash",
            "options_json",
            "status",
            "progress_message",
            "current_stage",
            "stages_json",
            "sections_total",
            "sections_analyzed",
            "chunks_total",
            "chunks_completed",
            "sections_skipped_json",
            "failed_chunks_json",
            "summary_json",
            "overall_assessment",
            "provider_used",
            "model_id",
            "request_count",
            "estimated_requests",
            "error_code",
            "error_message",
            "created_at",
            "started_at",
            "finished_at",
        ]


class AISuggestionPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


def _recompute_and_save_review_summary(review: AIReview, *, document: Document) -> dict[str, Any]:
    latest = document.versions.filter(version_number=review.version_number).first()
    import_report = sanitize_import_report_for_client(latest.import_report_json if latest else {})
    notes = list(import_report.get("extraction_notes") or [])
    reading_order_uncertain = bool(
        import_report.get("multi_column_suspected")
        or any(str(n.get("code") or "") == "reading_order_uncertain" for n in notes)
    )
    existing_summary = dict(review.summary_json or {})
    rows = list(review.suggestions.values("issue_type", "priority", "status"))
    summary = compute_review_summary(
        rows,
        sections_analyzed=review.sections_analyzed,
        sections_skipped=list(review.sections_skipped_json or []),
        reading_order_uncertain=reading_order_uncertain,
        assessment_insights={
            "good_points": list(existing_summary.get("good_points") or []),
            "main_problems": list(existing_summary.get("main_problems") or []),
            "top_recommendations": list(existing_summary.get("top_recommendations") or []),
            "needs_more_info": list(existing_summary.get("needs_more_info") or []),
        },
    )
    review.summary_json = summary
    review.save(update_fields=["summary_json"])
    return summary


class DocumentAIReviewPreflightView(APIView):
    """Estimate review scope, AI request cost, remaining daily quota, and consent status."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        mode = str(request.query_params.get("mode") or "")
        return Response(estimate_ai_review(doc, request.user, {"mode": mode} if mode else {}))


class DocumentAIReviewListCreateView(APIView):
    """List reviews or start an idempotent pinned Enhance with AI review."""

    permission_classes = [IsAuthenticated, IsObjectOwner]
    throttle_scope = "analyze"

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        reconcile_stuck_review_jobs(document=doc)
        reviews = doc.ai_reviews.all()[:20]
        latest_rev = reviews[0] if reviews else None
        return Response(
            {
                "count": doc.ai_reviews.count(),
                "latest_review": AIReviewSerializer(latest_rev).data if latest_rev else None,
                "results": AIReviewSerializer(reviews, many=True).data,
            }
        )

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError(
                "Upload or enter document text before running a content review.",
                code="no_document_content",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if doc.processing_jobs.filter(
            status__in=[ProcessingJob.Status.QUEUED, ProcessingJob.Status.RUNNING]
        ).exists():
            raise DocuPolishError(
                "Enhance My Doc is currently running on this document. Wait until formatting finishes before running Enhance with AI.",
                code="enhance_running",
                status_code=status.HTTP_409_CONFLICT,
            )

        raw = request.data if isinstance(request.data, dict) else {}
        # Security invariant: strictly ignore any client-supplied model identifier
        doc_type = str(raw.get("document_type") or "auto").lower()
        if doc_type not in {"auto", "academic", "professional", "technical", "educational", "creative"}:
            doc_type = "auto"
        allowed_focus = {
            "grammar",
            "clarity",
            "professional_writing",
            "content",
            "missing_info",
            "repetition",
            "structure",
            "consistency",
            "overall_review",
        }
        focus = raw.get("focus")
        if not isinstance(focus, list) or not focus:
            focus = ["grammar", "clarity", "content", "structure", "consistency"]
        focus = [str(f) for f in focus if str(f) in allowed_focus] or [
            "grammar",
            "clarity",
            "content",
            "structure",
            "consistency",
        ]
        target_block_ids = [
            str(bid).strip()
            for bid in (raw.get("target_block_ids") or [])
            if str(bid).strip()
        ][:40]
        selected_text = str(raw.get("selected_text") or "").strip()[:1500]
        strictness = str(raw.get("strictness") or "standard").lower()
        if strictness not in {"light", "standard", "thorough"}:
            strictness = "standard"
        keep_tone = bool(raw.get("keep_tone", False))
        protected_terms = [
            str(t).strip()[:80]
            for t in (raw.get("protected_terms") or [])
            if str(t).strip()
        ][:30]
        max_chunks = raw.get("max_chunks")
        if max_chunks is not None:
            try:
                max_chunks = max(1, int(max_chunks))
            except (TypeError, ValueError):
                max_chunks = None

        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        if raw.get("mode"):
            mode = str(raw["mode"])
        elif prefs.ai_mode and prefs.ai_mode != "none":
            mode = str(prefs.ai_mode)
        elif settings.OPENROUTER_ENABLED and (settings.OPENROUTER_API_KEY or "").strip():
            mode = "cloud_with_consent"
        else:
            mode = "none"
        if mode not in {"none", "local_only", "cloud_with_consent", "local_with_cloud_fallback"}:
            mode = "none"

        retry_review_id = str(raw.get("retry_failed_review_id") or "").strip()
        retry_chunk_indices: list[int] | None = None
        if retry_review_id:
            prev_rev = get_object_or_404(AIReview, pk=retry_review_id, document=doc, owner=request.user)
            retry_chunk_indices = [
                int(c.get("chunk_index", 0))
                for c in (prev_rev.failed_chunks_json or [])
                if isinstance(c, dict)
            ]

        preflight = estimate_ai_review(
            doc,
            request.user,
            {"mode": mode, "target_block_ids": target_block_ids},
        )
        if preflight["disabled_reasons"] and not retry_chunk_indices:
            first_reason = preflight["disabled_reasons"][0]
            if preflight.get("review_running"):
                active = doc.ai_reviews.filter(
                    status__in=[AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING]
                ).first()
                if active:
                    return Response(AIReviewSerializer(active).data, status=status.HTTP_202_ACCEPTED)
            raise DocuPolishError(
                first_reason,
                code="review_unavailable",
                status_code=status.HTTP_400_BAD_REQUEST,
                details={"disabled_reasons": preflight["disabled_reasons"]},
            )

        active_model = resolve_configured_cloud_model(request.user) if mode != "none" else "basic_checks_v1"

        # Enforce explicit consent before queueing cloud review
        if mode in {"cloud_with_consent", "local_with_cloud_fallback"}:
            if not has_valid_cloud_consent(request.user, active_model, "openrouter"):
                raise DocuPolishError(
                    "Explicit cloud AI consent is required before sending document text to OpenRouter.",
                    code="consent_required",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    details={
                        "consent_text": ConsentRecord.POLICY_SUMMARY,
                        "consent_version": ConsentRecord.CONSENT_TEXT_VERSION,
                        "active_model": active_model,
                    },
                )

        # Idempotent active review reuse per document version
        active = doc.ai_reviews.filter(
            version_number=latest.version_number,
            status__in=[AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING],
        ).first()
        if active:
            return Response(AIReviewSerializer(active).data, status=status.HTTP_202_ACCEPTED)

        options_payload: dict[str, Any] = {
            "document_type": doc_type,
            "focus": focus,
            "strictness": strictness,
            "keep_tone": keep_tone,
            "protected_terms": protected_terms,
            "mode": mode,
        }
        if target_block_ids:
            options_payload["target_block_ids"] = target_block_ids
        if selected_text:
            options_payload["selected_text"] = selected_text
        if max_chunks is not None:
            options_payload["max_chunks"] = max_chunks
        if retry_chunk_indices is not None:
            options_payload["retry_chunk_indices"] = retry_chunk_indices

        review = AIReview.objects.create(
            document=doc,
            owner=request.user,
            version_number=latest.version_number,
            content_hash=latest.content_hash,
            options_json=options_payload,
            status=AIReview.Status.QUEUED,
            progress_message="Queued",
            current_stage="queued",
            stages_json=default_ai_review_stages(),
            provider_used="no_ai" if mode == "none" else "openrouter",
            model_id=active_model,
            estimated_requests=preflight["estimated_requests"],
            request_id=get_current_request_id(),
        )
        dispatch_ai_review_job(review)

        review.refresh_from_db()
        return Response(AIReviewSerializer(review).data, status=status.HTTP_202_ACCEPTED)


class DocumentAIReviewDetailView(APIView):
    """Fetch review status, backend-computed summary, skipped sections, and paginated suggestions."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str, review_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        reconcile_stuck_review_jobs(review=review)

        # Live stale status detection against latest saved document version blocks
        latest = doc.versions.order_by("-version_number").first()
        current_blocks = (
            {str(b.get("id")): b for b in (latest.content_json or {}).get("blocks", []) if b.get("id")}
            if latest
            else {}
        )

        # Automatically mark pending/needs_input suggestions stale if underlying block text changed since review
        for sug in review.suggestions.filter(
            status__in=[AISuggestion.Status.PENDING, AISuggestion.Status.NEEDS_INPUT]
        ):
            cur_blk = current_blocks.get(sug.block_id)
            if not cur_blk:
                sug.status = AISuggestion.Status.STALE
                sug.save(update_fields=["status", "updated_at"])
                continue
            cur_hash = compute_block_hash(cur_blk)
            cur_text = block_plain_text(cur_blk)
            if cur_hash != sug.original_block_hash and sug.original_text and sug.original_text not in cur_text:
                sug.status = AISuggestion.Status.STALE
                sug.save(update_fields=["status", "updated_at"])

        qs = review.suggestions.all()
        issue_type = request.query_params.get("issue_type")
        if issue_type and issue_type != "all":
            qs = qs.filter(issue_type=issue_type)
        priority = request.query_params.get("priority")
        if priority and priority != "all":
            qs = qs.filter(priority=priority)
        sug_status = request.query_params.get("status")
        if sug_status and sug_status != "all":
            qs = qs.filter(status=sug_status)
        section = request.query_params.get("section")
        if section and section != "all":
            qs = qs.filter(section_title=section)

        _recompute_and_save_review_summary(review, document=doc)
        paginator = AISuggestionPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        sugs_data = AISuggestionSerializer(page if page is not None else qs, many=True).data

        review_data = AIReviewSerializer(review).data
        return Response(
            {
                "review": review_data,
                "count": qs.count(),
                "next": paginator.get_next_link() if page is not None else None,
                "previous": paginator.get_previous_link() if page is not None else None,
                "suggestions": sugs_data,
            }
        )

    def delete(self, request: Request, doc_id: str, review_id: str) -> Response:
        """Clear a non-running review from the workspace without altering document content."""
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        if review.status in {AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING}:
            review.cancel_requested = True
            review.status = AIReview.Status.CANCELLED
            review.save(update_fields=["cancel_requested", "status"])
        review.delete()
        return Response({"cleared": True}, status=status.HTTP_200_OK)


class DocumentAIReviewResultsView(DocumentAIReviewDetailView):
    """Explicit /results/ alias returning structured results for a completed/partial review."""


class DocumentAIReviewRetryView(APIView):
    """Retry a failed, cancelled, or partial AI review job."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str, review_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        prev = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        opts = dict(prev.options_json or {})
        mode = str(opts.get("mode") or "cloud_with_consent")
        if mode != "none":
            active_model = resolve_configured_cloud_model(request.user)
            if not has_valid_cloud_consent(request.user, active_model, "openrouter"):
                raise DocuPolishError("Cloud AI consent is required.", code="consent_required")
        else:
            active_model = "basic_checks_v1"

        if prev.status == AIReview.Status.PARTIAL and prev.failed_chunks_json:
            opts["retry_chunk_indices"] = [
                int(c.get("chunk_index", 0))
                for c in prev.failed_chunks_json
                if isinstance(c, dict)
            ]

        review = AIReview.objects.create(
            document=doc,
            owner=request.user,
            version_number=latest.version_number,
            content_hash=latest.content_hash,
            options_json=opts,
            status=AIReview.Status.QUEUED,
            progress_message="Queued",
            current_stage="queued",
            stages_json=default_ai_review_stages(),
            provider_used="no_ai" if mode == "none" else "openrouter",
            model_id=active_model,
            estimated_requests=prev.estimated_requests,
            request_id=get_current_request_id(),
        )
        dispatch_ai_review_job(review)
        review.refresh_from_db()
        return Response(AIReviewSerializer(review).data, status=status.HTTP_202_ACCEPTED)


class DocumentAIReviewExportView(APIView):
    """Export the validated AI review report as Markdown (with zero fabricated metrics)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str, review_id: str) -> HttpResponse:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        summary = dict(review.summary_json or {})
        lines = [
            f"# AI Document Review Report — {doc.title}",
            "",
            f"- **Review ID:** `{review.id}`",
            f"- **Document Version:** v{review.version_number}",
            f"- **Provider / Model:** `{review.provider_used}` · `{review.model_id or 'N/A'}`",
            f"- **Status:** {review.status}",
            f"- **Timestamp:** {review.finished_at or review.created_at}",
            f"- **Total Suggestions:** {summary.get('total', 0)}",
            "",
        ]
        if review.overall_assessment:
            lines.extend(["## Overall Assessment", "", review.overall_assessment, ""])
        for sug in review.suggestions.all():
            lines.extend(
                [
                    f"### [{sug.priority.upper()}] {sug.issue_type.replace('_', ' ').title()} — {sug.section_title or 'Document'} ({sug.status})",
                    f"- **Location:** Block #{sug.block_position + 1}" + (f" (Page {sug.page_number})" if sug.page_number else ""),
                    f"- **Original:** {sug.original_text or 'N/A'}",
                    f"- **Recommended:** {(sug.edited_text if sug.edited_by_user and sug.edited_text else sug.suggested_text) or 'Advisory only'}",
                    f"- **Explanation:** {sug.explanation}",
                    f"- **Why Better:** {sug.why_better}",
                    "",
                ]
            )
        payload = "\n".join(lines)
        resp = HttpResponse(payload, content_type="text/markdown; charset=utf-8")
        resp["Content-Disposition"] = f'attachment; filename="ai-review-{doc.id}.md"'
        return resp


class DocumentAIReviewCancelView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str, review_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        if review.status in {AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING}:
            review.cancel_requested = True
            review.status = AIReview.Status.CANCELLED
            review.progress_message = "Cancelled"
            review.finished_at = timezone.now()
            review.save(update_fields=["cancel_requested", "status", "progress_message", "finished_at"])
        return Response(AIReviewSerializer(review).data)


class DocumentAISuggestionUpdateView(APIView):
    """Update status (applied/ignored/reverted/stale) and/or user edited_text (never writes document text)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    @transaction.atomic
    def patch(self, request: Request, doc_id: str, review_id: str, sid: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        sug = get_object_or_404(AISuggestion, pk=sid, review=review)

        raw = request.data if isinstance(request.data, dict) else {}
        new_status = raw.get("status")
        if new_status is not None:
            if new_status not in dict(AISuggestion.Status.choices):
                raise DocuPolishError("Invalid suggestion status.", code="invalid_status")
            sug.status = str(new_status)

        if "edited_text" in raw:
            edited = str(raw["edited_text"] or "")
            if _HTML_MARKUP_RE.search(edited):
                raise DocuPolishError(
                    "Edited text must be plain text without HTML or script markup.",
                    code="invalid_edited_text",
                )
            sug.edited_text = edited
            sug.edited_by_user = True

        if "applied_in_version" in raw and raw["applied_in_version"] is not None:
            sug.applied_in_version = int(raw["applied_in_version"])

        sug.save()
        summary = _recompute_and_save_review_summary(review, document=doc)
        if sug.status in {AISuggestion.Status.APPLIED, AISuggestion.Status.REVERTED}:
            record_activity(
                request.user,
                ActivityLog.ActivityType.TEXT_EDITED,
                f"Suggestion {sug.status} on '{doc.title}'",
                document=doc,
                metadata={"review_id": str(review.id), "suggestion_id": str(sug.id)},
            )
        return Response({"suggestion": AISuggestionSerializer(sug).data, "summary": summary})


class DocumentAISuggestionBulkView(APIView):
    """Bulk update statuses for selected or all eligible suggestions."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    @transaction.atomic
    def post(self, request: Request, doc_id: str, review_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)

        raw = request.data if isinstance(request.data, dict) else {}
        target_status = str(raw.get("status") or "")
        if target_status not in dict(AISuggestion.Status.choices):
            raise DocuPolishError("Invalid bulk status.", code="invalid_status")
        sug_ids = [str(x) for x in (raw.get("suggestion_ids") or []) if x]
        applied_ver = raw.get("applied_in_version")

        qs = review.suggestions.filter(id__in=sug_ids) if sug_ids else review.suggestions.all()
        updates: dict[str, Any] = {"status": target_status}
        if applied_ver is not None:
            updates["applied_in_version"] = int(applied_ver)
        updated_count = qs.update(**updates)
        summary = _recompute_and_save_review_summary(review, document=doc)
        return Response({"updated_count": updated_count, "summary": summary})


class DocumentAISuggestionRegenerateView(APIView):
    """Regenerate ONE suggestion using its block and neighboring context (consumes 1 request if cloud)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str, review_id: str, sid: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        review = get_object_or_404(AIReview, pk=review_id, document=doc, owner=request.user)
        sug = get_object_or_404(AISuggestion, pk=sid, review=review)

        raw = request.data if isinstance(request.data, dict) else {}
        direction = str(raw.get("direction") or "").strip().lower()
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        blocks = list((latest.content_json or {}).get("blocks", []))
        idx = next((i for i, b in enumerate(blocks) if str(b.get("id")) == sug.block_id), None)
        if idx is None:
            raise DocuPolishError("Referenced block was removed from the document.", code="block_missing")

        target_block = blocks[idx]
        neighbors = blocks[max(0, idx - 1) : min(len(blocks), idx + 2)]
        neighbors = [n for n in neighbors if str(n.get("id")) != sug.block_id]
        import_report = sanitize_import_report_for_client(latest.import_report_json or {})
        notes = list(import_report.get("extraction_notes") or [])
        has_devanagari = bool(import_report.get("has_devanagari"))
        opts = dict(review.options_json or {})
        mode = str(opts.get("mode") or "cloud_with_consent")

        if mode == "none" or review.provider_used == "no_ai":
            cands = run_basic_content_checks(
                [target_block],
                section_titles_by_block={sug.block_id: sug.section_title},
            )
            if cands:
                sug.original_text = cands[0].original_text
                sug.suggested_text = cands[0].suggested_text
                sug.explanation = cands[0].explanation
                sug.why_better = cands[0].why_better
                sug.status = AISuggestion.Status.PENDING
                sug.edited_text = ""
                sug.edited_by_user = False
                sug.original_block_hash = compute_block_hash(target_block)
                sug.save()
            rem, _, _ = remaining_daily_cloud_requests(request.user)
            return Response({"suggestion": AISuggestionSerializer(sug).data, "remaining_daily_requests": rem})

        remaining, _, _ = remaining_daily_cloud_requests(request.user)
        if remaining <= 0:
            raise DocuPolishError(
                ERROR_MESSAGES["quota_reached"],
                code="quota_reached",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        model_id = review.model_id or resolve_configured_cloud_model(request.user)
        if not has_valid_cloud_consent(request.user, model_id, "openrouter"):
            raise DocuPolishError(
                "Cloud AI consent is required.",
                code="consent_required",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        meta = fetch_verified_openrouter_meta(model_id)
        if not meta.ok:
            raise DocuPolishError(meta.error_message, code=meta.error_code)

        prompt = build_regenerate_prompt(
            target_block,
            neighbor_blocks=neighbors,
            current_suggestion={
                "section_title": sug.section_title,
                "issue_type": sug.issue_type,
                "priority": sug.priority,
                "change_type": sug.change_type,
                "original_text": sug.original_text,
                "explanation": sug.explanation,
            },
            direction=direction,
            doc_type=str(opts.get("document_type") or "auto"),
            language="hi" if has_devanagari else "en",
        )
        res = call_openrouter_review_json(
            model_id=model_id,
            user_prompt=prompt,
            response_schema_cls=ChunkReviewResponseSchema,
            meta=meta,
            request_id=get_current_request_id(),
        )
        _record_usage(request.user, doc, model_id, review.content_hash, res)
        if not res.ok:
            raise DocuPolishError(res.error_message, code=res.error_code)

        cands = [AISuggestionCandidateSchema.model_validate(c) for c in res.parsed_json.get("suggestions", [])]
        outcome = validate_candidates(
            cands,
            blocks=blocks,
            source_type=doc.source_type,
            extraction_notes=notes,
            has_devanagari=has_devanagari,
            protected_terms=list(opts.get("protected_terms") or []),
        )
        if not outcome.accepted:
            raise DocuPolishError(
                "Regenerated suggestion did not pass factual validation; keeping current suggestion.",
                code="validation_rejected",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        best = outcome.accepted[0]
        sug.original_text = best.candidate.original_text
        sug.suggested_text = best.candidate.suggested_text
        sug.explanation = best.candidate.explanation
        sug.why_better = best.candidate.why_better
        sug.match_start = best.match_start
        sug.match_end = best.match_end
        sug.status = best.status
        sug.requires_user_information = best.requires_user_information
        sug.edited_text = ""
        sug.edited_by_user = False
        sug.original_block_hash = best.original_block_hash
        sug.save()

        review.request_count = (review.request_count or 0) + res.requests_made
        review.save(update_fields=["request_count"])
        summary = _recompute_and_save_review_summary(review, document=doc)
        rem_after, _, _ = remaining_daily_cloud_requests(request.user)
        return Response(
            {
                "suggestion": AISuggestionSerializer(sug).data,
                "summary": summary,
                "remaining_daily_requests": rem_after,
            }
        )
