"""Consistent DRF error envelope: {code, message, details, request_id}."""

from __future__ import annotations

import logging
from typing import Any

from django.core.exceptions import PermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import exception_handler

from config.middleware import get_current_request_id

logger = logging.getLogger(__name__)


class DocuPolishError(APIException):
    """Domain-level API exception with explicit machine code and user-friendly message."""

    def __init__(
        self,
        message: str,
        code: str = "bad_request",
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: Any = None,
    ) -> None:
        super().__init__(detail=message, code=code)
        self.status_code = status_code
        self.error_code = code
        self.user_message = message
        self.details = details or {}


def _extract_code_and_message(exc: Exception, data: Any) -> tuple[str, str, Any]:
    if isinstance(exc, DocuPolishError):
        return exc.error_code, exc.user_message, exc.details
    if isinstance(exc, Http404):
        return "not_found", "The requested resource was not found.", {}
    if isinstance(exc, PermissionDenied):
        return "permission_denied", "You do not have permission to perform this action.", {}
    if isinstance(data, dict):
        if "detail" in data:
            code = getattr(exc, "default_code", "error")
            if hasattr(data["detail"], "code"):
                code = str(data["detail"].code)
            return str(code), str(data["detail"]), {}
        return "validation_error", "Please check the highlighted fields and try again.", data
    if isinstance(data, list) and data:
        return "validation_error", str(data[0]), {"errors": data}
    return "error", "An unexpected error occurred. Please try again.", {}


def docupolish_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    response = exception_handler(exc, context)
    request_id = get_current_request_id()

    if response is None:
        if isinstance(exc, DjangoValidationError):
            payload = {
                "code": "validation_error",
                "message": "Invalid input.",
                "details": exc.message_dict if hasattr(exc, "message_dict") else exc.messages,
                "request_id": request_id,
            }
            return Response(payload, status=status.HTTP_400_BAD_REQUEST)

        logger.exception("Unhandled server exception")
        return Response(
            {
                "code": "internal_error",
                "message": "Something went wrong on our end. Please try again.",
                "details": {},
                "request_id": request_id,
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    code, message, details = _extract_code_and_message(exc, response.data)
    response.data = {
        "code": code,
        "message": message,
        "details": details,
        "request_id": request_id,
    }
    return response
