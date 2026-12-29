"""OpenRouter zero-cost provider: strict :free allowlist, live price check, capabilities & safe fallback."""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import timedelta
from typing import Any

import httpx
from django.conf import settings
from django.utils import timezone
from pydantic import ValidationError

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

PRIMARY_OPENROUTER_MODEL = "google/gemma-4-26b-a4b-it:free"
NVIDIA_ALTERNATIVE_MODELS: tuple[str, ...] = (
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
)
APPROVED_FREE_MODELS: tuple[str, ...] = (
    PRIMARY_OPENROUTER_MODEL,
    *NVIDIA_ALTERNATIVE_MODELS,
)

MODEL_CAPABILITIES: dict[str, dict[str, Any]] = {
    "google/gemma-4-26b-a4b-it:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Primary model: JSON response mode with Pydantic validation (never assumes strict schema).",
    },
    "nvidia/nemotron-3.5-super-vl:free": {
        "response_mode": "json_schema",
        "requires_nvidia_consent": True,
        "notes": "Structured JSON Schema mode with Pydantic validation (requires NVIDIA consent).",
    },
    "nvidia/nemotron-3.5-lightning:free": {
        "response_mode": "prompt_json",
        "requires_nvidia_consent": True,
        "notes": "Alternative: Prompt-constrained JSON with Pydantic validation (requires NVIDIA consent).",
    },
}


def is_nvidia_alternative(model_id: str) -> bool:
    return model_id in NVIDIA_ALTERNATIVE_MODELS


def is_model_zero_priced(model_meta: dict[str, Any]) -> bool:
    """Verify exact zero pricing across all relevant OpenRouter pricing fields."""
    pricing = model_meta.get("pricing") or {}
    if "prompt" not in pricing or "completion" not in pricing:
        return False
    try:
        for key in ("prompt", "completion", "request", "image", "web_search", "internal_reasoning"):
            if key in pricing and pricing[key] is not None and float(pricing[key]) != 0.0:
                return False
        return True
    except (TypeError, ValueError):
        return False


def verify_openrouter_model_is_free(model_id: str) -> tuple[bool, str]:
    """Check :free suffix, central strict allowlist, and live /api/v1/models zero pricing."""
    if not model_id or not model_id.endswith(":free"):
        return False, "Model ID must explicitly end with ':free'."

    if model_id not in APPROVED_FREE_MODELS:
        return False, "Model is not in the central approved free-model allowlist."

    config = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    if config and config.allowlisted_models and model_id not in set(config.allowlisted_models):
        return False, "Model is not permitted by the server allowlist configuration."

    url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/models"
    try:
        resp = httpx.get(url, timeout=10.0, headers={"User-Agent": "DocuPolish/1.0"})
        resp.raise_for_status()
        models = resp.json().get("data", [])
        match = next((m for m in models if m.get("id") == model_id), None)
        if not match:
            if config:
                config.pricing_verified_free = False
                config.save(update_fields=["pricing_verified_free"])
            return False, "Model no longer listed by OpenRouter."
        if not is_model_zero_priced(match):
            if config:
                config.pricing_verified_free = False
                config.save(update_fields=["pricing_verified_free"])
            return False, "Model pricing metadata is non-zero; blocked for zero-cost safety."
        if config:
            config.pricing_verified_free = True
            config.last_pricing_verified_at = timezone.now()
            config.save(update_fields=["pricing_verified_free", "last_pricing_verified_at"])
        return True, "ok"
    except Exception:
        if config:
            config.pricing_verified_free = False
            config.save(update_fields=["pricing_verified_free"])
        return False, "Unable to verify zero pricing from OpenRouter metadata."


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Parse JSON safely, tolerating markdown code fences or surrounding prose."""
    cleaned = (raw_text or "").strip()
    if not cleaned:
        raise ValueError("Empty model response.")
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Response did not contain a valid JSON object.")


def build_openrouter_payload(model_id: str, messages: list[dict[str, str]]) -> dict[str, Any]:
    """Build chat/completions payload tailored to approved model capabilities."""
    cap = MODEL_CAPABILITIES.get(model_id, {"response_mode": "prompt_json"})
    mode = cap.get("response_mode", "prompt_json")

    payload: dict[str, Any] = {
        "model": model_id,
        "messages": messages,
        "temperature": 0.1,
        "provider": {
            "data_collection": "deny",
            "allow_fallbacks": False,
        },
    }

    if mode == "json_object":
        payload["response_format"] = {"type": "json_object"}
    elif mode == "json_schema":
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": "docupolish_analysis",
                "strict": False,
                "schema": AIAnalysisOutputSchema.model_json_schema(),
            },
        }
    return payload


def _error_notice_for_status(status_code: int) -> tuple[str, str]:
    if status_code == 401:
        return UsageRecord.Status.ERROR, "OpenRouter rejected authentication (HTTP 401); used rule-based analysis."
    if status_code == 403:
        return (
            UsageRecord.Status.FALLBACK_NO_AI,
            "OpenRouter blocked request policy/region (HTTP 403); used rule-based analysis.",
        )
    if status_code == 404:
        return (
            UsageRecord.Status.ERROR,
            "Configured free model is currently unavailable (HTTP 404); used rule-based analysis.",
        )
    if status_code == 429:
        return UsageRecord.Status.RATE_LIMITED, "Free cloud AI rate limit hit (HTTP 429); used rule-based analysis."
    return UsageRecord.Status.ERROR, f"OpenRouter returned HTTP {status_code}; used rule-based analysis."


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

        if not settings.OPENROUTER_ENABLED or not (settings.OPENROUTER_API_KEY or "").strip():
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="Cloud AI is not enabled or key is missing; used rule-based analysis instead.",
            )

        if user is None:
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="User consent is required for cloud AI; used rule-based analysis.",
            )

        latest_consent = (
            ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_processing")
            .order_by("-granted_at")
            .first()
        )
        if not latest_consent or not latest_consent.granted or latest_consent.revoked_at is not None:
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="Cloud AI consent was not granted; used rule-based analysis.",
            )

        # Gate NVIDIA free alternatives behind explicit config + separate data-use notice consent
        if is_nvidia_alternative(model_id):
            nvidia_enabled = bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False))
            nvidia_consent = (
                ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_nvidia_data_notice")
                .order_by("-granted_at")
                .first()
            )
            has_nvidia_consent = bool(
                nvidia_consent and nvidia_consent.granted and nvidia_consent.revoked_at is None
            )
            if not nvidia_enabled or not has_nvidia_consent:
                UsageRecord.objects.create(
                    user=user,
                    document=document,
                    model_id=model_id,
                    status=UsageRecord.Status.FALLBACK_NO_AI,
                    request_count=0,
                )
                return self._fallback(
                    blocks,
                    allowed_visual_types=allowed_visual_types,
                    audience=audience,
                    density=density,
                    notice=(
                        "NVIDIA alternative endpoint requires separate authorization and data-use consent; "
                        "used rule-based analysis instead."
                    ),
                )

        # Verify model is strictly :free, allowlisted, and live zero-priced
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

        # Check content-hash cache first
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
                metadata={
                    "topic": parsed.topic,
                    "summary": parsed.summary,
                    "recommended_density": parsed.recommended_density,
                    "heading_classifications": [h.model_dump() for h in parsed.heading_classifications],
                    "section_analyses": [s.model_dump() for s in parsed.section_analyses],
                    "education_recommendation": (
                        parsed.education_recommendation.model_dump() if parsed.education_recommendation else None
                    ),
                },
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

        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ]
        payload = build_openrouter_payload(model_id, messages)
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
            if resp.status_code >= 400:
                usage_status, notice = _error_notice_for_status(resp.status_code)
                UsageRecord.objects.create(
                    user=user,
                    document=document,
                    model_id=model_id,
                    content_hash=content_hash,
                    status=usage_status,
                )
                return self._fallback(
                    blocks,
                    allowed_visual_types=allowed_visual_types,
                    audience=audience,
                    density=density,
                    notice=notice,
                )

            data = resp.json()
            returned_model = str(data.get("model") or model_id)
            if returned_model and ":" in returned_model and not returned_model.endswith(":free"):
                logger.warning("OpenRouter returned non-free model variant; rejecting output")
                UsageRecord.objects.create(
                    user=user,
                    document=document,
                    model_id=returned_model[:128],
                    content_hash=content_hash,
                    status=UsageRecord.Status.REJECTED_PAID,
                )
                return self._fallback(
                    blocks,
                    allowed_visual_types=allowed_visual_types,
                    audience=audience,
                    density=density,
                    notice="Returned model was not confirmed free; used rule-based analysis instead.",
                )

            raw_content = data["choices"][0]["message"]["content"]
            parsed_dict = extract_json_object(raw_content)
            parsed = AIAnalysisOutputSchema.model_validate(parsed_dict)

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
                model_id=returned_model,
                suggestions=parsed.suggestions,
                metadata={
                    "topic": parsed.topic,
                    "summary": parsed.summary,
                    "recommended_density": parsed.recommended_density,
                    "heading_classifications": [h.model_dump() for h in parsed.heading_classifications],
                    "section_analyses": [s.model_dump() for s in parsed.section_analyses],
                    "education_recommendation": (
                        parsed.education_recommendation.model_dump() if parsed.education_recommendation else None
                    ),
                },
            )
        except httpx.TimeoutException:
            logger.warning("OpenRouter request timed out; using NoAI fallback")
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=content_hash,
                status=UsageRecord.Status.ERROR,
            )
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice="OpenRouter request timed out; used rule-based analysis instead.",
            )
        except (ValueError, KeyError, IndexError, ValidationError, json.JSONDecodeError):
            logger.warning("OpenRouter returned invalid JSON or schema mismatch; using NoAI fallback")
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
                notice="Cloud AI returned unparseable output; used rule-based analysis instead.",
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
                notice="No compliant zero-retention free route was available; used rule-based analysis instead.",
            )


def run_openrouter_diagnostics(*, send_completion: bool = True) -> dict[str, Any]:
    """Run non-secret OpenRouter diagnostics (Steps 1-8 of test_openrouter)."""
    model_id = (settings.OPENROUTER_MODEL or "").strip()
    api_key = (settings.OPENROUTER_API_KEY or "").strip()
    base_url = (settings.OPENROUTER_BASE_URL or "https://openrouter.ai/api/v1").rstrip("/")
    nvidia_enabled = bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False))

    result: dict[str, Any] = {
        "openrouter_enabled": bool(settings.OPENROUTER_ENABLED),
        "api_key_loaded": bool(api_key),
        "base_url": base_url,
        "configured_model": model_id,
        "allowlisted": False,
        "pricing_verified_free": False,
        "nvidia_alternative": is_nvidia_alternative(model_id),
        "nvidia_alternatives_enabled": nvidia_enabled,
        "test_request_sent": False,
        "returned_model": "",
        "response_valid": False,
        "status": "failed",
        "reason": "",
    }

    if not settings.OPENROUTER_ENABLED:
        result["reason"] = "OPENROUTER_ENABLED is false."
        return result
    if not api_key:
        result["reason"] = "OPENROUTER_API_KEY is not configured."
        return result
    if model_id not in APPROVED_FREE_MODELS:
        result["reason"] = f"Configured model '{model_id}' is not in the approved free allowlist."
        return result
    result["allowlisted"] = True

    if is_nvidia_alternative(model_id) and not nvidia_enabled:
        result["reason"] = (
            f"Model '{model_id}' is a gated NVIDIA alternative and OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED is false."
        )
        return result

    is_free, reason = verify_openrouter_model_is_free(model_id)
    if not is_free:
        result["reason"] = reason
        return result
    result["pricing_verified_free"] = True

    if not send_completion:
        result["status"] = "verified_ready"
        result["reason"] = "Free model allowlisted and pricing verified at zero."
        return result

    messages = [
        {"role": "system", "content": "Return ONLY a valid JSON object with no extra prose."},
        {"role": "user", "content": 'Return JSON: {"status":"ok","service":"DocuPolish"}'},
    ]
    payload = build_openrouter_payload(model_id, messages)
    payload["max_tokens"] = 64
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://docupolish.local",
        "X-Title": "DocuPolish",
    }

    try:
        result["test_request_sent"] = True
        resp = httpx.post(f"{base_url}/chat/completions", json=payload, headers=headers, timeout=25.0)
        if resp.status_code >= 400:
            err_detail = ""
            try:
                err_obj = resp.json().get("error") or {}
                raw_meta = str((err_obj.get("metadata") or {}).get("raw") or "")
                msg = str(err_obj.get("message") or "")
                err_detail = (f"{msg} ({raw_meta})" if raw_meta else msg)[:280]
            except Exception:
                err_detail = resp.text[:240]
            _, base_msg = _error_notice_for_status(resp.status_code)
            result["reason"] = f"HTTP {resp.status_code}: {err_detail or base_msg}"
            return result

        data = resp.json()
        returned_model = str(data.get("model") or "")
        result["returned_model"] = returned_model
        raw_content = str(data["choices"][0]["message"]["content"])
        parsed = extract_json_object(raw_content)
        if not isinstance(parsed, dict) or not parsed:
            result["reason"] = "Response JSON object was empty."
            return result

        result["response_valid"] = True
        result["status"] = "success"
        result["reason"] = "Live free OpenRouter request verified successfully."
        return result
    except httpx.TimeoutException:
        result["reason"] = "Request timed out while waiting for OpenRouter."
        return result
    except Exception as exc:
        result["reason"] = f"Validation or transport error: {type(exc).__name__}"
        return result

