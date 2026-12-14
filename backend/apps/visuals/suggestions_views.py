"""Suggestion review, accept/reject/regenerate, bulk actions, and feedback APIs."""

from __future__ import annotations

import uuid
from typing import Any

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document, DocumentVersion
from apps.documents.services import save_document_version
from apps.visuals.models import GeneratedVisual, SuggestionFeedback, VisualSuggestion
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from schemas.document import DocumentBlockSchema
from schemas.suggestions import SuggestionCandidateSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.validation.grounding import verify_suggestion_grounding


class VisualSuggestionSerializer(serializers.ModelSerializer[VisualSuggestion]):
    generated_visual_id = serializers.SerializerMethodField()
    preview_url = serializers.SerializerMethodField()

    class Meta:
        model = VisualSuggestion
        fields = [
            "id",
            "document_id",
            "visual_type",
            "title",
            "source_block_ids",
            "insertion_position",
            "recommendation_reason",
            "visual_content",
            "confidence_score",
            "review_status",
            "grounding_passed",
            "grounding_issues",
            "provider_used",
            "applied_block_uuid",
            "generated_visual_id",
            "preview_url",
            "created_at",
            "updated_at",
        ]

    def get_generated_visual_id(self, obj: VisualSuggestion) -> str | None:
        gv = getattr(obj, "generated_visual", None)
        return str(gv.id) if gv else None

    def get_preview_url(self, obj: VisualSuggestion) -> str | None:
        gv = getattr(obj, "generated_visual", None)
        return f"/api/visuals/{gv.id}/preview/" if gv else None


def _suggestion_to_block(
    sug: VisualSuggestion,
    doc: Document,
    edited_content: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Convert a grounded VisualSuggestion into a canonical DocumentBlock dict."""
    visual_content = dict(edited_content or sug.visual_content)
    accent = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")
    block_uuid = str(uuid.uuid4())

    if sug.visual_type == "chart":
        rendered = render_chart_assets(visual_content, accent_hex=accent)
        gv, _ = GeneratedVisual.objects.update_or_create(
            suggestion=sug,
            defaults={
                "document": doc,
                "visual_type": "chart",
                "spec_json": visual_content,
                "svg_storage_key": rendered.svg_storage_key,
                "png_storage_key": rendered.png_storage_key,
                "spec_hash": rendered.spec_hash,
            },
        )
        return {
            "id": block_uuid,
            "type": "chart",
            "text": visual_content.get("title", sug.title),
            "caption": f"Figure — {visual_content.get('title', sug.title)}",
            "alt_text": visual_content.get("title", sug.title),
            "source_block_id": sug.source_block_ids[0] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
            "visual_id": str(gv.id),
            "visual_spec": visual_content,
        }

    if sug.visual_type in ("flowchart", "diagram", "timeline"):
        rendered_d = render_diagram_assets(visual_content, accent_hex=accent)
        spec_with_mmd = {**visual_content, "mermaid_code": rendered_d.mermaid_code}
        gv, _ = GeneratedVisual.objects.update_or_create(
            suggestion=sug,
            defaults={
                "document": doc,
                "visual_type": sug.visual_type,
                "spec_json": spec_with_mmd,
                "svg_storage_key": rendered_d.svg_storage_key,
                "png_storage_key": rendered_d.png_storage_key,
                "spec_hash": rendered_d.spec_hash,
            },
        )
        return {
            "id": block_uuid,
            "type": sug.visual_type,
            "text": visual_content.get("title", sug.title),
            "caption": f"Diagram — {visual_content.get('title', sug.title)}",
            "alt_text": visual_content.get("title", sug.title),
            "source_block_id": sug.source_block_ids[0] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
            "visual_id": str(gv.id),
            "visual_spec": spec_with_mmd,
        }

    if sug.visual_type == "table":
        return {
            "id": block_uuid,
            "type": "table",
            "text": visual_content.get("title", sug.title),
            "rows": visual_content.get("rows", []),
            "has_header": True,
            "source_block_id": sug.source_block_ids[0] if sug.source_block_ids else None,
            "origin": "ai_suggestion",
        }

    # Callout / visual_summary
    return {
        "id": block_uuid,
        "type": "callout",
        "text": str(visual_content.get("text", sug.recommendation_reason)),
        "callout_kind": str(visual_content.get("callout_kind", "summary")),
        "caption": str(visual_content.get("title", sug.title)),
        "source_block_id": sug.source_block_ids[0] if sug.source_block_ids else None,
        "origin": "ai_suggestion",
    }


def _insert_block_relative(
    blocks: list[dict[str, Any]],
    new_block: dict[str, Any],
    insertion_position: dict[str, Any],
) -> None:
    anchor_id = insertion_position.get("anchor_block_id")
    placement = insertion_position.get("placement", "after")
    if anchor_id:
        for idx, b in enumerate(blocks):
            if b.get("id") == anchor_id:
                insert_at = idx if placement == "before" else idx + 1
                blocks.insert(insert_at, new_block)
                return
    blocks.append(new_block)


class DocumentSuggestionListView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        qs = doc.suggestions.select_related("generated_visual").filter(grounding_passed=True)
        review_status = request.query_params.get("review_status")
        if review_status:
            qs = qs.filter(review_status=review_status)
        visual_type = request.query_params.get("visual_type")
        if visual_type:
            qs = qs.filter(visual_type=visual_type)
        return Response(
            {
                "count": qs.count(),
                "results": VisualSuggestionSerializer(qs, many=True).data,
            }
        )


class SuggestionAcceptView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    @transaction.atomic
    def post(self, request: Request, suggestion_id: str) -> Response:
        assert isinstance(request.user, User)
        sug = get_object_or_404(VisualSuggestion.objects.select_related("document"), pk=suggestion_id)
        self.check_object_permissions(request, sug)
        doc = sug.document
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content version.", code="no_content")

        req_data = request.data if isinstance(request.data, dict) else {}
        edited_content = req_data.get("edited_visual_content")
        insertion_pos: dict[str, str] = dict(req_data.get("insertion_position") or sug.insertion_position or {})

        content_copy = dict(latest.content_json)
        blocks = list(content_copy.get("blocks", []))

        # Verify grounding again if edited
        if edited_content:
            blocks_by_id = {b["id"]: DocumentBlockSchema.model_validate(b) for b in blocks if b.get("id")}
            cand = SuggestionCandidateSchema(
                visual_type=sug.visual_type,  # type: ignore[arg-type]
                title=sug.title,
                source_block_ids=list(sug.source_block_ids),
                insertion_position=insertion_pos,
                recommendation_reason=sug.recommendation_reason,
                visual_content=edited_content,
                confidence_score=sug.confidence_score,
            )
            g = verify_suggestion_grounding(cand, blocks_by_id)
            if not g.passed:
                raise DocuPolishError(
                    "Edited visual contains values absent from its cited source blocks.",
                    code="grounding_failed",
                    details={"issues": g.issues},
                )
            sug.visual_content = edited_content

        new_block = _suggestion_to_block(sug, doc, edited_content=edited_content)
        _insert_block_relative(blocks, new_block, insertion_pos)
        content_copy["blocks"] = blocks

        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=doc.current_version,
            content_json=content_copy,
            kind=DocumentVersion.Kind.MANUAL_EDIT,
            summary=f"Accepted suggestion: {sug.title[:80]}",
        )
        sug.review_status = (
            VisualSuggestion.ReviewStatus.EDITED if edited_content else VisualSuggestion.ReviewStatus.ACCEPTED
        )
        sug.applied_block_uuid = uuid.UUID(new_block["id"])
        sug.save(update_fields=["visual_content", "review_status", "applied_block_uuid", "updated_at"])
        SuggestionFeedback.objects.create(
            suggestion=sug,
            user=request.user,
            action="edited" if edited_content else "accepted",
        )
        return Response(
            {
                "suggestion": VisualSuggestionSerializer(sug).data,
                "created_block": new_block,
                "version_number": new_ver.version_number,
            }
        )


class SuggestionRejectView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, suggestion_id: str) -> Response:
        assert isinstance(request.user, User)
        sug = get_object_or_404(VisualSuggestion.objects.select_related("document"), pk=suggestion_id)
        self.check_object_permissions(request, sug)
        sug.review_status = VisualSuggestion.ReviewStatus.REJECTED
        sug.save(update_fields=["review_status", "updated_at"])
        reason = request.data.get("reason_code", "") if isinstance(request.data, dict) else ""
        SuggestionFeedback.objects.create(
            suggestion=sug, user=request.user, action="rejected", reason_code=str(reason)[:64]
        )
        return Response({"suggestion": VisualSuggestionSerializer(sug).data})


class SuggestionRegenerateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, suggestion_id: str) -> Response:
        assert isinstance(request.user, User)
        sug = get_object_or_404(VisualSuggestion.objects.select_related("document"), pk=suggestion_id)
        self.check_object_permissions(request, sug)
        doc = sug.document
        accent = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")

        if sug.visual_type == "chart":
            vc = dict(sug.visual_content)
            cur = vc.get("chart_type", "bar")
            cycle = {"bar": "horizontal_bar", "horizontal_bar": "line", "line": "bar"}
            vc["chart_type"] = cycle.get(cur, "bar")
            rendered = render_chart_assets(vc, accent_hex=accent)
            GeneratedVisual.objects.update_or_create(
                suggestion=sug,
                defaults={
                    "document": doc,
                    "visual_type": "chart",
                    "spec_json": vc,
                    "svg_storage_key": rendered.svg_storage_key,
                    "png_storage_key": rendered.png_storage_key,
                    "spec_hash": rendered.spec_hash,
                },
            )
            sug.visual_content = vc
        elif sug.visual_type in ("flowchart", "diagram", "timeline"):
            vc = dict(sug.visual_content)
            vc["direction"] = "TD" if vc.get("direction", "LR") == "LR" else "LR"
            rendered_d = render_diagram_assets(vc, accent_hex=accent)
            vc["mermaid_code"] = rendered_d.mermaid_code
            GeneratedVisual.objects.update_or_create(
                suggestion=sug,
                defaults={
                    "document": doc,
                    "visual_type": sug.visual_type,
                    "spec_json": vc,
                    "svg_storage_key": rendered_d.svg_storage_key,
                    "png_storage_key": rendered_d.png_storage_key,
                    "spec_hash": rendered_d.spec_hash,
                },
            )
            sug.visual_content = vc

        sug.save(update_fields=["visual_content", "updated_at"])
        SuggestionFeedback.objects.create(suggestion=sug, user=request.user, action="regenerated")
        return Response({"suggestion": VisualSuggestionSerializer(sug).data})


class SuggestionFeedbackView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, suggestion_id: str) -> Response:
        assert isinstance(request.user, User)
        sug = get_object_or_404(VisualSuggestion.objects.select_related("document"), pk=suggestion_id)
        self.check_object_permissions(request, sug)
        req_data = request.data if isinstance(request.data, dict) else {}
        fb = SuggestionFeedback.objects.create(
            suggestion=sug,
            user=request.user,
            action=str(req_data.get("action", "comment"))[:32],
            reason_code=str(req_data.get("reason_code", ""))[:64],
            comment=str(req_data.get("comment", ""))[:1000],
        )
        return Response({"id": str(fb.id)}, status=status.HTTP_201_CREATED)


class BulkSuggestionsActionView(APIView):
    """Accept or reject multiple suggestions in a single version commit (single undo)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    @transaction.atomic
    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        req_data = request.data if isinstance(request.data, dict) else {}
        action = req_data.get("action")
        ids = req_data.get("suggestion_ids", [])
        if action not in ("accept", "reject") or not isinstance(ids, list) or not ids:
            raise DocuPolishError(
                "Provide action ('accept' or 'reject') and suggestion_ids.",
                code="invalid_bulk_action",
            )

        sugs = list(VisualSuggestion.objects.filter(document=doc, id__in=ids, grounding_passed=True))
        if action == "reject":
            for s in sugs:
                s.review_status = VisualSuggestion.ReviewStatus.REJECTED
                s.save(update_fields=["review_status", "updated_at"])
                SuggestionFeedback.objects.create(suggestion=s, user=request.user, action="rejected")
            return Response(
                {
                    "updated_count": len(sugs),
                    "version_number": doc.current_version,
                    "created_block_ids": [],
                }
            )

        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")
        content_copy = dict(latest.content_json)
        blocks = list(content_copy.get("blocks", []))
        created_ids: list[str] = []

        for s in sugs:
            blk = _suggestion_to_block(s, doc)
            _insert_block_relative(blocks, blk, s.insertion_position)
            s.review_status = VisualSuggestion.ReviewStatus.ACCEPTED
            s.applied_block_uuid = uuid.UUID(blk["id"])
            s.save(update_fields=["review_status", "applied_block_uuid", "updated_at"])
            SuggestionFeedback.objects.create(suggestion=s, user=request.user, action="accepted")
            created_ids.append(blk["id"])

        content_copy["blocks"] = blocks
        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=doc.current_version,
            content_json=content_copy,
            kind=DocumentVersion.Kind.MANUAL_EDIT,
            summary=f"Bulk accepted {len(created_ids)} suggestions",
        )
        return Response(
            {
                "updated_count": len(created_ids),
                "version_number": new_ver.version_number,
                "created_block_ids": created_ids,
            }
        )
