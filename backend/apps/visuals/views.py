"""Visuals API views: uploaded assets (images), private file streaming, and suggestions."""

from __future__ import annotations

import mimetypes

from django.conf import settings
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document
from apps.visuals.models import GeneratedVisual, UploadedAsset
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from services.storage import delete_storage_key, open_storage_file, storage_exists, write_bytes
from services.validation.upload_validator import validate_and_sanitize_image


class UploadedAssetSerializer(serializers.ModelSerializer[UploadedAsset]):
    file_url = serializers.SerializerMethodField()

    class Meta:
        model = UploadedAsset
        fields = [
            "id",
            "document_id",
            "original_filename",
            "mime_type",
            "width_px",
            "height_px",
            "file_size_bytes",
            "alt_text",
            "caption",
            "exif_stripped",
            "recommended_section_block_id",
            "recommendation_reason",
            "file_url",
            "created_at",
        ]

    def get_file_url(self, obj: UploadedAsset) -> str:
        return f"/api/assets/{obj.id}/file/"


class DocumentAssetListUploadView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]
    parser_classes = [MultiPartParser, FormParser]
    throttle_scope = "upload"

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        assets = doc.assets.all()
        return Response(
            {
                "count": assets.count(),
                "results": UploadedAssetSerializer(assets, many=True).data,
            }
        )

    def post(self, request: Request, doc_id: str) -> Response:
        assert isinstance(request.user, User)
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        files = request.FILES.getlist("files") or request.FILES.getlist("file")
        if not files:
            raise DocuPolishError(
                "Please select at least one PNG, JPG, or WebP image.",
                code="missing_images",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        existing_count = doc.assets.count()
        if existing_count + len(files) > settings.MAX_IMAGES_PER_DOC:
            raise DocuPolishError(
                f"You can attach up to {settings.MAX_IMAGES_PER_DOC} images per document.",
                code="image_limit_exceeded",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        created: list[UploadedAsset] = []
        for uploaded in files:
            sanitized = validate_and_sanitize_image(uploaded.name or "image.png", uploaded.read())
            key, _ = write_bytes("assets", sanitized.extension, sanitized.data)
            asset = UploadedAsset.objects.create(
                document=doc,
                owner=request.user,
                original_filename=sanitized.filename,
                mime_type=sanitized.mime_type,
                storage_key=key,
                width_px=sanitized.width_px,
                height_px=sanitized.height_px,
                file_size_bytes=sanitized.size_bytes,
                alt_text=sanitized.filename.rsplit(".", 1)[0].replace("_", " "),
                exif_stripped=True,
            )
            created.append(asset)

        if created:
            record_activity(
                request.user,
                ActivityLog.ActivityType.IMAGE_MODIFIED,
                f"Uploaded {len(created)} image(s) to {doc.title}",
                document=doc,
                metadata={"count": len(created)},
            )
        return Response(
            {"assets": UploadedAssetSerializer(created, many=True).data},
            status=status.HTTP_201_CREATED,
        )


class AssetDetailView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def patch(self, request: Request, asset_id: str) -> Response:
        asset = get_object_or_404(UploadedAsset, pk=asset_id)
        self.check_object_permissions(request, asset)
        data = request.data if isinstance(request.data, dict) else {}
        if "alt_text" in data:
            asset.alt_text = str(data["alt_text"])[:500]
        if "caption" in data:
            asset.caption = str(data["caption"])[:500]
        asset.save(update_fields=["alt_text", "caption"])
        return Response({"asset": UploadedAssetSerializer(asset).data})

    def delete(self, request: Request, asset_id: str) -> Response:
        assert isinstance(request.user, User)
        asset = get_object_or_404(UploadedAsset, pk=asset_id)
        self.check_object_permissions(request, asset)
        doc = asset.document
        fname = asset.original_filename
        delete_storage_key(asset.storage_key)
        asset.delete()
        record_activity(
            request.user,
            ActivityLog.ActivityType.IMAGE_MODIFIED,
            f"Removed image {fname} from {doc.title}",
            document=doc,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssetFileStreamView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, asset_id: str) -> FileResponse:
        asset = get_object_or_404(UploadedAsset, pk=asset_id)
        self.check_object_permissions(request, asset)
        if not storage_exists(asset.storage_key):
            raise Http404("Asset file not found.")
        resp = FileResponse(
            open_storage_file(asset.storage_key),
            content_type=asset.mime_type or mimetypes.guess_type(asset.original_filename or asset.storage_key)[0] or "image/png",
        )
        resp["X-Content-Type-Options"] = "nosniff"
        return resp


class GeneratedVisualSvgView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, visual_id: str) -> FileResponse:
        vis = get_object_or_404(GeneratedVisual.objects.select_related("document"), pk=visual_id)
        self.check_object_permissions(request, vis)
        key = vis.svg_storage_key or vis.png_storage_key
        if not key:
            raise Http404("Visual artifact not found.")
        if not storage_exists(key):
            raise Http404("Visual artifact file missing.")
        content_type = "image/svg+xml" if key.endswith(".svg") else "image/png"
        resp = FileResponse(open_storage_file(key), content_type=content_type)
        resp["X-Content-Type-Options"] = "nosniff"
        return resp
