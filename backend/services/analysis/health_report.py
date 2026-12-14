"""[V1] Rule-based Document Health Report (readability, structure, captions, acronyms)."""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

import textstat

from schemas.document import DocumentBlockSchema

_ACRONYM_RE = re.compile(r"\b[A-Z]{2,6}\b")
_COMMON_ACRONYMS = {
    "USD",
    "PDF",
    "DOCX",
    "TXT",
    "PNG",
    "JPG",
    "HTML",
    "API",
    "USA",
    "UK",
    "EU",
    "Q1",
    "Q2",
    "Q3",
    "Q4",
    "EV",
    "AI",
    "OK",
}


def _estimate_syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    vowels = re.findall(r"[aeiouy]{1,2}", w)
    return max(1, len(vowels))


def _offline_flesch(text: str) -> tuple[float, float]:
    words = re.findall(r"[A-Za-z]+", text)
    sentences = [s for s in re.split(r"[.!?]+", text) if s.strip()]
    w_count = max(1, len(words))
    s_count = max(1, len(sentences))
    syl_count = sum(_estimate_syllables(w) for w in words)
    ease = 206.835 - 1.015 * (w_count / s_count) - 84.6 * (syl_count / w_count)
    grade = 0.39 * (w_count / s_count) + 11.8 * (syl_count / w_count) - 15.59
    return ease, grade


def _compute_readability(text: str) -> tuple[float, float]:
    if not text.strip():
        return 0.0, 0.0
    try:
        return (
            float(textstat.flesch_reading_ease(text)),
            float(textstat.flesch_kincaid_grade(text)),
        )
    except Exception:
        return _offline_flesch(text)


def build_document_health_report(blocks: list[DocumentBlockSchema]) -> dict[str, Any]:
    """Analyze readability, heading hierarchy, paragraph length, captions, and acronyms."""
    issues: list[dict[str, Any]] = []
    full_text_parts: list[str] = []
    seen_headings: Counter[str] = Counter()
    last_heading_level = 0
    acronyms_found: set[str] = set()

    for idx, b in enumerate(blocks, start=1):
        if b.type == "heading":
            lvl = b.level or 1
            if last_heading_level > 0 and lvl > last_heading_level + 1:
                issues.append(
                    {
                        "code": "skipped_heading_level",
                        "severity": "warning",
                        "block_id": b.id,
                        "message": f"Heading '{b.text[:50]}' jumps from H{last_heading_level} to H{lvl}.",
                    }
                )
            last_heading_level = lvl
            norm = b.text.strip().lower()
            if norm:
                seen_headings[norm] += 1
            full_text_parts.append(b.text)
        elif b.type == "paragraph":
            words = b.text.split()
            if len(words) > 150:
                issues.append(
                    {
                        "code": "long_paragraph",
                        "severity": "info",
                        "block_id": b.id,
                        "message": (
                            f"Paragraph #{idx} has {len(words)} words; consider splitting "
                            "or adding a visual summary."
                        ),
                    }
                )
            full_text_parts.append(b.text)
            for acr in _ACRONYM_RE.findall(b.text):
                if acr not in _COMMON_ACRONYMS:
                    acronyms_found.add(acr)
        elif (
            b.type in ("image", "chart", "flowchart", "diagram", "timeline")
            and not b.caption.strip()
        ):
            issues.append(
                {
                    "code": "missing_caption",
                    "severity": "warning",
                    "block_id": b.id,
                    "message": f"Visual #{idx} ({b.type}) is missing a figure caption.",
                }
            )

    for heading_text, count in seen_headings.items():
        if count > 1:
            issues.append(
                {
                    "code": "repeated_heading",
                    "severity": "info",
                    "block_id": "",
                    "message": f"Heading '{heading_text}' appears {count} times.",
                }
            )

    combined = " ".join(full_text_parts)
    unexplained: list[str] = []
    for acr in sorted(acronyms_found):
        if f"({acr})" not in combined and f"{acr} (" not in combined:
            unexplained.append(acr)
    if unexplained:
        issues.append(
            {
                "code": "unexplained_acronyms",
                "severity": "info",
                "block_id": "",
                "message": f"Unexpanded acronyms detected: {', '.join(unexplained[:8])}.",
            }
        )

    flesch, grade = _compute_readability(combined)

    return {
        "flesch_reading_ease": round(flesch, 1),
        "flesch_kincaid_grade": round(grade, 1),
        "word_count": len(combined.split()),
        "issue_count": len(issues),
        "issues": issues,
    }
