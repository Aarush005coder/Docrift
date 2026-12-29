"""Idempotent management command to seed all 165 built-in templates cleanly."""

from __future__ import annotations

from django.core.management.base import BaseCommand

from services.templates.catalog import ensure_builtin_templates_seeded


class Command(BaseCommand):
    help = "Idempotently seed all 165 Docrift built-in templates across 14 categories."

    def add_arguments(self, parser) -> None:  # type: ignore[no-untyped-def]
        parser.add_argument("--force", action="store_true", help="Force re-sync of built-in templates and versions.")

    def handle(self, *args, **options) -> None:  # type: ignore[no-untyped-def]
        summary = ensure_builtin_templates_seeded(force=bool(options.get("force")))
        self.stdout.write(
            self.style.SUCCESS(
                f"Templates synced: total={summary['total']}, "
                f"created={summary['created']}, updated={summary['updated']}, "
                f"removed_obsolete={summary['removed_obsolete']} (user templates untouched)."
            )
        )
