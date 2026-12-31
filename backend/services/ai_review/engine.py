"""Enhance with AI review engine: model verification, chunking, retries, error mapping, and NoAI fallback."""

from __future__ import annotations

import hashlib
import json
import logging
import random
import threading
import time
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

import httpx
from django.conf import settings
from django.core.cache import cache
from django.db import close_old_connections
from django.utils import timezone
from huey.contrib.djhuey import task
from pydantic import ValidationError

from apps.accounts.models import ConsentRecord, User, UserPreference
from apps.ai.models import (
    AIProviderConfiguration,
    AIReview,
    AISuggestion,
    AnalysisCache,
    UsageRecord,
    default_ai_review_stages,
)
from apps.documents.models import Document, DocumentVersion
from apps.processing.models import ProcessingJob
from providers.openrouter import (
    APPROVED_FREE_MODELS,
    MODEL_CAPABILITIES,
    PRIMARY_OPENROUTER_MODEL,
    OpenRouterErrorCategory,
    build_openrouter_payload,
    classify_openrouter_http_error,
    compute_retry_delay_seconds,
    extract_json_object,
    is_model_zero_priced,
    is_nvidia_alternative,
    mark_model_cooldown,
    resolve_free_candidate_models,
)
from services.ai_review.no_ai_checks import (
    REVIEWABLE_BLOCK_TYPES,
    block_plain_text,
    run_basic_content_checks,
)
from services.ai_review.prompt import (
    REVIEW_SYSTEM_PROMPT,
    build_chunk_review_prompt,
    build_regenerate_prompt,
    build_whole_doc_prompt,
)
from services.ai_review.schemas import (
    AISuggestionCandidateSchema,
    ChunkReviewResponseSchema,
    WholeDocReviewResponseSchema,
)
from services.ai_review.validator import (
    compute_review_summary,
    validate_candidates,
)
from services.extraction.import_report import sanitize_import_report_for_client

logger = logging.getLogger(__name__)

_META_CACHE_TTL_SEC = 300
_DEFAULT_CONTEXT_TOKENS = 8192

_STUCK_QUEUED_SECONDS = 45
_STUCK_RUNNING_SECONDS = 600

ERROR_MESSAGES = {
    "disabled": "AI review isn't set up on this server.",
    "auth_failed": "The AI service couldn't be reached with the current settings.",
    "quota_reached": "Today's free AI quota has been reached for now.",
    "provider_rate_limited": "Free AI providers are temporarily rate-limited upstream. Please retry in a moment.",
    "rate_limited": "The AI service is busy. Try again in a minute.",
    "model_unavailable": "No verified free AI model is available right now.",
    "network_timeout": "Couldn't reach the AI service.",
    "malformed_output": "The AI returned an answer Docrift couldn't use.",
    "worker_timeout": "The review hasn't started. Try again in a moment.",
}


@dataclass
class VerifiedModelMeta:
    ok: bool
    model_id: str
    context_length: int = _DEFAULT_CONTEXT_TOKENS
    supports_json_schema: bool = False
    supports_json_object: bool = True
    error_code: str = ""
    error_message: str = ""


def _disable_openrouter_model_in_config(model_id: str) -> None:
    cfg = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    if cfg:
        cfg.pricing_verified_free = False
        cfg.save(update_fields=["pricing_verified_free", "updated_at"])


def fetch_verified_openrouter_meta(
    model_id: str,
    *,
    disable_on_fail: bool = True,
) -> VerifiedModelMeta:
    """Verify configured model is allowlisted, :free, and $0.00 priced via live metadata (briefly cached)."""
    clean_id = (model_id or "").strip()
    if not clean_id or not clean_id.endswith(":free") or clean_id not in APPROVED_FREE_MODELS:
        return VerifiedModelMeta(
            ok=False,
            model_id=clean_id,
            error_code="model_unavailable",
            error_message=ERROR_MESSAGES["model_unavailable"],
        )

    cfg = AIProviderConfiguration.objects.filter(provider_name="openrouter").first()
    if cfg and cfg.allowlisted_models and clean_id not in set(cfg.allowlisted_models):
        return VerifiedModelMeta(
            ok=False,
            model_id=clean_id,
            error_code="model_unavailable",
            error_message=ERROR_MESSAGES["model_unavailable"],
        )

    cache_key = f"openrouter_meta_v2:{clean_id}"
    cached = cache.get(cache_key)
    if isinstance(cached, dict):
        return VerifiedModelMeta(**cached)

    url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/models"
    try:
        resp = httpx.get(url, timeout=10.0, headers={"User-Agent": "Docrift/1.0"})
        resp.raise_for_status()
        models = resp.json().get("data", [])
        match = next((m for m in models if m.get("id") == clean_id), None)
        if not match or not is_model_zero_priced(match):
            if disable_on_fail:
                _disable_openrouter_model_in_config(clean_id)
            res = VerifiedModelMeta(
                ok=False,
                model_id=clean_id,
                error_code="model_unavailable",
                error_message=ERROR_MESSAGES["model_unavailable"],
            )
            cache.set(cache_key, res.__dict__, timeout=60)
            return res

        ctx_len = int(match.get("context_length") or _DEFAULT_CONTEXT_TOKENS)
        supported_params = set(match.get("supported_parameters") or [])
        cap = MODEL_CAPABILITIES.get(clean_id, {})
        supports_schema = cap.get("response_mode") == "json_schema" and (
            not supported_params or "structured_outputs" in supported_params or "response_format" in supported_params
        )
        supports_obj = cap.get("response_mode") == "json_object" and (
            not supported_params or "response_format" in supported_params
        )
        if cfg:
            cfg.pricing_verified_free = True
            cfg.last_pricing_verified_at = timezone.now()
            cfg.save(update_fields=["pricing_verified_free", "last_pricing_verified_at", "updated_at"])

        res = VerifiedModelMeta(
            ok=True,
            model_id=clean_id,
            context_length=max(2048, ctx_len),
            supports_json_schema=supports_schema,
            supports_json_object=supports_obj,
        )
        cache.set(cache_key, res.__dict__, timeout=_META_CACHE_TTL_SEC)
        return res
    except Exception:
        if disable_on_fail:
            _disable_openrouter_model_in_config(clean_id)
        return VerifiedModelMeta(
            ok=False,
            model_id=clean_id,
            error_code="model_unavailable",
            error_message=ERROR_MESSAGES["model_unavailable"],
        )


def resolve_configured_cloud_model(user: User) -> str:
    """Resolve OpenRouter model strictly from server configuration / allowlist (never arbitrary client input)."""
    prefs, _ = UserPreference.objects.get_or_create(user=user)
    configured = (settings.OPENROUTER_MODEL or "").strip() or PRIMARY_OPENROUTER_MODEL
    pref_model = (prefs.default_selected_openrouter_model or "").strip()
    if pref_model and pref_model in APPROVED_FREE_MODELS:
        if not is_nvidia_alternative(pref_model) or getattr(
            settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False
        ):
            return pref_model
    return configured


def has_valid_cloud_consent(user: User, model_id: str, provider_name: str = "openrouter") -> bool:
    """Check explicit non-revoked consent matching provider and active model."""
    latest = (
        ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_processing")
        .order_by("-granted_at")
        .first()
    )
    if not latest or not latest.granted or latest.revoked_at is not None:
        return False
    if latest.consent_text_version != ConsentRecord.CONSENT_TEXT_VERSION:
        return False
    if latest.provider_name and latest.provider_name != provider_name:
        return False
    if latest.model_id and model_id and latest.model_id != model_id:
        return False
    if is_nvidia_alternative(model_id):
        nv = (
            ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_nvidia_data_notice")
            .order_by("-granted_at")
            .first()
        )
        if not nv or not nv.granted or nv.revoked_at is not None:
            return False
    return True


def remaining_daily_cloud_requests(user: User) -> tuple[int, int, int]:
    """Return (remaining, user_limit, user_used) counting all non-cached cloud calls including failed quota attempts."""
    today = timezone.localdate()
    counted_statuses = [
        UsageRecord.Status.SUCCESS,
        UsageRecord.Status.RATE_LIMITED,
        UsageRecord.Status.ERROR,
    ]
    user_used = sum(
        UsageRecord.objects.filter(user=user, usage_date=today, status__in=counted_statuses, cache_hit=False)
        .exclude(provider_config__provider_name="ollama")
        .values_list("request_count", flat=True)
    )
    global_used = sum(
        UsageRecord.objects.filter(usage_date=today, status__in=counted_statuses, cache_hit=False)
        .exclude(provider_config__provider_name="ollama")
        .values_list("request_count", flat=True)
    )
    user_rem = max(0, settings.OPENROUTER_DAILY_USER_LIMIT - user_used)
    global_rem = max(0, settings.OPENROUTER_DAILY_GLOBAL_LIMIT - global_used)
    return min(user_rem, global_rem), settings.OPENROUTER_DAILY_USER_LIMIT, user_used


@dataclass
class ChunkPlan:
    reviewable_blocks: list[dict[str, Any]]
    skipped_sections: list[dict[str, Any]]
    chunks: list[list[dict[str, Any]]]
    outline_digests: list[dict[str, Any]]
    sections_total: int


def build_review_chunks(
    blocks: list[dict[str, Any]],
    *,
    extraction_notes: list[dict[str, Any]] | None = None,
    context_length_tokens: int = _DEFAULT_CONTEXT_TOKENS,
    target_block_ids: list[str] | None = None,
) -> ChunkPlan:
    """Partition document into section/block-aligned chunks + identify non-reviewed skipped sections."""
    target_set = {str(b) for b in (target_block_ids or []) if str(b).strip()}
    unextracted_ids = {
        str(n.get("block_id"))
        for n in (extraction_notes or [])
        if isinstance(n, dict)
        and n.get("block_id")
        and (
            n.get("category") == "not_extracted"
            or str(n.get("code") or "") in {"scanned_page_no_text", "ocr_empty", "ocr_failed"}
        )
    }

    reviewable: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    current_section = "Document opening"
    sections_seen: list[str] = []

    for b in blocks:
        bid = str(b.get("id") or "")
        btype = str(b.get("type") or "")
        if btype == "heading" and (b.get("text") or "").strip():
            current_section = str(b.get("text") or "").strip()[:140]
            if not target_set or bid in target_set:
                sections_seen.append(current_section)

        if target_set and bid not in target_set:
            continue

        if btype not in REVIEWABLE_BLOCK_TYPES:
            reason = (
                "Tables are preserved as structured data and excluded from MVP text rewrites."
                if btype == "table"
                else f"Visual or non-prose element ({btype.replace('_', ' ')}) is not modified."
            )
            skipped.append(
                {
                    "block_id": bid,
                    "section_title": current_section,
                    "block_type": btype,
                    "reason": reason,
                }
            )
            continue

        if bid in unextracted_ids:
            skipped.append(
                {
                    "block_id": bid,
                    "section_title": current_section,
                    "block_type": btype,
                    "reason": "Flagged during import as incomplete/unextracted; skipped so content is not guessed.",
                }
            )
            continue

        txt = block_plain_text(b).strip()
        if not txt:
            continue
        annotated = dict(b)
        annotated["_section_title"] = current_section
        reviewable.append(annotated)

    # Approximate character budget per chunk safely below half of context window (~3 chars/token)
    max_chunk_chars = max(3200, min(int(context_length_tokens * 1.4), 14000))
    chunks: list[list[dict[str, Any]]] = []
    current_chunk: list[dict[str, Any]] = []
    current_chars = 0

    for b in reviewable:
        b_len = len(block_plain_text(b)) + 80
        # Prefer breaking on headings once chunk already has substantial content
        if current_chunk and (
            current_chars + b_len > max_chunk_chars
            or (b.get("type") == "heading" and current_chars > max_chunk_chars * 0.65)
        ):
            chunks.append(current_chunk)
            current_chunk = []
            current_chars = 0
        current_chunk.append(b)
        current_chars += b_len
    if current_chunk:
        chunks.append(current_chunk)

    # Build outline & section digests for Pass 2 whole-document consistency/missing-content pass
    outline_digests: list[dict[str, Any]] = []
    digest_bucket: dict[str, dict[str, Any]] = {}
    for b in reviewable:
        sec = str(b.get("_section_title") or "Document opening")
        entry = digest_bucket.setdefault(
            sec,
            {
                "section_title": sec,
                "anchor_block_id": str(b.get("id") or ""),
                "excerpt": "",
                "block_count": 0,
            },
        )
        entry["block_count"] += 1
        if len(entry["excerpt"]) < 260:
            snippet = block_plain_text(b).strip()
            if snippet:
                entry["excerpt"] = (entry["excerpt"] + " " + snippet).strip()[:280]
    outline_digests = list(digest_bucket.values())[:25]

    return ChunkPlan(
        reviewable_blocks=reviewable,
        skipped_sections=skipped,
        chunks=chunks,
        outline_digests=outline_digests,
        sections_total=max(1, len(sections_seen)) if reviewable else 0,
    )


def reconcile_stuck_review_jobs(
    *,
    document: Document | None = None,
    review: AIReview | None = None,
    queued_timeout_seconds: int = _STUCK_QUEUED_SECONDS,
    running_timeout_seconds: int = _STUCK_RUNNING_SECONDS,
    boot_time: Any = None,
) -> int:
    """Transition timed-out or pre-boot orphaned AI reviews to terminal FAILED state."""
    from services.async_runner import PROCESS_STARTED_AT, resolve_execution_mode

    now = timezone.now()
    mode = resolve_execution_mode()
    ref_boot = boot_time if boot_time is not None else PROCESS_STARTED_AT
    qs = AIReview.objects.filter(
        status__in=[AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING]
    )
    if review is not None:
        qs = qs.filter(pk=review.id)
    elif document is not None:
        qs = qs.filter(document=document)

    updated = 0
    for rev in qs:
        elapsed_queued = (now - rev.created_at).total_seconds()
        is_stuck_queued = rev.status == AIReview.Status.QUEUED and elapsed_queued >= queued_timeout_seconds
        anchor = rev.started_at or rev.created_at
        elapsed_running = (now - anchor).total_seconds()
        is_stuck_running = (
            rev.status in {AIReview.Status.RUNNING, AIReview.Status.VALIDATING}
            and elapsed_running >= running_timeout_seconds
        )
        is_preboot_orphan = mode == "in_process" and rev.created_at < ref_boot
        if is_stuck_queued or is_stuck_running or is_preboot_orphan:
            logger.warning(
                "AIReview stuck timeout reached (review_id=%s document_id=%s status=%s)",
                rev.id,
                rev.document_id,
                rev.status,
            )
            _fail_review(rev, "worker_timeout", ERROR_MESSAGES["worker_timeout"])
            updated += 1
    if review is not None and updated:
        review.refresh_from_db()
    return updated


def estimate_ai_review(document: Document, user: User, options: dict[str, Any] | None = None) -> dict[str, Any]:
    """Preflight summary showing sections to review, request estimate, consent state, and disabled reasons."""
    reconcile_stuck_review_jobs(document=document)
    opts = options or {}
    latest = document.versions.order_by("-version_number").first()
    prefs, _ = UserPreference.objects.get_or_create(user=user)
    requested_mode = str(opts.get("mode") or prefs.ai_mode or "cloud_with_consent")
    target_block_ids = [str(b) for b in (opts.get("target_block_ids") or []) if str(b).strip()]

    blocks = list((latest.content_json or {}).get("blocks", [])) if latest else []
    import_report = sanitize_import_report_for_client(latest.import_report_json if latest else {})
    notes = list(import_report.get("extraction_notes") or [])

    plan = build_review_chunks(
        blocks,
        extraction_notes=notes,
        target_block_ids=target_block_ids or None,
    )
    active_model = resolve_configured_cloud_model(user)
    remaining, daily_limit, used_today = remaining_daily_cloud_requests(user)
    cloud_configured = bool(settings.OPENROUTER_ENABLED and (settings.OPENROUTER_API_KEY or "").strip())
    consent_ok = has_valid_cloud_consent(user, active_model, "openrouter")
    enhance_my_doc_running = document.processing_jobs.filter(
        status__in=[ProcessingJob.Status.QUEUED, ProcessingJob.Status.RUNNING]
    ).exists()
    review_running = document.ai_reviews.filter(
        status__in=[AIReview.Status.QUEUED, AIReview.Status.RUNNING, AIReview.Status.VALIDATING]
    ).exists()

    # Pass 1 chunks + 1 Pass 2 whole-document request (when >1 block exists)
    est_requests = len(plan.chunks) + (1 if len(plan.outline_digests) > 0 and len(plan.chunks) > 0 else 0)
    if requested_mode == "none":
        est_requests = 0

    disabled_reasons: list[str] = []
    if not latest or not plan.reviewable_blocks:
        disabled_reasons.append("Document has no reviewable text sections.")
    if import_report.get("import_state") == "failed":
        disabled_reasons.append("Document extraction failed; upload a readable document first.")
    if enhance_my_doc_running:
        disabled_reasons.append("Enhance My Doc is currently running on this document.")
    if review_running:
        disabled_reasons.append("An AI content review is already in progress.")

    exceeds_quota = cloud_configured and requested_mode != "none" and remaining < est_requests and remaining <= 0
    if cloud_configured and requested_mode != "none" and remaining == 0:
        disabled_reasons.append("Today's free AI request limit has been reached (basic checks still work).")

    return {
        "version_number": latest.version_number if latest else 0,
        "sections_count": plan.sections_total,
        "reviewable_blocks": len(plan.reviewable_blocks),
        "skipped_count": len(plan.skipped_sections),
        "estimated_requests": est_requests,
        "remaining_daily_requests": remaining,
        "daily_limit": daily_limit,
        "used_today": used_today,
        "exceeds_remaining": remaining < est_requests,
        "exceeds_quota": exceeds_quota,
        "cloud_configured": cloud_configured,
        "ollama_enabled": bool(settings.OLLAMA_ENABLED),
        "active_model": active_model if cloud_configured else "",
        "consent_granted": consent_ok,
        "consent_text": ConsentRecord.POLICY_SUMMARY,
        "consent_version": ConsentRecord.CONSENT_TEXT_VERSION,
        "enhance_my_doc_running": enhance_my_doc_running,
        "review_running": review_running,
        "disabled_reasons": disabled_reasons,
    }


@dataclass
class OpenRouterCallResult:
    ok: bool
    parsed_json: dict[str, Any] = field(default_factory=dict)
    returned_model: str = ""
    error_code: str = ""
    error_message: str = ""
    requests_made: int = 0


def _map_http_error(status_code: int, retry_after: str = "", category: str = "") -> tuple[str, str]:
    if category == OpenRouterErrorCategory.INVALID_API_KEY or status_code == 401:
        return "auth_failed", ERROR_MESSAGES["auth_failed"]
    if category in {
        OpenRouterErrorCategory.INSUFFICIENT_CREDITS,
        OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED,
    } or status_code == 402:
        return "quota_reached", ERROR_MESSAGES["quota_reached"]
    if category == OpenRouterErrorCategory.PROVIDER_RATE_LIMITED:
        suffix = f" (Retry after {retry_after}s.)" if retry_after.isdigit() else ""
        return "provider_rate_limited", ERROR_MESSAGES["provider_rate_limited"] + suffix
    if category == OpenRouterErrorCategory.OPENROUTER_REQUEST_RATE_LIMITED or status_code == 429:
        suffix = f" (Retry after {retry_after}s.)" if retry_after.isdigit() else ""
        return "rate_limited", ERROR_MESSAGES["rate_limited"] + suffix
    if status_code in {403, 404} or category == OpenRouterErrorCategory.MODEL_UNAVAILABLE:
        return "model_unavailable", ERROR_MESSAGES["model_unavailable"]
    return "network_timeout", ERROR_MESSAGES["network_timeout"]


def _build_review_payload(
    *,
    model_id: str,
    user_prompt: str,
    response_schema_cls: Any,
    meta: VerifiedModelMeta,
    fallback_models: list[str] | None = None,
) -> dict[str, Any]:
    messages = [
        {"role": "system", "content": REVIEW_SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
    payload = build_openrouter_payload(
        model_id,
        messages,
        fallback_models=fallback_models,
    )
    if meta.supports_json_schema:
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": "docrift_ai_review",
                "strict": False,
                "schema": response_schema_cls.model_json_schema(),
            },
        }
    elif not meta.supports_json_object:
        payload.pop("response_format", None)
    return payload


def call_openrouter_review_json(
    *,
    model_id: str,
    user_prompt: str,
    response_schema_cls: Any,
    meta: VerifiedModelMeta,
    fallback_candidates: list[VerifiedModelMeta] | None = None,
    request_id: str = "",
) -> OpenRouterCallResult:
    """Execute OpenRouter review call with bounded backoff/jitter and automatic :free model fallback."""
    headers = {
        "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://docrift.local",
        "X-Title": "Docrift",
    }
    url = f"{settings.OPENROUTER_BASE_URL.rstrip('/')}/chat/completions"

    candidate_metas: list[VerifiedModelMeta] = [meta]
    for fb_meta in fallback_candidates or []:
        if fb_meta.ok and fb_meta.model_id != meta.model_id and fb_meta.model_id.endswith(":free"):
            candidate_metas.append(fb_meta)

    requests_made = 0
    max_attempts_per_model = 2
    last_raw = ""
    last_err_code = "network_timeout"
    last_err_msg = ERROR_MESSAGES["network_timeout"]

    for idx, cand_meta in enumerate(candidate_metas):
        cand_id = cand_meta.model_id
        remaining_ids = [m.model_id for m in candidate_metas[idx + 1 :]]
        payload = _build_review_payload(
            model_id=cand_id,
            user_prompt=user_prompt,
            response_schema_cls=response_schema_cls,
            meta=cand_meta,
            fallback_models=[cand_id, *remaining_ids] if remaining_ids else None,
        )
        returned_model = cand_id

        for attempt in range(max_attempts_per_model):
            try:
                requests_made += 1
                resp = httpx.post(url, json=payload, headers=headers, timeout=35.0)
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                logger.warning(
                    "AI review transport error [%s] model=%s attempt=%s: %s",
                    request_id,
                    cand_id,
                    attempt + 1,
                    type(exc).__name__,
                )
                last_err_code = "network_timeout"
                last_err_msg = ERROR_MESSAGES["network_timeout"]
                if attempt < max_attempts_per_model - 1:
                    delay, _ = compute_retry_delay_seconds(attempt)
                    time.sleep(delay)
                    continue
                break

            if resp.status_code >= 400:
                category, _ = classify_openrouter_http_error(resp)
                retry_after = str(resp.headers.get("Retry-After") or "").strip()
                err_code, err_msg = _map_http_error(resp.status_code, retry_after=retry_after, category=category)
                last_err_code, last_err_msg = err_code, err_msg
                logger.warning(
                    "AI review provider error [%s] model=%s status=%s category=%s",
                    request_id,
                    cand_id,
                    resp.status_code,
                    category,
                )

                if category in {
                    OpenRouterErrorCategory.INVALID_API_KEY,
                    OpenRouterErrorCategory.INSUFFICIENT_CREDITS,
                    OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED,
                }:
                    return OpenRouterCallResult(
                        ok=False,
                        error_code=err_code,
                        error_message=err_msg,
                        requests_made=requests_made,
                    )

                if resp.status_code == 404:
                    _disable_openrouter_model_in_config(cand_id)
                    break

                if resp.status_code == 429 or resp.status_code >= 500:
                    delay, exceeds_budget = compute_retry_delay_seconds(attempt, retry_after)
                    mark_model_cooldown(cand_id, seconds=delay)
                    if attempt < max_attempts_per_model - 1 and not exceeds_budget:
                        time.sleep(delay)
                        continue
                    break

                break

            try:
                data = resp.json()
                returned_model = str(data.get("model") or cand_id).strip()
                if returned_model and (
                    not returned_model.endswith(":free") or returned_model not in APPROVED_FREE_MODELS
                ):
                    _disable_openrouter_model_in_config(cand_id)
                    last_err_code = "model_unavailable"
                    last_err_msg = ERROR_MESSAGES["model_unavailable"]
                    break

                last_raw = str(data["choices"][0]["message"]["content"] or "")
                parsed_dict = extract_json_object(last_raw)
                validated = response_schema_cls.model_validate(parsed_dict)
                return OpenRouterCallResult(
                    ok=True,
                    parsed_json=validated.model_dump(),
                    returned_model=returned_model,
                    requests_made=requests_made,
                )
            except (ValueError, KeyError, IndexError, ValidationError):
                # At most one repair retry for malformed JSON on same candidate
                repair_payload = dict(payload)
                repair_payload["messages"] = [
                    {"role": "system", "content": REVIEW_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                    {"role": "assistant", "content": last_raw[:2000]},
                    {
                        "role": "user",
                        "content": "Return ONLY a valid JSON object matching the exact requested keys without markdown prose.",
                    },
                ]
                try:
                    requests_made += 1
                    rep_resp = httpx.post(url, json=repair_payload, headers=headers, timeout=35.0)
                    if rep_resp.status_code == 200:
                        rep_data = rep_resp.json()
                        rep_model = str(rep_data.get("model") or returned_model).strip()
                        if rep_model.endswith(":free") and rep_model in APPROVED_FREE_MODELS:
                            rep_raw = str(rep_data["choices"][0]["message"]["content"] or "")
                            parsed_dict = extract_json_object(rep_raw)
                            validated = response_schema_cls.model_validate(parsed_dict)
                            return OpenRouterCallResult(
                                ok=True,
                                parsed_json=validated.model_dump(),
                                returned_model=rep_model,
                                requests_made=requests_made,
                            )
                except Exception:
                    pass
                last_err_code = "malformed_output"
                last_err_msg = ERROR_MESSAGES["malformed_output"]
                break

    return OpenRouterCallResult(
        ok=False,
        error_code=last_err_code,
        error_message=last_err_msg,
        requests_made=requests_made,
    )


def _is_review_cancelled(review_id: str) -> bool:
    row = AIReview.objects.filter(pk=review_id).values("cancel_requested", "status").first()
    return bool(not row or row["cancel_requested"] or row["status"] == AIReview.Status.CANCELLED)


def _update_review_stage(
    review: AIReview,
    stage_key: str,
    stage_status: str,
    detail: str = "",
    *,
    progress_message: str | None = None,
) -> None:
    stages = list(review.stages_json or default_ai_review_stages())
    if not stages:
        stages = default_ai_review_stages()
    for st in stages:
        if st.get("key") == stage_key:
            st["status"] = stage_status
            if detail:
                st["detail"] = detail[:180]
    review.current_stage = stage_key
    review.stages_json = stages
    update_fields = ["current_stage", "stages_json"]
    if progress_message is not None:
        review.progress_message = progress_message[:255]
        update_fields.append("progress_message")
    review.save(update_fields=update_fields)


def execute_ai_review_job(review_id: str) -> None:
    """Execute pinned Enhance with AI review using strictly truthful backend stages."""
    review = AIReview.objects.select_related("document", "owner").filter(pk=review_id).first()
    if not review or review.status in {AIReview.Status.COMPLETED, AIReview.Status.CANCELLED}:
        return
    try:
        _execute_ai_review_job_inner(review)
    except Exception as exc:
        logger.warning("Unhandled AIReview execution error (%s) for review_id=%s", type(exc).__name__, review_id)
        fresh = AIReview.objects.filter(pk=review_id).first()
        if fresh and fresh.status not in {
            AIReview.Status.COMPLETED,
            AIReview.Status.PARTIAL,
            AIReview.Status.CANCELLED,
            AIReview.Status.FAILED,
        }:
            _fail_review(fresh, "internal_error", "Couldn't complete the AI analysis. Your document is unchanged.")


def _execute_ai_review_job_inner(review: AIReview) -> None:
    doc = review.document
    user = review.owner
    opts = dict(review.options_json or {})
    doc_type = str(opts.get("document_type") or "auto")
    focus = list(opts.get("focus") or ["grammar", "clarity", "content", "structure", "consistency"])
    strictness = str(opts.get("strictness") or "standard")
    keep_tone = bool(opts.get("keep_tone", False))
    protected_terms = list(opts.get("protected_terms") or [])
    requested_mode = str(opts.get("mode") or "cloud_with_consent")
    retry_chunks_only: list[int] | None = opts.get("retry_chunk_indices")
    target_block_ids = [str(b) for b in (opts.get("target_block_ids") or []) if str(b).strip()]

    review.stages_json = review.stages_json or default_ai_review_stages()
    review.status = AIReview.Status.RUNNING
    review.started_at = review.started_at or timezone.now()
    review.save(update_fields=["status", "started_at", "stages_json"])

    _update_review_stage(
        review,
        "queued",
        "completed",
        detail="Started background review",
        progress_message="Loading saved document version",
    )

    ver = doc.versions.filter(version_number=review.version_number).first()
    if not ver:
        _fail_review(review, "no_content", "Pinned document version no longer exists.")
        return

    blocks = list((ver.content_json or {}).get("blocks", []))
    import_report = sanitize_import_report_for_client(ver.import_report_json or {})
    notes = list(import_report.get("extraction_notes") or [])
    has_devanagari = bool(import_report.get("has_devanagari"))
    language = "hi" if has_devanagari else "en"
    reading_order_uncertain = bool(
        import_report.get("multi_column_suspected")
        or any(str(n.get("code") or "") == "reading_order_uncertain" for n in notes)
    )

    section_titles_by_block: dict[str, str] = {}
    cur_sec = "Document opening"
    for b in blocks:
        if b.get("type") == "heading" and (b.get("text") or "").strip():
            cur_sec = str(b.get("text") or "").strip()[:140]
        if b.get("id"):
            section_titles_by_block[str(b["id"])] = cur_sec

    # Mode = 'basic' / 'none' -> Basic checks (no AI)
    if requested_mode == "none":
        plan = build_review_chunks(
            blocks,
            extraction_notes=notes,
            target_block_ids=target_block_ids or None,
        )
        _update_review_stage(
            review,
            "analyzing_sections",
            "running",
            detail="Running local rule checks",
            progress_message="Running basic rule checks",
        )
        target_blocks_for_basic = plan.reviewable_blocks if target_block_ids else blocks
        candidates = run_basic_content_checks(
            target_blocks_for_basic,
            section_titles_by_block=section_titles_by_block,
            focus=focus,
        )
        _update_review_stage(
            review,
            "analyzing_sections",
            "completed",
            detail="Local rule checks finished",
        )
        _update_review_stage(
            review,
            "whole_doc_check",
            "completed",
            detail="Not needed for rule checks",
        )
        _update_review_stage(
            review,
            "validating_suggestions",
            "running",
            detail="Validating grounded checks",
            progress_message="Checking suggestions",
        )
        outcome = validate_candidates(
            candidates,
            blocks=blocks,
            source_type=doc.source_type,
            extraction_notes=notes,
            has_devanagari=has_devanagari,
            protected_terms=protected_terms,
        )
        _update_review_stage(
            review,
            "validating_suggestions",
            "completed",
            detail=f"{len(outcome.accepted)} validated check(s)",
        )
        _update_review_stage(
            review,
            "preparing_results",
            "running",
            detail="Saving review report",
            progress_message="Preparing results",
        )
        _save_review_suggestions(
            review,
            doc=doc,
            outcome=outcome,
            sections_analyzed=plan.sections_total,
            skipped_sections=plan.skipped_sections,
            provider_used="no_ai",
            model_id="basic_checks_v1",
            overall_assessment="Basic rule-based checks inspected grammar spacing, long sentences, and heading hierarchy (cloud AI was not used).",
            reading_order_uncertain=reading_order_uncertain,
            status_val=AIReview.Status.COMPLETED,
        )
        _update_review_stage(review, "preparing_results", "completed", detail="Results ready")
        return

    # Cloud OpenRouter mode checks
    if not settings.OPENROUTER_ENABLED or not (settings.OPENROUTER_API_KEY or "").strip():
        _fail_review(review, "disabled", ERROR_MESSAGES["disabled"])
        return

    model_id = review.model_id or resolve_configured_cloud_model(user)
    if not has_valid_cloud_consent(user, model_id, "openrouter"):
        _fail_review(review, "consent_required", "Explicit consent is required before sending text to cloud AI.")
        return

    allow_nvidia = bool(getattr(settings, "OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED", False))
    if allow_nvidia:
        nv_consent = (
            ConsentRecord.objects.filter(user=user, consent_type="cloud_ai_nvidia_data_notice")
            .order_by("-granted_at")
            .first()
        )
        allow_nvidia = bool(nv_consent and nv_consent.granted and nv_consent.revoked_at is None)

    candidate_ids = resolve_free_candidate_models(model_id, allow_nvidia=allow_nvidia)
    verified_candidates: list[VerifiedModelMeta] = []
    first_failed_meta: VerifiedModelMeta | None = None
    for idx, cand_id in enumerate(candidate_ids):
        cand_meta = fetch_verified_openrouter_meta(cand_id, disable_on_fail=(idx == 0))
        if cand_meta.ok:
            verified_candidates.append(cand_meta)
        elif first_failed_meta is None:
            first_failed_meta = cand_meta

    if not verified_candidates:
        failed_meta = first_failed_meta or VerifiedModelMeta(ok=False, model_id=model_id)
        _fail_review(
            review,
            failed_meta.error_code or "model_unavailable",
            failed_meta.error_message or ERROR_MESSAGES["model_unavailable"],
        )
        return

    meta = verified_candidates[0]
    model_id = meta.model_id
    fallback_metas = verified_candidates[1:]

    plan = build_review_chunks(
        blocks,
        extraction_notes=notes,
        context_length_tokens=meta.context_length,
        target_block_ids=target_block_ids or None,
    )
    if not plan.chunks:
        _fail_review(review, "no_reviewable_content", "No reviewable prose sections were found in the selected scope.")
        return

    max_chunks = int(opts.get("max_chunks") or len(plan.chunks))
    target_indices = (
        [i for i in retry_chunks_only if 0 <= i < len(plan.chunks)]
        if retry_chunks_only is not None
        else list(range(min(len(plan.chunks), max_chunks)))
    )

    review.sections_total = plan.sections_total
    review.chunks_total = len(target_indices)
    review.sections_skipped_json = plan.skipped_sections
    review.save(update_fields=["sections_total", "chunks_total", "sections_skipped_json"])

    # Content-hash cache lookup
    opt_fingerprint = json.dumps({"doc_type": doc_type, "focus": sorted(focus), "strictness": strictness, "keep_tone": keep_tone, "protected": protected_terms, "max_chunks": max_chunks, "target_blocks": sorted(target_block_ids)}, sort_keys=True)
    full_cache_key = hashlib.sha256(
        f"review_v2:{model_id}:{review.content_hash}:{opt_fingerprint}".encode("utf-8")
    ).hexdigest()
    if retry_chunks_only is None:
        cached_row = AnalysisCache.objects.filter(
            cache_key=full_cache_key, expires_at__gt=timezone.now()
        ).first()
        if cached_row and isinstance(cached_row.response_json, dict):
            raw_cands = [
                AISuggestionCandidateSchema.model_validate(c)
                for c in cached_row.response_json.get("candidates", [])
            ]
            _update_review_stage(review, "analyzing_sections", "completed", detail="Matched unchanged content cache")
            _update_review_stage(review, "whole_doc_check", "completed", detail="Matched unchanged content cache")
            _update_review_stage(review, "validating_suggestions", "running", progress_message="Checking suggestions")
            outcome = validate_candidates(
                raw_cands,
                blocks=blocks,
                source_type=doc.source_type,
                extraction_notes=notes,
                has_devanagari=has_devanagari,
                protected_terms=protected_terms,
            )
            _update_review_stage(review, "validating_suggestions", "completed", detail=f"{len(outcome.accepted)} suggestion(s)")
            _update_review_stage(review, "preparing_results", "running", progress_message="Preparing results")
            UsageRecord.objects.create(
                user=user,
                document=doc,
                model_id=model_id,
                content_hash=review.content_hash,
                cache_hit=True,
                status=UsageRecord.Status.SUCCESS,
                request_count=0,
            )
            _save_review_suggestions(
                review,
                doc=doc,
                outcome=outcome,
                sections_analyzed=plan.sections_total,
                skipped_sections=plan.skipped_sections,
                provider_used="openrouter",
                model_id=model_id,
                overall_assessment=str(cached_row.response_json.get("overall_assessment") or ""),
                assessment_insights=cached_row.response_json.get("assessment_insights") or {},
                reading_order_uncertain=reading_order_uncertain,
                status_val=AIReview.Status.COMPLETED,
            )
            _update_review_stage(review, "preparing_results", "completed", detail="Results ready")
            return

    all_candidates: list[tuple[int, AISuggestionCandidateSchema]] = []
    failed_chunks: list[dict[str, Any]] = []
    total_reqs = 0
    last_err_code = ""
    last_err_msg = ""
    returned_model_final = model_id

    _update_review_stage(
        review,
        "analyzing_sections",
        "running",
        detail=f"Analyzing 1 of {len(target_indices)}",
        progress_message=f"Analyzing section 1 of {len(target_indices)}",
    )

    for step_idx, chunk_idx in enumerate(target_indices, start=1):
        if _is_review_cancelled(str(review.id)):
            review.status = AIReview.Status.CANCELLED
            review.progress_message = "Cancelled"
            review.finished_at = timezone.now()
            review.save(update_fields=["status", "progress_message", "finished_at"])
            return

        remaining_now, _, _ = remaining_daily_cloud_requests(user)
        if remaining_now <= 0:
            failed_chunks.append({"chunk_index": chunk_idx, "reason": ERROR_MESSAGES["quota_reached"]})
            last_err_code, last_err_msg = "quota_reached", ERROR_MESSAGES["quota_reached"]
            break

        _update_review_stage(
            review,
            "analyzing_sections",
            "running",
            detail=f"Section {step_idx} of {len(target_indices)}",
            progress_message=f"Analyzing section {step_idx} of {len(target_indices)}",
        )

        chunk = plan.chunks[chunk_idx]
        if target_block_ids:
            first_id = str(chunk[0].get("id") or "")
            last_id = str(chunk[-1].get("id") or "")
            f_pos = next((i for i, b in enumerate(blocks) if str(b.get("id")) == first_id), 0)
            l_pos = next((i for i, b in enumerate(blocks) if str(b.get("id")) == last_id), f_pos)
            before_ctx = blocks[max(0, f_pos - 2) : f_pos]
            after_ctx = blocks[l_pos + 1 : min(len(blocks), l_pos + 3)]
        else:
            before_ctx = plan.chunks[chunk_idx - 1][-2:] if chunk_idx > 0 else []
            after_ctx = plan.chunks[chunk_idx + 1][:2] if chunk_idx + 1 < len(plan.chunks) else []

        prompt = build_chunk_review_prompt(
            chunk,
            context_before=before_ctx,
            context_after=after_ctx,
            doc_type=doc_type,
            focus=focus,
            language=language,
            strictness=strictness,
            keep_tone=keep_tone,
            protected_terms=protected_terms,
        )
        call_res = call_openrouter_review_json(
            model_id=model_id,
            user_prompt=prompt,
            response_schema_cls=ChunkReviewResponseSchema,
            meta=meta,
            fallback_candidates=fallback_metas,
            request_id=review.request_id,
        )
        used_model = call_res.returned_model or model_id
        total_reqs += call_res.requests_made
        _record_usage(user, doc, used_model, review.content_hash, call_res)

        if not call_res.ok:
            failed_chunks.append({"chunk_index": chunk_idx, "reason": call_res.error_message})
            last_err_code, last_err_msg = call_res.error_code, call_res.error_message
            if call_res.error_code in {
                "auth_failed",
                "quota_reached",
                "provider_rate_limited",
                "rate_limited",
                "model_unavailable",
            }:
                break
            continue

        returned_model_final = call_res.returned_model or returned_model_final
        for raw_s in call_res.parsed_json.get("suggestions", []):
            all_candidates.append((chunk_idx, AISuggestionCandidateSchema.model_validate(raw_s)))
        review.chunks_completed += 1
        review.save(update_fields=["chunks_completed"])

    if len(failed_chunks) == len(target_indices) and not all_candidates:
        review.request_count = (review.request_count or 0) + total_reqs
        review.failed_chunks_json = failed_chunks
        review.save(update_fields=["request_count", "failed_chunks_json"])
        _fail_review(review, last_err_code or "network_timeout", last_err_msg or ERROR_MESSAGES["network_timeout"])
        return

    _update_review_stage(
        review,
        "analyzing_sections",
        "completed",
        detail=f"{review.chunks_completed} of {len(target_indices)} section(s) completed",
    )

    # Pass 2: Whole-document missing content & cross-section consistency
    overall_assessment = ""
    assessment_insights: dict[str, list[str]] = {}
    if (
        not _is_review_cancelled(str(review.id))
        and retry_chunks_only is None
        and not target_block_ids
        and len(failed_chunks) == 0
        and len(plan.outline_digests) > 0
        and remaining_daily_cloud_requests(user)[0] > 0
    ):
        _update_review_stage(
            review,
            "whole_doc_check",
            "running",
            detail="Reviewing outline consistency and gaps",
            progress_message="Checking document consistency",
        )
        whole_prompt = build_whole_doc_prompt(
            plan.outline_digests,
            doc_type=doc_type,
            focus=focus,
            language=language,
        )
        whole_res = call_openrouter_review_json(
            model_id=model_id,
            user_prompt=whole_prompt,
            response_schema_cls=WholeDocReviewResponseSchema,
            meta=meta,
            fallback_candidates=fallback_metas,
            request_id=review.request_id,
        )
        total_reqs += whole_res.requests_made
        _record_usage(user, doc, whole_res.returned_model or model_id, review.content_hash, whole_res)
        if whole_res.ok:
            overall_assessment = str(whole_res.parsed_json.get("overall_assessment") or "").strip()
            assessment_insights = {
                "good_points": list(whole_res.parsed_json.get("good_points") or []),
                "main_problems": list(whole_res.parsed_json.get("main_problems") or []),
                "top_recommendations": list(whole_res.parsed_json.get("top_recommendations") or []),
                "needs_more_info": list(whole_res.parsed_json.get("needs_more_info") or []),
            }
            for raw_s in whole_res.parsed_json.get("suggestions", []):
                all_candidates.append((999, AISuggestionCandidateSchema.model_validate(raw_s)))
        _update_review_stage(review, "whole_doc_check", "completed", detail="Consistency pass completed")
    else:
        detail_msg = "Scoped to selected text" if target_block_ids else "Skipped cross-section pass"
        _update_review_stage(review, "whole_doc_check", "completed", detail=detail_msg)

    review.request_count = (review.request_count or 0) + total_reqs
    review.failed_chunks_json = failed_chunks
    review.save(update_fields=["request_count", "failed_chunks_json"])

    review.status = AIReview.Status.VALIDATING
    review.save(update_fields=["status"])
    _update_review_stage(
        review,
        "validating_suggestions",
        "running",
        detail="Verifying verbatim grounding",
        progress_message="Checking suggestions",
    )

    cands_only = [c for _, c in all_candidates]
    chunk_by_cand = {id(c): idx for idx, c in all_candidates}
    outcome = validate_candidates(
        cands_only,
        blocks=blocks,
        source_type=doc.source_type,
        extraction_notes=notes,
        has_devanagari=has_devanagari,
        protected_terms=protected_terms,
    )
    _update_review_stage(
        review,
        "validating_suggestions",
        "completed",
        detail=f"{len(outcome.accepted)} validated suggestion(s)",
    )
    _update_review_stage(
        review,
        "preparing_results",
        "running",
        detail="Finalizing report & counts",
        progress_message="Preparing results",
    )

    # Cache full clean run
    if not failed_chunks and retry_chunks_only is None:
        AnalysisCache.objects.update_or_create(
            cache_key=full_cache_key,
            defaults={
                "provider_name": "openrouter",
                "model_id": returned_model_final,
                "response_json": {
                    "overall_assessment": overall_assessment,
                    "assessment_insights": assessment_insights,
                    "candidates": [c.model_dump() for c in cands_only],
                },
                "expires_at": timezone.now() + timedelta(hours=12),
            },
        )

    final_status = AIReview.Status.PARTIAL if failed_chunks else AIReview.Status.COMPLETED
    _save_review_suggestions(
        review,
        doc=doc,
        outcome=outcome,
        sections_analyzed=max(0, len(target_indices) - len(failed_chunks)),
        skipped_sections=plan.skipped_sections,
        provider_used="openrouter",
        model_id=returned_model_final,
        overall_assessment=overall_assessment,
        assessment_insights=assessment_insights,
        reading_order_uncertain=reading_order_uncertain,
        status_val=final_status,
        chunk_index_lookup=chunk_by_cand,
    )
    _update_review_stage(review, "preparing_results", "completed", detail="Results ready")


def _record_usage(user: User, doc: Document, model_id: str, content_hash: str, res: OpenRouterCallResult) -> None:
    if res.requests_made <= 0:
        return
    status_choice = UsageRecord.Status.SUCCESS
    if not res.ok:
        if res.error_code in {"rate_limited", "provider_rate_limited", "quota_reached"}:
            status_choice = UsageRecord.Status.RATE_LIMITED
        else:
            status_choice = UsageRecord.Status.ERROR
    UsageRecord.objects.create(
        user=user,
        document=doc,
        model_id=model_id,
        content_hash=content_hash,
        status=status_choice,
        request_count=res.requests_made,
    )


def _fail_review(review: AIReview, code: str, message: str) -> None:
    stages = list(review.stages_json or default_ai_review_stages())
    marked = False
    for st in stages:
        if st.get("status") == "running":
            st["status"] = "failed"
            st["detail"] = message[:140]
            marked = True
            break
    if not marked:
        for st in stages:
            if st.get("key") == (review.current_stage or "queued"):
                st["status"] = "failed"
                st["detail"] = message[:140]
                break
    review.stages_json = stages
    review.status = AIReview.Status.FAILED
    review.error_code = code[:64]
    review.error_message = message[:500]
    review.progress_message = "Failed"
    review.finished_at = timezone.now()
    review.save(
        update_fields=[
            "stages_json",
            "status",
            "error_code",
            "error_message",
            "progress_message",
            "finished_at",
        ]
    )


def _save_review_suggestions(
    review: AIReview,
    *,
    doc: Document,
    outcome: Any,
    sections_analyzed: int,
    skipped_sections: list[dict[str, Any]],
    provider_used: str,
    model_id: str,
    overall_assessment: str,
    assessment_insights: dict[str, list[str]] | None = None,
    reading_order_uncertain: bool,
    status_val: str,
    chunk_index_lookup: dict[int, int] | None = None,
) -> None:
    rows_to_create = []
    serialized_for_summary: list[dict[str, Any]] = []

    for item in outcome.accepted:
        c = item.candidate
        c_idx = (chunk_index_lookup or {}).get(id(c), 0)
        obj = AISuggestion(
            review=review,
            document=doc,
            block_id=c.block_id,
            section_title=item.section_title[:255],
            page_number=item.page_number,
            block_position=item.block_position,
            issue_type=c.issue_type,
            priority=c.priority,
            change_type=c.change_type,
            original_text=c.original_text,
            match_start=item.match_start,
            match_end=item.match_end,
            suggested_text=c.suggested_text,
            explanation=c.explanation,
            why_better=c.why_better,
            confidence=c.confidence,
            requires_user_information=item.requires_user_information,
            evidence_checked=c.evidence_checked,
            suggested_outline_json=c.suggested_outline,
            extraction_warning=item.extraction_warning,
            has_conflict=item.has_conflict,
            status=item.status,
            original_block_hash=item.original_block_hash,
            chunk_index=c_idx,
        )
        rows_to_create.append(obj)
        serialized_for_summary.append({"issue_type": obj.issue_type, "priority": obj.priority, "status": obj.status})

    if rows_to_create:
        AISuggestion.objects.bulk_create(rows_to_create)

    # Recompute totals across ALL suggestions on this review (including prior chunks if retried)
    all_rows = list(review.suggestions.values("issue_type", "priority", "status"))
    summary = compute_review_summary(
        all_rows,
        sections_analyzed=sections_analyzed,
        sections_skipped=skipped_sections,
        reading_order_uncertain=reading_order_uncertain,
        assessment_insights=assessment_insights,
    )

    review.status = status_val
    review.provider_used = provider_used
    review.model_id = model_id
    review.sections_analyzed = sections_analyzed
    review.sections_skipped_json = skipped_sections
    review.summary_json = summary
    if overall_assessment:
        review.overall_assessment = overall_assessment
    review.progress_message = "Partial results" if status_val == AIReview.Status.PARTIAL else "Completed"
    review.finished_at = timezone.now()
    review.save(
        update_fields=[
            "status",
            "provider_used",
            "model_id",
            "sections_analyzed",
            "sections_skipped_json",
            "summary_json",
            "overall_assessment",
            "progress_message",
            "finished_at",
        ]
    )


def _fallback_run_if_unconsumed(review_id: str) -> None:
    close_old_connections()
    try:
        # Claim atomically ONLY if external Huey worker has not already started/finished it
        claimed = AIReview.objects.filter(pk=review_id, status=AIReview.Status.QUEUED).update(
            status=AIReview.Status.RUNNING,
            started_at=timezone.now(),
            progress_message="Starting background review",
        )
        if claimed:
            execute_ai_review_job(review_id)
    finally:
        close_old_connections()


def dispatch_ai_review_job(review: AIReview) -> str:
    """Enqueue AI review via Huey (paid/local) or bounded single-worker in-process executor (free mode)."""
    from services.async_runner import dispatch_background_job, resolve_execution_mode

    mode = resolve_execution_mode()
    token = dispatch_background_job(
        "ai_review",
        str(review.id),
        huey_task=run_ai_review_task,
        executor_fn=execute_ai_review_job,
    )
    if token:
        review.huey_task_id = token
        review.save(update_fields=["huey_task_id"])

    review.refresh_from_db()
    if mode == "huey" and review.status == AIReview.Status.QUEUED and not getattr(settings.HUEY, "immediate", False):
        timer = threading.Timer(0.5, _fallback_run_if_unconsumed, args=[str(review.id)])
        timer.daemon = True
        timer.start()
    return token


@task(retries=2, retry_delay=10)
def run_ai_review_task(review_id: str) -> None:
    execute_ai_review_job(review_id)
