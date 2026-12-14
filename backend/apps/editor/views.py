"""Editor API views: canonical content save (with 409 lock), blocks, and version history."""

from __future__ import annotations

import uuid
from typing import Any

import nh3
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document, DocumentVersion
from apps.documents.services import save_document_version
from apps.documents.views import DocumentThemeSerializer
from apps.visuals.models import GeneratedVisual
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from schemas.document import DocumentBlockSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets


class DocumentVersionMetaSerializer(serializers.ModelSerializer[DocumentVersion]):
    class Meta:
        model = DocumentVersion
        fields = [
            "id",
            "version_number",
            "kind",
            "summary",
            "content_hash",
            "created_at",
        ]


def _sanitize_block_text(block: dict[str, Any]) -> dict[str, Any]:
    cleaned = dict(block)
    if "text" in cleaned and isinstance(cleaned["text"], str):
        cleaned["text"] = nh3.clean(cleaned["text"], tags=set())
    if "caption" in cleaned and isinstance(cleaned["caption"], str):
        cleaned["caption"] = nh3.clean(cleaned["caption"], tags=set())
    if "alt_text" in cleaned and isinstance(cleaned["alt_text"], str):
        cleaned["alt_text"] = nh3.clean(cleaned["alt_text"], tags=set())
    return cleaned


def _sync_block_visual(block: dict[str, Any], doc: Document) -> dict[str, Any]:
    """Ensure chart/diagram blocks have up-to-date server-rendered SVG & PNG assets."""
    btype = block.get("type")
    spec = block.get("visual_spec") or {}
    accent = str((doc.preferences_json or {}).get("accent_color") or "#3525CD")

    if btype == "chart" and spec:
        rendered = render_chart_assets(spec, accent_hex=accent)
        gv = GeneratedVisual.objects.create(
            document=doc,
            visual_type="chart",
            spec_json=spec,
            svg_storage_key=rendered.svg_storage_key,
            png_storage_key=rendered.png_storage_key,
            spec_hash=rendered.spec_hash,
        )
        block["visual_id"] = str(gv.id)
    elif btype in ("flowchart", "diagram", "timeline") and spec:
        rendered_d = render_diagram_assets(spec, accent_hex=accent)
        spec_with_mmd = {**spec, "mermaid_code": rendered_d.mermaid_code}
        gv = GeneratedVisual.objects.create(
            document=doc,
            visual_type=str(btype),
            spec_json=spec_with_mmd,
            svg_storage_key=rendered_d.svg_storage_key,
            png_storage_key=rendered_d.png_storage_key,
            spec_hash=rendered_d.spec_hash,
        )
        block["visual_id"] = str(gv.id)
        block["visual_spec"] = spec_with_mmd
    return block


class DocumentContentView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document.objects.select_related("theme"), pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no extracted content yet.", code="no_content")

        payload: dict[str, Any] = {
            "document_id": str(doc.id),
            "title": doc.title,
            "version_number": latest.version_number,
            "content_json": latest.content_json,
            "import_report": latest.import_report_json,
            "theme": DocumentThemeSerializer(doc.theme).data if doc.theme else None,
            "preferences": doc.preferences_json,
        }
        if request.query_params.get("include_original") == "true":
            orig = doc.versions.filter(version_number=1).first()
            payload["original_content_json"] = orig.content_json if orig else latest.content_json
        return Response(payload)

    def put(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        req_data = request.data if isinstance(request.data, dict) else {}
        if "version_number" not in req_data or "content_json" not in req_data:
            raise DocuPolishError(
                "Both version_number and content_json are required to save.",
                code="invalid_save_payload",
            )

        expected_version = int(req_data["version_number"])
        raw_content = dict(req_data["content_json"])
        blocks = [_sanitize_block_text(b) for b in raw_content.get("blocks", [])]

        # Re-render any chart/diagram block whose spec changed or lacks visual_id
        for b in blocks:
            if b.get("type") in ("chart", "flowchart", "diagram", "timeline") and b.get("visual_spec"):
                existing_id = b.get("visual_id")
                needs_render = not existing_id
                if existing_id:
                    gv = GeneratedVisual.objects.filter(pk=existing_id, document=doc).first()
                    if not gv or gv.spec_json != b.get("visual_spec"):
                        needs_render = True
                if needs_render:
                    _sync_block_visual(b, doc)

        raw_content["blocks"] = blocks
        summary = str(req_data.get("summary") or "Autosave edit")[:255]
        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=raw_content,
            kind=DocumentVersion.Kind.MANUAL_EDIT,
            summary=summary,
        )
        return Response(
            {
                "version_number": new_ver.version_number,
                "content_hash": new_ver.content_hash,
                "saved_at": new_ver.created_at,
                "content_json": new_ver.content_json,
            }
        )


class DocumentBlockCreateView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        req_data = request.data if isinstance(request.data, dict) else {}
        expected_version = int(req_data.get("version_number", doc.current_version))
        raw_blk = _sanitize_block_text(dict(req_data.get("block", {})))
        raw_blk.setdefault("id", str(uuid.uuid4()))
        raw_blk.setdefault("origin", "user")
        validated_blk = DocumentBlockSchema.model_validate(raw_blk).model_dump()
        _sync_block_visual(validated_blk, doc)

        content_copy = dict(latest.content_json)
        blocks = list(content_copy.get("blocks", []))
        pos = req_data.get("position")
        if isinstance(pos, int) and 0 <= pos <= len(blocks):
            blocks.insert(pos, validated_blk)
        else:
            blocks.append(validated_blk)
        content_copy["blocks"] = blocks

        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=content_copy,
            summary=f"Inserted {validated_blk['type']} block",
        )
        return Response(
            {"block": validated_blk, "version_number": new_ver.version_number},
            status=status.HTTP_201_CREATED,
        )


class DocumentBlockDetailView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def patch(self, request: Request, doc_id: str, block_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        req_data = request.data if isinstance(request.data, dict) else {}
        expected_version = int(req_data.get("version_number", doc.current_version))
        patch = _sanitize_block_text(dict(req_data.get("patch", {})))
        content_copy = dict(latest.content_json)
        blocks = list(content_copy.get("blocks", []))
        target_idx = next((i for i, b in enumerate(blocks) if b.get("id") == block_id), None)
        if target_idx is None:
            raise DocuPolishError("Block not found.", code="block_not_found", status_code=404)

        updated = dict(blocks[target_idx])
        updated.update(patch)
        updated["id"] = block_id
        validated = DocumentBlockSchema.model_validate(updated).model_dump()
        if "visual_spec" in patch:
            _sync_block_visual(validated, doc)
        blocks[target_idx] = validated
        content_copy["blocks"] = blocks

        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=content_copy,
            summary=f"Updated {validated['type']} block",
        )
        return Response({"block": validated, "version_number": new_ver.version_number})

    def delete(self, request: Request, doc_id: str, block_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        ver_param = request.query_params.get("version_number")
        expected_version = int(ver_param) if ver_param else doc.current_version
        content_copy = dict(latest.content_json)
        blocks = [b for b in content_copy.get("blocks", []) if b.get("id") != block_id]
        if len(blocks) == len(content_copy.get("blocks", [])):
            raise DocuPolishError("Block not found.", code="block_not_found", status_code=404)
        content_copy["blocks"] = blocks

        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=content_copy,
            summary="Removed block",
        )
        return Response({"version_number": new_ver.version_number})


class DocumentVersionsListView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        from rest_framework.pagination import PageNumberPagination

        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        qs = doc.versions.order_by("-version_number")
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        data = DocumentVersionMetaSerializer(page if page is not None else qs, many=True).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return Response({"count": qs.count(), "results": data})


class DocumentVersionRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str, version_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        target_ver = get_object_or_404(DocumentVersion, pk=version_id, document=doc)
        restored = save_document_version(
            doc,
            request.user,
            expected_version=doc.current_version,
            content_json=target_ver.content_json,
            kind=DocumentVersion.Kind.RESTORE,
            summary=f"Restored version {target_ver.version_number}",
        )
        return Response(
            {
                "version_number": restored.version_number,
                "content_json": restored.content_json,
            }
        )
