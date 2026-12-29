"""Tests for zero-cost AI provider guardrails, OpenRouter free checks, Ollama, and NoAI."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.core.management import call_command

from apps.accounts.models import ConsentRecord, User
from apps.ai.models import UsageRecord
from providers.no_ai import NoAIProvider
from providers.ollama import OllamaProvider
from providers.openrouter import (
    APPROVED_FREE_MODELS,
    PRIMARY_OPENROUTER_MODEL,
    OpenRouterProvider,
    build_openrouter_payload,
    extract_json_object,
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

    ok3, reason3 = verify_openrouter_model_is_free("google/gemma-4-31b-it:free")
    assert ok3 is False
    assert "allowlist" in reason3

    assert APPROVED_FREE_MODELS == (
        "google/gemma-4-26b-a4b-it:free",
        "nvidia/nemotron-3.5-super-vl:free",
        "nvidia/nemotron-3.5-lightning:free",
    )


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
