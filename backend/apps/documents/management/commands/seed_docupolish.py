"""Management command to seed preset DocumentThemes and AIProviderConfiguration."""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand

from apps.ai.models import AIProviderConfiguration
from apps.documents.models import DocumentTheme

PRESET_THEMES: list[dict[str, Any]] = [
    {
        "slug": "professional",
        "name": "Professional",
        "style_key": DocumentTheme.StyleKey.PROFESSIONAL,
        "tokens_json": {
            "heading_font": "Mulish",
            "body_font": "Radio Canada Big",
            "accent_color": "#3525CD",
            "margin_mm": 20,
            "table_header_bg": "#F5F2FF",
            "callout_border": "#3525CD",
            "description": "Structured margins, crisp tables, and executive callouts.",
        },
    },
    {
        "slug": "academic",
        "name": "Academic",
        "style_key": DocumentTheme.StyleKey.ACADEMIC,
        "tokens_json": {
            "heading_font": "Georgia",
            "body_font": "Georgia",
            "accent_color": "#302F39",
            "margin_mm": 25,
            "table_header_bg": "#F0ECF9",
            "callout_border": "#58579B",
            "description": "Numbered sections, formal citations, and figure captions.",
        },
    },
    {
        "slug": "minimal",
        "name": "Minimal",
        "style_key": DocumentTheme.StyleKey.MINIMAL,
        "tokens_json": {
            "heading_font": "Mulish",
            "body_font": "Radio Canada Big",
            "accent_color": "#58579B",
            "margin_mm": 28,
            "table_header_bg": "#FCF8FF",
            "callout_border": "#C7C4D8",
            "description": "Generous whitespace, quiet dividers, and clean type.",
        },
    },
    {
        "slug": "creative",
        "name": "Creative",
        "style_key": DocumentTheme.StyleKey.CREATIVE,
        "tokens_json": {
            "heading_font": "Mulish",
            "body_font": "Radio Canada Big",
            "accent_color": "#3525CD",
            "margin_mm": 20,
            "table_header_bg": "#EAE6F4",
            "callout_border": "#4F46E5",
            "top_accent_bar": True,
            "description": "Editorial pull quotes, visual timelines, and bold headers.",
        },
    },
]


class Command(BaseCommand):
    help = "Seed system DocumentTheme presets and default zero-cost AIProviderConfiguration rows."

    def handle(self, *args: object, **options: object) -> None:
        for preset in PRESET_THEMES:
            DocumentTheme.objects.update_or_create(
                slug=preset["slug"],
                defaults={
                    "name": preset["name"],
                    "is_system_preset": True,
                    "style_key": preset["style_key"],
                    "tokens_json": preset["tokens_json"],
                },
            )

        AIProviderConfiguration.objects.update_or_create(
            provider_name="no_ai",
            defaults={
                "is_enabled": True,
                "active_model_id": "rule_engine_v1",
                "allowlisted_models": ["rule_engine_v1"],
                "pricing_verified_free": True,
            },
        )
        AIProviderConfiguration.objects.get_or_create(
            provider_name="ollama",
            defaults={
                "is_enabled": False,
                "active_model_id": "",
                "allowlisted_models": [],
                "pricing_verified_free": True,
            },
        )
        AIProviderConfiguration.objects.get_or_create(
            provider_name="openrouter",
            defaults={
                "is_enabled": False,
                "active_model_id": "",
                "allowlisted_models": [
                    "nvidia/nemotron-3.5-super-vl:free",
                    "google/gemma-4-31b-it:free",
                    "google/gemma-4-26b-a4b-it:free",
                    "recursive/flint-v1.1:free",
                ],
                "daily_global_limit": 50,
                "daily_per_user_limit": 15,
                "pricing_verified_free": False,
            },
        )
        self.stdout.write(self.style.SUCCESS("Seeded DocuPolish presets and AI configs."))
