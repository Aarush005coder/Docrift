"""Local Ollama provider: checks daemon + installed models only, never auto-downloads."""

from __future__ import annotations

import json
import logging
from typing import Any

import httpx
from django.conf import settings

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


class OllamaProvider(AIProvider):
    """Local-only LLM provider via Ollama REST API."""

    provider_name = "ollama"

    def list_installed_models(self) -> list[str]:
        if not settings.OLLAMA_ENABLED:
            return []
        try:
            resp = httpx.get(f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/tags", timeout=3.0)
            resp.raise_for_status()
            data = resp.json()
            models = []
            for item in data.get("models", []):
                name = str(item.get("name", ""))
                # Exclude cloud-proxied models from local-only mode
                if name and not item.get("remote_host") and "-cloud" not in name:
                    models.append(name)
            return models
        except Exception:
            return []

    def analyze(
        self,
        blocks: list[DocumentBlockSchema],
        *,
        allowed_visual_types: list[str],
        audience: str = "General readers",
        density: str = "balanced",
        extra: dict[str, Any] | None = None,
    ) -> ProviderAnalysisResult:
        fallback = NoAIProvider()
        model_id = (settings.OLLAMA_MODEL or "").strip()

        if not settings.OLLAMA_ENABLED or not model_id:
            res = fallback.analyze(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
            )
            res.fallback_triggered = True
            res.notice = "Local Ollama is not configured; used rule-based analysis instead."
            return res

        installed = self.list_installed_models()
        if model_id not in installed:
            res = fallback.analyze(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
            )
            res.fallback_triggered = True
            res.notice = (
                f"Ollama model '{model_id}' is unavailable or not installed locally; used rule-based analysis instead."
            )
            return res

        prompt = build_analysis_prompt(blocks, allowed_visual_types, audience, density)
        try:
            resp = httpx.post(
                f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                json={
                    "model": model_id,
                    "stream": False,
                    "format": "json",
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": prompt},
                    ],
                    "options": {"temperature": 0.1},
                },
                timeout=30.0,
            )
            resp.raise_for_status()
            raw_content = resp.json().get("message", {}).get("content", "{}")
            parsed = AIAnalysisOutputSchema.model_validate(json.loads(raw_content))
            if not parsed.suggestions:
                res = fallback.analyze(
                    blocks,
                    allowed_visual_types=allowed_visual_types,
                    audience=audience,
                    density=density,
                )
                res.notice = "Local AI returned no visual suggestions; rule-based analysis applied."
                return res
            return ProviderAnalysisResult(
                provider_used="ollama",
                model_id=model_id,
                suggestions=parsed.suggestions,
            )
        except Exception:
            logger.warning("Ollama analysis failed; falling back to NoAIProvider")
            res = fallback.analyze(
                blocks,
                allowed_visual_types=allowed_visual_types,
                audience=audience,
                density=density,
            )
            res.fallback_triggered = True
            res.notice = "Local Ollama was unreachable or returned invalid output; used rule-based analysis."
            return res
