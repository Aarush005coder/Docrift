"""[V1] Templates / Brand Kits CRUD and Document Health Report API."""

from __future__ import annotations

from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.documents.models import Document, Template
from apps.documents.services import ensure_default_theme
from config.permissions import IsObjectOwner
from schemas.document import DocumentContentSchema
from services.analysis.health_report import build_document_health_report


class TemplateSerializer(serializers.ModelSerializer[Template]):
    theme_slug = serializers.CharField(source="theme.slug", read_only=True)

    class Meta:
        model = Template
        fields = [
            "id",
            "name",
            "description",
            "theme_slug",
            "brand_kit_json",
            "created_at",
            "updated_at",
        ]


class TemplateListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        qs = Template.objects.filter(Q(owner=request.user) | Q(owner__isnull=True)).select_related("theme")
        return Response({"count": qs.count(), "results": TemplateSerializer(qs, many=True).data})

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        req_data = request.data if isinstance(request.data, dict) else {}
        theme = ensure_default_theme(str(req_data.get("style_key", "professional")))
        tpl = Template.objects.create(
            owner=request.user,
            name=str(req_data.get("name", "Custom Brand Kit"))[:120],
            description=str(req_data.get("description", ""))[:255],
            theme=theme,
            brand_kit_json=dict(req_data.get("brand_kit_json") or {}),
        )
        return Response({"template": TemplateSerializer(tpl).data}, status=status.HTTP_201_CREATED)


class TemplateDetailView(APIView):
    permission_classes = [IsAuthenticated, IsObjectOwner]

    def delete(self, request: Request, template_id: str) -> Response:
        tpl = get_object_or_404(Template, pk=template_id, owner=request.user)
        tpl.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DocumentHealthReportView(APIView):
    """[V1] Rule-based document health & readability check."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def get(self, request: Request, doc_id: str) -> Response:
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)
        latest = doc.versions.order_by("-version_number").first()
        if not latest:
            return Response({"word_count": 0, "issue_count": 0, "issues": []})
        parsed = DocumentContentSchema.model_validate(latest.content_json)
        return Response(build_document_health_report(parsed.blocks))
