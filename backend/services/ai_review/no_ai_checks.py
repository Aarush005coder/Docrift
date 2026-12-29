"""Deterministic rule-based content checks ('Basic checks (no AI)') with verbatim spans."""

from __future__ import annotations

import re
from typing import Any

from services.ai_review.schemas import AISuggestionCandidateSchema

_REPEATED_WORD_RE = re.compile(r"\b([A-Za-z]{2,})\s+\1\b", re.IGNORECASE)
_DOUBLE_SPACE_RE = re.compile(r"[^\S\r\n]{2,}")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")

REVIEWABLE_BLOCK_TYPES = {"heading", "paragraph", "bullet_list", "numbered_list", "callout"}


def block_plain_text(block: dict[str, Any]) -> str:
    """Return canonical plain text searched for verbatim suggestion anchors."""
    btype = str(block.get("type") or "")
    if btype in {"bullet_list", "numbered_list"}:
        items = [str(it).strip() for it in (block.get("items") or []) if str(it).strip()]
        return "\n".join(items)
    return str(block.get("text") or "")


def run_basic_content_checks(
    blocks: list[dict[str, Any]],
    *,
    section_titles_by_block: dict[str, str],
    focus: list[str] | None = None,
) -> list[AISuggestionCandidateSchema]:
    """Run deterministic checks for grammar, spacing, punctuation, long sentences, and headings."""
    active_focus = set(
        focus
        or [
            "grammar",
            "clarity",
            "professional_writing",
            "content",
            "missing_info",
            "repetition",
            "structure",
            "consistency",
            "overall_review",
        ]
    )
    if "overall_review" in active_focus:
        active_focus.update({"grammar", "clarity", "content", "structure", "consistency"})
    if "professional_writing" in active_focus:
        active_focus.add("clarity")
    if "repetition" in active_focus:
        active_focus.add("grammar")
    out: list[AISuggestionCandidateSchema] = []

    prev_heading_level: int | None = None
    heading_styles_seen: dict[int, list[tuple[str, str, str]]] = {}

    for b in blocks:
        bid = str(b.get("id") or "")
        btype = str(b.get("type") or "")
        if not bid or btype not in REVIEWABLE_BLOCK_TYPES:
            continue
        text = block_plain_text(b)
        if not text.strip():
            continue

        sec_title = section_titles_by_block.get(bid, "Document body")
        page_num = (b.get("meta") or {}).get("page_number")
        real_page = int(page_num) if isinstance(page_num, int) and page_num > 0 else None

        # 1. Repeated consecutive words & double spaces (grammar)
        if "grammar" in active_focus:
            for m in _REPEATED_WORD_RE.finditer(text):
                original = m.group(0)
                out.append(
                    AISuggestionCandidateSchema(
                        block_id=bid,
                        section_title=sec_title,
                        page_number=real_page,
                        issue_type="grammar",
                        priority="high",
                        change_type="replace",
                        original_text=original,
                        suggested_text=m.group(1),
                        explanation=f"The word '{m.group(1)}' is repeated consecutively.",
                        why_better="Removing duplicate words fixes accidental repetition.",
                        confidence="high",
                    )
                )

            m_space = _DOUBLE_SPACE_RE.search(text)
            if m_space:
                start = max(0, m_space.start() - 18)
                end = min(len(text), m_space.end() + 18)
                snippet = text[start:end]
                fixed = _DOUBLE_SPACE_RE.sub(" ", snippet)
                if snippet != fixed and "\n" not in snippet:
                    out.append(
                        AISuggestionCandidateSchema(
                            block_id=bid,
                            section_title=sec_title,
                            page_number=real_page,
                            issue_type="grammar",
                            priority="low",
                            change_type="replace",
                            original_text=snippet,
                            suggested_text=fixed,
                            explanation="Extra consecutive spaces appear inside this phrase.",
                            why_better="Single spacing keeps lines visually consistent.",
                            confidence="high",
                        )
                    )

            # Missing end punctuation on multi-word prose paragraphs
            stripped = text.strip()
            if (
                btype == "paragraph"
                and len(stripped.split()) >= 7
                and stripped[-1].isalnum()
                and not stripped.endswith((".", "!", "?", ":", ";"))
            ):
                tail = stripped[-min(48, len(stripped)) :]
                out.append(
                    AISuggestionCandidateSchema(
                        block_id=bid,
                        section_title=sec_title,
                        page_number=real_page,
                        issue_type="grammar",
                        priority="low",
                        change_type="replace",
                        original_text=tail,
                        suggested_text=f"{tail}.",
                        explanation="This paragraph appears to be missing ending punctuation.",
                        why_better="Closing punctuation clarifies sentence boundaries.",
                        confidence="medium",
                    )
                )

        # 2. Very long sentences (clarity — flag for manual revision rather than rewriting meaning)
        if "clarity" in active_focus and btype == "paragraph":
            for sent in _SENTENCE_SPLIT_RE.split(text.strip()):
                word_len = len(sent.split())
                if word_len >= 42:
                    out.append(
                        AISuggestionCandidateSchema(
                            block_id=bid,
                            section_title=sec_title,
                            page_number=real_page,
                            issue_type="clarity",
                            priority="medium",
                            change_type="flag_only",
                            original_text=sent.strip(),
                            suggested_text="",
                            explanation=f"This sentence has {word_len} words and may be difficult to scan quickly.",
                            why_better="Splitting long sentences into two concise statements improves readability.",
                            confidence="medium",
                            requires_user_information=True,
                        )
                    )
                    break

        # 3. Heading level skips & capitalization consistency (structure / consistency)
        if btype == "heading":
            lvl = int(b.get("level") or 2)
            if "structure" in active_focus and prev_heading_level is not None and lvl > prev_heading_level + 1:
                out.append(
                    AISuggestionCandidateSchema(
                        block_id=bid,
                        section_title=text.strip()[:120],
                        page_number=real_page,
                        issue_type="structure",
                        priority="medium",
                        change_type="flag_only",
                        original_text=text.strip(),
                        suggested_text="",
                        explanation=(
                            f"Heading jumps from level H{prev_heading_level} to H{lvl} "
                            "without an intermediate subheading."
                        ),
                        why_better="Sequential heading levels keep the document outline and table of contents consistent.",
                        confidence="high",
                        requires_user_information=True,
                    )
                )
            prev_heading_level = lvl

            alpha_words = [w for w in text.strip().split() if any(c.isalpha() for c in w)]
            if len(alpha_words) >= 2:
                is_title_case = sum(1 for w in alpha_words if w[0].isupper()) >= max(2, len(alpha_words) - 1)
                style_tag = "title_case" if is_title_case else "sentence_case"
                heading_styles_seen.setdefault(lvl, []).append((bid, text.strip(), style_tag))

    if "consistency" in active_focus:
        for lvl, entries in heading_styles_seen.items():
            tags = {e[2] for e in entries}
            if len(tags) > 1 and len(entries) >= 2:
                # Flag minority style heading(s)
                title_cnt = sum(1 for e in entries if e[2] == "title_case")
                minority = "sentence_case" if title_cnt >= len(entries) / 2 else "title_case"
                for bid, htxt, tag in entries:
                    if tag == minority:
                        suggested = htxt.title() if minority == "sentence_case" else htxt[:1].upper() + htxt[1:].lower()
                        if suggested != htxt:
                            out.append(
                                AISuggestionCandidateSchema(
                                    block_id=bid,
                                    section_title=htxt[:120],
                                    issue_type="consistency",
                                    priority="low",
                                    change_type="replace",
                                    original_text=htxt,
                                    suggested_text=suggested,
                                    explanation=f"Heading capitalization differs from other level H{lvl} headings.",
                                    why_better="Consistent heading capitalization makes section hierarchy uniform.",
                                    confidence="medium",
                                )
                            )
                        break

    return out[:25]
