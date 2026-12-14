"""OpenRouter zero-cost provider: :free allowlist, live price verify, data_collection=deny."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import timedelta
from typing import Any

import httpx
from django.conf import settings
from django.utils import timezone

from apps.accounts.models import ConsentRecord, User
from apps.ai.models import AIProviderConfiguration, AnalysisCache, UsageRecord
from apps.documents.models import Document
from providers.base import (
    SYSTEM_PROMPT,
    AIProvider,
    ProviderAnalysisResult,
    build_analysis_prompt,
)
from providers.no_ai import NoAIProvider
from schemas.document import DocumentBlockSchema
from schemas.suggestions import AIAnalysisOutputSchema

logger = logging.getLogger(__name__)

# Central allowlist of approved :free models (never hard-code paid models or fallbacks)
APPROVED_FREE_MODELS: tuple[str, ...] = (
    "nvidia/nemotron-3.5-super-vl:free",
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "recursive/flint-v1.1:free",
)


def is_model_zero_priced(model_meta: dict[str, Any]) -> bool:
    """Verify exact zero pricing in OpenRouter model metadata."""
    pricing = model_meta.get("pricing") or {}
    try:
        prompt_cost = float(pricing.get("prompt", "1"))
        completion_cost = float(pricing.get("completion", "1"))
        request_cost = float(pricing.get("request", "0") or 0)
        return prompt_cost == 0.0 and completion_cost == 0.0 and request_cost == 0.0
    except (TypeError, ValueError):
        return False


def verify_openrouter_model_is_free(model_id: str) -> tuple[bool, str]:
    """Check :free suffix, central allowlist, and live /api/v1/models zero pricing."""
    if not model_id or not model_id.endswith(":free"):
        return False, "Model ID must explicitly end with ':free'."

    config = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    allowlist = set(config.allowlisted_models if config and config.allowlisted_models else APPROVED_FREE_MODELS)
    if model_id not in allowlist:
        return False, "Model is not in the central approved free-model allowlist."

    url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/models"
    try:
        resp = httpx.get(url, timeout=8.0, headers={"User-Agent": "DocuPolish/1.0"})
        resp.raise_for_status()
        models = resp.json().get("data", [])
        match = next((m for m in models if m.get("id") == model_id), None)
        if not match:
            return False, "Model no longer listed by OpenRouter."
        if not is_model_zero_priced(match):
            return False, "Model pricing metadata is non-zero; blocked for zero-cost safety."
        if config:
            config.pricing_verified_free = True
            config.last_pricing_verified_at = timezone.now()
            config.save(update_fields=["pricing_verified_free", "last_pricing_verified_at"])
        return True, "ok"
    except Exception:
        return False, "Unable to verify zero pricing from OpenRouter metadata."


class OpenRouterProvider(AIProvider):
    """Zero-cost, consent-gated OpenRouter provider with strict privacy & quota controls."""

    provider_name = "openrouter"

    def _fallback(
        self,
        blocks: list[DocumentBlockSchema],
        *,
        allowed_visual_types: list[str],
        audience: str,
        density: str,
        notice: str,
    ) -> ProviderAnalysisResult:
        res = NoAIProvider().analyze(
            blocks,
            allowed_visual_types=allowed_visual_types,
            audience=audience,
            density=density,
        )
        res.fallback_triggered = True
        res.notice = notice
        return res

    def analyze(
        self,
        blocks: list[DocumentBlockSchema],
        *,
        allowed_visual_types: list[str],
        audience: str = "General readers",
        density: str = "balanced",
        extra: dict[str, Any] | None = None,
    ) -> ProviderAnalysisResult:
        extra = extra or {}
        user: User | None = extra.get("user")
        document: Document | None = extra.get("document")
        model_id = (settings.OPENROUTER_MODEL or "").strip()

        if not settings.OPENROUTER_ENABLED or not settings.OPENROUTER_API_KEY:
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="Cloud AI is not enabled; used rule-based analysis instead.",
            )

        # Require explicit ConsentRecord
        if user is None:
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="User consent is required for cloud AI; used rule-based analysis.",
            )

        latest_consent = (
            ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_processing").order_by("-granted_at").first()
        )
        if not latest_consent or not latest_consent.granted or latest_consent.revoked_at is not None:
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="Cloud AI consent was not granted; used rule-based analysis.",
            )

        # Verify model is strictly :free, allowlisted, and zero-priced
        is_free, reason = verify_openrouter_model_is_free(model_id)
        if not is_free:
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                status=UsageRecord.Status.REJECTED_PAID,
            )
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice=f"Cloud model blocked ({reason}); used rule-based analysis instead.",
            )

        # Check content-hash cache first (saves shared 50/day free quota)
        prompt = build_analysis_prompt(blocks, allowed_visual_types, audience, density)
        content_hash = hashlib.sha256(f"{model_id}:{prompt}".encode()).hexdigest()
        cached = AnalysisCache.objects.filter(cache_key=content_hash, expires_at__gt=timezone.now()).first()
        if cached:
            parsed = AIAnalysisOutputSchema.model_validate(cached.response_json)
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=content_hash,
                cache_hit=True,
                status=UsageRecord.Status.SUCCESS,
                request_count=0,
            )
            return ProviderAnalysisResult(
                provider_used="openrouter",
                model_id=model_id,
                suggestions=parsed.suggestions,
                cache_hit=True,
            )

        # Enforce daily per-user and global free-tier limits
        today = timezone.localdate()
        user_used = sum(
            UsageRecord.objects.filter(
                user=user, usage_date=today, status=UsageRecord.Status.SUCCESS, cache_hit=False
            ).values_list("request_count", flat=True)
        )
        global_used = sum(
            UsageRecord.objects.filter(
                usage_date=today, status=UsageRecord.Status.SUCCESS, cache_hit=False
            ).values_list("request_count", flat=True)
        )
        if user_used >= settings.OPENROUTER_DAILY_USER_LIMIT or global_used >= settings.OPENROUTER_DAILY_GLOBAL_LIMIT:
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=content_hash,
                status=UsageRecord.Status.RATE_LIMITED,
                request_count=0,
            )
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="Daily free AI quota reached; used rule-based analysis instead.",
            )

        # Call OpenRouter with strict data_collection: deny and NO paid fallbacks
        payload = {
            "model": model_id,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "provider": {
                "data_collection": "deny",
                "allow_fallbacks": False,
            },
        }
        headers = {
            "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://docupolish.local",
            "X-Title": "DocuPolish",
        }

        try:
            resp = httpx.post(
                f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/chat/completions",
                json=payload,
                headers=headers,
                timeout=30.0,
            )
            if resp.status_code == 429:
                UsageRecord.objects.create(
                    user=user,
                    document=document,
                    model_id=model_id,
                    content_hash=content_hash,
                    status=UsageRecord.Status.RATE_LIMITED,
                )
                return self._fallback(
                    blocks,
                    allowed_visual_types=allowed_visual_types,
                    audience=audience,
                    density=density,
                    notice="Free cloud AI rate limit hit; used rule-based analysis instead.",
                )
            resp.raise_for_status()
            raw = resp.json()["choices"][0]["message"]["content"]
            parsed = AIAnalysisOutputSchema.model_validate(json.loads(raw))
            AnalysisCache.objects.update_or_create(
                cache_key=content_hash,
                defaults={
                    "provider_name": "openrouter",
                    "model_id": model_id,
                    "response_json": parsed.model_dump(),
                    "expires_at": timezone.now() + timedelta(hours=24),
                },
            )
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=content_hash,
                status=UsageRecord.Status.SUCCESS,
            )
            return ProviderAnalysisResult(
                provider_used="openrouter",
                model_id=model_id,
                suggestions=parsed.suggestions,
            )
        except Exception:
            logger.warning("OpenRouter request failed or violated data policy; using NoAI fallback")
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=content_hash,
                status=UsageRecord.Status.FALLBACK_NO_AI,
            )
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice=("No compliant zero-retention free route was available; used rule-based analysis instead."),
            )
