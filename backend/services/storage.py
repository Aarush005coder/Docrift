"""Private storage service supporting local filesystem (dev) and Supabase Storage S3 (production)."""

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


def resolve_storage_backend() -> str:
    """Validate and return normalized active storage backend ('local' or 'supabase_s3')."""
    raw = str(getattr(settings, "STORAGE_BACKEND", "local") or "local").strip().lower()
    if raw == "local":
        return "local"
    if raw in {"supabase_s3", "supabase", "s3"}:
        return "supabase_s3"
    raise DocuPolishError(
        f"Unsupported STORAGE_BACKEND '{raw}'. Expected 'local' or 'supabase_s3'.",
        code="invalid_storage_backend",
        status_code=500,
    )


def is_object_storage_enabled() -> bool:
    """Return True when Supabase S3-compatible object storage is active."""
    return resolve_storage_backend() == "supabase_s3"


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


def _clean_storage_str(value: object) -> str:
    cleaned = str(value or "").strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in {'"', "'"}:
        cleaned = cleaned[1:-1].strip()
    return cleaned


def _resolve_supabase_config() -> tuple[str, str, str, str, str]:
    endpoint = _clean_storage_str(getattr(settings, "SUPABASE_S3_ENDPOINT", "")).rstrip("/")
    region = _clean_storage_str(getattr(settings, "SUPABASE_S3_REGION", ""))
    access_key = _clean_storage_str(getattr(settings, "SUPABASE_S3_ACCESS_KEY_ID", ""))
    secret_key = _clean_storage_str(getattr(settings, "SUPABASE_S3_SECRET_ACCESS_KEY", ""))
    bucket = _clean_storage_str(getattr(settings, "SUPABASE_STORAGE_BUCKET", ""))
    return endpoint, region, access_key, secret_key, bucket


@lru_cache(maxsize=4)
def _cached_s3_client(endpoint: str, region: str, access_key: str, secret_key: str) -> Any:
    import boto3
    from botocore.config import Config

    # Supabase Storage S3 requires SigV4 and path-style addressing
    cfg = Config(
        signature_version="s3v4",
        s3={"addressing_style": "path"},
        retries={"max_attempts": 3, "mode": "standard"},
        connect_timeout=10,
        read_timeout=30,
    )
    return boto3.client(
        service_name="s3",
        endpoint_url=endpoint,
        region_name=region,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        config=cfg,
    )


def _get_s3_client_and_bucket() -> tuple[Any, str]:
    endpoint, region, access_key, secret_key, bucket = _resolve_supabase_config()
    missing = [
        name
        for name, val in (
            ("SUPABASE_S3_ENDPOINT", endpoint),
            ("SUPABASE_S3_REGION", region),
            ("SUPABASE_S3_ACCESS_KEY_ID", access_key),
            ("SUPABASE_S3_SECRET_ACCESS_KEY", secret_key),
            ("SUPABASE_STORAGE_BUCKET", bucket),
        )
        if not val
    ]
    if missing:
        raise DocuPolishError(
            f"Supabase object storage configuration is incomplete ({', '.join(missing)}).",
            code="storage_misconfigured",
            status_code=500,
        )
    if not endpoint.startswith(("https://", "http://")):
        raise DocuPolishError(
            "SUPABASE_S3_ENDPOINT must be a valid HTTP(S) URL.",
            code="storage_misconfigured",
            status_code=500,
        )
    if not getattr(settings, "DEBUG", False) and not getattr(settings, "TESTING", False) and not endpoint.startswith("https://"):
        raise DocuPolishError(
            "SUPABASE_S3_ENDPOINT must use https:// in production.",
            code="storage_misconfigured",
            status_code=500,
        )
    with _client_lock:
        client = _cached_s3_client(endpoint, region, access_key, secret_key)
    return client, bucket


def _classify_s3_error(exc: Exception, *, operation: str, fallback_code: str = "storage_unavailable") -> DocuPolishError:
    """Map botocore/Supabase S3 errors cleanly without exposing secrets or bucket credentials."""
    from botocore.exceptions import ClientError, ConnectTimeoutError, EndpointConnectionError, ReadTimeoutError

    if isinstance(exc, (ConnectTimeoutError, ReadTimeoutError)):
        return DocuPolishError(
            "Document storage request timed out. Please try again shortly.",
            code="storage_timeout",
            status_code=504,
        )
    if isinstance(exc, EndpointConnectionError):
        return DocuPolishError(
            "Could not reach document storage service. Check storage endpoint configuration.",
            code="storage_unavailable",
            status_code=503,
        )
    if isinstance(exc, ClientError):
        err = exc.response.get("Error") or {}
        meta = exc.response.get("ResponseMetadata") or {}
        code = str(err.get("Code") or "")
        msg_lower = str(err.get("Message") or "").lower()
        http_status = int(meta.get("HTTPStatusCode") or 500)

        if http_status == 413 or code in {"EntityTooLarge", "MaxSizeExceeded"} or "exceeded the maximum allowed size" in msg_lower:
            return DocuPolishError(
                "This file exceeds the storage provider's upload size limit.",
                code="storage_file_too_large",
                status_code=413,
            )
        if http_status == 507 or "quota" in code.lower() or "quota" in msg_lower or "storage limit" in msg_lower:
            return DocuPolishError(
                "Supabase storage quota has been reached. Delete unneeded files or upgrade capacity manually.",
                code="storage_quota_exceeded",
                status_code=507,
            )
        if http_status in {401, 403} or code in {"InvalidAccessKeyId", "SignatureDoesNotMatch", "AccessDenied"}:
            logger.warning(
                "Supabase S3 %s authorization failure (http_status=%s s3_code=%s)",
                operation,
                http_status,
                code or "none",
            )
            return DocuPolishError(
                "Document storage authorization failed. Verify Supabase S3 credentials.",
                code="storage_unauthorized",
                status_code=502,
                details={"stage": "STORAGE_AUTH_FAILED", "http_status": http_status, "s3_code": code or ""},
            )
        if code in {"NoSuchBucket"} or (http_status == 404 and "bucket" in msg_lower):
            logger.warning("Supabase S3 %s bucket missing (http_status=%s)", operation, http_status)
            return DocuPolishError(
                "Configured Supabase storage bucket was not found.",
                code="storage_bucket_missing",
                status_code=502,
                details={"stage": "STORAGE_BUCKET_MISSING", "http_status": http_status, "s3_code": code or ""},
            )

    logger.warning("Supabase S3 %s failed: %s", operation, type(exc).__name__)
    return DocuPolishError(
        "Document storage service encountered an error. Please try again.",
        code=fallback_code,
        status_code=500,
    )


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
            logger.warning("Failed writing object key %s to Supabase storage (%s)", key, type(exc).__name__)
            raise _classify_s3_error(exc, operation="put_object", fallback_code="storage_write_failed") from exc
        return key, sha256

    path.write_bytes(data)
    return key, sha256


def read_bytes(storage_key: str) -> bytes:
    """Read stored bytes reliably from either private Supabase S3 or local disk."""
    norm_key = _validate_storage_key(storage_key)
    if is_object_storage_enabled():
        client, bucket = _get_s3_client_and_bucket()
        try:
            obj = client.get_object(Bucket=bucket, Key=_object_key(norm_key))
            return bytes(obj["Body"].read())
        except Exception as exc:
            from botocore.exceptions import ClientError

            if isinstance(exc, ClientError):
                err_code = str((exc.response.get("Error") or {}).get("Code") or "")
                http_status = int((exc.response.get("ResponseMetadata") or {}).get("HTTPStatusCode") or 0)
                if err_code in {"NoSuchKey", "404", "NotFound"} or http_status == 404:
                    raise FileNotFoundError(norm_key) from exc
                raise _classify_s3_error(exc, operation="get_object") from exc
            logger.warning("Failed reading object key %s from Supabase storage (%s)", norm_key, type(exc).__name__)
            raise _classify_s3_error(exc, operation="get_object") from exc

    path = get_storage_path(norm_key)
    if not path.exists():
        raise FileNotFoundError(norm_key)
    return path.read_bytes()


def open_storage_file(storage_key: str) -> BinaryIO:
    """Return a readable binary stream for local disk or private Supabase S3 object."""
    norm_key = _validate_storage_key(storage_key)
    if is_object_storage_enabled():
        return io.BytesIO(read_bytes(norm_key))
    path = get_storage_path(norm_key)
    if not path.exists():
        raise FileNotFoundError(norm_key)
    return path.open("rb")


def get_object_metadata(storage_key: str) -> dict[str, Any]:
    """Return normalized metadata for a stored object without exposing secrets."""
    norm_key = _validate_storage_key(storage_key)
    if is_object_storage_enabled():
        client, bucket = _get_s3_client_and_bucket()
        try:
            head = client.head_object(Bucket=bucket, Key=_object_key(norm_key))
            user_meta = head.get("Metadata") or {}
            return {
                "storage_backend": "supabase_s3",
                "bucket": bucket,
                "key": norm_key,
                "content_length": int(head.get("ContentLength") or 0),
                "content_type": str(head.get("ContentType") or "application/octet-stream"),
                "etag": str(head.get("ETag") or "").strip('"'),
                "sha256": str(user_meta.get("sha256") or ""),
                "last_modified": head.get("LastModified").isoformat() if head.get("LastModified") else None,
            }
        except Exception as exc:
            from botocore.exceptions import ClientError

            if isinstance(exc, ClientError):
                http_status = int((exc.response.get("ResponseMetadata") or {}).get("HTTPStatusCode") or 0)
                err_code = str((exc.response.get("Error") or {}).get("Code") or "")
                if err_code in {"NoSuchKey", "404", "NotFound"} or http_status == 404:
                    raise FileNotFoundError(norm_key) from exc
                raise _classify_s3_error(exc, operation="head_object") from exc
            raise FileNotFoundError(norm_key) from exc

    path = get_storage_path(norm_key)
    if not path.exists():
        raise FileNotFoundError(norm_key)
    return {
        "storage_backend": "local",
        "bucket": "local",
        "key": norm_key,
        "content_length": int(path.stat().st_size),
        "content_type": mimetypes.guess_type(str(path))[0] or "application/octet-stream",
        "etag": "",
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "last_modified": None,
    }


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
    """Generate a short-lived SigV4 presigned URL for private Supabase S3 objects."""
    if not storage_key or not is_object_storage_enabled():
        return None
    norm_key = _validate_storage_key(storage_key)
    client, bucket = _get_s3_client_and_bucket()
    ttl = max(30, min(3600, int(expires_in or getattr(settings, "STORAGE_SIGNED_URL_TTL", 120))))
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


def list_objects(subdir: str = "") -> dict[str, dict[str, Any]]:
    """List remote Supabase S3 objects keyed by normalized relative storage_key."""
    client, bucket = _get_s3_client_and_bucket()
    prefix_base = _object_key(subdir.strip("/")) if subdir else str(getattr(settings, "STORAGE_KEY_PREFIX", "docrift") or "").strip().strip("/")
    list_prefix = f"{prefix_base}/" if prefix_base else ""
    strip_prefix = f"{str(getattr(settings, 'STORAGE_KEY_PREFIX', 'docrift') or '').strip().strip('/')}/"
    strip_prefix = "" if strip_prefix == "/" else strip_prefix

    results: dict[str, dict[str, Any]] = {}
    try:
        paginator = client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=bucket, Prefix=list_prefix):
            for obj in page.get("Contents") or []:
                full_key = str(obj.get("Key") or "")
                rel_key = full_key[len(strip_prefix):] if (strip_prefix and full_key.startswith(strip_prefix)) else full_key
                results[rel_key] = {
                    "key": rel_key,
                    "remote_key": full_key,
                    "size": int(obj.get("Size") or 0),
                    "etag": str(obj.get("ETag") or "").strip('"'),
                }
    except Exception as exc:
        raise _classify_s3_error(exc, operation="list_objects_v2") from exc
    return results


def diagnose_storage_health() -> dict[str, Any]:
    """Return safe storage health diagnostics without exposing credentials."""
    endpoint, region, access_key, secret_key, bucket = _resolve_supabase_config()
    info: dict[str, Any] = {
        "backend": str(getattr(settings, "STORAGE_BACKEND", "local") or "local").strip().lower(),
        "ok": False,
        "endpoint_configured": bool(endpoint),
        "region": region,
        "bucket": bucket,
        "access_key_set": bool(access_key),
        "secret_key_set": bool(secret_key),
        "http_status": None,
        "error_code": "",
    }
    try:
        object_enabled = is_object_storage_enabled()
    except DocuPolishError as exc:
        info["error_code"] = exc.error_code
        return info

    if not object_enabled:
        try:
            root = Path(settings.STORAGE_ROOT)
            root.mkdir(parents=True, exist_ok=True)
            info["ok"] = root.exists() and root.is_dir()
        except Exception as exc:
            info["error_code"] = type(exc).__name__
        return info

    info["backend"] = "supabase_s3"
    try:
        client, bkt = _get_s3_client_and_bucket()
        client.head_bucket(Bucket=bkt)
        info["ok"] = True
        info["http_status"] = 200
    except DocuPolishError as exc:
        info["error_code"] = exc.error_code
    except Exception as exc:
        from botocore.exceptions import ClientError

        if isinstance(exc, ClientError):
            meta = exc.response.get("ResponseMetadata") or {}
            err = exc.response.get("Error") or {}
            info["http_status"] = int(meta.get("HTTPStatusCode") or 500)
            info["error_code"] = str(err.get("Code") or type(exc).__name__)
        else:
            info["error_code"] = type(exc).__name__
    return info


def check_storage_health() -> tuple[bool, str]:
    """Verify configured storage backend availability without exposing secrets."""
    diag = diagnose_storage_health()
    if not diag["ok"]:
        logger.warning(
            "Storage health check failed (backend=%s http_status=%s error_code=%s endpoint_set=%s ak_set=%s sk_set=%s)",
            diag["backend"],
            diag["http_status"],
            diag["error_code"] or "unknown",
            diag["endpoint_configured"],
            diag["access_key_set"],
            diag["secret_key_set"],
        )
    return bool(diag["ok"]), str(diag["backend"])
