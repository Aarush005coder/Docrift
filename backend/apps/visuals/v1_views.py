"""[V1] Image crop/rotate and visual type conversion (table <-> chart, list <-> flowchart)."""

from __future__ import annotations

import io
import re
import uuid
from typing import Any

from django.shortcuts import get_object_or_404
from PIL import Image
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document
from apps.documents.services import save_document_version
from apps.editor.views import _sync_block_visual
from apps.visuals.models import UploadedAsset
from apps.visuals.views import UploadedAssetSerializer
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from services.storage import delete_storage_key, read_bytes, storage_exists, write_bytes


class AssetTransformView(APIView):
    """[V1] Basic crop and rotate (90/180/270 deg) for UploadedAsset."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, asset_id: str) -> Response:
        asset = get_object_or_404(UploadedAsset, pk=asset_id)
        self.check_object_permissions(request, asset)
        req_data = request.data if isinstance(request.data, dict) else {}

        if not storage_exists(asset.storage_key):
            raise DocuPolishError("Asset file not found.", code="asset_missing", status_code=404)

        rotate_deg = int(req_data.get("rotate_deg", 0)) % 360
        crop = req_data.get("crop")  # optional {x, y, width, height} in normalized 0..1

        with Image.open(io.BytesIO(read_bytes(asset.storage_key))) as img:
            out_img = img.copy()
            if isinstance(crop, dict):
                w, h = out_img.size
                left = max(0, int(float(crop.get("x", 0)) * w))
                top = max(0, int(float(crop.get("y", 0)) * h))
                right = min(w, left + int(float(crop.get("width", 1)) * w))
                bottom = min(h, top + int(float(crop.get("height", 1)) * h))
                if right - left >= 16 and bottom - top >= 16:
                    out_img = out_img.crop((left, top, right, bottom))
            if rotate_deg in (90, 180, 270):
                out_img = out_img.rotate(-rotate_deg, expand=True)

            out_buf = io.BytesIO()
            fmt = "PNG" if asset.mime_type == "image/png" else "JPEG"
            ext = ".png" if fmt == "PNG" else ".jpg"
            if fmt == "JPEG" and out_img.mode != "RGB":
                out_img = out_img.convert("RGB")
            out_img.save(out_buf, format=fmt, quality=90)
            new_bytes = out_buf.getvalue()
            new_w, new_h = out_img.size

        old_key = asset.storage_key
        new_key, _ = write_bytes("assets", ext, new_bytes)
        asset.storage_key = new_key
        asset.width_px = new_w
        asset.height_px = new_h
        asset.file_size_bytes = len(new_bytes)
        asset.save()
        delete_storage_key(old_key)
        return Response({"asset": UploadedAssetSerializer(asset).data})


class BlockConvertVisualView(APIView):
    """[V1] Convert a block between compatible visual types (table<->chart, list<->flowchart)."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request, doc_id: str, block_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            raise DocuPolishError("Document has no content.", code="no_content")

        req_data = request.data if isinstance(request.data, dict) else {}
        target_type = str(req_data.get("target_type", ""))
        expected_version = int(req_data.get("version_number", doc.current_version))

        content_copy = dict(latest.content_json)
        blocks = list(content_copy.get("blocks", []))
        idx = next((i for i, b in enumerate(blocks) if b.get("id") == block_id), None)
        if idx is None:
            raise DocuPolishError("Block not found.", code="block_not_found", status_code=404)

        blk = dict(blocks[idx])
        cur_type = blk.get("type")
        converted: dict[str, Any] | None = None

        if cur_type == "table" and target_type == "chart":
            rows = blk.get("rows") or []
            labels: list[str] = []
            values: list[float] = []
            for r in rows[1:]:
                if len(r) >= 2:
                    m = re.search(r"(\d+(?:\.\d+)?)", str(r[1]).replace(",", ""))
                    if m:
                        labels.append(str(r[0])[:30])
                        values.append(float(m.group(1)))
            if len(labels) < 1:
                raise DocuPolishError("Table needs numeric values to convert to a chart.")
            converted = {
                "id": blk["id"],
                "type": "chart",
                "text": blk.get("text") or "Converted Chart",
                "caption": f"Chart — {blk.get('text') or 'Table Data'}",
                "alt_text": blk.get("text") or "Converted Chart",
                "origin": "user",
                "visual_spec": {
                    "chart_type": "bar",
                    "title": blk.get("text") or "Converted Chart",
                    "labels": labels,
                    "series": [{"name": rows[0][1] if rows and len(rows[0]) > 1 else "Value", "values": values}],
                },
            }
        elif cur_type == "chart" and target_type == "table":
            spec = blk.get("visual_spec") or {}
            labels = list(spec.get("labels") or [])
            series = list(spec.get("series") or [])
            rows = [["Item", *(s.get("name", "Value") for s in series)]]
            for i, lbl in enumerate(labels):
                rows.append(
                    [str(lbl), *(str(s.get("values", [])[i] if i < len(s.get("values", [])) else "") for s in series)]
                )
            converted = {
                "id": blk["id"],
                "type": "table",
                "text": blk.get("text") or "Converted Table",
                "rows": rows,
                "has_header": True,
                "origin": "user",
            }
        elif cur_type in ("bullet_list", "numbered_list") and target_type == "flowchart":
            items = [str(it).strip() for it in (blk.get("items") or []) if str(it).strip()]
            if len(items) < 2:
                raise DocuPolishError("List needs at least 2 items to convert to a flowchart.")
            nodes = [{"id": f"N{i + 1}", "label": it[:70]} for i, it in enumerate(items[:8])]
            edges = [{"source": f"N{i + 1}", "target": f"N{i + 2}", "label": ""} for i in range(len(nodes) - 1)]
            converted = {
                "id": blk["id"],
                "type": "flowchart",
                "text": "Process Flowchart",
                "caption": "Diagram — Process Flowchart",
                "alt_text": "Process Flowchart",
                "origin": "user",
                "visual_spec": {
                    "diagram_kind": "flowchart",
                    "title": "Process Flowchart",
                    "direction": "LR",
                    "nodes": nodes,
                    "edges": edges,
                },
            }
        elif cur_type in ("flowchart", "diagram", "timeline") and target_type in ("bullet_list", "numbered_list"):
            spec = blk.get("visual_spec") or {}
            items = [str(n.get("label", "")) for n in (spec.get("nodes") or []) if n.get("label")]
            converted = {
                "id": blk["id"],
                "type": target_type,
                "text": "",
                "items": items or [blk.get("text") or "Step"],
                "origin": "user",
            }
        else:
            raise DocuPolishError(
                f"Cannot convert '{cur_type}' to '{target_type}'.",
                code="unsupported_conversion",
            )

        if not converted.get("id"):
            converted["id"] = str(uuid.uuid4())
        _sync_block_visual(converted, doc)
        blocks[idx] = converted
        content_copy["blocks"] = blocks
        new_ver = save_document_version(
            doc,
            request.user,
            expected_version=expected_version,
            content_json=content_copy,
            summary=f"Converted {cur_type} to {target_type}",
        )
        return Response({"block": converted, "version_number": new_ver.version_number})
