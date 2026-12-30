"""Safely migrate local STORAGE_ROOT files to Supabase Storage S3 without deleting source files."""

from __future__ import annotations

import hashlib
import mimetypes
from pathlib import Path
from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User
from apps.documents.models import Document
from apps.exports.models import ExportJob
from apps.visuals.models import GeneratedVisual, UploadedAsset
from services.storage import (
    SAFE_SUBDIRS,
    _get_s3_client_and_bucket,
    _object_key,
    _resolve_supabase_config,
    list_objects,
    resolve_storage_backend,
)


def _collect_db_storage_references() -> dict[str, list[str]]:
    """Map every storage_key referenced in PostgreSQL/SQLite models to model record labels."""
    refs: dict[str, list[str]] = {}

    def _add(raw_key: str, label: str) -> None:
        key = str(raw_key or "").replace("\\", "/").lstrip("/")
        if key:
            refs.setdefault(key, []).append(label)

    for doc_id, key in Document.objects.exclude(original_storage_key="").values_list("id", "original_storage_key"):
        _add(key, f"Document:{doc_id}")
    for asset_id, key in UploadedAsset.objects.exclude(storage_key="").values_list("id", "storage_key"):
        _add(key, f"UploadedAsset:{asset_id}")
    for vis_id, svg_key, png_key in GeneratedVisual.objects.values_list("id", "svg_storage_key", "png_storage_key"):
        if svg_key:
            _add(svg_key, f"GeneratedVisual.svg:{vis_id}")
        if png_key:
            _add(png_key, f"GeneratedVisual.png:{vis_id}")
    for exp_id, key in ExportJob.objects.exclude(output_storage_key="").values_list("id", "output_storage_key"):
        _add(key, f"ExportJob:{exp_id}")
    for uid, key in User.objects.exclude(avatar_storage_key="").values_list("id", "avatar_storage_key"):
        _add(key, f"User.avatar:{uid}")
    return refs


class Command(BaseCommand):
    help = (
        "Safely copy local STORAGE_ROOT objects to the configured Supabase Storage S3 bucket, "
        "auditing database references and verifying uploaded sizes & SHA-256 checksums."
    )

    def add_arguments(self, parser) -> None:  # type: ignore[no-untyped-def]
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Inspect local files, DB references, and destination objects without uploading or modifying anything.",
        )
        parser.add_argument(
            "--overwrite",
            action="store_true",
            help="Overwrite destination objects if size differs from local file (default skips mismatches safely).",
        )
        parser.add_argument(
            "--include-temp",
            action="store_true",
            help="Also migrate temporary files inside storage/temp/.",
        )

    def handle(self, *args, **options) -> None:  # type: ignore[no-untyped-def]
        dry_run = bool(options.get("dry_run"))
        overwrite = bool(options.get("overwrite"))
        include_temp = bool(options.get("include_temp"))

        backend = resolve_storage_backend()
        if backend != "supabase_s3":
            raise CommandError(
                f"Active STORAGE_BACKEND is '{backend}'. Migration requires STORAGE_BACKEND=supabase_s3 "
                "along with SUPABASE_S3_ENDPOINT, SUPABASE_S3_REGION, SUPABASE_S3_ACCESS_KEY_ID, "
                "SUPABASE_S3_SECRET_ACCESS_KEY, and SUPABASE_STORAGE_BUCKET before migrating files."
            )

        endpoint, region, access_key, secret_key, bucket = _resolve_supabase_config()
        missing_cfg = [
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
        if missing_cfg:
            raise CommandError(
                f"Incomplete Supabase S3 configuration. Missing: {', '.join(missing_cfg)}."
            )

        client, bucket = _get_s3_client_and_bucket()
        root = Path(settings.STORAGE_ROOT).resolve()
        subdirs = sorted(SAFE_SUBDIRS if include_temp else (SAFE_SUBDIRS - {"temp"}))

        local_files: dict[str, Path] = {}
        total_bytes = 0
        if root.exists():
            for subdir in subdirs:
                sub_path = root / subdir
                if not sub_path.is_dir():
                    continue
                for file_path in sorted(sub_path.rglob("*")):
                    if not file_path.is_file() or file_path.name == ".gitkeep":
                        continue
                    rel_key = file_path.relative_to(root).as_posix()
                    local_files[rel_key] = file_path
                    total_bytes += int(file_path.stat().st_size)

        db_refs = _collect_db_storage_references()

        # Build fast destination inventory (single paginated S3 list_objects_v2 scan)
        remote_objects: dict[str, dict[str, Any]] = list_objects()

        missing_local_db_refs: list[tuple[str, list[str]]] = []
        for db_key, owners in sorted(db_refs.items()):
            if db_key not in local_files and db_key not in remote_objects:
                missing_local_db_refs.append((db_key, owners))

        to_upload = 0
        already_verified = 0
        size_mismatches = 0
        failed = 0

        for rel_key, file_path in sorted(local_files.items()):
            file_size = int(file_path.stat().st_size)
            remote_key = _object_key(rel_key)
            existing = remote_objects.get(rel_key)

            if existing is not None:
                if existing["size"] == file_size:
                    already_verified += 1
                    continue
                size_mismatches += 1
                if not overwrite:
                    self.stdout.write(
                        self.style.WARNING(
                            f"[WARNING] Size mismatch at {remote_key} (local={file_size}B, remote={existing['size']}B); skipping without --overwrite"
                        )
                    )
                    continue

            if dry_run:
                self.stdout.write(f"[DRY-RUN] {rel_key} -> s3://{bucket}/{remote_key} ({file_size} bytes)")
                to_upload += 1
                continue

            try:
                data = file_path.read_bytes()
                sha256 = hashlib.sha256(data).hexdigest()
                ctype = mimetypes.guess_type(rel_key)[0] or "application/octet-stream"
                client.put_object(
                    Bucket=bucket,
                    Key=remote_key,
                    Body=data,
                    ContentType=ctype,
                    Metadata={"sha256": sha256},
                )
                head = client.head_object(Bucket=bucket, Key=remote_key)
                remote_len = int(head.get("ContentLength") or -1)
                remote_sha = str((head.get("Metadata") or {}).get("sha256") or "")
                if remote_len != len(data) or (remote_sha and remote_sha != sha256):
                    raise ValueError("Uploaded object verification mismatch")
                to_upload += 1
            except Exception as exc:
                failed += 1
                self.stderr.write(f"[ERROR] Failed uploading {rel_key}: {type(exc).__name__}")

        if missing_local_db_refs:
            for m_key, owners in missing_local_db_refs[:25]:
                self.stdout.write(
                    self.style.WARNING(
                        f"[WARNING] Missing local source file referenced by {', '.join(owners[:3])}: {m_key}"
                    )
                )

        if dry_run:
            self.stdout.write(
                f"Dry-run summary: source_files={len(local_files)}, total_bytes={total_bytes}, "
                f"would_upload={to_upload}, already_in_supabase={already_verified}, "
                f"size_mismatches={size_mismatches}, db_references={len(db_refs)}, "
                f"missing_db_source_files={len(missing_local_db_refs)}. No files uploaded, modified, or deleted."
            )
            return

        self.stdout.write(
            f"Migration summary: uploaded={to_upload}, already_verified={already_verified}, "
            f"size_mismatches={size_mismatches}, missing_db_source_files={len(missing_local_db_refs)}, "
            f"failed={failed}. Local source files retained."
        )
        if failed:
            raise CommandError("One or more files failed verification during Supabase upload.")
