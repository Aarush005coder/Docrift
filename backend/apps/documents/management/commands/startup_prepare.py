"""Idempotent, advisory-locked startup migration & seeding command for Docrift."""

from __future__ import annotations

import contextlib
import logging
import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import DatabaseError, connection

logger = logging.getLogger(__name__)

# Stable 64-bit PostgreSQL session advisory lock key dedicated to Docrift startup_prepare.
STARTUP_ADVISORY_LOCK_KEY: int = 742_819_503

_sqlite_startup_lock = threading.Lock()


class Command(BaseCommand):
    help = (
        "Acquire a session-level advisory lock, run Django migrations and idempotent seeds "
        "on the same database connection, and abort cleanly on failure before Gunicorn starts."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        default_timeout = 120.0
        try:
            default_timeout = max(1.0, float(os.environ.get("STARTUP_LOCK_TIMEOUT_SECONDS", "120")))
        except ValueError:
            default_timeout = 120.0
        parser.add_argument(
            "--lock-timeout",
            type=float,
            default=default_timeout,
            help="Maximum seconds to wait for the startup advisory lock before failing (default: 120).",
        )
        parser.add_argument(
            "--poll-interval",
            type=float,
            default=0.5,
            help="Polling interval in seconds while waiting on an active advisory lock (default: 0.5).",
        )
        parser.add_argument(
            "--skip-seed",
            action="store_true",
            help="Run Django migrate --noinput only without seed_docupolish/seed_templates.",
        )

    def _acquire_postgres_lock(self, timeout_seconds: float, poll_interval: float) -> None:
        deadline = time.monotonic() + max(0.0, timeout_seconds)
        try:
            connection.ensure_connection()
        except DatabaseError as exc:
            raise CommandError(
                f"Cannot connect to PostgreSQL to acquire startup advisory lock ({type(exc).__name__}): {exc}"
            ) from exc

        while True:
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_try_advisory_lock(CAST(%s AS bigint))", [STARTUP_ADVISORY_LOCK_KEY])
                    row = cursor.fetchone()
                    acquired = bool(row and row[0])
            except DatabaseError as exc:
                raise CommandError(
                    f"Failed while attempting PostgreSQL startup advisory lock {STARTUP_ADVISORY_LOCK_KEY}: {exc}"
                ) from exc

            if acquired:
                self.stdout.write(
                    f"Acquired PostgreSQL session advisory lock ({STARTUP_ADVISORY_LOCK_KEY})."
                )
                return

            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise CommandError(
                    f"Timed out after {timeout_seconds:.1f}s waiting for PostgreSQL startup advisory lock "
                    f"({STARTUP_ADVISORY_LOCK_KEY}). Aborting startup so Gunicorn does not start unready."
                )
            time.sleep(min(max(0.01, poll_interval), remaining))

    def _release_postgres_lock(self) -> None:
        try:
            # Clear aborted transaction state (if migration failed mid-way) before unlocking on the same session.
            if getattr(connection, "needs_rollback", False):
                with contextlib.suppress(Exception):
                    connection.rollback()
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_advisory_unlock(CAST(%s AS bigint))", [STARTUP_ADVISORY_LOCK_KEY])
                row = cursor.fetchone()
                unlocked = bool(row and row[0])
            if unlocked:
                self.stdout.write(f"Released PostgreSQL session advisory lock ({STARTUP_ADVISORY_LOCK_KEY}).")
            else:
                logger.warning("pg_advisory_unlock returned false for key %s", STARTUP_ADVISORY_LOCK_KEY)
        except Exception as exc:
            logger.warning(
                "Could not cleanly unlock PostgreSQL advisory lock %s (%s): %s",
                STARTUP_ADVISORY_LOCK_KEY,
                type(exc).__name__,
                exc,
            )

    def _acquire_local_lock(self, timeout_seconds: float, poll_interval: float) -> Any:
        """Cross-thread + cross-process fallback lock for SQLite local development & testing."""
        deadline = time.monotonic() + max(0.0, timeout_seconds)
        if not _sqlite_startup_lock.acquire(timeout=max(0.0, timeout_seconds)):
            raise CommandError(
                f"Timed out after {timeout_seconds:.1f}s waiting for local SQLite startup lock."
            )

        lock_path = Path(tempfile.gettempdir()) / f"docrift_startup_{STARTUP_ADVISORY_LOCK_KEY}.lock"
        fh = None
        try:
            fh = open(lock_path, "a+b")
            while True:
                try:
                    if sys.platform == "win32":
                        import msvcrt

                        fh.seek(0)
                        msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    return fh
                except OSError:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise CommandError(
                            f"Timed out after {timeout_seconds:.1f}s waiting for local startup lock file."
                        )
                    time.sleep(min(max(0.01, poll_interval), remaining))
        except Exception:
            if fh is not None:
                with contextlib.suppress(Exception):
                    fh.close()
            _sqlite_startup_lock.release()
            raise

    def _release_local_lock(self, fh: Any) -> None:
        try:
            if fh is not None:
                with contextlib.suppress(Exception):
                    if sys.platform == "win32":
                        import msvcrt

                        fh.seek(0)
                        msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                with contextlib.suppress(Exception):
                    fh.close()
        finally:
            _sqlite_startup_lock.release()

    def handle(self, *args: object, **options: object) -> None:
        timeout_seconds = max(0.0, float(options.get("lock_timeout") or 120.0))
        poll_interval = max(0.01, float(options.get("poll_interval") or 0.5))
        skip_seed = bool(options.get("skip_seed"))

        is_postgres = connection.vendor == "postgresql"
        lock_handle: Any = None
        pg_locked = False

        if is_postgres:
            self._acquire_postgres_lock(timeout_seconds, poll_interval)
            pg_locked = True
        else:
            try:
                connection.ensure_connection()
            except DatabaseError as exc:
                raise CommandError(
                    f"Cannot connect to local database ({type(exc).__name__}): {exc}"
                ) from exc
            lock_handle = self._acquire_local_lock(timeout_seconds, poll_interval)

        try:
            self.stdout.write("Running idempotent startup migrations (migrate --noinput)...")
            call_command("migrate", interactive=False, verbosity=1, stdout=self.stdout, stderr=self.stderr)

            if not skip_seed:
                self.stdout.write("Running idempotent seed_docupolish...")
                call_command("seed_docupolish", stdout=self.stdout, stderr=self.stderr)

                self.stdout.write("Running idempotent seed_templates...")
                call_command("seed_templates", stdout=self.stdout, stderr=self.stderr)

            self.stdout.write(self.style.SUCCESS("Startup database prepare completed cleanly."))
        except CommandError:
            raise
        except Exception as exc:
            raise CommandError(
                f"Startup prepare failed ({type(exc).__name__}): {exc}. Aborting startup."
            ) from exc
        finally:
            if pg_locked:
                self._release_postgres_lock()
            elif lock_handle is not None:
                self._release_local_lock(lock_handle)
