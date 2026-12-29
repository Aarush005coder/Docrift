"""Deterministic validation engine for AIReview suggestions (Parts 3.5, 4.2, 5.7, 9)."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Any

from services.ai_review.no_ai_checks import REVIEWABLE_BLOCK_TYPES, block_plain_text
from services.ai_review.schemas import AISuggestionCandidateSchema

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_HTML_TAG_RE = re.compile(r"</?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>]*)?>|javascript:|on\w+\s*=", re.IGNORECASE)
_NUMBER_RE = re.compile(r"\b\d+(?:[.,]\d+)?%?")
_URL_RE = re.compile(r"https?://[^\s)\]>\"']+", re.IGNORECASE)
_CODE_SPAN_RE = re.compile(r"`([^`]+)`")
_CITATION_RE = re.compile(r"(?:\[\d+\]|\([A-Z][A-Za-z.-]+(?:\s+et\s+al\.)?,?\s*(?:19|20)\d{2}\))")
_PLACEHOLDER_RE = re.compile(r"\[Add:[^\]]+\]", re.IGNORECASE)
_DATE_MONTH_RE = re.compile(
    r"\b(?:january|february|march|april|may|june|july|august|september|october|november|december"
    r"|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b",
    re.IGNORECASE,
)
_CAPITALIZED_TERM_RE = re.compile(r"(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*\b")

_COMMON_CAPITALIZED_STOPWORDS = {
    "The",
    "This",
    "That",
    "These",
    "Those",
    "There",
    "Here",
    "When",
    "Where",
    "While",
    "After",
    "Before",
    "However",
    "Therefore",
    "Additionally",
    "Furthermore",
    "Meanwhile",
    "Although",
    "Because",
    "Since",
    "First",
    "Second",
    "Third",
    "Finally",
    "Overview",
    "Summary",
    "Introduction",
    "Conclusion",
    "Table",
    "Figure",
    "Section",
    "Page",
    "Note",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
}


def compute_block_hash(block: dict[str, Any]) -> str:
    """Stable SHA-256 hash of a block's editable text for live stale detection."""
    raw = f"{block.get('type', '')}:{block_plain_text(block)}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _strip_placeholders(text: str) -> str:
    return _PLACEHOLDER_RE.sub("", text or "")


def _extract_grounding_tokens(text: str) -> dict[str, set[str]]:
    clean = _strip_placeholders(text)
    nums = set(_NUMBER_RE.findall(clean))
    urls = {u.lower() for u in _URL_RE.findall(clean)}
    code_spans = set(_CODE_SPAN_RE.findall(clean))
    citations = set(_CITATION_RE.findall(clean))
    months = {m.lower() for m in _DATE_MONTH_RE.findall(clean)}
    # Named entities: ignore sentence-start word by checking offset or line starts
    proper_names: set[str] = set()
    for match in _CAPITALIZED_TERM_RE.finditer(clean):
        term = match.group(0).strip()
        if term not in _COMMON_CAPITALIZED_STOPWORDS:
            proper_names.add(term)
    return {
        "numbers": nums,
        "urls": urls,
        "code": code_spans,
        "citations": citations,
        "months": months,
        "proper_names": proper_names,
    }


def _find_grounding_mismatch(
    original_text: str,
    suggested_text: str,
    *,
    doc_corpus_lower: str,
    allow_doc_context: bool = False,
) -> str | None:
    """Verify numbers, dates, percentages, URLs, code, citations, and proper names are grounded."""
    orig_tokens = _extract_grounding_tokens(original_text)
    sug_tokens = _extract_grounding_tokens(suggested_text)

    for num in sug_tokens["numbers"]:
        if num not in orig_tokens["numbers"]:
            if not (allow_doc_context and num.lower() in doc_corpus_lower):
                return f"Unverified number or measurement '{num}'"

    for month in sug_tokens["months"]:
        if month not in orig_tokens["months"] and month not in original_text.lower():
            if not (allow_doc_context and month in doc_corpus_lower):
                return f"Unverified date reference '{month}'"

    for url in sug_tokens["urls"]:
        if url not in orig_tokens["urls"]:
            return f"Unverified URL '{url}'"

    for code in sug_tokens["code"]:
        if code not in orig_tokens["code"] and code not in original_text:
            return f"Unverified code reference '{code}'"

    for cite in sug_tokens["citations"]:
        if cite not in orig_tokens["citations"] and cite not in original_text:
            return f"Unverified citation '{cite}'"

    for name in sug_tokens["proper_names"]:
        if name not in orig_tokens["proper_names"] and name.lower() not in original_text.lower():
            if name.lower() not in doc_corpus_lower:
                return f"Unverified proper name '{name}'"

    return None


@dataclass
class ValidatedAISuggestion:
    candidate: AISuggestionCandidateSchema
    block_position: int
    original_block_hash: str
    match_start: int | None
    match_end: int | None
    page_number: int | None
    section_title: str
    extraction_warning: str = ""
    has_conflict: bool = False
    status: str = "pending"
    requires_user_information: bool = False


@dataclass
class ValidationOutcome:
    accepted: list[ValidatedAISuggestion] = field(default_factory=list)
    rejected_reasons: list[dict[str, str]] = field(default_factory=list)


def validate_candidates(
    candidates: list[AISuggestionCandidateSchema],
    *,
    blocks: list[dict[str, Any]],
    source_type: str,
    extraction_notes: list[dict[str, Any]] | None = None,
    has_devanagari: bool = False,
    protected_terms: list[str] | None = None,
    max_per_chunk: int = 30,
) -> ValidationOutcome:
    """Validate every AI candidate against Part 5.7 rules without fabricating values."""
    outcome = ValidationOutcome()
    blocks_by_id: dict[str, tuple[int, dict[str, Any]]] = {}
    all_heading_texts: list[str] = []
    corpus_parts: list[str] = []
    current_section = "Document opening"
    section_by_block: dict[str, str] = {}

    for pos, blk in enumerate(blocks):
        bid = str(blk.get("id") or "")
        btype = str(blk.get("type") or "")
        if btype == "heading" and (blk.get("text") or "").strip():
            current_section = str(blk.get("text") or "").strip()[:180]
            all_heading_texts.append(current_section.lower())
        if bid:
            blocks_by_id[bid] = (pos, blk)
            section_by_block[bid] = current_section
        plain = block_plain_text(blk)
        if plain:
            corpus_parts.append(plain)

    doc_corpus_lower = "\n".join(corpus_parts).lower()
    protected_clean = [str(t).strip() for t in (protected_terms or []) if str(t).strip()]

    # Index active extraction warnings per block and unextracted blocks
    notes_by_block: dict[str, list[str]] = {}
    unextracted_block_ids: set[str] = set()
    reading_order_uncertain = False
    for note in extraction_notes or []:
        if not isinstance(note, dict):
            continue
        code = str(note.get("code") or "")
        msg = str(note.get("message") or "")
        nbid = str(note.get("block_id") or "")
        if code == "reading_order_uncertain":
            reading_order_uncertain = True
        if nbid and msg:
            notes_by_block.setdefault(nbid, []).append(msg)
            if note.get("category") == "not_extracted" or code in {"scanned_page_no_text", "ocr_empty", "ocr_failed"}:
                unextracted_block_ids.add(nbid)

    seen_keys: set[tuple[str, str, str, str]] = set()
    accepted_spans: dict[str, list[tuple[int, int, ValidatedAISuggestion]]] = {}

    for cand in candidates:
        # 1. Block ID must exist and be reviewable (skip unextracted blocks)
        if cand.block_id not in blocks_by_id:
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "unknown_block"})
            continue

        pos, blk = blocks_by_id[cand.block_id]
        btype = str(blk.get("type") or "")
        if btype not in REVIEWABLE_BLOCK_TYPES:
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "non_reviewable_block"})
            continue
        if cand.block_id in unextracted_block_ids:
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "unextracted_block_skipped"})
            continue

        blk_text = block_plain_text(blk)
        if not blk_text.strip():
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "empty_block"})
            continue

        # 4. Plain-text safety (reject HTML/script/markup in suggested_text or explanation)
        if _HTML_TAG_RE.search(cand.suggested_text or "") or _HTML_TAG_RE.search(cand.explanation or ""):
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "markup_rejected"})
            continue

        # Protected terms enforcement
        if protected_clean and cand.change_type == "replace":
            violated_protected = next(
                (t for t in protected_clean if t in (cand.original_text or "") and t not in (cand.suggested_text or "")),
                None,
            )
            if violated_protected:
                outcome.rejected_reasons.append(
                    {"block_id": cand.block_id, "reason": f"protected_term_modified:{violated_protected}"}
                )
                continue

        # 2. Missing-content anti-duplicate heading check (Part 3.5)
        is_missing_content = cand.issue_type == "missing_content" or cand.change_type == "add_section"
        match_start: int | None = None
        match_end: int | None = None

        if is_missing_content:
            title_check = (cand.explanation or cand.suggested_text or "").lower()
            for common_sec in ("conclusion", "introduction", "methodology", "summary", "abstract", "references"):
                if f"missing {common_sec}" in title_check or f"add a {common_sec}" in title_check or f"add {common_sec}" in title_check:
                    if any(common_sec in h for h in all_heading_texts):
                        outcome.rejected_reasons.append(
                            {"block_id": cand.block_id, "reason": f"section_already_exists:{common_sec}"}
                        )
                        is_missing_content = False  # reuse break signal below
                        break
            else:
                # Valid missing_content candidate
                if cand.original_text and cand.original_text in blk_text:
                    match_start = blk_text.find(cand.original_text)
                    match_end = match_start + len(cand.original_text)
                # Missing-content drafts with placeholders always ask user info
                requires_info = bool(cand.requires_user_information or _PLACEHOLDER_RE.search(cand.suggested_text or ""))
                if not requires_info and cand.suggested_text:
                    mismatch = _find_grounding_mismatch(
                        cand.original_text or blk_text,
                        cand.suggested_text,
                        doc_corpus_lower=doc_corpus_lower,
                        allow_doc_context=True,
                    )
                    if mismatch:
                        requires_info = True

                dup_key = (cand.block_id, cand.issue_type, cand.original_text.strip(), cand.suggested_text.strip())
                if dup_key in seen_keys:
                    continue
                seen_keys.add(dup_key)

                real_page = None
                if source_type == "pdf":
                    raw_p = (blk.get("meta") or {}).get("page_number")
                    if isinstance(raw_p, int) and raw_p > 0:
                        real_page = raw_p

                outcome.accepted.append(
                    ValidatedAISuggestion(
                        candidate=cand,
                        block_position=pos,
                        original_block_hash=compute_block_hash(blk),
                        match_start=match_start,
                        match_end=match_end,
                        page_number=real_page,
                        section_title=section_by_block.get(cand.block_id, cand.section_title or "Document"),
                        extraction_warning=" ".join(notes_by_block.get(cand.block_id, [])),
                        status="needs_input" if requires_info else "pending",
                        requires_user_information=requires_info,
                    )
                )
                continue
            if not is_missing_content:
                continue

        # 2b. Verbatim anchor check for regular block suggestions
        orig = cand.original_text or ""
        if not orig.strip():
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "missing_original_text"})
            continue

        idx = blk_text.find(orig)
        if idx == -1:
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "non_verbatim_original"})
            continue
        match_start = idx
        match_end = idx + len(orig)

        # 6. Identical & duplicate checks
        sug = cand.suggested_text or ""
        if cand.change_type == "replace" and sug.strip() == orig.strip():
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "identical_replacement"})
            continue
        if cand.change_type == "replace" and not sug.strip():
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "empty_replacement"})
            continue

        dup_key = (cand.block_id, cand.issue_type, orig.strip(), sug.strip())
        if dup_key in seen_keys:
            outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "duplicate_suggestion"})
            continue

        # 5. Length sanity for replacements
        if cand.change_type == "replace" and len(orig) > 12:
            if len(sug) > max(160, int(len(orig) * 4.5)) or len(sug) < max(2, int(len(orig) * 0.15)):
                outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "length_insanity"})
                continue

        # 8. Language preservation (if original text uses Devanagari/Hindi, suggested_text must not switch solely to English)
        if (has_devanagari or _DEVANAGARI_RE.search(orig)) and _DEVANAGARI_RE.search(orig) and sug.strip():
            if not _DEVANAGARI_RE.search(sug):
                outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": "language_mismatch"})
                continue

        # 3. Grounding check (numbers, dates, percentages, units, URLs, code, citations, proper names)
        requires_info = bool(cand.requires_user_information)
        if cand.change_type != "flag_only" and sug.strip():
            mismatch = _find_grounding_mismatch(
                orig,
                sug,
                doc_corpus_lower=doc_corpus_lower,
                allow_doc_context=False,
            )
            if mismatch:
                outcome.rejected_reasons.append({"block_id": cand.block_id, "reason": f"ungrounded:{mismatch}"})
                continue

        # Enforce Part 4.2: flagged contradictions leave suggested_text empty + requires_user_information=True
        if cand.change_type == "flag_only":
            sug = ""
            requires_info = True
            cand = cand.model_copy(update={"suggested_text": "", "requires_user_information": True})

        seen_keys.add(dup_key)

        real_page = None
        if source_type == "pdf":
            raw_p = (blk.get("meta") or {}).get("page_number")
            if isinstance(raw_p, int) and raw_p > 0:
                real_page = raw_p

        ext_warn_parts = list(notes_by_block.get(cand.block_id, []))
        if reading_order_uncertain and cand.issue_type in {"structure", "consistency"}:
            ext_warn_parts.append("PDF reading order was inferred; double-check ordering suggestions.")

        validated_obj = ValidatedAISuggestion(
            candidate=cand,
            block_position=pos,
            original_block_hash=compute_block_hash(blk),
            match_start=match_start,
            match_end=match_end,
            page_number=real_page,
            section_title=section_by_block.get(cand.block_id, cand.section_title or "Document"),
            extraction_warning=" ".join(ext_warn_parts).strip(),
            status="needs_input" if requires_info else "pending",
            requires_user_information=requires_info,
        )

        # 7. Overlap conflict detection within the same block
        if match_start is not None and match_end is not None:
            for prev_start, prev_end, prev_obj in accepted_spans.get(cand.block_id, []):
                if match_start < prev_end and match_end > prev_start:
                    validated_obj.has_conflict = True
                    prev_obj.has_conflict = True
            accepted_spans.setdefault(cand.block_id, []).append((match_start, match_end, validated_obj))

        outcome.accepted.append(validated_obj)
        if len(outcome.accepted) >= max_per_chunk:
            break

    return outcome


def compute_review_summary(
    suggestions: list[dict[str, Any]],
    *,
    sections_analyzed: int,
    sections_skipped: list[dict[str, Any]],
    reading_order_uncertain: bool = False,
    assessment_insights: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    """Backend-only deterministic counts over validated suggestions (never from model)."""
    by_type = {
        "grammar": 0,
        "clarity": 0,
        "content": 0,
        "structure": 0,
        "consistency": 0,
        "missing_content": 0,
    }
    by_priority = {"high": 0, "medium": 0, "low": 0}
    by_status = {"pending": 0, "applied": 0, "ignored": 0, "stale": 0, "needs_input": 0, "reverted": 0}

    for s in suggestions:
        it = str(s.get("issue_type") or "")
        pr = str(s.get("priority") or "")
        st = str(s.get("status") or "")
        if it in by_type:
            by_type[it] += 1
        if pr in by_priority:
            by_priority[pr] += 1
        if st in by_status:
            by_status[st] += 1

    insights = assessment_insights or {}
    return {
        "total": len(suggestions),
        "by_type": by_type,
        "by_priority": by_priority,
        "by_status": by_status,
        "sections_analyzed": sections_analyzed,
        "sections_skipped_count": len(sections_skipped),
        "reading_order_uncertain": reading_order_uncertain,
        "good_points": [str(x)[:240] for x in (insights.get("good_points") or []) if str(x).strip()][:5],
        "main_problems": [str(x)[:240] for x in (insights.get("main_problems") or []) if str(x).strip()][:5],
        "top_recommendations": [str(x)[:240] for x in (insights.get("top_recommendations") or []) if str(x).strip()][:5],
        "needs_more_info": [str(x)[:240] for x in (insights.get("needs_more_info") or []) if str(x).strip()][:5],
    }
