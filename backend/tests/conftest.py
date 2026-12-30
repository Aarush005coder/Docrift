"""Shared pytest fixtures keeping offline test suites isolated from real cloud backends."""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _isolate_storage_backend_in_tests(settings):
    """Force local storage, Huey immediate mode, and SMTP test isolation by default."""
    settings.STORAGE_BACKEND = "local"
    settings.ASYNC_EXECUTION_MODE = "huey"
    settings.EMAIL_TRANSPORT = "auto"
    settings.BREVO_API_KEY = ""
