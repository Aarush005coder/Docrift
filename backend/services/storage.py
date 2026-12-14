"""Private storage service ensuring safe UUID keys and zero path traversal."""

from __future__ import annotations

import hashlib
import os
import re
import uuid
from pathlib import Path

from django.conf import settings

from config.exceptions import DocuPolishError

SAFE_SUBDIRS = {"originals", "processed", "assets", "exports", "temp"}
_FILENAME_CLEAN_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(name: str, fallback: str = "file") -> str:
    base = Path(name or fallback).name
    cleaned = _FILENAME_CLEAN_RE.sub("_", base).strip("._")
    return cleaned[:180] or fallback


def get_storage_path(storage_key: str) -> Path:
    """Resolve a relative storage_key safely inside settings.STORAGE_ROOT."""
    root = Path(settings.STORAGE_ROOT).resolve()
    normalized = storage_key.replace("\\", "/").lstrip("/")
    candidate = (root / normalized).resolve()
    if root not in candidate.parents:
        raise DocuPolishError(
            "Invalid storage path requested.",
            code="invalid_storage_path",
            status_code=400,
        )
    return candidate


def allocate_storage_key(subdir: str, extension: str) -> tuple[str, Path]:
    if subdir not in SAFE_SUBDIRS:
        raise ValueError(f"Unsupported storage subdir: {subdir}")
    ext = extension if extension.startswith(".") else f".{extension}"
    ext = re.sub(r"[^A-Za-z0-9.]", "", ext)[:12]
    key = f"{subdir}/{uuid.uuid4().hex}{ext}"
    path = get_storage_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    return key, path


def write_bytes(subdir: str, extension: str, data: bytes) -> tuple[str, str]:
    key, path = allocate_storage_key(subdir, extension)
    path.write_bytes(data)
    sha256 = hashlib.sha256(data).hexdigest()
    return key, sha256


def delete_storage_key(storage_key: str) -> None:
    if not storage_key:
        return
    try:
        path = get_storage_path(storage_key)
        if path.exists() and path.is_file():
            os.remove(path)
    except Exception:
        # Deletion must be resilient during cleanup cascades
        pass
