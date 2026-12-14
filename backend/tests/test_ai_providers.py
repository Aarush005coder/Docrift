"""Tests for zero-cost AI provider guardrails, OpenRouter free checks, Ollama, and NoAI."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from apps.accounts.models import ConsentRecord, User
from apps.ai.models import UsageRecord
from providers.no_ai import NoAIProvider
from providers.ollama import OllamaProvider
from providers.openrouter import OpenRouterProvider, verify_openrouter_model_is_free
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


@pytest.mark.django_db
def test_openrouter_blocks_model_if_metadata_pricing_becomes_nonzero(settings: MagicMock) -> None:
    settings.OPENROUTER_ENABLED = True
    settings.OPENROUTER_API_KEY = "sk-or-test"
    settings.OPENROUTER_MODEL = "nvidia/nemotron-3.5-super-vl:free"
    settings.OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

    user = User.objects.create_user(email="ai@example.com", password="StrongPassword123!")
    ConsentRecord.objects.create(user=user, granted=True)

    mock_models_resp = MagicMock()
    mock_models_resp.json.return_value = {
        "data": [
            {
                "id": "nvidia/nemotron-3.5-super-vl:free",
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
