"""Shared DRF ownership permissions and SQLite WAL initialization."""

from __future__ import annotations

from typing import Any

from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView


class IsObjectOwner(BasePermission):
    """Ensure authenticated users can only access objects they own."""

    def has_object_permission(self, request: Request, view: APIView, obj: Any) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if hasattr(obj, "owner_id"):
            return obj.owner_id == user.id
        if hasattr(obj, "document") and hasattr(obj.document, "owner_id"):
            return obj.document.owner_id == user.id
        if hasattr(obj, "user_id"):
            return obj.user_id == user.id
        return False
