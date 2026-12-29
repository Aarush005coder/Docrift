"""Persistent owner-scoped activity logging and canonical version diff utilities."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from django.utils import timezone

from apps.accounts.models import User
from apps.documents.models import ActivityLog, Document


def record_activity(
    user: User | None,
    activity_type: str,
    title: str,
    *,
    document: Document | None = None,
    document_title: str = "",
    metadata: dict[str, Any] | None = None,
) -> ActivityLog | None:
    """Persist an owner-scoped ActivityLog entry without storing raw body text."""
    if user is None or not getattr(user, "is_authenticated", False):
        return None
    title_snapshot = (document_title or (document.title if document else "") or "")[:255]
    safe_meta: dict[str, Any] = {}
    if isinstance(metadata, dict):
        for k, v in metadata.items():
            if isinstance(v, (str, int, float, bool)) or v is None:
                safe_meta[str(k)[:48]] = v[:120] if isinstance(v, str) else v
            elif isinstance(v, list):
                safe_meta[str(k)[:48]] = [str(item)[:64] for item in v[:12]]
    return ActivityLog.objects.create(
        user=user,
        document=document,
        document_title_snapshot=title_snapshot,
        activity_type=str(activity_type),
        title=str(title or "Workspace activity")[:255],
        metadata_json=safe_meta,
    )


def mark_document_opened(doc: Document, user: User | None = None, *, log_open: bool = False) -> datetime:
    """Update last_opened_at without mutating updated_at; optionally log open activity."""
    now = timezone.now()
    Document.objects.filter(pk=doc.pk).update(last_opened_at=now)
    doc.last_opened_at = now
    if log_open and user is not None:
        record_activity(
            user,
            ActivityLog.ActivityType.DOCUMENT_OPENED,
            f"Opened {doc.title}",
            document=doc,
            metadata={"version_number": doc.current_version},
        )
    return now


def _block_label(blk: dict[str, Any]) -> str:
    btype = str(blk.get("type") or "block")
    raw = str(blk.get("caption") or blk.get("text") or "").strip()
    if not raw and blk.get("items"):
        raw = ", ".join(str(x) for x in blk["items"][:2])
    if not raw and blk.get("rows"):
        raw = f"Table ({len(blk['rows'])} rows)"
    preview = (raw[:56] + "...") if len(raw) > 56 else raw
    return f"{btype}: {preview}" if preview else btype


def compute_version_diff(
    base_content: dict[str, Any] | None,
    target_content: dict[str, Any] | None,
) -> dict[str, Any]:
    """Compute structured block-level diff summary between two DocumentContent dicts."""
    base = base_content if isinstance(base_content, dict) else {}
    target = target_content if isinstance(target_content, dict) else {}
    base_blocks = [b for b in (base.get("blocks") or []) if isinstance(b, dict)]
    target_blocks = [b for b in (target.get("blocks") or []) if isinstance(b, dict)]

    base_map = {str(b.get("id") or f"idx-{i}"): b for i, b in enumerate(base_blocks)}
    target_map = {str(b.get("id") or f"idx-{i}"): b for i, b in enumerate(target_blocks)}

    added = 0
    modified = 0
    removed = 0
    unchanged = 0
    changes: list[dict[str, Any]] = []

    for bid, tblk in target_map.items():
        if bid not in base_map:
            added += 1
            if len(changes) < 40:
                changes.append(
                    {
                        "block_id": bid,
                        "block_type": str(tblk.get("type") or "paragraph"),
                        "change_type": "added",
                        "label": _block_label(tblk),
                    }
                )
        else:
            bblk = base_map[bid]
            if bblk != tblk:
                modified += 1
                if len(changes) < 40:
                    changes.append(
                        {
                            "block_id": bid,
                            "block_type": str(tblk.get("type") or "paragraph"),
                            "change_type": "modified",
                            "label": _block_label(tblk),
                        }
                    )
            else:
                unchanged += 1

    for bid, bblk in base_map.items():
        if bid not in target_map:
            removed += 1
            if len(changes) < 40:
                changes.append(
                    {
                        "block_id": bid,
                        "block_type": str(bblk.get("type") or "paragraph"),
                        "change_type": "removed",
                        "label": _block_label(bblk),
                    }
                )

    title_changed = str(base.get("title") or "") != str(target.get("title") or "")
    parts: list[str] = []
    if added:
        parts.append(f"{added} added")
    if modified:
        parts.append(f"{modified} modified")
    if removed:
        parts.append(f"{removed} removed")
    if title_changed and not parts:
        parts.append("Title updated")
    summary_text = ", ".join(parts) if parts else "No block changes"

    return {
        "summary_text": summary_text,
        "title_changed": title_changed,
        "counts": {
            "added": added,
            "modified": modified,
            "removed": removed,
            "unchanged": unchanged,
        },
        "changes": changes,
    }


def classify_content_edit_activity(
    prev_blocks: list[dict[str, Any]],
    next_blocks: list[dict[str, Any]],
    summary: str,
) -> str:
    """Choose specific ActivityType matching modified blocks or edit summary."""
    lower = summary.lower()
    if re.search(r"\b(?:flowchart|diagram|timeline)\b", lower):
        return ActivityLog.ActivityType.FLOWCHART_UPDATED
    if re.search(r"\b(?:chart|charts|graph|graphs)\b", lower):
        return ActivityLog.ActivityType.CHART_UPDATED
    if re.search(r"\b(?:table|tables)\b", lower):
        return ActivityLog.ActivityType.TABLE_UPDATED
    if re.search(r"\b(?:image|images|asset|assets|crop|rotate)\b", lower):
        return ActivityLog.ActivityType.IMAGE_MODIFIED

    prev_map = {str(b.get("id")): b for b in prev_blocks if isinstance(b, dict)}
    changed_types: set[str] = set()
    for blk in next_blocks:
        if not isinstance(blk, dict):
            continue
        bid = str(blk.get("id"))
        if bid not in prev_map or prev_map[bid] != blk:
            changed_types.add(str(blk.get("type") or ""))
    next_ids = {str(b.get("id")) for b in next_blocks if isinstance(b, dict)}
    for blk in prev_blocks:
        if isinstance(blk, dict) and str(blk.get("id")) not in next_ids:
            changed_types.add(str(blk.get("type") or ""))

    if changed_types & {"flowchart", "diagram", "timeline"} and not (changed_types & {"paragraph", "heading"}):
        return ActivityLog.ActivityType.FLOWCHART_UPDATED
    if "chart" in changed_types and not (changed_types & {"paragraph", "heading"}):
        return ActivityLog.ActivityType.CHART_UPDATED
    if "table" in changed_types and not (changed_types & {"paragraph", "heading"}):
        return ActivityLog.ActivityType.TABLE_UPDATED
    if "image" in changed_types and not (changed_types & {"paragraph", "heading"}):
        return ActivityLog.ActivityType.IMAGE_MODIFIED
    return ActivityLog.ActivityType.TEXT_EDITED
