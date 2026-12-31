"""Tests for zero-cost AI provider guardrails, OpenRouter free checks, Ollama, and NoAI."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.core.cache import cache
from django.core.management import call_command

from apps.accounts.models import ConsentRecord, User
from apps.ai.models import UsageRecord
from apps.ai.settings_helpers import run_mapped_openrouter_test
from providers.no_ai import NoAIProvider
from providers.ollama import OllamaProvider
from providers.openrouter import (
    APPROVED_FREE_MODELS,
    FALLBACK_OPENROUTER_MODELS,
    NVIDIA_ALTERNATIVE_MODELS,
    PRIMARY_OPENROUTER_MODEL,
    OpenRouterErrorCategory,
    OpenRouterProvider,
    build_openrouter_payload,
    classify_openrouter_http_error,
    compute_retry_delay_seconds,
    extract_json_object,
    is_model_on_cooldown,
    resolve_free_candidate_models,
    verify_openrouter_model_is_free,
)
from schemas.document import DocumentBlockSchema


def _sample_blocks() -> list[DocumentBlockSchema]:
    return [
        DocumentBlockSchema(id="11111111-1111-1111-1111-111111111111", type="heading", level=1, text="Operations"),
        DocumentBlockSchema(
            id="22222222-2222-2222-2222-222222222222",
            type="paragraph",
            text="Quarterly solar output grew from 140 MWh in Q1 2026 to 210 MWh in Q2 2026 and 280 MWh in Q3 2026.",
        ),
        DocumentBlockSchema(
            id="33333333-3333-3333-3333-333333333333",
            type="paragraph",
            text="Step 1: Audit route payload. Step 2: Assign electric cargo van. Step 3: Record carbon ledger.",
        ),
    ]


def test_no_ai_provider_generates_grounded_suggestions_offline() -> None:
    res = NoAIProvider().analyze(
        _sample_blocks(),
        allowed_visual_types=["chart", "flowchart", "callout"],
    )
    assert res.provider_used == "no_ai"
    types = {s.visual_type for s in res.suggestions}
    assert "chart" in types
    assert "flowchart" in types


@pytest.mark.django_db
def test_openrouter_rejects_paid_and_non_allowlisted_models(settings: MagicMock) -> None:
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
    ok, reason = verify_openrouter_model_is_free("openai/gpt-4o")
    assert ok is False
    assert ":free" in reason

    ok2, reason2 = verify_openrouter_model_is_free("unknown/model:free")
    assert ok2 is False
    assert "allowlist" in reason2

    ok3, reason3 = verify_openrouter_model_is_free("qwen/qwen3-coder:free")
    assert ok3 is False
    assert "allowlist" in reason3

    assert APPROVED_FREE_MODELS == (
        PRIMARY_OPENROUTER_MODEL,
        *FALLBACK_OPENROUTER_MODELS,
        *NVIDIA_ALTERNATIVE_MODELS,
    )
    for model_id in APPROVED_FREE_MODELS:
        assert model_id.endswith(":free")


@pytest.mark.django_db
def test_openrouter_blocks_model_if_metadata_pricing_becomes_nonzero(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = PRIMARY_OPENROUTER_MODEL
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

    user = User.objects.create_user(email="ai@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, granted=True)

    mock_models_resp = MagicMock()
    mock_models_resp.json.return_value = {
        "data": [
            {
                "id": PRIMARY_OPENROUTER_MODEL,
                "pricing": {"prompt": "0.0001", "completion": "0.0002"},
            }
        ]
    }
    mock_models_resp.raise_for_status.return_value = None

    with (
        patch("providers.openrouter.httpx.get", return_value=mock_models_resp) as mock_get,
        patch("providers.openrouter.httpx.post") as mock_post,
    ):
        res = OpenRouterProvider().analyze(
            _sample_blocks(),
            allowed_visual_types=["chart"],
            extra={"user": user},
        )
        assert mock_get.called
        assert not mock_post.called  # NEVER calls completions if pricing is non-zero
        assert res.provider_used == "no_ai"
        assert res.fallback_triggered is True
        assert UsageRecord.objects.filter(user=user, status=UsageRecord.Status.REJECTED_PAID).exists()


@pytest.mark.django_db
def test_openrouter_requires_explicit_consent_and_falls_back_cleanly(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = "nvidia/nemotron-3.5-super-vl:free"
    user = User.objects.create_user(email="noconsent@example.com", password="StrongPassword123!")

    with patch("providers.openrouter.httpx.post") as mock_post:
        res = OpenRouterProvider().analyze(
            _sample_blocks(),
            allowed_visual_types=["chart"],
            extra={"user": user},
        )
        assert not mock_post.called
        assert res.provider_used == "no_ai"
        assert "consent" in res.notice.lower()


def test_ollama_unavailable_falls_back_to_no_ai(settings: MagicMock) -> None:
    settings.OLLAMA_ENABLED = True
    settings.OLLAMA_MODEL = "llama3.1:8b"
    settings.OLLAMA_BASE_URL = "http://localhost:11434"
    with patch("providers.ollama.httpx.get", side_effect=OSError("Connection refused")):
        res = OllamaProvider().analyze(_sample_blocks(), allowed_visual_types=["chart"])
    assert res.provider_used == "no_ai"
    assert res.fallback_triggered is True


def test_openrouter_model_capabilities_payloads() -> None:
    msgs = [{"role": "user", "content": "Analyze"}]
    gemma = build_openrouter_payload("google/gemma-4-26b-a4b-it:free", msgs)
    assert gemma["response_format"] == {"type": "json_object"}
    assert gemma["provider"] == {"data_collection": "deny", "allow_fallbacks": False}

    super_vl = build_openrouter_payload("nvidia/nemotron-3.5-super-vl:free", msgs)
    assert super_vl["response_format"]["type"] == "json_schema"
    assert super_vl["provider"]["allow_fallbacks"] is False

    lightning = build_openrouter_payload("nvidia/nemotron-3.5-lightning:free", msgs)
    assert "response_format" not in lightning
    assert lightning["provider"]["data_collection"] == "deny"


@pytest.mark.django_db
def test_nvidia_alternative_blocked_without_separate_consent_and_flag(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = "nvidia/nemotron-3.5-super-vl:free"
    settings.OPENROUTER_NVIDIA_ALTERNATIVES_ENABLED = False

    user = User.objects.create_user(email="nv@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, consent_type="cloud_ai_processing", granted=True)

    with patch("providers.openrouter.httpx.post") as mock_post:
        res = OpenRouterProvider().analyze(_sample_blocks(), allowed_visual_types=["chart"], extra={"user": user})
        assert not mock_post.called
        assert res.provider_used == "no_ai"
        assert "nvidia" in res.notice.lower()


@pytest.mark.django_db
def test_gemma_parses_markdown_json_and_handles_http_errors(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = PRIMARY_OPENROUTER_MODEL
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

    user = User.objects.create_user(email="gemma@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, consent_type="cloud_ai_processing", granted=True)

    models_resp = MagicMock()
    models_resp.json.return_value = {
        "data": [{"id": PRIMARY_OPENROUTER_MODEL, "pricing": {"prompt": "0", "completion": "0"}}]
    }
    models_resp.raise_for_status.return_value = None

    ok_payload = (
        '```json\n'
        '{"topic": "Solar", "summary": "Growth", "recommended_density": "balanced", '
        '"heading_classifications": [{"block_id": "11111111-1111-1111-1111-111111111111", "suggested_level": 1}], '
        '"education_recommendation": {"detected_level": "professional", "recommended_complexity": "balanced"}, '
        '"suggestions": []}\n```'
    )
    assert extract_json_object(ok_payload)["topic"] == "Solar"

    chat_ok = MagicMock(status_code=200)
    chat_ok.json.return_value = {
        "model": PRIMARY_OPENROUTER_MODEL,
        "choices": [{"message": {"content": ok_payload}}],
    }

    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", return_value=chat_ok),
    ):
        res = OpenRouterProvider().analyze(_sample_blocks(), allowed_visual_types=["chart"], extra={"user": user})
        assert res.provider_used == "openrouter"
        assert res.model_id == PRIMARY_OPENROUTER_MODEL
        assert res.metadata["recommended_density"] == "balanced"
        assert res.metadata["education_recommendation"]["detected_level"] == "professional"

    # Malformed JSON -> clean NoAI fallback (never crashes)
    bad_json_resp = MagicMock(status_code=200)
    bad_json_resp.json.return_value = {
        "model": PRIMARY_OPENROUTER_MODEL,
        "choices": [{"message": {"content": "not valid json {"}}],
    }
    extra_blk = DocumentBlockSchema(
        id="44444444-4444-4444-4444-444444444444",
        type="paragraph",
        text="Extra 10%",
    )
    blocks2 = [*_sample_blocks(), extra_blk]
    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", return_value=bad_json_resp),
    ):
        res_bad = OpenRouterProvider().analyze(blocks2, allowed_visual_types=["chart"], extra={"user": user})
        assert res_bad.provider_used == "no_ai"
        assert res_bad.fallback_triggered is True

    # HTTP 401 and Timeout -> clean NoAI fallback
    unauth_resp = MagicMock(status_code=401)
    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", return_value=unauth_resp),
    ):
        res_401 = OpenRouterProvider().analyze(blocks2, allowed_visual_types=["chart"], extra={"user": user})
        assert res_401.provider_used == "no_ai"
        assert "401" in res_401.notice

    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", side_effect=httpx.ReadTimeout("timed out")),
    ):
        res_to = OpenRouterProvider().analyze(blocks2, allowed_visual_types=["chart"], extra={"user": user})
        assert res_to.provider_used == "no_ai"
        assert "timed out" in res_to.notice.lower()

    # test_openrouter management command succeeds cleanly with mocked free endpoint
    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", return_value=chat_ok),
    ):
        call_command("test_openrouter")


def test_openrouter_error_classification_distinguishes_upstream_vs_daily_limit() -> None:
    req = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")

    upstream_429 = httpx.Response(
        429,
        json={
            "error": {
                "code": 429,
                "message": "Provider returned error",
                "metadata": {
                    "raw": "google/gemma-4-26b-a4b-it:free is temporarily rate-limited upstream. Please retry shortly."
                },
            }
        },
        request=req,
    )
    cat, detail = classify_openrouter_http_error(upstream_429)
    assert cat == OpenRouterErrorCategory.PROVIDER_RATE_LIMITED
    assert "temporarily rate-limited upstream" in detail

    daily_429 = httpx.Response(
        429,
        json={"error": {"code": 429, "message": "Rate limit exceeded: free-models-per-day quota reached."}},
        request=req,
    )
    cat2, _ = classify_openrouter_http_error(daily_429)
    assert cat2 == OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED

    rpm_429 = httpx.Response(
        429,
        json={"error": {"code": 429, "message": "Rate limit exceeded: free-models-per-min."}},
        request=req,
    )
    cat3, _ = classify_openrouter_http_error(rpm_429)
    assert cat3 == OpenRouterErrorCategory.OPENROUTER_REQUEST_RATE_LIMITED

    auth_401 = httpx.Response(401, json={"error": {"message": "Invalid credentials"}}, request=req)
    assert classify_openrouter_http_error(auth_401)[0] == OpenRouterErrorCategory.INVALID_API_KEY

    credits_402 = httpx.Response(402, json={"error": {"message": "Insufficient credits"}}, request=req)
    assert classify_openrouter_http_error(credits_402)[0] == OpenRouterErrorCategory.INSUFFICIENT_CREDITS

    unavail_404 = httpx.Response(404, json={"error": {"message": "No endpoints found for model"}}, request=req)
    assert classify_openrouter_http_error(unavail_404)[0] == OpenRouterErrorCategory.MODEL_UNAVAILABLE


@pytest.mark.django_db
def test_openrouter_retry_after_and_bounded_backoff(settings: MagicMock) -> None:
    settings.OPENROUTER_MAX_RETRY_WAIT_SECONDS = 4.0
    delay_small, exceeds_small = compute_retry_delay_seconds(0, "1")
    assert exceeds_small is False
    assert 0.5 <= delay_small <= 1.6

    delay_huge, exceeds_huge = compute_retry_delay_seconds(0, "120")
    assert exceeds_huge is True
    assert delay_huge == 4.0

    delay0, _ = compute_retry_delay_seconds(0, "")
    delay1, _ = compute_retry_delay_seconds(1, "")
    assert 0.45 <= delay0 <= 0.75
    assert 0.85 <= delay1 <= 1.15
    assert delay1 > delay0


@pytest.mark.django_db
def test_openrouter_payload_rejects_paid_fallbacks_and_caps_models_array() -> None:
    msgs = [{"role": "user", "content": "Hello"}]
    payload = build_openrouter_payload(
        PRIMARY_OPENROUTER_MODEL,
        msgs,
        fallback_models=[
            PRIMARY_OPENROUTER_MODEL,
            "openai/gpt-4o",
            "google/gemma-4-31b-it:free",
            "z-ai/glm-5.3:free",
            "prime-intellect/intellect-4:free",
        ],
    )
    assert "models" in payload
    assert len(payload["models"]) == 3
    assert all(m.endswith(":free") and m in APPROVED_FREE_MODELS for m in payload["models"])
    assert "openai/gpt-4o" not in payload["models"]
    assert payload["provider"]["allow_fallbacks"] is False
    assert payload["provider"]["data_collection"] == "deny"

    # Candidate resolution excludes paid and excludes NVIDIA unless consented
    cands = resolve_free_candidate_models(PRIMARY_OPENROUTER_MODEL, allow_nvidia=False)
    assert "nvidia/nemotron-3.5-super-vl:free" not in cands
    assert "google/gemma-4-31b-it:free" in cands


@pytest.mark.django_db
def test_openrouter_fallback_on_429_upstream_preserves_content(settings: MagicMock) -> None:
    cache.clear()
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = PRIMARY_OPENROUTER_MODEL
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
    settings.OPENROUTER_FALLBACK_MODELS = ["google/gemma-4-31b-it:free", "openai/gpt-4o"]
    settings.OPENROUTER_MAX_RETRY_WAIT_SECONDS = 4.0

    user = User.objects.create_user(email="fb@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, consent_type="cloud_ai_processing", granted=True)

    models_resp = MagicMock()
    models_resp.json.return_value = {
        "data": [
            {"id": PRIMARY_OPENROUTER_MODEL, "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "google/gemma-4-31b-it:free", "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "openai/gpt-4o", "pricing": {"prompt": "0.005", "completion": "0.015"}},
        ]
    }
    models_resp.raise_for_status.return_value = None

    req = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    upstream_429 = httpx.Response(
        429,
        headers={"Retry-After": "30"},  # exceeds 4.0s budget -> immediate fallback without sleeping
        json={
            "error": {
                "code": 429,
                "message": "Provider returned error",
                "metadata": {"raw": "google/gemma-4-26b-a4b-it:free is temporarily rate-limited upstream"},
            }
        },
        request=req,
    )
    fallback_ok_payload = (
        '{"topic": "Operations", "summary": "Quarterly growth", "recommended_density": "balanced", '
        '"heading_classifications": [{"block_id": "11111111-1111-1111-1111-111111111111", "suggested_level": 1}], '
        '"education_recommendation": {"detected_level": "professional", "recommended_complexity": "balanced"}, '
        '"suggestions": []}'
    )
    fallback_ok = httpx.Response(
        200,
        json={
            "model": "google/gemma-4-31b-it:free",
            "choices": [{"message": {"content": fallback_ok_payload}}],
        },
        request=req,
    )

    blocks = _sample_blocks()
    orig_testing = getattr(settings, "TESTING", False)
    settings.TESTING = False
    try:
        with (
            patch("providers.openrouter.httpx.get", return_value=models_resp),
            patch("providers.openrouter.httpx.post", side_effect=[upstream_429, fallback_ok]) as mock_post,
            patch("providers.openrouter.time.sleep") as mock_sleep,
        ):
            res = OpenRouterProvider().analyze(blocks, allowed_visual_types=["chart"], extra={"user": user})

        assert res.provider_used == "openrouter"
        assert res.model_id == "google/gemma-4-31b-it:free"
        assert res.fallback_triggered is True
        assert res.metadata["fallback_used"] is True
        assert mock_sleep.call_count == 0
        assert mock_post.call_count == 2
        assert is_model_on_cooldown(PRIMARY_OPENROUTER_MODEL) is True
        # Paid model was never included in any request payload
        for call in mock_post.call_args_list:
            sent_json = call.kwargs["json"]
            assert sent_json["model"].endswith(":free")
            for m in sent_json.get("models", []):
                assert m.endswith(":free") and m != "openai/gpt-4o"
    finally:
        settings.TESTING = orig_testing
        cache.clear()


@pytest.mark.django_db
def test_openrouter_all_free_models_busy_falls_back_to_no_ai(settings: MagicMock) -> None:
    cache.clear()
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = PRIMARY_OPENROUTER_MODEL
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
    settings.OPENROUTER_FALLBACK_MODELS = ["google/gemma-4-31b-it:free"]

    user = User.objects.create_user(email="busy@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, consent_type="cloud_ai_processing", granted=True)

    models_resp = MagicMock()
    models_resp.json.return_value = {
        "data": [
            {"id": PRIMARY_OPENROUTER_MODEL, "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "google/gemma-4-31b-it:free", "pricing": {"prompt": "0", "completion": "0"}},
        ]
    }
    models_resp.raise_for_status.return_value = None

    req = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    upstream_429 = httpx.Response(
        429,
        headers={"Retry-After": "15"},
        json={"error": {"message": "Provider returned error (rate-limited upstream)"}},
        request=req,
    )

    with (
        patch("providers.openrouter.httpx.get", return_value=models_resp),
        patch("providers.openrouter.httpx.post", return_value=upstream_429),
    ):
        res = OpenRouterProvider().analyze(_sample_blocks(), allowed_visual_types=["chart"], extra={"user": user})

    assert res.provider_used == "no_ai"
    assert res.fallback_triggered is True
    assert "rate-limited" in res.notice.lower()


@pytest.mark.django_db
def test_settings_openrouter_test_maps_upstream_429_vs_daily_limit(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = PRIMARY_OPENROUTER_MODEL
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

    with patch(
        "apps.ai.settings_helpers.run_openrouter_diagnostics",
        return_value={
            "status": "failed",
            "configured_model": PRIMARY_OPENROUTER_MODEL,
            "returned_model": "",
            "pricing_verified_free": True,
            "fallback_used": False,
            "models_tried": [PRIMARY_OPENROUTER_MODEL],
            "error_category": OpenRouterErrorCategory.PROVIDER_RATE_LIMITED,
            "reason": "HTTP 429: Upstream capacity temporary limit",
        },
    ):
        mapped = run_mapped_openrouter_test()
        assert mapped["connection_state"] == "provider_rate_limited"
        assert mapped["error_category"] == OpenRouterErrorCategory.PROVIDER_RATE_LIMITED

    with patch(
        "apps.ai.settings_helpers.run_openrouter_diagnostics",
        return_value={
            "status": "failed",
            "configured_model": PRIMARY_OPENROUTER_MODEL,
            "returned_model": "",
            "pricing_verified_free": True,
            "fallback_used": False,
            "models_tried": [PRIMARY_OPENROUTER_MODEL],
            "error_category": OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED,
            "reason": "HTTP 429: free-models-per-day exceeded",
        },
    ):
        mapped_daily = run_mapped_openrouter_test()
        assert mapped_daily["connection_state"] == "free_limit_reached"
        assert mapped_daily["error_category"] == OpenRouterErrorCategory.OPENROUTER_DAILY_LIMIT_REACHED
