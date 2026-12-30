"""Global pytest fixtures ensuring tests never accidentally write fixtures to live cloud storage."""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _default_local_storage_in_tests(settings):
    """Default STORAGE_BACKEND to 'local' across tests unless a test explicitly overrides it."""
    settings.STORAGE_BACKEND = "local"
