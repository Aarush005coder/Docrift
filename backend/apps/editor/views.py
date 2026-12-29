"""Editor API views: canonical content save (with 409 lock), blocks, and version history."""

from __future__ import annotations

import contextlib
import re
import uuid
from typing import Any

import nh3
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.activity import (
    classify_content_edit_activity,
    compute_version_diff,
    mark_document_opened,
    record_activity,
)
from apps.documents.models import ActivityLog, Document, DocumentVersion
from apps.documents.services import save_document_version
from apps.documents.views import DocumentThemeSerializer
from apps.visuals.models import GeneratedVisual
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from schemas.document import DocumentBlockSchema
from services.chart_generation.renderer import render_chart_assets
from services.diagram_generation.renderer import render_diagram_assets
from services.document_generation.auto_enhancer import apply_audience_formatting
from services.extraction.import_report import sanitize_import_report_for_client


class DocumentVersionMetaSerializer(serializers.ModelSerializer[DocumentVersion]):
    block_count = serializers.SerializerMethodField()
    diff_summary = serializers.SerializerMethodField()
    document_title = serializers.SerializerMethodField()

    class Meta:
        model = DocumentVersion
        fields = [
            "id",
            "version_number",
            "kind",
            "summary",
            "content_hash",
            "block_count",
            "document_title",
            "diff_summary",
            "created_at",
        ]

    def get_block_count(self, obj: DocumentVersion) -> int:
        blocks = obj.content_json.get("blocks", []) if isinstance(obj.content_json, dict) else []
        return len(blocks) if isinstance(blocks, list) else 0

    def get_document_title(self, obj: DocumentVersion) -> str:
        if isinstance(obj.content_json, dict) and obj.content_json.get("title"):
            return str(obj.content_json["title"])
        return obj.document.title

    def get_diff_summary(self, obj: DocumentVersion) -> str:
        prev_map = self.context.get("prev_by_num")
        if not isinstance(prev_map, dict):
            return obj.summary or ""
        prev = prev_map.get(obj.version_number - 1)
        if not prev:
            return "Initial extracted version" if obj.version_number == 1 else (obj.summary or "")
        return str(compute_version_diff(prev.content_json, obj.content_json)["summary_text"])


_SAFE_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_SAFE_FONT_RE = re.compile(r"^[A-Za-z0-9 _-]{1,64}$")


def _clean_hex(val: Any) -> str | None:
    s = str(val or "").strip()
    return s.upper() if _SAFE_HEX_RE.match(s) else None


def _sanitize_meta(raw_meta: Any) -> dict[str, Any]:
    if not isinstance(raw_meta, dict):
        return {}
    cleaned_meta = dict(raw_meta)

    if isinstance(raw_meta.get("rich_runs"), list):
        safe_runs: list[dict[str, Any]] = []
        for raw_run in raw_meta["rich_runs"][:400]:
            if not isinstance(raw_run, dict):
                continue
            txt = raw_run.get("text")
            if not isinstance(txt, str):
                continue
            run: dict[str, Any] = {"text": nh3.clean(txt, tags=set())}
            for flag in ("bold", "italic", "underline", "strike", "superscript", "subscript"):
                if raw_run.get(flag):
                    run[flag] = True
            font = str(raw_run.get("font_family") or "").strip()
            if font and _SAFE_FONT_RE.match(font):
                run["font_family"] = font
            if raw_run.get("font_size_pt") is not None:
                try:
                    sz = float(raw_run["font_size_pt"])
                    run["font_size_pt"] = max(6.0, min(96.0, round(sz, 1)))
                except (TypeError, ValueError):
                    pass
            if raw_run.get("font_weight") is not None:
                try:
                    wt = int(raw_run["font_weight"])
                    run["font_weight"] = max(100, min(900, wt))
                except (TypeError, ValueError):
                    pass
            color = _clean_hex(raw_run.get("color"))
            if color:
                run["color"] = color
            hl = _clean_hex(raw_run.get("highlight"))
            if hl:
                run["highlight"] = hl
            safe_runs.append(run)
        cleaned_meta["rich_runs"] = safe_runs

    if isinstance(raw_meta.get("paragraph_format"), dict):
        pf = raw_meta["paragraph_format"]
        safe_pf: dict[str, Any] = {}
        if pf.get("align") in ("left", "center", "right", "justify"):
            safe_pf["align"] = pf["align"]
        if pf.get("direction") in ("ltr", "rtl"):
            safe_pf["direction"] = pf["direction"]
        if pf.get("semantic_role") in (
            "normal",
            "title",
            "subtitle",
            "h1",
            "h2",
            "h3",
            "h4",
            "caption",
            "quote",
            "callout",
        ):
            safe_pf["semantic_role"] = pf["semantic_role"]
        for num_key, lo, hi in (
            ("line_spacing", 0.8, 3.0),
            ("space_before_pt", 0.0, 120.0),
            ("space_after_pt", 0.0, 120.0),
            ("indent_left_pt", 0.0, 240.0),
            ("indent_right_pt", 0.0, 240.0),
            ("first_line_indent_pt", -72.0, 144.0),
        ):
            if pf.get(num_key) is not None:
                try:
                    val = float(pf[num_key])
                    safe_pf[num_key] = max(lo, min(hi, round(val, 2)))
                except (TypeError, ValueError):
                    pass
        if isinstance(pf.get("item_levels"), list):
            safe_pf["item_levels"] = [
                max(0, min(4, int(lvl)))
                for lvl in pf["item_levels"][:200]
                if isinstance(lvl, (int, float))
            ]
        cleaned_meta["paragraph_format"] = safe_pf

    if isinstance(raw_meta.get("element_style"), dict):
        es = raw_meta["element_style"]
        safe_es: dict[str, Any] = {}
        if es.get("align") in ("left", "center", "right"):
            safe_es["align"] = es["align"]
        if es.get("table_cell_align") in ("left", "center", "right"):
            safe_es["table_cell_align"] = es["table_cell_align"]
        if es.get("table_border_style") in ("grid", "horizontal", "minimal"):
            safe_es["table_border_style"] = es["table_border_style"]
        if isinstance(es.get("lock_aspect"), bool):
            safe_es["lock_aspect"] = es["lock_aspect"]
        if es.get("height_px") is not None:
            with contextlib.suppress(TypeError, ValueError):
                safe_es["height_px"] = max(60, min(800, int(es["height_px"])))
        cleaned_meta["element_style"] = safe_es

    return cleaned_meta


def _sanitize_block_text(block: dict[str, Any]) -> dict[str, Any]:
    cleaned = dict(block)
    if "text" in cleaned and isinstance(cleaned["text"], str):
        cleaned["text"] = nh3.clean(cleaned["text"], tags=set())
    if "caption" in cleaned and isinstance(cleaned["caption"], str):
        cleaned["caption"] = nh3.clean(cleaned["caption"], tags=set())
    if "alt_text" in cleaned and isinstance(cleaned["alt_text"], str):
        cleaned["alt_text"] = nh3.clean(cleaned["alt_text"], tags=set())
    if "meta" in cleaned:
        cleaned["meta"] = _sanitize_meta(cleaned["meta"])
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

        # Auto-upgrade pre-existing un-structured documents once when opened,
        # without ever touching documents that already have manual edits or heading_styles.
        prefs = doc.preferences_json if isinstance(doc.preferences_json, dict) else {}
        fmt_cfg = prefs.get("formatting_settings") if isinstance(prefs.get("formatting_settings"), dict) else {}
        has_structured_styles = bool(isinstance(fmt_cfg.get("heading_styles"), dict) and fmt_cfg["heading_styles"])
        has_manual_edits = doc.versions.filter(kind=DocumentVersion.Kind.MANUAL_EDIT).exists()
        if not has_structured_styles and not has_manual_edits and isinstance(latest.content_json, dict):
            raw_blocks = latest.content_json.get("blocks", [])
            if isinstance(raw_blocks, list) and raw_blocks:
                parsed_blocks = [DocumentBlockSchema.model_validate(b) for b in raw_blocks]
                formatted_blocks, _ = apply_audience_formatting(doc, parsed_blocks)
                latest.content_json = {**latest.content_json, "blocks": formatted_blocks}
                latest.save(update_fields=["content_json"])
                doc.refresh_from_db()

        mark_document_opened(doc)

        payload: dict[str, Any] = {
            "document_id": str(doc.id),
            "title": doc.title,
            "version_number": latest.version_number,
            "last_opened_at": doc.last_opened_at.isoformat() if doc.last_opened_at else None,
            "updated_at": doc.updated_at.isoformat(),
            "content_json": latest.content_json,
            "import_report": sanitize_import_report_for_client(latest.import_report_json),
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

        # Re-render any chart/diagram block whose spec changed or lacks visual_id;
        # never automatically overwrite an already confirmed visual unless its spec changed.
        for b in blocks:
            if b.get("type") in ("chart", "flowchart", "diagram", "timeline") and b.get("visual_spec"):
                existing_id = b.get("visual_id")
                needs_render = not existing_id
                if existing_id:
                    gv = GeneratedVisual.objects.filter(pk=existing_id, document=doc).first()
                    if not gv or gv.spec_json != b.get("visual_spec"):
                        # Confirmed visual spec kept intact when stored visual exists; only re-render unconfirmed edits
                        needs_render = not (bool(b.get("is_confirmed")) and bool(gv))
                if needs_render:
                    try:
                        _sync_block_visual(b, doc)
                        b["render_status"] = "ready"
                    except Exception:
                        b["render_status"] = "failed"

        raw_content["blocks"] = blocks
        summary = str(req_data.get("summary") or "Autosave edit")[:255]
        prev_ver = doc.versions.filter(version_number=doc.current_version).first()
        prev_blocks = list((prev_ver.content_json or {}).get("blocks", [])) if prev_ver else []

        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=raw_content,
            kind=DocumentVersion.Kind.MANUAL_EDIT,
            summary=summary,
        )
        act_type = classify_content_edit_activity(prev_blocks, blocks, summary)
        record_activity(
            request.user,
            act_type,
            f"{summary} on {doc.title}",
            document=doc,
            metadata={"version_number": new_ver.version_number, "summary": summary},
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
        act_type = classify_content_edit_activity([], [validated_blk], str(validated_blk["type"]))
        record_activity(
            request.user,
            act_type,
            f"Added {validated_blk['type']} to {doc.title}",
            document=doc,
            metadata={"version_number": new_ver.version_number, "block_type": str(validated_blk["type"])},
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
        act_type = classify_content_edit_activity([], [validated], str(validated["type"]))
        record_activity(
            request.user,
            act_type,
            f"Updated {validated['type']} in {doc.title}",
            document=doc,
            metadata={"version_number": new_ver.version_number, "block_type": str(validated["type"])},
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
        record_activity(
            request.user,
            ActivityLog.ActivityType.TEXT_EDITED,
            f"Removed block from {doc.title}",
            document=doc,
            metadata={"version_number": new_ver.version_number},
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
        rows = list(page if page is not None else qs)
        needed_prev_nums = [max(1, r.version_number - 1) for r in rows if r.version_number > 1]
        prev_versions = (
            doc.versions.filter(version_number__in=needed_prev_nums) if needed_prev_nums else []
        )
        prev_by_num = {pv.version_number: pv for pv in prev_versions}
        data = DocumentVersionMetaSerializer(rows, many=True, context={"prev_by_num": prev_by_num}).data
        if page is not None:
            return paginator.get_paginated_response(data)
        return Response({"count": qs.count(), "results": data})


class DocumentVersionDetailView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str, version_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        target_ver = get_object_or_404(DocumentVersion, pk=version_id, document=doc)
        prev_ver = doc.versions.filter(version_number=target_ver.version_number - 1).first()
        current_ver = doc.versions.filter(version_number=doc.current_version).first()
        prev_map = {prev_ver.version_number: prev_ver} if prev_ver else {}
        return Response(
            {
                "version": DocumentVersionMetaSerializer(
                    target_ver, context={"prev_by_num": prev_map}
                ).data,
                "content_json": target_ver.content_json,
                "diff_from_previous": (
                    compute_version_diff(prev_ver.content_json, target_ver.content_json)
                    if prev_ver
                    else None
                ),
                "diff_vs_current": (
                    compute_version_diff(target_ver.content_json, current_ver.content_json)
                    if current_ver
                    else None
                ),
            }
        )


class DocumentVersionRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    @transaction.atomic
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
        mark_document_opened(doc)
        record_activity(
            request.user,
            ActivityLog.ActivityType.DOCUMENT_RESTORED,
            f"Restored '{doc.title}' to v{target_ver.version_number} (saved as v{restored.version_number})",
            document=doc,
            metadata={
                "restored_from_version": target_ver.version_number,
                "new_version_number": restored.version_number,
            },
        )
        return Response(
            {
                "version_number": restored.version_number,
                "restored_from_version": target_ver.version_number,
                "saved_at": restored.created_at,
                "content_json": restored.content_json,
            }
        )
