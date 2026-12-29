"""Settings API views for preferences, document defaults, AI providers, privacy, notifications & usage."""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import (
    DEFAULT_ALLOWED_VISUALS,
    ConsentRecord,
    User,
    UserPreference,
    default_document_defaults,
    default_general_settings,
)
from apps.accounts.views import UserPreferenceSerializer
from apps.ai.models import AIProviderConfiguration, UsageRecord
from apps.ai.settings_helpers import (
    is_real_email_delivery_available,
    list_allowlisted_openrouter_models,
    normalize_appearance_settings,
    normalize_document_defaults,
    normalize_general_settings,
    normalize_notification_settings,
    run_mapped_openrouter_test,
    test_ollama_connection,
)
from apps.documents.activity import record_activity
from apps.documents.models import ActivityLog, Document
from apps.documents.services import ensure_default_theme
from apps.exports.models import ExportJob
from apps.processing.models import ProcessingJob
from config.exceptions import DocuPolishError
from config.permissions import IsObjectOwner
from providers.ollama import OllamaProvider
from providers.openrouter import (
    APPROVED_FREE_MODELS,
    PRIMARY_OPENROUTER_MODEL,
    is_nvidia_alternative,
    verify_openrouter_model_is_free,
)
from services.analysis.audience_profiles import normalize_audience_profile


def _openrouter_connection_summary(selected_model: str = "") -> dict[str, object]:
    cfg = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    enabled = bool(settings.OPENROUTER_ENABLED)
    has_key = bool((settings.OPENROUTER_API_KEY or "").strip())
    configured_model = (settings.OPENROUTER_MODEL or "").strip()
    model_id = (selected_model.strip() or configured_model) if enabled else ""
    if not enabled:
        conn_status = "disabled"
    elif not has_key:
        conn_status = "key_missing"
    elif model_id and model_id not in APPROVED_FREE_MODELS:
        conn_status = "model_not_allowlisted"
    elif cfg and cfg.pricing_verified_free:
        conn_status = "verified_free"
    else:
        conn_status = "configured_unverified"

    active_model = model_id or (PRIMARY_OPENROUTER_MODEL if enabled else "")
    return {
        "openrouter_enabled": enabled,
        "openrouter_api_key_configured": has_key,
        "openrouter_active_model": active_model,
        "openrouter_connection_status": conn_status,
        "openrouter_pricing_verified_free": bool(cfg.pricing_verified_free) if cfg else False,
        "openrouter_last_verified_at": cfg.last_pricing_verified_at.isoformat()
        if cfg and cfg.last_pricing_verified_at
        else None,
        "nvidia_alternatives_enabled": bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False)),
        "active_model_is_nvidia": is_nvidia_alternative(active_model),
        "free_only_notice": (
            "Free models only: strictly limited to verified $0.00 ':free' allowlisted models "
            "with allow_fallbacks=false and no automatic top-ups."
        ),
        "shared_quota_notice": (
            "OpenRouter free-tier API-key quotas (~50 requests/day without purchased credits) "
            "are shared across all users of the configured backend API key."
        ),
    }


def _revoke_cloud_consents(user: User) -> None:
    now = timezone.now()
    ConsentRecord.objects.filter(
        user=user,
        consent_type__in=("cloud_ai_processing", "cloud_ai_nvidia_data_notice"),
        revoked_at__isnull=True,
    ).update(revoked_at=now)
    prefs, _ = UserPreference.objects.get_or_create(user=user)
    if prefs.ai_mode == UserPreference.AIModeChoice.CLOUD_WITH_CONSENT:
        prefs.ai_mode = UserPreference.AIModeChoice.NONE
        prefs.save(update_fields=["ai_mode", "updated_at"])
    elif prefs.ai_mode == UserPreference.AIModeChoice.LOCAL_WITH_CLOUD_FALLBACK:
        prefs.ai_mode = UserPreference.AIModeChoice.LOCAL_ONLY
        prefs.save(update_fields=["ai_mode", "updated_at"])


def _consent_snapshot(user: User) -> dict[str, Any]:
    latest_consent = (
        ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_processing")
        .order_by("-granted_at")
        .first()
    )
    consent_granted = bool(latest_consent and latest_consent.granted and latest_consent.revoked_at is None)
    nvidia_consent = (
        ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_nvidia_data_notice")
        .order_by("-granted_at")
        .first()
    )
    nvidia_consent_granted = bool(
        nvidia_consent and nvidia_consent.granted and nvidia_consent.revoked_at is None
    )
    return {
        "consent_granted": consent_granted,
        "consent_text": ConsentRecord.POLICY_SUMMARY,
        "consent_version": ConsentRecord.CONSENT_TEXT_VERSION,
        "consent_provider": latest_consent.provider_name if consent_granted and latest_consent else "",
        "consent_model": latest_consent.model_id if consent_granted and latest_consent else "",
        "consent_granted_at": latest_consent.granted_at.isoformat() if consent_granted and latest_consent else None,
        "nvidia_consent_granted": nvidia_consent_granted,
        "nvidia_notice_text": ConsentRecord.NVIDIA_DATA_USE_NOTICE,
    }


class AISettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        consent = _consent_snapshot(request.user)
        ollama_models = OllamaProvider().list_installed_models()
        summary = _openrouter_connection_summary(prefs.default_selected_openrouter_model)
        return Response(
            {
                "ai_mode": prefs.ai_mode,
                "selected_openrouter_model": prefs.default_selected_openrouter_model or PRIMARY_OPENROUTER_MODEL,
                "selected_ollama_model": prefs.default_selected_ollama_model
                or str(getattr(settings, "OLLAMA_MODEL", "") or ""),
                "ollama_enabled": bool(settings.OLLAMA_ENABLED),
                "ollama_endpoint": str(getattr(settings, "OLLAMA_BASE_URL", "http://localhost:11434")),
                "ollama_installed_models": ollama_models,
                "approved_free_models": list(APPROVED_FREE_MODELS),
                **consent,
                **summary,
            }
        )

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)

        req_data = request.data if isinstance(request.data, dict) else {}
        if "model" in req_data or "model_id" in req_data or "openrouter_model" in req_data:
            raise DocuPolishError(
                "Model identifiers are centrally managed and cannot be overwritten arbitrarily.",
                code="model_override_forbidden",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        selected_or = req_data.get("selected_openrouter_model")
        if selected_or is not None:
            model_str = str(selected_or).strip()
            if not model_str.endswith(":free") or model_str not in APPROVED_FREE_MODELS:
                raise DocuPolishError(
                    "Rejected: Only verified zero-cost models in the central ':free' allowlist may be selected.",
                    code="paid_or_unallowlisted_model_rejected",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            nv_flag = bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False))
            if is_nvidia_alternative(model_str) and not nv_flag:
                raise DocuPolishError(
                    "NVIDIA free alternatives are disabled by server policy.",
                    code="nvidia_disabled",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            ok, reason = verify_openrouter_model_is_free(model_str)
            if not ok:
                raise DocuPolishError(
                    reason,
                    code="pricing_verification_failed",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            prefs.default_selected_openrouter_model = model_str

        selected_ollama = req_data.get("selected_ollama_model")
        if selected_ollama is not None:
            ol_str = str(selected_ollama).strip()[:128]
            installed = OllamaProvider().list_installed_models()
            if ol_str and installed and ol_str not in installed:
                raise DocuPolishError(
                    f"Ollama model '{ol_str}' is not installed locally. DocuPolish never auto-downloads models.",
                    code="ollama_model_not_installed",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            prefs.default_selected_ollama_model = ol_str

        cloud_consent = req_data.get("cloud_consent_granted")
        if cloud_consent is True:
            active_consent_model = (
                prefs.default_selected_openrouter_model
                or (settings.OPENROUTER_MODEL or "").strip()
                or PRIMARY_OPENROUTER_MODEL
            )
            ConsentRecord.objects.create(
                user=request.user,
                consent_type="cloud_ai_processing",
                provider_name="openrouter",
                model_id=active_consent_model,
                granted=True,
                ip_address=request.META.get("REMOTE_ADDR"),
            )
        elif cloud_consent is False:
            ConsentRecord.objects.filter(
                user=request.user,
                consent_type="cloud_ai_processing",
                revoked_at__isnull=True,
            ).update(revoked_at=timezone.now())

        nvidia_consent = req_data.get("nvidia_consent_granted")
        if nvidia_consent is True:
            ConsentRecord.objects.create(
                user=request.user,
                consent_type="cloud_ai_nvidia_data_notice",
                granted=True,
                policy_summary=ConsentRecord.NVIDIA_DATA_USE_NOTICE,
                ip_address=request.META.get("REMOTE_ADDR"),
            )
        elif nvidia_consent is False:
            ConsentRecord.objects.filter(
                user=request.user,
                consent_type="cloud_ai_nvidia_data_notice",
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
            if new_mode in (
                UserPreference.AIModeChoice.CLOUD_WITH_CONSENT,
                UserPreference.AIModeChoice.LOCAL_WITH_CLOUD_FALLBACK,
            ):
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

        prefs.save()
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated AI provider settings",
            metadata={"section": "ai", "ai_mode": prefs.ai_mode},
        )
        return self.get(request)


class OpenRouterDiagnosticView(APIView):
    """Run live non-document OpenRouter or Ollama connectivity check (zero secrets leaked)."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        provider = str(
            (request.data.get("provider") if isinstance(request.data, dict) else "") or "openrouter"
        ).lower()
        if provider == "ollama":
            return Response(test_ollama_connection(prefs.default_selected_ollama_model))
        return Response(run_mapped_openrouter_test())


class AIModelsListView(APIView):
    """Return allowlisted verified free OpenRouter models + live installed Ollama models."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        cfg = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
        nvidia_flag = bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False))
        openrouter_models = list_allowlisted_openrouter_models(
            nvidia_flag_enabled=nvidia_flag,
            last_verified_at=cfg.last_pricing_verified_at if cfg else None,
            pricing_verified=bool(cfg.pricing_verified_free) if cfg else False,
        )
        ollama_status = test_ollama_connection()
        return Response(
            {
                "openrouter_models": openrouter_models,
                "ollama_status": ollama_status["status"],
                "ollama_models": ollama_status["installed_models"],
                "ollama_endpoint": ollama_status["endpoint"],
            }
        )


class PreferencesSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        data = dict(UserPreferenceSerializer(prefs).data)
        data["general_settings_json"] = normalize_general_settings(prefs.general_settings_json)
        data["appearance_json"] = normalize_appearance_settings(prefs.appearance_json)
        return Response({"preferences": data})

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        req_data = dict(request.data) if isinstance(request.data, dict) else {}

        if "audience_profile_json" in req_data and isinstance(req_data["audience_profile_json"], dict):
            norm_aud = normalize_audience_profile(req_data["audience_profile_json"])
            req_data["audience_profile_json"] = norm_aud
            req_data["default_audience"] = norm_aud["audience_label"]

        if "general_settings_json" in req_data:
            req_data["general_settings_json"] = normalize_general_settings(
                req_data["general_settings_json"], prefs.general_settings_json
            )
        if "appearance_json" in req_data:
            app_norm = normalize_appearance_settings(req_data["appearance_json"], prefs.appearance_json)
            req_data["appearance_json"] = app_norm
            req_data["ui_theme"] = app_norm["theme_mode"]

        serializer = UserPreferenceSerializer(prefs, data=req_data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated general workspace preferences",
            metadata={"section": "preferences"},
        )
        return Response({"preferences": serializer.data})


class PreferencesResetView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        prefs.default_style = UserPreference.StyleChoice.PROFESSIONAL
        prefs.default_audience = "General readers"
        prefs.audience_profile_json = {}
        prefs.default_density = UserPreference.DensityChoice.BALANCED
        prefs.default_page_size = UserPreference.PageSizeChoice.A4
        prefs.allowed_visual_types = list(DEFAULT_ALLOWED_VISUALS)
        prefs.general_settings_json = default_general_settings()
        prefs.save()
        return Response({"preferences": UserPreferenceSerializer(prefs).data})


class DocumentDefaultsSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        defaults = normalize_document_defaults(prefs.document_defaults_json)
        return Response(
            {
                "document_defaults": defaults,
                "default_style": prefs.default_style,
                "default_density": prefs.default_density,
                "default_page_size": prefs.default_page_size,
            }
        )

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        raw = request.data if isinstance(request.data, dict) else {}
        payload = raw.get("document_defaults") if isinstance(raw.get("document_defaults"), dict) else raw
        norm = normalize_document_defaults(payload, prefs.document_defaults_json)
        prefs.document_defaults_json = norm
        if raw.get("default_style") in dict(UserPreference.StyleChoice.choices):
            prefs.default_style = raw["default_style"]
        prefs.default_density = str(norm["visual_density"])
        if norm["page_size"] in ("A4", "Letter"):
            prefs.default_page_size = str(norm["page_size"])

        allowed = ["callout", "visual_summary"]
        if norm["auto_add_visuals"]:
            allowed.append("chart")
        if norm["auto_insert_illustrations"]:
            allowed.append("diagram")
        if norm["generate_flowcharts"]:
            allowed.append("flowchart")
        if norm["suggest_comparison_tables"]:
            allowed.append("table")
        if norm["allow_timelines"]:
            allowed.append("timeline")
        if norm["use_uploaded_images_first"]:
            allowed.append("image_placement")
        prefs.allowed_visual_types = allowed
        prefs.save()
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated document default settings",
            metadata={"section": "document_defaults", "default_style": prefs.default_style},
        )
        return Response(
            {
                "document_defaults": norm,
                "default_style": prefs.default_style,
                "default_density": prefs.default_density,
                "default_page_size": prefs.default_page_size,
            }
        )


class DocumentDefaultsResetView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        defaults = default_document_defaults()
        prefs.document_defaults_json = defaults
        prefs.default_style = UserPreference.StyleChoice.PROFESSIONAL
        prefs.default_density = UserPreference.DensityChoice.BALANCED
        prefs.default_page_size = UserPreference.PageSizeChoice.A4
        prefs.allowed_visual_types = list(DEFAULT_ALLOWED_VISUALS)
        prefs.save()
        return Response({"document_defaults": defaults, "default_style": prefs.default_style})


class DocumentDefaultsApplyView(APIView):
    """Explicitly apply current user document defaults ONLY to a selected owned document."""

    permission_classes = [IsAuthenticated, IsObjectOwner]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        doc_id = request.data.get("document_id") if isinstance(request.data, dict) else None
        if not doc_id:
            raise DocuPolishError("Please select an existing document to update.", code="missing_document_id")
        doc = get_object_or_404(Document, pk=doc_id, deleted_at__isnull=True)
        self.check_object_permissions(request, doc)

        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        defaults = normalize_document_defaults(prefs.document_defaults_json)
        doc_prefs = dict(doc.preferences_json or {})
        doc_prefs["style"] = prefs.default_style
        doc_prefs["page_size"] = defaults["page_size"]
        doc_prefs["page_margins"] = defaults["page_margins"]
        doc_prefs["density"] = defaults["visual_density"]
        doc_prefs["formatting_settings"] = {
            **(doc_prefs.get("formatting_settings") or {}),
            "style": prefs.default_style,
            "default_font_family": defaults["default_font_family"],
            "heading_font_family": defaults["heading_font_family"],
            "body_font_size_pt": defaults["body_font_size_pt"],
            "heading_color": defaults["heading_color"],
            "default_line_height": defaults["line_spacing"],
            "paragraph_spacing_pt": defaults["paragraph_spacing_pt"],
            "page_size": defaults["page_size"],
            "custom_page_width_mm": defaults["custom_page_width_mm"],
            "custom_page_height_mm": defaults["custom_page_height_mm"],
            "page_margins": defaults["page_margins"],
            "custom_margins_mm": defaults["custom_margins_mm"],
        }
        doc.theme = ensure_default_theme(prefs.default_style)
        doc.preferences_json = doc_prefs
        doc.save(update_fields=["theme", "preferences_json", "updated_at"])
        return Response({"message": f"Defaults applied to '{doc.title}'.", "document_id": str(doc.id)})


class PrivacySettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        consent = _consent_snapshot(request.user)
        return Response(
            {
                "ai_mode": prefs.ai_mode,
                "local_only": prefs.ai_mode
                in (UserPreference.AIModeChoice.NONE, UserPreference.AIModeChoice.LOCAL_ONLY),
                "retention_summary": (
                    "Documents stay private to your account; trash items purge after 30 days. "
                    "Cloud requests are disabled unless consented."
                ),
                "temp_cleanup_summary": (
                    "Intermediate conversion files live in private temp storage and can be purged cleanly."
                ),
                **consent,
            }
        )

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        req_data = request.data if isinstance(request.data, dict) else {}
        if req_data.get("local_only") is True:
            _revoke_cloud_consents(request.user)
            if prefs.ai_mode not in (UserPreference.AIModeChoice.NONE, UserPreference.AIModeChoice.LOCAL_ONLY):
                prefs.ai_mode = (
                    UserPreference.AIModeChoice.LOCAL_ONLY
                    if settings.OLLAMA_ENABLED
                    else UserPreference.AIModeChoice.NONE
                )
                prefs.save(update_fields=["ai_mode", "updated_at"])
        return self.get(request)


class RevokeConsentView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        _revoke_cloud_consents(request.user)
        return PrivacySettingsView().get(request)


class AppearanceSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        appearance = normalize_appearance_settings(prefs.appearance_json)
        return Response({"appearance": appearance, "ui_theme": prefs.ui_theme})

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        raw = request.data if isinstance(request.data, dict) else {}
        payload = raw.get("appearance") if isinstance(raw.get("appearance"), dict) else raw
        appearance = normalize_appearance_settings(payload, prefs.appearance_json)
        prefs.appearance_json = appearance
        prefs.ui_theme = str(appearance["theme_mode"])
        prefs.save(update_fields=["appearance_json", "ui_theme", "updated_at"])
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            f"Changed appearance theme to {prefs.ui_theme}",
            metadata={"section": "appearance", "theme_mode": prefs.ui_theme},
        )
        return Response({"appearance": appearance, "ui_theme": prefs.ui_theme})


class NotificationsSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        notif = normalize_notification_settings(prefs.notifications_json)
        email_ready = is_real_email_delivery_available()
        return Response(
            {
                "notifications": notif,
                "email_delivery_available": email_ready,
                "email_delivery_notice": (
                    "SMTP delivery configured."
                    if email_ready
                    else "Email delivery uses Django console backend in this environment; "
                    "in-app notifications are active while email alerts remain disabled."
                ),
            }
        )

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        raw = request.data if isinstance(request.data, dict) else {}
        payload = raw.get("notifications") if isinstance(raw.get("notifications"), dict) else raw
        notif = normalize_notification_settings(payload, prefs.notifications_json)
        prefs.notifications_json = notif
        prefs.save(update_fields=["notifications_json", "updated_at"])
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            "Updated notification preferences",
            metadata={"section": "notifications"},
        )
        return self.get(request)


class UsageSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        today = timezone.localdate()
        qs = UsageRecord.objects.filter(user=request.user, usage_date=today)
        used = sum(
            qs.filter(status=UsageRecord.Status.SUCCESS, cache_hit=False)
            .exclude(provider_config__provider_name="ollama")
            .values_list("request_count", flat=True)
        )
        local_today = sum(
            qs.filter(status=UsageRecord.Status.SUCCESS, provider_config__provider_name="ollama")
            .values_list("request_count", flat=True)
        )
        global_used = sum(
            UsageRecord.objects.filter(
                usage_date=today, status=UsageRecord.Status.SUCCESS, cache_hit=False
            )
            .exclude(provider_config__provider_name="ollama")
            .values_list("request_count", flat=True)
        )
        cache_hits = qs.filter(cache_hit=True).count()
        user_remaining = max(0, settings.OPENROUTER_DAILY_USER_LIMIT - used)
        global_remaining = max(0, settings.OPENROUTER_DAILY_GLOBAL_LIMIT - global_used)

        user_docs = Document.objects.filter(owner=request.user, deleted_at__isnull=True)
        total_documents = user_docs.count()
        total_enhanced = user_docs.filter(status=Document.Status.READY).count()
        total_exports = ExportJob.objects.filter(
            owner=request.user, status=ExportJob.Status.COMPLETED
        ).count()
        recent_jobs = [
            {
                "id": str(job.id),
                "document_title": job.document.title,
                "status": job.status,
                "provider_used": job.provider_used,
                "created_at": job.created_at.isoformat(),
            }
            for job in ProcessingJob.objects.filter(owner=request.user)
            .select_related("document")
            .order_by("-created_at")[:8]
        ]

        return Response(
            {
                "date": str(today),
                "total_documents": total_documents,
                "total_enhanced": total_enhanced,
                "total_exports": total_exports,
                "user_requests_used": used,
                "user_daily_limit": settings.OPENROUTER_DAILY_USER_LIMIT,
                "user_remaining_requests": min(user_remaining, global_remaining),
                "global_requests_used": global_used,
                "global_daily_limit": settings.OPENROUTER_DAILY_GLOBAL_LIMIT,
                "global_remaining_requests": global_remaining,
                "cache_hits": cache_hits,
                "local_ai_requests_today": local_today,
                "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
                "ollama_enabled": bool(settings.OLLAMA_ENABLED),
                "usage_tracking_note": (
                    "Application-tracked counters reflect requests recorded by DocuPolish; "
                    "OpenRouter free-tier API-key quotas are shared across all users of the configured key."
                ),
                "recent_activity": recent_jobs,
            }
        )


class UnifiedSettingsView(APIView):
    """Unified GET/PATCH /api/settings/ endpoint backed by UserPreference."""

    permission_classes = [IsAuthenticated]

    def _serialize(self, prefs: UserPreference) -> dict[str, Any]:
        appearance = normalize_appearance_settings(prefs.appearance_json)
        return {
            "ui_theme": prefs.ui_theme or str(appearance["theme_mode"]),
            "theme_mode": str(appearance["theme_mode"]),
            "appearance": appearance,
            "general_settings": normalize_general_settings(prefs.general_settings_json),
            "document_defaults": normalize_document_defaults(prefs.document_defaults_json),
            "notifications": normalize_notification_settings(prefs.notifications_json),
            "ai_mode": prefs.ai_mode,
            "default_style": prefs.default_style,
            "default_audience": prefs.default_audience,
            "audience_profile": prefs.audience_profile_json or {},
            "default_density": prefs.default_density,
            "default_page_size": prefs.default_page_size,
            "allowed_visual_types": list(prefs.allowed_visual_types or DEFAULT_ALLOWED_VISUALS),
            "updated_at": prefs.updated_at.isoformat() if prefs.updated_at else None,
        }

    def get(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        return Response({"settings": self._serialize(prefs), **self._serialize(prefs)})

    def patch(self, request: Request) -> Response:
        assert isinstance(request.user, User)
        prefs, _ = UserPreference.objects.get_or_create(user=request.user)
        raw = request.data if isinstance(request.data, dict) else {}

        appearance_input: dict[str, Any] = {}
        if isinstance(raw.get("appearance"), dict):
            appearance_input.update(raw["appearance"])
        if raw.get("ui_theme") in ("light", "dark", "system"):
            appearance_input["theme_mode"] = raw["ui_theme"]
        if raw.get("theme_mode") in ("light", "dark", "system"):
            appearance_input["theme_mode"] = raw["theme_mode"]
        if appearance_input:
            norm_app = normalize_appearance_settings(appearance_input, prefs.appearance_json)
            prefs.appearance_json = norm_app
            prefs.ui_theme = str(norm_app["theme_mode"])

        if isinstance(raw.get("general_settings"), dict):
            prefs.general_settings_json = normalize_general_settings(
                raw["general_settings"], prefs.general_settings_json
            )
        if isinstance(raw.get("document_defaults"), dict):
            prefs.document_defaults_json = normalize_document_defaults(
                raw["document_defaults"], prefs.document_defaults_json
            )
        if isinstance(raw.get("notifications"), dict):
            prefs.notifications_json = normalize_notification_settings(
                raw["notifications"], prefs.notifications_json
            )
        if raw.get("default_style") in dict(UserPreference.StyleChoice.choices):
            prefs.default_style = str(raw["default_style"])
        if raw.get("default_density") in dict(UserPreference.DensityChoice.choices):
            prefs.default_density = str(raw["default_density"])
        if raw.get("default_page_size") in dict(UserPreference.PageSizeChoice.choices):
            prefs.default_page_size = str(raw["default_page_size"])

        prefs.save()
        record_activity(
            request.user,
            ActivityLog.ActivityType.SETTINGS_UPDATED,
            f"Updated settings ({prefs.ui_theme} theme)",
            metadata={"section": "unified_settings", "theme_mode": prefs.ui_theme},
        )
        payload = self._serialize(prefs)
        return Response({"settings": payload, **payload})
