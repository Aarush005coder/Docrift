"""Periodic temporary file cleanup task for Huey."""

from __future__ import annotations

import time
from pathlib import Path

from django.conf import settings
from huey import crontab
from huey.contrib.djhuey import periodic_task


def purge_stale_temp_files(max_age_seconds: int = 3600) -> int:
    temp_dir = Path(settings.STORAGE_ROOT) / "temp"
    if not temp_dir.exists():
        return 0
    now = time.time()
    removed = 0
    for entry in temp_dir.iterdir():
        if entry.name == ".gitkeep":
            continue
        try:
            age = now - entry.stat().st_mtime
            if age > max_age_seconds and entry.is_file():
                entry.unlink(missing_ok=True)
                removed += 1
        except OSError:
            continue
    return removed


@periodic_task(crontab(minute="0"))
def scheduled_temp_cleanup() -> int:
    return purge_stale_temp_files()
