"""OpenRouter zero-cost provider: strict :free allowlist, live price check, capabilities & safe fallback."""

from __future__ import annotations

import hashlib
import json
import logging
import random
import re
import time
from datetime import timedelta
from typing import Any

import httpx
from django.conf import settings
from django.core.cache import cache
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
FALLBACK_OPENROUTER_MODELS: tuple[str, ...] = (
    "google/gemma-4-31b-it:free",
    "z-ai/glm-5.3:free",
    "prime-intellect/intellect-4:free",
    "recursive/flint-v1.1:free",
)
NVIDIA_ALTERNATIVE_MODELS: tuple[str, ...] = (
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
)
APPROVED_FREE_MODELS: tuple[str, ...] = (
    PRIMARY_OPENROUTER_MODEL,
    *FALLBACK_OPENROUTER_MODELS,
    *NVIDIA_ALTERNATIVE_MODELS,
)

MODEL_CAPABILITIES: dict[str, dict[str, Any]] = {
    "google/gemma-4-26b-a4b-it:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Primary model: JSON response mode with Pydantic validation (262k ctx).",
    },
    "google/gemma-4-31b-it:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Fallback 1: Gemma 4 31B IT JSON mode with Pydantic validation (262k ctx).",
    },
    "z-ai/glm-5.3:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Fallback 2: GLM 5.3 free JSON mode with Pydantic validation (1M ctx).",
    },
    "prime-intellect/intellect-4:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Fallback 3: Intellect-4 free JSON mode with Pydantic validation (1M ctx).",
    },
    "recursive/flint-v1.1:free": {
        "response_mode": "json_object",
        "requires_nvidia_consent": False,
        "notes": "Fallback 4: Flint v1.1 free JSON mode with Pydantic validation (262k ctx).",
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


class OpenRouterErrorCategory:
    PROVIDER_RATE_LIMITED = "PROVIDER_RATE_LIMITED"
    OPENROUTER_DAILY_LIMIT_REACHED = "OPENROUTER_DAILY_LIMIT_REACHED"
    OPENROUTER_REQUEST_RATE_LIMITED = "OPENROUTER_REQUEST_RATE_LIMITED"
    MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"
    INVALID_API_KEY = "INVALID_API_KEY"
    INSUFFICIENT_CREDITS = "INSUFFICIENT_CREDITS"
    NETWORK_TIMEOUT = "NETWORK_TIMEOUT"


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


def _fetch_openrouter_models_catalog() -> list[dict[str, Any]] | None:
    """Fetch OpenRouter public /models catalog safely."""
    url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/models"
    resp = httpx.get(url, timeout=10.0, headers={"User-Agent": "DocuPolish/1.0"})
    resp.raise_for_status()
    data = resp.json().get("data", [])
    return data if isinstance(data, list) else []


def verify_openrouter_model_is_free(
    model_id: str,
    *,
    catalog: list[dict[str, Any]] | None = None,
) -> tuple[bool, str]:
    """Check :free suffix, central strict allowlist, and live /api/v1/models zero pricing."""
    if not model_id or not model_id.endswith(":free"):
        return False, "Model ID must explicitly end with ':free'."

    if model_id not in APPROVED_FREE_MODELS:
        return False, "Model is not in the central approved free-model allowlist."

    config = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    if config and config.allowlisted_models and model_id not in set(config.allowlisted_models):
        return False, "Model is not permitted by the server allowlist configuration."

    try:
        models = catalog if catalog is not None else (_fetch_openrouter_models_catalog() or [])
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


def extract_openrouter_error_detail(resp: httpx.Response) -> str:
    """Extract sanitized error detail from an OpenRouter error response without exposing secrets."""
    try:
        err_obj = resp.json().get("error") or {}
        if isinstance(err_obj, dict):
            raw_meta = str((err_obj.get("metadata") or {}).get("raw") or "")
            msg = str(err_obj.get("message") or "")
            combined = f"{msg} ({raw_meta})" if raw_meta else msg
            return " ".join(combined.split())[:280]
    except Exception:
        pass
    try:
        return " ".join(str(resp.text or "").split())[:240]
    except Exception:
        return ""


def classify_openrouter_http_error(resp: httpx.Response) -> tuple[str, str]:
    """Classify OpenRouter HTTP failures into granular retryable vs terminal categories."""
    detail = extract_openrouter_error_detail(resp)
    lower = detail.lower()
    status_code = int(resp.status_code)

    if status_code == 401:
        return OpenRouterErrorCategory.INVALID_API_KEY, detail or "OpenRouter authentication failed (HTTP 401)."
    if status_code == 402:
        return OpenRouterErrorCategory.INSUFFICIENT_CREDITS, detail or "OpenRouter account reported insufficient credits (HTTP 402)."
    if status_code in {403, 404}:
        return OpenRouterErrorCategory.MODEL_UNAVAILABLE, detail or f"OpenRouter model unavailable (HTTP {status_code})."
    if status_code == 429:
        if any(tok in lower for tok in ("free-models-per-day", "per-day", "per day", "daily limit", "daily quota")):
            return OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED, detail or "OpenRouter daily free-model quota exhausted."
        if any(tok in lower for tok in ("upstream", "provider returned error", "temporarily rate-limited", "capacity", "overloaded")):
            return OpenRouterErrorCategory.PROVIDER_RATE_LIMITED, detail or "Upstream free provider is temporarily rate-limited."
        return OpenRouterErrorCategory.OPENROUTER_REQUEST_RATE_LIMITED, detail or "OpenRouter request rate limit reached."
    return OpenRouterErrorCategory.MODEL_UNAVAILABLE, detail or f"OpenRouter error HTTP {status_code}."


def compute_retry_delay_seconds(
    attempt: int,
    retry_after_header: str = "",
    *,
    max_sleep: float | None = None,
) -> tuple[float, bool]:
    """Return bounded exponential backoff + jitter (or Retry-After if within budget) and whether budget was exceeded."""
    cap = max(
        0.5,
        float(
            max_sleep
            if max_sleep is not None
            else getattr(settings, "OPENROUTER_MAX_RETRY_WAIT_SECONDS", 4.0) or 4.0
        ),
    )
    raw_ra = str(retry_after_header or "").strip()
    if raw_ra:
        try:
            ra_sec = max(0.0, float(raw_ra))
            if ra_sec > cap:
                return cap, True
            return min(cap, ra_sec + random.uniform(0.05, 0.2)), False
        except ValueError:
            pass
    exp = min(cap, 0.4 * (2 ** max(0, attempt)))
    jitter = random.uniform(0.05, 0.35)
    return min(cap, exp + jitter), False


def _cooldown_cache_key(model_id: str) -> str:
    return f"openrouter_model_cooldown:{model_id}"


def is_model_on_cooldown(model_id: str) -> bool:
    if getattr(settings, "TESTING", False):
        return False
    return bool(cache.get(_cooldown_cache_key(model_id)))


def mark_model_cooldown(model_id: str, seconds: float = 15.0) -> None:
    if getattr(settings, "TESTING", False):
        return
    cache.set(_cooldown_cache_key(model_id), True, timeout=max(5, min(60, int(seconds))))


def resolve_free_candidate_models(
    primary_model: str,
    *,
    allow_nvidia: bool = False,
) -> list[str]:
    """Build ordered deduplicated list starting with primary_model followed by configured :free fallbacks."""
    configured_fallbacks = list(getattr(settings, "OPENROUTER_FALLBACK_MODELS", None) or FALLBACK_OPENROUTER_MODELS)
    raw_candidates = [primary_model, *configured_fallbacks, *FALLBACK_OPENROUTER_MODELS]
    candidates: list[str] = []
    for mid in raw_candidates:
        clean = str(mid or "").strip()
        if not clean or clean in candidates:
            continue
        if not clean.endswith(":free") or clean not in APPROVED_FREE_MODELS:
            continue
        if is_nvidia_alternative(clean) and not allow_nvidia:
            continue
        candidates.append(clean)
    return candidates


def verify_free_candidate_models(
    primary_model: str,
    *,
    allow_nvidia: bool = False,
) -> tuple[list[str], list[tuple[str, str]]]:
    """Verify pricing=0 on primary + fallback :free models via one catalog fetch."""
    ordered = resolve_free_candidate_models(primary_model, allow_nvidia=allow_nvidia)
    if not ordered:
        return [], [(primary_model, "No approved ':free' models configured.")]

    try:
        catalog = _fetch_openrouter_models_catalog()
    except Exception:
        return [], [(m, "Unable to verify zero pricing from OpenRouter metadata.") for m in ordered]

    verified: list[str] = []
    rejected: list[tuple[str, str]] = []
    for mid in ordered:
        ok, reason = verify_openrouter_model_is_free(mid, catalog=catalog)
        if ok:
            verified.append(mid)
        else:
            rejected.append((mid, reason))

    # Prioritize healthy models not on temporary upstream cooldown, keeping cooled ones at tail
    ready = [m for m in verified if not is_model_on_cooldown(m)]
    cooled = [m for m in verified if is_model_on_cooldown(m)]
    return [*ready, *cooled], rejected


def build_openrouter_payload(
    model_id: str,
    messages: list[dict[str, str]],
    *,
    fallback_models: list[str] | None = None,
) -> dict[str, Any]:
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

    if fallback_models:
        safe_fallbacks = [
            m
            for m in fallback_models
            if isinstance(m, str) and m.endswith(":free") and m in APPROVED_FREE_MODELS
        ]
        if len(safe_fallbacks) > 1 or (len(safe_fallbacks) == 1 and safe_fallbacks[0] != model_id):
            deduped = [model_id, *[m for m in safe_fallbacks if m != model_id]]
            payload["models"] = deduped[:3]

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


def _error_notice_for_status(status_code: int, category: str = "") -> tuple[str, str]:
    if category == OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED:
        return UsageRecord.Status.RATE_LIMITED, "Daily free AI quota reached; used rule-based analysis instead."
    if category == OpenRouterErrorCategory.PROVIDER_RATE_LIMITED:
        return UsageRecord.Status.RATE_LIMITED, "Free cloud AI providers are temporarily rate-limited upstream; used rule-based analysis."
    if category == OpenRouterErrorCategory.OPENROUTER_REQUEST_RATE_LIMITED or status_code == 429:
        return UsageRecord.Status.RATE_LIMITED, "Free cloud AI request rate limit hit; used rule-based analysis."
    if category == OpenRouterErrorCategory.INVALID_API_KEY or status_code == 401:
        return UsageRecord.Status.ERROR, "OpenRouter rejected authentication (HTTP 401); used rule-based analysis."
    if category == OpenRouterErrorCategory.INSUFFICIENT_CREDITS or status_code == 402:
        return UsageRecord.Status.RATE_LIMITED, "Free account credits limit reported (HTTP 402); used rule-based analysis."
    if status_code == 403:
        return (
            UsageRecord.Status.FALLBACK_NO_AI,
            "OpenRouter blocked request policy/region (HTTP 403); used rule-based analysis.",
        )
    if status_code == 404 or category == OpenRouterErrorCategory.MODEL_UNAVAILABLE:
        return (
            UsageRecord.Status.ERROR,
            "Free cloud AI models are temporarily unavailable; used rule-based analysis.",
        )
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

        allow_nvidia = bool(
            getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False)
        )
        if allow_nvidia:
            nv_consent = (
                ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_nvidia_data_notice")
                .order_by("-granted_at")
                .first()
            )
            allow_nvidia = bool(nv_consent and nv_consent.granted and nv_consent.revoked_at is None)

        # Gate NVIDIA primary selection explicitly if configured directly without consent
        if is_nvidia_alternative(model_id) and not allow_nvidia:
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

        # Verify primary + free fallbacks against :free suffix, strict allowlist, and live $0.00 pricing
        if not model_id or not model_id.endswith(":free") or model_id not in APPROVED_FREE_MODELS:
            is_free, reason = verify_openrouter_model_is_free(model_id)
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id or "unset",
                status=UsageRecord.Status.REJECTED_PAID,
            )
            return self._fallback(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
                notice=f"Cloud model blocked ({reason}); used rule-based analysis instead.",
            )

        verified_candidates, rejected = verify_free_candidate_models(model_id, allow_nvidia=allow_nvidia)
        if not verified_candidates:
            reason = rejected[0][1] if rejected else "No verified zero-cost model available."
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

        # Check content-hash cache across verified free candidates
        prompt = build_analysis_prompt(blocks, allowed_visual_types, audience, density)
        for cand_model in verified_candidates:
            cand_hash = hashlib.sha256(f"{cand_model}:{prompt}".encode()).hexdigest()
            cached = AnalysisCache.objects.filter(cache_key=cand_hash, expires_at__gt=timezone.now()).first()
            if cached:
                parsed = AIAnalysisOutputSchema.model_validate(cached.response_json)
                UsageRecord.objects.create(
                    user=user,
                    document=document,
                    model_id=cand_model,
                    content_hash=cand_hash,
                    cache_hit=True,
                    status=UsageRecord.Status.SUCCESS,
                    request_count=0,
                )
                return ProviderAnalysisResult(
                    provider_used="openrouter",
                    model_id=cand_model,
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
        counted_statuses = [
            UsageRecord.Status.SUCCESS,
            UsageRecord.Status.RATE_LIMITED,
            UsageRecord.Status.ERROR,
        ]
        user_used = sum(
            UsageRecord.objects.filter(
                user=user, usage_date=today, status__in=counted_statuses, cache_hit=False
            ).values_list("request_count", flat=True)
        )
        global_used = sum(
            UsageRecord.objects.filter(
                usage_date=today, status__in=counted_statuses, cache_hit=False
            ).values_list("request_count", flat=True)
        )
        if user_used >= settings.OPENROUTER_DAILY_USER_LIMIT or global_used >= settings.OPENROUTER_DAILY_GLOBAL_LIMIT:
            UsageRecord.objects.create(
                user=user,
                document=document,
                model_id=model_id,
                content_hash=hashlib.sha256(f"{model_id}:{prompt}".encode()).hexdigest(),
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
        headers = {
            "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://docupolish.local",
            "X-Title": "DocuPolish",
        }
        chat_url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/chat/completions"

        last_status_code = 502
        last_category = OpenRouterErrorCategory.MODEL_UNAVAILABLE
        last_notice = "No compliant zero-retention free route was available; used rule-based analysis instead."
        max_attempts_per_model = 2

        for idx, cand_model in enumerate(verified_candidates):
            remaining_fallbacks = verified_candidates[idx + 1 :]
            cand_hash = hashlib.sha256(f"{cand_model}:{prompt}".encode()).hexdigest()
            payload = build_openrouter_payload(
                cand_model,
                messages,
                fallback_models=[cand_model, *remaining_fallbacks] if remaining_fallbacks else None,
            )

            for attempt in range(max_attempts_per_model):
                try:
                    resp = httpx.post(
                        chat_url,
                        json=payload,
                        headers=headers,
                        timeout=30.0,
                    )
                except httpx.TimeoutException:
                    last_category = OpenRouterErrorCategory.NETWORK_TIMEOUT
                    last_notice = "OpenRouter request timed out; used rule-based analysis instead."
                    logger.warning("OpenRouter request timed out on model=%s attempt=%s", cand_model, attempt + 1)
                    if attempt < max_attempts_per_model - 1:
                        delay, _ = compute_retry_delay_seconds(attempt)
                        time.sleep(delay)
                        continue
                    UsageRecord.objects.create(
                        user=user,
                        document=document,
                        model_id=cand_model,
                        content_hash=cand_hash,
                        status=UsageRecord.Status.ERROR,
                    )
                    break
                except httpx.TransportError:
                    last_category = OpenRouterErrorCategory.NETWORK_TIMEOUT
                    last_notice = "Network error reaching OpenRouter; used rule-based analysis instead."
                    UsageRecord.objects.create(
                        user=user,
                        document=document,
                        model_id=cand_model,
                        content_hash=cand_hash,
                        status=UsageRecord.Status.ERROR,
                    )
                    break

                if resp.status_code >= 400:
                    category, sanitized_detail = classify_openrouter_http_error(resp)
                    last_status_code = resp.status_code
                    last_category = category
                    usage_status, last_notice = _error_notice_for_status(resp.status_code, category=category)

                    if category in {
                        OpenRouterErrorCategory.INVALID_API_KEY,
                        OpenRouterErrorCategory.INSUFFICIENT_CREDITS,
                        OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED,
                    }:
                        UsageRecord.objects.create(
                            user=user,
                            document=document,
                            model_id=cand_model,
                            content_hash=cand_hash,
                            status=usage_status,
                        )
                        return self._fallback(
                            blocks,
                            allowed_visual_types=allowed_visual_types,
                            audience=audience,
                            density=density,
                            notice=last_notice,
                        )

                    if resp.status_code == 429 or resp.status_code >= 500:
                        retry_after = str(resp.headers.get("Retry-After") or "").strip()
                        delay, exceeds_budget = compute_retry_delay_seconds(attempt, retry_after)
                        mark_model_cooldown(cand_model, seconds=delay)
                        logger.warning(
                            "OpenRouter transient failure model=%s status=%s category=%s attempt=%s detail=%s",
                            cand_model,
                            resp.status_code,
                            category,
                            attempt + 1,
                            sanitized_detail[:120],
                        )
                        # If another fallback exists and Retry-After exceeds wait budget (or this was last attempt), switch model
                        if attempt < max_attempts_per_model - 1 and not exceeds_budget:
                            time.sleep(delay)
                            continue
                        UsageRecord.objects.create(
                            user=user,
                            document=document,
                            model_id=cand_model,
                            content_hash=cand_hash,
                            status=usage_status,
                        )
                        break

                    # 403/404 model unavailable -> record & advance immediately to next verified free model
                    UsageRecord.objects.create(
                        user=user,
                        document=document,
                        model_id=cand_model,
                        content_hash=cand_hash,
                        status=usage_status,
                    )
                    break

                try:
                    data = resp.json()
                    returned_model = str(data.get("model") or cand_model).strip()
                    if returned_model and (
                        not returned_model.endswith(":free") or returned_model not in APPROVED_FREE_MODELS
                    ):
                        logger.warning("OpenRouter returned non-approved or paid model variant; rejecting output")
                        UsageRecord.objects.create(
                            user=user,
                            document=document,
                            model_id=returned_model[:128],
                            content_hash=cand_hash,
                            status=UsageRecord.Status.REJECTED_PAID,
                        )
                        last_notice = "Returned model was not confirmed free; used rule-based analysis instead."
                        break

                    raw_content = data["choices"][0]["message"]["content"]
                    parsed_dict = extract_json_object(raw_content)
                    parsed = AIAnalysisOutputSchema.model_validate(parsed_dict)

                    used_fallback = returned_model != model_id
                    AnalysisCache.objects.update_or_create(
                        cache_key=cand_hash,
                        defaults={
                            "provider_name": "openrouter",
                            "model_id": returned_model,
                            "response_json": parsed.model_dump(),
                            "expires_at": timezone.now() + timedelta(hours=24),
                        },
                    )
                    UsageRecord.objects.create(
                        user=user,
                        document=document,
                        model_id=returned_model,
                        content_hash=cand_hash,
                        status=UsageRecord.Status.SUCCESS,
                    )
                    notice = (
                        f"Primary model {model_id} was busy; completed with free fallback model {returned_model}."
                        if used_fallback
                        else ""
                    )
                    return ProviderAnalysisResult(
                        provider_used="openrouter",
                        model_id=returned_model,
                        suggestions=parsed.suggestions,
                        fallback_triggered=used_fallback,
                        notice=notice,
                        metadata={
                            "topic": parsed.topic,
                            "summary": parsed.summary,
                            "recommended_density": parsed.recommended_density,
                            "heading_classifications": [h.model_dump() for h in parsed.heading_classifications],
                            "section_analyses": [s.model_dump() for s in parsed.section_analyses],
                            "education_recommendation": (
                                parsed.education_recommendation.model_dump() if parsed.education_recommendation else None
                            ),
                            "fallback_used": used_fallback,
                            "primary_model": model_id,
                        },
                    )
                except (ValueError, KeyError, IndexError, ValidationError, json.JSONDecodeError):
                    logger.warning("OpenRouter model=%s returned invalid JSON or schema mismatch", cand_model)
                    last_category = OpenRouterErrorCategory.MODEL_UNAVAILABLE
                    last_notice = "Cloud AI returned unparseable output; used rule-based analysis instead."
                    UsageRecord.objects.create(
                        user=user,
                        document=document,
                        model_id=cand_model,
                        content_hash=cand_hash,
                        status=UsageRecord.Status.FALLBACK_NO_AI,
                    )
                    break

        return self._fallback(
            blocks,
            allowed_visual_types=allowed_visual_types,
            audience=audience,
            density=density,
            notice=last_notice,
        )


def run_openrouter_diagnostics(*, send_completion: bool = True) -> dict[str, Any]:
    """Run non-secret OpenRouter diagnostics across configured primary & verified :free fallbacks."""
    model_id = (settings.OPENROUTER_MODEL or "").strip() or PRIMARY_OPENROUTER_MODEL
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
        "fallback_used": False,
        "models_tried": [],
        "error_category": "",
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

    verified_candidates, rejected = verify_free_candidate_models(model_id, allow_nvidia=nvidia_enabled)
    if not verified_candidates:
        result["reason"] = rejected[0][1] if rejected else "No verified zero-cost model available."
        return result
    result["pricing_verified_free"] = True

    if not send_completion:
        result["status"] = "verified_ready"
        result["reason"] = f"Verified {len(verified_candidates)} free model(s) at zero pricing."
        return result

    messages = [
        {"role": "system", "content": "Return ONLY a valid JSON object with no extra prose."},
        {"role": "user", "content": 'Return JSON: {"status":"ok","service":"DocuPolish"}'},
    ]
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://docupolish.local",
        "X-Title": "DocuPolish",
    }

    last_reason = "OpenRouter free models are currently unavailable."
    last_category = OpenRouterErrorCategory.MODEL_UNAVAILABLE

    for idx, cand_model in enumerate(verified_candidates):
        result["models_tried"].append(cand_model)
        remaining = verified_candidates[idx + 1 :]
        payload = build_openrouter_payload(
            cand_model,
            messages,
            fallback_models=[cand_model, *remaining] if remaining else None,
        )
        payload["max_tokens"] = 64

        try:
            result["test_request_sent"] = True
            resp = httpx.post(f"{base_url}/chat/completions", json=payload, headers=headers, timeout=25.0)
            if resp.status_code >= 400:
                category, err_detail = classify_openrouter_http_error(resp)
                last_category = category
                last_reason = f"HTTP {resp.status_code}: {err_detail}"
                if category in {
                    OpenRouterErrorCategory.INVALID_API_KEY,
                    OpenRouterErrorCategory.INSUFFICIENT_CREDITS,
                    OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED,
                }:
                    result["error_category"] = category
                    result["reason"] = last_reason
                    return result
                mark_model_cooldown(cand_model)
                continue

            data = resp.json()
            returned_model = str(data.get("model") or cand_model).strip()
            if returned_model and (
                not returned_model.endswith(":free") or returned_model not in APPROVED_FREE_MODELS
            ):
                last_category = OpenRouterErrorCategory.MODEL_UNAVAILABLE
                last_reason = f"Returned model '{returned_model}' was rejected by free-only policy."
                continue

            raw_content = str(data["choices"][0]["message"]["content"])
            parsed = extract_json_object(raw_content)
            if not isinstance(parsed, dict) or not parsed:
                last_reason = "Response JSON object was empty."
                continue

            result["returned_model"] = returned_model
            result["fallback_used"] = returned_model != model_id
            result["response_valid"] = True
            result["status"] = "success"
            result["error_category"] = ""
            result["reason"] = (
                f"Live free OpenRouter request succeeded via fallback model {returned_model} (primary {model_id} was busy)."
                if result["fallback_used"]
                else "Live free OpenRouter request verified successfully."
            )
            return result
        except httpx.TimeoutException:
            last_category = OpenRouterErrorCategory.NETWORK_TIMEOUT
            last_reason = "Request timed out while waiting for OpenRouter."
        except Exception as exc:
            last_category = OpenRouterErrorCategory.MODEL_UNAVAILABLE
            last_reason = f"Validation or transport error: {type(exc).__name__}"

    result["error_category"] = last_category
    result["reason"] = last_reason
    return result

