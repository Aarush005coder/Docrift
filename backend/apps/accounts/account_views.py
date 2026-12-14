"""[V1] Account GDPR export, full account deletion, and guest mode conversion."""

from __future__ import annotations

import io
import json
import uuid
import zipfile
from datetime import timedelta

from django.contrib.auth import login, logout
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User, UserPreference
from apps.accounts.views import RegisterSerializer, UserSerializer
from apps.documents.models import Document
from apps.documents.services import purge_document_files
from config.exceptions import DocuPolishError


class GuestSessionCreateView(APIView):
    """[V1] Create a temporary guest account (1 doc, 24h TTL)."""

    permission_classes = [AllowAny]
    throttle_scope = "auth_register"

    def post(self, request: Request) -> Response:
        guest_email = f"guest_{uuid.uuid4().hex[:12]}@guest.docupolish.local"
        user = User.objects.create_user(
            email=guest_email,
            password=uuid.uuid4().hex,
            full_name="Guest",
            is_guest=True,
            guest_expires_at=timezone.now() + timedelta(hours=24),
        )
        UserPreference.objects.get_or_create(user=user)
        login(request, user)
        return Response({"user": UserSerializer(user).data}, status=status.HTTP_201_CREATED)


class ConvertGuestAccountView(APIView):
    """[V1] Convert an active guest session into a permanent user account."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        if not request.user.is_guest:
            raise DocuPolishError("Account is already registered.", code="not_a_guest")

        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        request.user.email = data["email"]
        request.user.full_name = data.get("full_name", "").strip()
        request.user.set_password(data["password"])
        request.user.is_guest = False
        request.user.guest_expires_at = None
        request.user.save()
        login(request, request.user)
        return Response({"user": UserSerializer(request.user).data})


class AccountDataExportView(APIView):
    """[V1] Download all user profile, preferences, documents, and versions as ZIP."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> HttpResponse:
        assert isinstance(request.user, User)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            profile_payload = UserSerializer(request.user).data
            zf.writestr("profile.json", json.dumps(profile_payload, indent=2, default=str))
            for doc in Document.objects.filter(owner=request.user):
                versions = [
                    {
                        "version_number": v.version_number,
                        "kind": v.kind,
                        "summary": v.summary,
                        "content_json": v.content_json,
                        "created_at": str(v.created_at),
                    }
                    for v in doc.versions.order_by("version_number")
                ]
                zf.writestr(
                    f"documents/{doc.id}.json",
                    json.dumps(
                        {
                            "id": str(doc.id),
                            "title": doc.title,
                            "status": doc.status,
                            "versions": versions,
                        },
                        indent=2,
                        ensure_ascii=False,
                    ),
                )
        resp = HttpResponse(buf.getvalue(), content_type="application/zip")
        resp["Content-Disposition"] = 'attachment; filename="docupolish_account_data.zip"'
        return resp


class AccountDeleteView(APIView):
    """[V1] Permanently delete user account, documents, and stored files."""

    permission_classes = [IsAuthenticated]

    def delete(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        user = request.user
        for doc in Document.objects.filter(owner=user):
            purge_document_files(doc)
        logout(request)
        user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
