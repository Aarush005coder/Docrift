"""Settings API views for Profile, Avatar, Password/Security, and Data Management."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

from django.conf import settings
from django.contrib.auth import logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError
from django.http import HttpResponse
from django.utils import timezone
from PIL import Image, ImageOps
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.views import UserSerializer
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document
from apps.documents.services import purge_document_files
from config.exceptions import DocuPolishError
from services.storage import delete_storage_key, read_bytes, storage_exists, storage_size, write_bytes

MAX_AVATAR_BYTES = 2 * 1024 * 1024


class ProfileUpdateSerializer(serializers.Serializer[dict[str, Any]]):
    full_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    email = serializers.EmailField(required=False)
    current_password = serializers.CharField(required=False, allow_blank=True, write_only=True)


class ChangePasswordSerializer(serializers.Serializer[dict[str, str]]):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=10)
    confirm_password = serializers.CharField(write_only=True, min_length=10)

    def validate_new_password(self, value: str) -> str:
        try:
            validate_password(value)
        except ValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value


class BatchDeleteDocsSerializer(serializers.Serializer[dict[str, Any]]):
    document_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=50,
    )
    permanent = serializers.BooleanField(default=False)


class ProfileSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        return Response({"profile": UserSerializer(request.user).data})

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        user = request.user
        serializer = ProfileUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        updated_fields: list[str] = ["updated_at"]
        if "full_name" in data:
            cleaned_name = str(data["full_name"]).strip()
            if len(cleaned_name) > 150:
                raise DocuPolishError("Display name must be 150 characters or fewer.", code="invalid_name")
            user.full_name = cleaned_name
            updated_fields.append("full_name")

        if "email" in data:
            next_email = str(data["email"]).strip().lower()
            if next_email != user.email:
                pwd = str(data.get("current_password") or "")
                if not pwd or not user.check_password(pwd):
                    raise DocuPolishError(
                        "Please enter your current password to change your email address.",
                        code="password_required_for_email",
                        status_code=status.HTTP_403_FORBIDDEN,
                    )
                if User.objects.filter(email=next_email).exclude(pk=user.pk).exists():
                    raise DocuPolishError(
                        "Another account is already using that email address.",
                        code="email_in_use",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                user.email = next_email
                updated_fields.append("email")

        user.save(update_fields=updated_fields)
        record_activity(
            user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated account profile details",
            metadata={"section": "profile"},
        )
        return Response({"profile": UserSerializer(user).data})


class ProfileAvatarView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request: Request) -> HttpResponse:
        assert isinstance(request.user, User)
        key = request.user.avatar_storage_key
        if not key:
            raise DocuPolishError("No profile photo uploaded.", code="avatar_not_found", status_code=404)
        if not storage_exists(key):
            raise DocuPolishError("Profile photo file is missing.", code="avatar_not_found", status_code=404)
        resp = HttpResponse(read_bytes(key), content_type="image/png")
        resp["Cache-Control"] = "private, max-age=300"
        return resp

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        uploaded = request.FILES.get("avatar") or request.FILES.get("file")
        if not uploaded:
            raise DocuPolishError("Please select an image file to upload.", code="missing_file")
        raw = uploaded.read(MAX_AVATAR_BYTES + 1)
        if len(raw) > MAX_AVATAR_BYTES:
            raise DocuPolishError("Profile photo must be 2 MB or smaller.", code="avatar_too_large")
        try:
            with Image.open(io.BytesIO(raw)) as img:
                transposed = ImageOps.exif_transpose(img)
                rgb = transposed.convert("RGBA" if transposed.mode in ("RGBA", "LA", "P") else "RGB")
                rgb.thumbnail((512, 512), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                rgb.save(out, format="PNG", optimize=True)
                clean_png = out.getvalue()
        except Exception as exc:
            raise DocuPolishError(
                "Unsupported or unreadable image file. Use PNG, JPG, or WebP.",
                code="invalid_avatar",
            ) from exc

        old_key = request.user.avatar_storage_key
        new_key, _ = write_bytes("assets", ".png", clean_png)
        request.user.avatar_storage_key = new_key
        request.user.save(update_fields=["avatar_storage_key", "updated_at"])
        if old_key:
            delete_storage_key(old_key)
        return Response({"profile": UserSerializer(request.user).data}, status=status.HTTP_200_OK)

    def delete(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        old_key = request.user.avatar_storage_key
        request.user.avatar_storage_key = ""
        request.user.save(update_fields=["avatar_storage_key", "updated_at"])
        if old_key:
            delete_storage_key(old_key)
        return Response({"profile": UserSerializer(request.user).data})


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if data["new_password"] != data["confirm_password"]:
            raise DocuPolishError(
                "New password and confirmation do not match.",
                code="password_mismatch",
            )
        if not request.user.check_password(data["current_password"]):
            raise DocuPolishError(
                "Your current password is incorrect.",
                code="invalid_current_password",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        request.user.set_password(data["new_password"])
        request.user.last_password_changed_at = timezone.now()
        request.user.save(update_fields=["password", "last_password_changed_at", "updated_at"])
        update_session_auth_hash(request._request, request.user)
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated account password",
            metadata={"section": "security"},
        )
        return Response(
            {
                "message": "Password updated securely.",
                "last_password_changed_at": request.user.last_password_changed_at.isoformat(),
            }
        )


class LogoutAllSessionsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        include_current = bool(
            isinstance(request.data, dict) and request.data.get("include_current")
        )
        current_key = request.session.session_key
        user_id_str = str(request.user.pk)
        revoked = 0

        for sess in Session.objects.filter(expire_date__gte=timezone.now()):
            try:
                decoded = sess.get_decoded()
            except Exception:
                continue
            if str(decoded.get("_auth_user_id") or "") == user_id_str:
                if sess.session_key == current_key and not include_current:
                    continue
                sess.delete()
                revoked += 1

        if include_current:
            logout(request)

        return Response(
            {
                "sessions_revoked": revoked,
                "signed_out_current": include_current,
            }
        )


def _safe_file_size(storage_key: str) -> int:
    return storage_size(storage_key)


class DataUsageSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        docs = list(
            Document.objects.filter(owner=request.user).order_by("-updated_at")
        )
        total_bytes = _safe_file_size(request.user.avatar_storage_key)
        doc_rows: list[dict[str, Any]] = []

        for doc in docs:
            doc_bytes = _safe_file_size(doc.original_storage_key)
            for asset in doc.assets.all():
                doc_bytes += _safe_file_size(asset.storage_key)
            for vis in doc.generated_visuals.all():
                doc_bytes += _safe_file_size(vis.svg_storage_key)
                doc_bytes += _safe_file_size(vis.png_storage_key)
            for exp in doc.export_jobs.all():
                doc_bytes += _safe_file_size(exp.output_storage_key)
            total_bytes += doc_bytes
            doc_rows.append(
                {
                    "id": str(doc.id),
                    "title": doc.title,
                    "original_filename": doc.original_filename,
                    "status": doc.status,
                    "deleted_at": doc.deleted_at.isoformat() if doc.deleted_at else None,
                    "storage_bytes": doc_bytes,
                    "updated_at": doc.updated_at.isoformat(),
                }
            )

        temp_dir = Path(settings.STORAGE_ROOT) / "temp"
        temp_bytes = 0
        temp_files = 0
        if temp_dir.exists():
            for p in temp_dir.rglob("*"):
                if p.is_file():
                    temp_files += 1
                    temp_bytes += p.stat().st_size

        active_count = sum(1 for d in docs if d.deleted_at is None)
        trashed_count = sum(1 for d in docs if d.deleted_at is not None)
        return Response(
            {
                "total_documents": active_count,
                "trashed_documents": trashed_count,
                "storage_bytes": total_bytes,
                "temp_files_count": temp_files,
                "temp_files_bytes": temp_bytes,
                "retention_policy": (
                    "Soft-deleted documents remain recoverable in Trash for 30 days before permanent purge. "
                    "Temporary conversion files in storage/temp can be cleared without affecting your "
                    "originals, uploaded assets, or completed exports."
                ),
                "documents": doc_rows[:50],
            }
        )


class ClearTempFilesView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        temp_dir = (Path(settings.STORAGE_ROOT) / "temp").resolve()
        removed_files = 0
        reclaimed_bytes = 0
        if temp_dir.exists():
            for p in list(temp_dir.rglob("*")):
                if p.is_file():
                    try:
                        sz = p.stat().st_size
                        p.unlink(missing_ok=True)
                        removed_files += 1
                        reclaimed_bytes += sz
                    except OSError:
                        pass
        return Response(
            {
                "removed_files": removed_files,
                "reclaimed_bytes": reclaimed_bytes,
            }
        )


class DeleteDocumentsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        serializer = BatchDeleteDocsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = [str(uid) for uid in serializer.validated_data["document_ids"]]
        permanent = bool(serializer.validated_data["permanent"])

        owned_docs = list(Document.objects.filter(owner=request.user, pk__in=ids))
        if len(owned_docs) != len(set(ids)):
            raise DocuPolishError(
                "One or more selected documents were not found or belong to another user.",
                code="forbidden_or_missing",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        deleted_count = 0
        for doc in owned_docs:
            if permanent:
                purge_document_files(doc)
                doc.delete()
            else:
                doc.deleted_at = timezone.now()
                doc.save(update_fields=["deleted_at", "updated_at"])
            deleted_count += 1

        return Response({"deleted_count": deleted_count, "permanent": permanent})
