"""Mandatory deterministic grounding verification for all visual suggestions."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from schemas.document import DocumentBlockSchema
from schemas.suggestions import SuggestionCandidateSchema

_NUMBER_RE = re.compile(r"\b\d+(?:,\d{3})*(?:\.\d+)?\b")
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_MONTH_RE = re.compile(
    r"\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b",
    re.IGNORECASE,
)


@dataclass
class GroundingResult:
    passed: bool
    issues: list[str] = field(default_factory=list)


def _normalize_number(num_str: str) -> str:
    cleaned = num_str.replace(",", "")
    if "." in cleaned:
        cleaned = cleaned.rstrip("0").rstrip(".")
    return cleaned


def _collect_strings(obj: Any) -> list[str]:
    strings: list[str] = []
    if isinstance(obj, str):
        strings.append(obj)
    elif isinstance(obj, (int, float)) and not isinstance(obj, bool):
        strings.append(str(obj))
    elif isinstance(obj, list):
        for item in obj:
            strings.extend(_collect_strings(item))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            # Skip styling/structural keys that don't represent document data
            if k in {"palette_id", "chart_type", "diagram_kind", "direction", "callout_kind", "id"}:
                continue
            strings.extend(_collect_strings(v))
    return strings


def _block_searchable_text(block: DocumentBlockSchema) -> str:
    parts = [block.text, block.caption, block.alt_text]
    parts.extend(block.items)
    for row in block.rows:
        parts.extend(row)
    return " ".join(p for p in parts if p)


def verify_suggestion_grounding(
    suggestion: SuggestionCandidateSchema,
    blocks_by_id: dict[str, DocumentBlockSchema],
) -> GroundingResult:
    """Verify source block IDs exist and all numbers/dates appear in those source blocks."""
    issues: list[str] = []
    if not suggestion.source_block_ids:
        return GroundingResult(passed=False, issues=["No source_block_ids cited."])

    source_texts: list[str] = []
    for bid in suggestion.source_block_ids:
        blk = blocks_by_id.get(bid)
        if blk is None:
            issues.append(f"Cited source block ID does not exist: {bid}")
        else:
            source_texts.append(_block_searchable_text(blk))

    if issues:
        return GroundingResult(passed=False, issues=issues)

    combined_source = " ".join(source_texts)
    source_numbers = {_normalize_number(n) for n in _NUMBER_RE.findall(combined_source)}
    source_years = set(_YEAR_RE.findall(combined_source))
    source_months = {m.lower() for m in _MONTH_RE.findall(combined_source)}

    # Check visual_content numbers, years, and months (ignoring structural N1/T1 node IDs)
    visual_strings = _collect_strings(suggestion.visual_content)
    # Exclude pure title if it's purely descriptive, check all data fields
    for text_item in visual_strings:
        for num in _NUMBER_RE.findall(text_item):
            norm = _normalize_number(num)
            if norm not in source_numbers:
                issues.append(f"Number '{num}' in visual not found in cited source blocks.")
        for yr in _YEAR_RE.findall(text_item):
            if yr not in source_years:
                issues.append(f"Year '{yr}' in visual not found in cited source blocks.")
        for mo in _MONTH_RE.findall(text_item):
            if mo.lower() not in source_months:
                issues.append(f"Month '{mo}' in visual not found in cited source blocks.")

    return GroundingResult(passed=len(issues) == 0, issues=issues)
