"""Private storage service supporting local filesystem (dev) and Cloudflare R2 / S3 (production)."""

from __future__ import annotations

import hashlib
import io
import logging
import mimetypes
import re
import threading
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any, BinaryIO

from django.conf import settings

from config.exceptions import DocuPolishError

logger = logging.getLogger(__name__)

SAFE_SUBDIRS = {"originals", "processed", "assets", "exports", "temp"}
_FILENAME_CLEAN_RE = re.compile(r"[^A-Za-z0-9._-]+")
_client_lock = threading.Lock()


def sanitize_filename(name: str, fallback: str = "file") -> str:
    base = Path(name or fallback).name
    cleaned = _FILENAME_CLEAN_RE.sub("_", base).strip("._")
    return cleaned[:180] or fallback


def is_object_storage_enabled() -> bool:
    """Return True when Cloudflare R2 / S3-compatible object storage is active."""
    if getattr(settings, "TESTING", False) and getattr(settings, "STORAGE_BACKEND", "local") == "local":
        return False
    backend = str(getattr(settings, "STORAGE_BACKEND", "local") or "local").strip().lower()
    return backend in {"s3", "r2"}


def _validate_storage_key(storage_key: str) -> str:
    normalized = str(storage_key or "").replace("\\", "/").lstrip("/")
    parts = [p for p in normalized.split("/") if p]
    if len(parts) < 2 or ".." in parts or parts[0] not in SAFE_SUBDIRS:
        raise DocuPolishError(
            "Invalid storage path requested.",
            code="invalid_storage_path",
            status_code=400,
        )
    return "/".join(parts)


def _object_key(normalized_key: str) -> str:
    prefix = str(getattr(settings, "STORAGE_KEY_PREFIX", "docrift") or "").strip().strip("/")
    return f"{prefix}/{normalized_key}" if prefix else normalized_key


@lru_cache(maxsize=4)
def _cached_s3_client(endpoint: str, region: str, access_key: str, secret_key: str) -> Any:
    import boto3
    from botocore.config import Config

    cfg = Config(signature_version="s3v4", retries={"max_attempts": 3, "mode": "standard"})
    kwargs: dict[str, Any] = {
        "service_name": "s3",
        "aws_access_key_id": access_key,
        "aws_secret_access_key": secret_key,
        "region_name": region or "auto",
        "config": cfg,
    }
    if endpoint:
        kwargs["endpoint_url"] = endpoint
    return boto3.client(**kwargs)


def _get_s3_client_and_bucket() -> tuple[Any, str]:
    bucket = str(getattr(settings, "STORAGE_BUCKET_NAME", "") or "").strip()
    endpoint = str(getattr(settings, "STORAGE_ENDPOINT_URL", "") or "").strip()
    access_key = str(getattr(settings, "STORAGE_ACCESS_KEY_ID", "") or "").strip()
    secret_key = str(getattr(settings, "STORAGE_SECRET_ACCESS_KEY", "") or "").strip()
    region = str(getattr(settings, "STORAGE_REGION", "auto") or "auto").strip()
    if not bucket or not access_key or not secret_key:
        raise DocuPolishError(
            "Object storage bucket credentials are incomplete.",
            code="storage_misconfigured",
            status_code=500,
        )
    with _client_lock:
        client = _cached_s3_client(endpoint, region, access_key, secret_key)
    return client, bucket


def get_storage_path(storage_key: str) -> Path:
    """Resolve a relative storage_key safely inside settings.STORAGE_ROOT."""
    root = Path(settings.STORAGE_ROOT).resolve()
    normalized = str(storage_key or "").replace("\\", "/").lstrip("/")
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
    if not is_object_storage_enabled():
        path.parent.mkdir(parents=True, exist_ok=True)
    return key, path


def write_bytes(subdir: str, extension: str, data: bytes) -> tuple[str, str]:
    key, path = allocate_storage_key(subdir, extension)
    sha256 = hashlib.sha256(data).hexdigest()
    if is_object_storage_enabled():
        client, bucket = _get_s3_client_and_bucket()
        content_type = mimetypes.guess_type(key)[0] or "application/octet-stream"
        try:
            client.put_object(
                Bucket=bucket,
                Key=_object_key(key),
                Body=data,
                ContentType=content_type,
                Metadata={"sha256": sha256},
            )
        except Exception as exc:
            logger.exception("Failed writing object key %s to bucket", key)
            raise DocuPolishError(
                "Could not persist file to document storage. Please try again.",
                code="storage_write_failed",
                status_code=500,
            ) from exc
        return key, sha256

    path.write_bytes(data)
    return key, sha256


def read_bytes(storage_key: str) -> bytes:
    """Read stored bytes reliably from either private object storage or local disk."""
    norm_key = _validate_storage_key(storage_key)
    if is_object_storage_enabled():
        client, bucket = _get_s3_client_and_bucket()
        try:
            obj = client.get_object(Bucket=bucket, Key=_object_key(norm_key))
            return bytes(obj["Body"].read())
        except Exception as exc:
            logger.warning("Missing or unreadable object key %s: %s", norm_key, type(exc).__name__)
            raise FileNotFoundError(norm_key) from exc

    path = get_storage_path(norm_key)
    if not path.exists():
        raise FileNotFoundError(norm_key)
    return path.read_bytes()


def open_storage_file(storage_key: str) -> BinaryIO:
    """Return a readable binary file/stream for local disk or private R2/S3 object."""
    norm_key = _validate_storage_key(storage_key)
    if is_object_storage_enabled():
        return io.BytesIO(read_bytes(norm_key))
    path = get_storage_path(norm_key)
    if not path.exists():
        raise FileNotFoundError(norm_key)
    return path.open("rb")


def storage_exists(storage_key: str) -> bool:
    if not storage_key:
        return False
    try:
        norm_key = _validate_storage_key(storage_key)
    except DocuPolishError:
        return False

    if is_object_storage_enabled():
        client, bucket = _get_s3_client_and_bucket()
        try:
            client.head_object(Bucket=bucket, Key=_object_key(norm_key))
            return True
        except Exception:
            return False

    try:
        return get_storage_path(norm_key).exists()
    except Exception:
        return False


def storage_size(storage_key: str) -> int:
    if not storage_key:
        return 0
    try:
        norm_key = _validate_storage_key(storage_key)
        if is_object_storage_enabled():
            client, bucket = _get_s3_client_and_bucket()
            head = client.head_object(Bucket=bucket, Key=_object_key(norm_key))
            return int(head.get("ContentLength") or 0)
        path = get_storage_path(norm_key)
        return int(path.stat().st_size) if path.exists() else 0
    except Exception:
        return 0


def generate_signed_download_url(
    storage_key: str,
    *,
    filename: str = "",
    content_type: str = "",
    expires_in: int | None = None,
) -> str | None:
    """Generate a short-lived signed URL when private R2/S3 storage is active."""
    if not storage_key or not is_object_storage_enabled():
        return None
    norm_key = _validate_storage_key(storage_key)
    client, bucket = _get_s3_client_and_bucket()
    ttl = max(30, int(expires_in or getattr(settings, "STORAGE_SIGNED_URL_TTL", 120)))
    params: dict[str, Any] = {"Bucket": bucket, "Key": _object_key(norm_key)}
    if filename:
        safe_name = sanitize_filename(filename, fallback="download")
        params["ResponseContentDisposition"] = f'attachment; filename="{safe_name}"'
    if content_type:
        params["ResponseContentType"] = content_type
    return str(client.generate_presigned_url("get_object", Params=params, ExpiresIn=ttl))


def delete_storage_key(storage_key: str) -> None:
    if not storage_key:
        return
    try:
        norm_key = _validate_storage_key(storage_key)
        if is_object_storage_enabled():
            client, bucket = _get_s3_client_and_bucket()
            client.delete_object(Bucket=bucket, Key=_object_key(norm_key))
            return
        path = get_storage_path(norm_key)
        if path.exists() and path.is_file():
            path.unlink()
    except Exception as exc:
        logger.debug("Ignored storage delete failure for key %s: %s", storage_key, type(exc).__name__)


def check_storage_health() -> tuple[bool, str]:
    """Verify configured storage backend availability without exposing secrets."""
    if is_object_storage_enabled():
        try:
            client, bucket = _get_s3_client_and_bucket()
            client.head_bucket(Bucket=bucket)
            return True, "r2_s3"
        except Exception as exc:
            logger.warning("Object storage health check failed: %s", type(exc).__name__)
            return False, "r2_s3"

    try:
        root = Path(settings.STORAGE_ROOT)
        root.mkdir(parents=True, exist_ok=True)
        return root.exists() and root.is_dir(), "local"
    except Exception:
        return False, "local"
