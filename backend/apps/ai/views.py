"""Settings API views for AI privacy/consent, preferences, and daily usage."""

from __future__ import annotations

from django.conf import settings
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import ConsentRecord, User, UserPreference
from apps.accounts.views import UserPreferenceSerializer
from apps.ai.models import UsageRecord
from config.exceptions import DocuPolishError
from providers.ollama import OllamaProvider
from providers.openrouter import APPROVED_FREE_MODELS


class AISettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        latest_consent = (
            ConsentRecord.objects.filter(user=request.user, consent_type="cloud_ai_processing")
            .order_by("-granted_at")
            .first()
        )
        consent_granted = bool(latest_consent and latest_consent.granted and latest_consent.revoked_at is None)
        ollama_models = OllamaProvider().list_installed_models()
        return Response(
            {
                "ai_mode": prefs.ai_mode,
                "consent_granted": consent_granted,
                "consent_text": ConsentRecord.POLICY_SUMMARY,
                "consent_version": ConsentRecord.CONSENT_TEXT_VERSION,
                "ollama_enabled": bool(settings.OLLAMA_ENABLED),
                "ollama_installed_models": ollama_models,
                "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
                "openrouter_active_model": settings.OPENROUTER_MODEL if settings.OPENROUTER_ENABLED else "",
                "approved_free_models": list(APPROVED_FREE_MODELS),
            }
        )

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)

        req_data = request.data if isinstance(request.data, dict) else {}
        # Explicitly reject any attempt by client to supply arbitrary model IDs
        if "model" in req_data or "model_id" in req_data or "openrouter_model" in req_data:
            raise DocuPolishError(
                "Model identifiers are centrally managed and cannot be set from the client.",
                code="model_override_forbidden",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        cloud_consent = req_data.get("cloud_consent_granted")
        if cloud_consent is True:
            ConsentRecord.objects.create(
                user=request.user,
                consent_type="cloud_ai_processing",
                granted=True,
                ip_address=request.META.get("REMOTE_ADDR"),
            )
        elif cloud_consent is False:
            ConsentRecord.objects.filter(
                user=request.user,
                consent_type="cloud_ai_processing",
                revoked_at__isnull=True,
            ).update(revoked_at=timezone.now())

        new_mode = req_data.get("ai_mode")
        if new_mode:
            if new_mode not in dict(UserPreference.AIModeChoice.choices):
                raise DocuPolishError(
                    "Invalid AI mode selection.",
                    code="invalid_ai_mode",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            if new_mode == UserPreference.AIModeChoice.CLOUD_WITH_CONSENT:
                has_consent = ConsentRecord.objects.filter(
                    user=request.user,
                    consent_type="cloud_ai_processing",
                    granted=True,
                    revoked_at__isnull=True,
                ).exists()
                if not has_consent:
                    raise DocuPolishError(
                        "Please review and accept the cloud AI data disclosure before enabling cloud AI.",
                        code="consent_required",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
            prefs.ai_mode = new_mode
            prefs.save(update_fields=["ai_mode", "updated_at"])

        return self.get(request)


class PreferencesSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        return Response({"preferences": UserPreferenceSerializer(prefs).data})

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        serializer = UserPreferenceSerializer(prefs, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"preferences": serializer.data})


class UsageSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        today = timezone.localdate()
        qs = UsageRecord.objects.filter(user=request.user, usage_date=today)
        used = sum(
            qs.filter(status=UsageRecord.Status.SUCCESS, cache_hit=False).values_list("request_count", flat=True)
        )
        cache_hits = qs.filter(cache_hit=True).count()
        return Response(
            {
                "date": str(today),
                "user_requests_used": used,
                "user_daily_limit": settings.OPENROUTER_DAILY_USER_LIMIT,
                "global_daily_limit": settings.OPENROUTER_DAILY_GLOBAL_LIMIT,
                "cache_hits": cache_hits,
                "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
            }
        )
