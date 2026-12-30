"""Bounded async execution, shared heavy-resource guard, and stale-job recovery."""

from __future__ import annotations

import gc
import logging
import threading
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Any, Callable, Iterator

from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from config.exceptions import DocuPolishError

logger = logging.getLogger(__name__)

VALID_EXECUTION_MODES = {"huey", "in_process"}

# Recorded at process startup so Render Free restarts/sleeps immediately identify pre-boot orphaned jobs.
PROCESS_STARTED_AT: datetime = timezone.now()

# Single bounded worker + shared heavy media lock keep 512 MB Render Free containers below OOM.
_in_process_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="docrift-async")
_heavy_resource_semaphore = threading.Semaphore(1)
_active_futures_lock = threading.Lock()
_active_futures: set[Future[None]] = set()


def resolve_execution_mode() -> str:
    """Validate and return active async mode ('huey' or 'in_process')."""
    raw = str(getattr(settings, "ASYNC_EXECUTION_MODE", "huey") or "huey").strip().lower()
    if raw not in VALID_EXECUTION_MODES:
        raise DocuPolishError(
            f"Unsupported ASYNC_EXECUTION_MODE '{raw}'. Expected 'huey' or 'in_process'.",
            code="invalid_async_execution_mode",
            status_code=500,
        )
    return raw


def get_stale_job_timeout_seconds() -> int:
    try:
        return max(30, int(getattr(settings, "ASYNC_STALE_JOB_SECONDS", 300) or 300))
    except (TypeError, ValueError):
        return 300


@contextmanager
def heavy_resource_guard(operation: str = "media_processing") -> Iterator[None]:
    """Serialize memory-intensive LibreOffice and Tesseract OCR operations and handle OOM cleanly."""
    acquired = _heavy_resource_semaphore.acquire(timeout=180)
    if not acquired:
        raise DocuPolishError(
            "Server is busy processing another document. Please retry in a few seconds.",
            code="server_busy",
            status_code=503,
        )
    try:
        yield
    except MemoryError as exc:
        logger.error("MemoryError during heavy operation (%s)", operation)
        gc.collect()
        raise DocuPolishError(
            "This document exceeded available server memory during processing. "
            "Try downloading DOCX or splitting large scanned PDFs.",
            code="memory_limit_exceeded",
            status_code=503,
        ) from exc
    finally:
        try:
            gc.collect()
        finally:
            _heavy_resource_semaphore.release()


def _execute_guarded(job_kind: str, job_id: str, executor_fn: Callable[[str], None]) -> None:
    close_old_connections()
    try:
        executor_fn(job_id)
    except Exception:
        logger.exception("In-process background job failed (kind=%s id=%s)", job_kind, job_id)
    finally:
        gc.collect()
        close_old_connections()


def dispatch_background_job(
    job_kind: str,
    job_id: str,
    *,
    huey_task: Any,
    executor_fn: Callable[[str], None],
) -> str:
    """Enqueue a task to Huey (multi-container) or bounded single-worker in-process executor (free mode)."""
    mode = resolve_execution_mode()
    if mode == "in_process":
        token = f"in_process:{job_kind}:{job_id}:{uuid.uuid4().hex[:8]}"
        if bool(getattr(settings, "ASYNC_IN_PROCESS_IMMEDIATE", False)):
            _execute_guarded(job_kind, job_id, executor_fn)
            return token
        fut = _in_process_executor.submit(_execute_guarded, job_kind, job_id, executor_fn)
        with _active_futures_lock:
            _active_futures.add(fut)
        fut.add_done_callback(lambda done: _active_futures.discard(done))
        return token

    res = huey_task(job_id)
    return str(res.id) if hasattr(res, "id") else ""


def wait_for_in_process_jobs(timeout: float = 10.0) -> bool:
    """Wait deterministically for queued in-process jobs (used by tests and graceful checks)."""
    deadline = threading.Event()
    del deadline
    while True:
        with _active_futures_lock:
            pending = [f for f in _active_futures if not f.done()]
        if not pending:
            return True
        for fut in pending:
            fut.result(timeout=timeout)


def _should_mark_stale(
    *,
    status: str,
    queued_status: str,
    created_at: datetime,
    started_at: datetime | None,
    mode: str,
    now: datetime,
    stale_seconds: int,
    boot_time: datetime,
) -> tuple[bool, str]:
    if mode == "in_process" and created_at < boot_time:
        return True, "interrupted by server restart or sleep"
    anchor = started_at or created_at
    if status == queued_status and (now - created_at) >= timedelta(seconds=stale_seconds):
        return True, "queued timeout exceeded"
    if status != queued_status and (now - anchor) >= timedelta(seconds=stale_seconds):
        return True, "execution timeout exceeded"
    return False, ""


def reconcile_stale_jobs(
    *,
    document: Any = None,
    processing_job: Any = None,
    export_job: Any = None,
    stale_seconds: int | None = None,
    boot_time: datetime | None = None,
) -> dict[str, int]:
    """Recover ProcessingJob, ExportJob, and AIReview records orphaned by restart/sleep or timeout."""
    from apps.documents.models import Document
    from apps.exports.models import ExportJob
    from apps.processing.models import ProcessingJob
    from services.ai_review.engine import reconcile_stuck_review_jobs

    mode = resolve_execution_mode()
    timeout_sec = stale_seconds if stale_seconds is not None else get_stale_job_timeout_seconds()
    ref_boot = boot_time if boot_time is not None else PROCESS_STARTED_AT
    now = timezone.now()

    counts = {"processing": 0, "exports": 0, "ai_reviews": 0}

    proc_qs = ProcessingJob.objects.filter(
        status__in=[ProcessingJob.Status.QUEUED, ProcessingJob.Status.RUNNING]
    ).select_related("document")
    if processing_job is not None:
        proc_qs = proc_qs.filter(pk=processing_job.id)
    elif document is not None:
        proc_qs = proc_qs.filter(document=document)

    for job in proc_qs:
        stale, reason = _should_mark_stale(
            status=job.status,
            queued_status=ProcessingJob.Status.QUEUED,
            created_at=job.created_at,
            started_at=job.started_at,
            mode=mode,
            now=now,
            stale_seconds=timeout_sec,
            boot_time=ref_boot,
        )
        if not stale:
            continue
        logger.warning(
            "Recovering interrupted ProcessingJob (id=%s doc=%s status=%s reason=%s)",
            job.id,
            job.document_id,
            job.status,
            reason,
        )
        job.status = ProcessingJob.Status.FAILED
        job.error_code = "job_interrupted"
        job.error_message = (
            "Document enhancement was interrupted before finishing (server restarted or timed out). "
            "You can retry Enhance My Doc or continue editing manually."
        )
        job.finished_at = now
        job.save(update_fields=["status", "error_code", "error_message", "finished_at"])
        if job.document.status == Document.Status.PROCESSING:
            job.document.status = Document.Status.FAILED
            job.document.save(update_fields=["status", "updated_at"])
        counts["processing"] += 1

    exp_qs = ExportJob.objects.filter(
        status__in=[ExportJob.Status.QUEUED, ExportJob.Status.RUNNING]
    )
    if export_job is not None:
        exp_qs = exp_qs.filter(pk=export_job.id)
    elif document is not None:
        exp_qs = exp_qs.filter(document=document)

    for ejob in exp_qs:
        stale, reason = _should_mark_stale(
            status=ejob.status,
            queued_status=ExportJob.Status.QUEUED,
            created_at=ejob.created_at,
            started_at=None,
            mode=mode,
            now=now,
            stale_seconds=timeout_sec,
            boot_time=ref_boot,
        )
        if not stale:
            continue
        logger.warning(
            "Recovering interrupted ExportJob (id=%s doc=%s format=%s reason=%s)",
            ejob.id,
            ejob.document_id,
            ejob.export_format,
            reason,
        )
        ejob.status = ExportJob.Status.FAILED
        ejob.error_code = "export_interrupted"
        ejob.error_message = (
            "Export was interrupted before completion (server restarted or timed out). Please click Export again."
        )
        ejob.finished_at = now
        ejob.save(update_fields=["status", "error_code", "error_message", "finished_at"])
        counts["exports"] += 1

    counts["ai_reviews"] = reconcile_stuck_review_jobs(
        document=document,
        queued_timeout_seconds=timeout_sec,
        running_timeout_seconds=timeout_sec,
        boot_time=ref_boot,
    )
    return counts
