"""Request ID correlation middleware and log filter."""

from __future__ import annotations

import contextvars
import logging
import uuid
from collections.abc import Callable

from django.http import HttpRequest, HttpResponse

_request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")


def get_current_request_id() -> str:
    return _request_id_ctx.get()


class RequestIdMiddleware:
    """Attach a per-request correlation ID to request, response headers, and logs."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        incoming = request.headers.get("X-Request-ID", "").strip()
        req_id = incoming[:64] if incoming else f"req_{uuid.uuid4().hex[:16]}"
        token = _request_id_ctx.set(req_id)
        request.request_id = req_id  # type: ignore[attr-defined]
        try:
            response = self.get_response(request)
            response["X-Request-ID"] = req_id
            return response
        finally:
            _request_id_ctx.reset(token)


class RequestIdLogFilter(logging.Filter):
    """Inject active request_id into every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_current_request_id()
        return True
