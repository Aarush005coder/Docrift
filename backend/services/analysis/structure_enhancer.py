"""Semantic document structure analyzer: multi-level headings, lists, and typography tokens."""

from __future__ import annotations

import copy
import re
import uuid
from typing import Any

from schemas.document import DocumentBlockSchema

# Numbered section patterns: 1., 1.1, 1.1.1, 1.1.1.1
_CHAPTER_RE = re.compile(r"^(?:chapter|part|unit|module)\s+\d+(?:\s*[:.\-—]\s*.+)?$", re.IGNORECASE)
_MULTI_NUM_HEADING_RE = re.compile(r"^(\d+(?:\.\d+){1,3})\.?\s+(.+)$")
_SINGLE_NUM_HEADING_RE = re.compile(r"^(\d+)[.)]\s+(.+)$")
_ROMAN_HEADING_RE = re.compile(r"^([IVX]+)\.\s+([A-Z\u0900-\u097F].{1,80})$")

_BULLET_PREFIX_RE = re.compile(r"^(\s*)(?:[-*•◦▪‣–])\s+(.+)$")
_ORDERED_PREFIX_RE = re.compile(
    r"^(\s*)(?:step\s+\d+[:.)]?|\d+[.)]|[a-zA-Z][.)]|[ivxlcdm]+[.)])\s+(.+)$",
    re.IGNORECASE,
)
_CAPTION_RE = re.compile(r"^(?:figure|fig\.|table|diagram|chart|exhibit)\s*\d*[:.\-—]\s*.+$", re.IGNORECASE)
_NOTE_PREFIX_RE = re.compile(
    r"^(?:note|important|key takeaway|takeaway|tip|warning|definition|example)\s*[:\-—]\s*(.+)$",
    re.IGNORECASE,
)

_MAJOR_HEADING_KEYWORDS = (
    "abstract",
    "executive summary",
    "introduction",
    "overview",
    "background",
    "objectives",
    "literature review",
    "methodology",
    "methods",
    "system architecture",
    "architecture",
    "implementation",
    "experimental setup",
    "results",
    "analysis",
    "discussion",
    "findings",
    "recommendations",
    "conclusion",
    "conclusions",
    "future work",
    "summary",
    "references",
    "bibliography",
    "appendix",
)

_SUBHEADING_CUES = (
    "advantages of",
    "disadvantages of",
    "benefits of",
    "features of",
    "key features",
    "types of",
    "applications of",
    "components of",
    "limitations",
    "challenges",
    "steps to",
    "workflow",
    "procedure",
    "examples",
    "comparison",
    "prerequisites",
    "configuration",
    "installation",
    "evaluation",
)

_ORDERED_INTRO_CUES = ("step", "procedure", "how to", "workflow", "sequence", "process", "phases", "stages")

_STYLE_FONT_DEFAULTS: dict[str, dict[str, Any]] = {
    "professional": {
        "default_font_family": "Radio Canada Big",
        "heading_font_family": "Mulish",
        "line_spacing": 1.35,
        "paragraph_spacing_pt": 8.0,
        "accent_color": "#3525CD",
        "heading_color": "#1B1B24",
    },
    "academic": {
        "default_font_family": "Georgia",
        "heading_font_family": "Georgia",
        "line_spacing": 1.4,
        "paragraph_spacing_pt": 8.0,
        "accent_color": "#302F39",
        "heading_color": "#1B1B24",
    },
    "minimal": {
        "default_font_family": "Arial",
        "heading_font_family": "Arial",
        "line_spacing": 1.3,
        "paragraph_spacing_pt": 7.0,
        "accent_color": "#58579B",
        "heading_color": "#1B1B24",
    },
    "creative": {
        "default_font_family": "Trebuchet MS",
        "heading_font_family": "Mulish",
        "line_spacing": 1.38,
        "paragraph_spacing_pt": 9.0,
        "accent_color": "#3525CD",
        "heading_color": "#3525CD",
    },
}


def compute_typography_hierarchy(
    style_key: str,
    formatting_profile: dict[str, Any] | None = None,
    existing_fmt: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build strict descending heading & body typography sizes adapted by style & audience."""
    style = style_key.lower() if style_key and style_key.lower() in _STYLE_FONT_DEFAULTS else "professional"
    style_def = _STYLE_FONT_DEFAULTS[style]
    fp = formatting_profile if isinstance(formatting_profile, dict) else {}
    cur = existing_fmt if isinstance(existing_fmt, dict) else {}

    body_px = int(fp.get("body_font_size") or 14)
    # Standard A4 body defaults 11-12pt; young learners get slightly larger readable 12-13pt
    audience_body_pt = 13.0 if body_px >= 16 else 12.0 if body_px >= 15 else 11.0
    body_pt = float(cur.get("body_font_size_pt") or audience_body_pt)
    body_pt = max(10.0, min(14.0, round(body_pt, 1)))

    # Strict descending scale with clear contrast at every level:
    # Title (28-32) > H1 (22-24) > H2 (18-20) > H3 (15-16) > H4 (13-14) > Body (11-12) > Caption (9-10)
    bump = 1.0 if body_pt >= 12.0 else 0.0
    if style == "academic":
        title_pt = 28.0 + bump
        h1_pt = 22.0 + bump
        h2_pt = 18.0 + bump
        h3_pt = 15.0 + bump
        h4_pt = 13.0 + bump
    elif style == "creative":
        title_pt = 30.0 + bump
        h1_pt = 24.0
        h2_pt = 19.0
        h3_pt = 16.0
        h4_pt = 13.5
    elif style == "minimal":
        title_pt = 28.0
        h1_pt = 22.0
        h2_pt = 18.0
        h3_pt = 15.0
        h4_pt = 13.0
    else:
        title_pt = 28.0 + bump
        h1_pt = 22.0 + bump
        h2_pt = 18.0 + bump
        h3_pt = 15.0 + bump
        h4_pt = 13.0 + bump

    # Guarantee monotonic step-down regardless of body size
    h4_pt = max(h4_pt, body_pt + 1.5)
    h3_pt = max(h3_pt, h4_pt + 1.5)
    h2_pt = max(h2_pt, h3_pt + 2.0)
    h1_pt = max(h1_pt, h2_pt + 2.0)
    title_pt = max(title_pt, h1_pt + 4.0)

    heading_styles = {
        "title_pt": round(title_pt, 1),
        "h1_pt": round(h1_pt, 1),
        "h2_pt": round(h2_pt, 1),
        "h3_pt": round(h3_pt, 1),
        "h4_pt": round(h4_pt, 1),
    }

    same_style = not cur.get("style") or str(cur.get("style")).lower() == style
    return {
        "style": style,
        "default_font_family": str(
            (cur.get("default_font_family") if same_style else None) or style_def["default_font_family"]
        ),
        "heading_font_family": str(
            (cur.get("heading_font_family") if same_style else None) or style_def["heading_font_family"]
        ),
        "body_font_size_pt": body_pt,
        "default_line_height": float(
            (cur.get("default_line_height") if same_style else None) or style_def["line_spacing"]
        ),
        "paragraph_spacing_pt": float(
            (cur.get("paragraph_spacing_pt") if same_style else None) or style_def["paragraph_spacing_pt"]
        ),
        "primary_color": str((cur.get("primary_color") if same_style else None) or style_def["accent_color"]),
        "accent_color": str((cur.get("accent_color") if same_style else None) or style_def["accent_color"]),
        "heading_color": str((cur.get("heading_color") if same_style else None) or style_def["heading_color"]),
        "heading_styles": heading_styles,
        "caption_styles": {
            "align": "center",
            "italic": True,
            "size_pt": 9.5,
        },
        "footnote_size_pt": 8.5,
    }


def _heading_level_from_text(text: str, *, has_h1_above: bool) -> int | None:
    """Classify heading level (1-4) from semantic structure and numbering cues."""
    clean = text.strip()
    if not clean or len(clean) > 105:
        return None

    m_multi = _MULTI_NUM_HEADING_RE.match(clean)
    if m_multi:
        depth = len(m_multi.group(1).split("."))
        # 1.1 -> H2, 1.1.1 -> H3, 1.1.1.1 -> H4
        return min(max(depth, 2), 4)

    if _CHAPTER_RE.match(clean) or _ROMAN_HEADING_RE.match(clean):
        return 1

    m_single = _SINGLE_NUM_HEADING_RE.match(clean)
    if m_single and len(clean.split()) <= 12 and not clean.endswith((".", "!", "?")):
        return 1

    lower = clean.lower().rstrip(":")
    if any(lower == kw or lower.startswith(f"{kw} ") or lower.startswith(f"{kw}:") for kw in _MAJOR_HEADING_KEYWORDS):
        return 1 if not has_h1_above else 1

    if any(cue in lower for cue in _SUBHEADING_CUES) and len(clean.split()) <= 12:
        return 2 if has_h1_above else 1

    return None


def _looks_like_unstyled_heading(
    block: dict[str, Any],
    next_block: dict[str, Any] | None,
    *,
    has_h1_above: bool,
    has_large_h1_tier: bool = False,
) -> tuple[bool, int]:
    """Detect whether an unstyled paragraph is genuinely a structural heading using context."""
    text = str(block.get("text") or "").strip()
    if not text or len(text) > 95:
        return False, 2
    if _CAPTION_RE.match(text) or _NOTE_PREFIX_RE.match(text):
        return False, 2
    if _BULLET_PREFIX_RE.match(text):
        return False, 2

    meta = block.get("meta") if isinstance(block.get("meta"), dict) else {}
    docx_size = float(meta.get("docx_font_size_pt") or 0)
    docx_bold = bool(meta.get("docx_all_bold"))

    # Never classify a regular sentence ending with period/question/exclamation as a heading
    words = text.split()
    if text[-1] in ".!?;," or len(words) > 12:
        return False, 2

    # Strong DOCX typography hints should drive consistent H1 vs H2 tiers across the whole doc
    if docx_size >= 18.0:
        return True, 1
    if docx_size >= 14.5:
        if docx_bold and not has_large_h1_tier:
            return True, 1
        return True, 2
    if docx_size >= 12.5 and docx_bold:
        return True, 2 if not has_large_h1_tier else 3

    inferred_lvl = _heading_level_from_text(text, has_h1_above=has_h1_above)
    if inferred_lvl is not None:
        return True, inferred_lvl

    # Contextual heading check: bold or visibly larger font, OR short title-like phrase followed by content
    next_is_content = bool(
        next_block and next_block.get("type") in ("paragraph", "bullet_list", "numbered_list", "table")
    )

    title_case_words = sum(1 for w in words if w[:1].isupper())
    is_title_like = title_case_words >= max(1, len(words) - 2) or text.isupper()

    if docx_bold and is_title_like and 1 <= len(words) <= 10:
        return True, 2 if has_h1_above else 1

    if next_is_content and is_title_like and 1 <= len(words) <= 9:
        # Unstyled plain text heading before body paragraph/list: avoid classifying short single list items
        if text.endswith(":"):
            return True, 2 if has_h1_above else 1
        next_text = str((next_block or {}).get("text") or "").strip()
        # If the next line is a long paragraph (>14 words) or a list, this short title line introduces it
        if len(next_text.split()) >= 12 or (next_block and next_block.get("type") in ("bullet_list", "numbered_list")):
            return True, 2 if has_h1_above else 1

    return False, 2


def _is_short_list_candidate(block: dict[str, Any]) -> bool:
    """Return True if a paragraph is a concise list item candidate rather than prose."""
    if block.get("type") != "paragraph":
        return False
    text = str(block.get("text") or "").strip()
    if not text or len(text) > 160:
        return False
    if _CAPTION_RE.match(text):
        return False
    # Multiple sentences indicate a normal narrative paragraph -> never convert
    sentence_breaks = len(re.findall(r"[.!?]\s+[A-Z\u0900-\u097F]", text))
    return not (sentence_breaks >= 1 or len(text.split()) > 26)


def _apply_paragraph_format_meta(block: dict[str, Any], role: str, typo: dict[str, Any]) -> None:
    meta = dict(block.get("meta") or {})
    existing_pf = meta.get("paragraph_format")
    pf: dict[str, Any] = dict(existing_pf) if isinstance(existing_pf, dict) else {}

    pf["semantic_role"] = role
    if role == "title":
        pf.setdefault("line_spacing", 1.15)
        pf.setdefault("space_before_pt", 4.0)
        pf.setdefault("space_after_pt", 14.0)
    elif role == "subtitle":
        pf.setdefault("line_spacing", 1.25)
        pf.setdefault("space_before_pt", 0.0)
        pf.setdefault("space_after_pt", 12.0)
    elif role == "h1":
        pf.setdefault("line_spacing", 1.2)
        pf.setdefault("space_before_pt", 16.0)
        pf.setdefault("space_after_pt", 6.0)
    elif role == "h2":
        pf.setdefault("line_spacing", 1.22)
        pf.setdefault("space_before_pt", 13.0)
        pf.setdefault("space_after_pt", 5.0)
    elif role == "h3":
        pf.setdefault("line_spacing", 1.25)
        pf.setdefault("space_before_pt", 10.0)
        pf.setdefault("space_after_pt", 4.0)
    elif role == "h4":
        pf.setdefault("line_spacing", 1.25)
        pf.setdefault("space_before_pt", 8.0)
        pf.setdefault("space_after_pt", 3.0)
    elif role == "caption":
        pf.setdefault("line_spacing", 1.25)
        pf.setdefault("space_before_pt", 2.0)
        pf.setdefault("space_after_pt", 8.0)
    elif role == "callout":
        pf.setdefault("line_spacing", 1.38)
        pf.setdefault("space_before_pt", 6.0)
        pf.setdefault("space_after_pt", 8.0)
        pf.setdefault("indent_left_pt", 12.0)
    else:
        pf.setdefault("line_spacing", float(typo.get("default_line_height") or 1.35))
        pf.setdefault("space_before_pt", 0.0)
        pf.setdefault("space_after_pt", float(typo.get("paragraph_spacing_pt") or 8.0))

    meta["paragraph_format"] = pf
    block["meta"] = meta


def _should_group_unformatted_points(
    prev_block: dict[str, Any] | None,
    blocks: list[dict[str, Any]],
    start_idx: int,
) -> tuple[bool, str, int]:
    """Check if consecutive short paragraphs after a point-intro heading form a list."""
    if not prev_block:
        return False, "bullet", 0
    prev_text = str(prev_block.get("text") or "").strip()
    prev_lower = prev_text.lower()
    is_intro_heading = prev_block.get("type") == "heading" and (
        any(cue in prev_lower for cue in _SUBHEADING_CUES) or prev_lower.endswith(":")
    )
    is_colon_lead = prev_block.get("type") == "paragraph" and prev_lower.endswith(":") and len(prev_text.split()) <= 18
    if not (is_intro_heading or is_colon_lead):
        return False, "bullet", 0

    count = 0
    j = start_idx
    while j < len(blocks) and _is_short_list_candidate(blocks[j]):
        # Stop if this line itself looks like a new heading
        nxt = blocks[j + 1] if j + 1 < len(blocks) else None
        is_hd, _ = _looks_like_unstyled_heading(blocks[j], nxt, has_h1_above=True)
        if is_hd:
            break
        count += 1
        j += 1

    if count >= 2:
        list_kind = "numbered" if any(c in prev_lower for c in _ORDERED_INTRO_CUES) else "bullet"
        return True, list_kind, j
    return False, "bullet", 0


def enhance_document_structure(
    blocks: list[DocumentBlockSchema] | list[dict[str, Any]],
    *,
    doc_title: str = "",
    style_key: str = "professional",
    formatting_profile: dict[str, Any] | None = None,
    existing_formatting_settings: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Transform extracted blocks into a structured semantic hierarchy & typography map."""
    typo = compute_typography_hierarchy(
        style_key,
        formatting_profile=formatting_profile,
        existing_fmt=existing_formatting_settings,
    )
    raw_blocks: list[dict[str, Any]] = [
        copy.deepcopy(b.model_dump() if isinstance(b, DocumentBlockSchema) else dict(b))
        for b in blocks
    ]

    # Step 1: Detect inline unformatted bullet/numbered paragraphs & split embedded multi-line lists
    expanded: list[dict[str, Any]] = []
    for blk in raw_blocks:
        if blk.get("type") == "paragraph" and "\n" in str(blk.get("text") or ""):
            lines = [ln for ln in str(blk["text"]).splitlines() if ln.strip()]
            all_prefixed = len(lines) >= 2 and all(
                _BULLET_PREFIX_RE.match(ln) or _ORDERED_PREFIX_RE.match(ln) for ln in lines
            )
            if all_prefixed:
                is_ord = bool(_ORDERED_PREFIX_RE.match(lines[0]))
                items: list[str] = []
                levels: list[int] = []
                for ln in lines:
                    m = _ORDERED_PREFIX_RE.match(ln) if is_ord else _BULLET_PREFIX_RE.match(ln)
                    if m:
                        indent = len(m.group(1).replace("\t", "    "))
                        levels.append(min(2, indent // 2))
                        items.append(m.group(2).strip())
                min_lvl = min(levels) if levels else 0
                norm_levels = [max(0, min(2, lvl - min_lvl)) for lvl in levels]
                expanded.append(
                    {
                        "id": blk.get("id") or str(uuid.uuid4()),
                        "type": "numbered_list" if is_ord else "bullet_list",
                        "text": "",
                        "items": items,
                        "origin": blk.get("origin") or "original",
                        "meta": {
                            **(blk.get("meta") or {}),
                            "paragraph_format": {"item_levels": norm_levels},
                        },
                    }
                )
                continue
        expanded.append(blk)

    # Inspect non-title font-size distribution so 15–16pt bold section headings
    # promote consistently to H1 when no separate 18pt+ H1 tier exists.
    has_large_h1_tier = any(
        idx > 0
        and float((b.get("meta") or {}).get("docx_font_size_pt") or 0) >= 18.0
        and len(str(b.get("text") or "").split()) <= 12
        for idx, b in enumerate(expanded)
    )

    # Step 2: Classify headings, promote unstyled headings, and convert explicit/grouped point series
    structured: list[dict[str, Any]] = []
    has_h1_above = False
    i = 0
    n = len(expanded)

    while i < n:
        cur = expanded[i]
        btype = str(cur.get("type") or "paragraph")
        text = str(cur.get("text") or "").strip()
        nxt = expanded[i + 1] if i + 1 < n else None

        # Existing explicit heading -> refine multi-level hierarchy cleanly
        if btype == "heading":
            cur_meta = cur.get("meta") if isinstance(cur.get("meta"), dict) else {}
            inferred = _heading_level_from_text(text, has_h1_above=has_h1_above)
            docx_lvl = cur_meta.get("docx_heading_level")
            explicit_role = (cur_meta.get("paragraph_format") or {}).get("semantic_role")

            if (
                explicit_role == "title"
                or cur_meta.get("is_docx_title")
                or (
                    i == 0
                    and doc_title
                    and text.lower() == doc_title.strip().lower()
                    and not _SINGLE_NUM_HEADING_RE.match(text)
                )
            ):
                lvl = 1
                role = "title"
            elif isinstance(docx_lvl, int) and 1 <= docx_lvl <= 4:
                lvl = docx_lvl
                role = f"h{lvl}"
            elif inferred is not None:
                lvl = inferred
                role = f"h{lvl}"
            else:
                raw_lvl = int(cur.get("level") or (1 if not has_h1_above else 2))
                lvl = min(max(raw_lvl, 1), 4)
                role = f"h{lvl}"

            if role == "h1":
                has_h1_above = True
            cur["level"] = lvl
            _apply_paragraph_format_meta(cur, role, typo)
            structured.append(cur)
            i += 1
            continue

        # Consecutive prefixed single-line paragraphs -> merge into bullet_list / numbered_list
        if btype == "paragraph" and (
            _BULLET_PREFIX_RE.match(text)
            or (
                _ORDERED_PREFIX_RE.match(text)
                and not _looks_like_unstyled_heading(cur, nxt, has_h1_above=has_h1_above)[0]
            )
        ):
            is_ord = bool(_ORDERED_PREFIX_RE.match(text)) and not bool(_BULLET_PREFIX_RE.match(text))
            items_acc: list[str] = []
            levels_acc: list[int] = []
            first_id = cur.get("id") or str(uuid.uuid4())
            while i < n and expanded[i].get("type") == "paragraph":
                raw_line = str(expanded[i].get("text") or "")
                m_item = (_ORDERED_PREFIX_RE if is_ord else _BULLET_PREFIX_RE).match(raw_line)
                if not m_item:
                    break
                if (
                    is_ord
                    and _heading_level_from_text(raw_line.strip(), has_h1_above=has_h1_above) == 1
                    and expanded[i + 1 if i + 1 < n else i].get("type") == "paragraph"
                    and (i + 1 >= n or not _ORDERED_PREFIX_RE.match(str(expanded[i + 1].get("text") or "")))
                ):
                    # Avoid consuming real `1. Heading` if next item is NOT numbered `2.`
                    break
                indent_spaces = len(m_item.group(1).replace("\t", "    "))
                items_acc.append(m_item.group(2).strip())
                levels_acc.append(min(2, indent_spaces // 2))
                i += 1

            if items_acc:
                min_acc = min(levels_acc) if levels_acc else 0
                norm_acc = [max(0, min(2, lvl - min_acc)) for lvl in levels_acc]
                list_blk: dict[str, Any] = {
                    "id": first_id,
                    "type": "numbered_list" if is_ord else "bullet_list",
                    "text": "",
                    "items": items_acc,
                    "origin": cur.get("origin") or "original",
                    "meta": {
                        **(cur.get("meta") or {}),
                        "paragraph_format": {"item_levels": norm_acc},
                    },
                }
                _apply_paragraph_format_meta(list_blk, "normal", typo)
                structured.append(list_blk)
                continue

        # Detect unstyled heading paragraphs and Title-adjacent subtitles
        if btype == "paragraph":
            cur_meta = cur.get("meta") if isinstance(cur.get("meta"), dict) else {}
            cur_pt = float(cur_meta.get("docx_font_size_pt") or 0)
            cur_bold = bool(cur_meta.get("docx_all_bold"))
            prev_role = (
                (structured[-1].get("meta") or {}).get("paragraph_format", {}).get("semantic_role")
                if structured
                else ""
            )
            words_cnt = len(text.split())
            if (
                i == 1
                and prev_role == "title"
                and not cur_bold
                and 3 <= words_cnt <= 16
                and text[-1:] not in ".!?;"
                and (cur_pt >= 12.5 or cur_pt == 0)
            ):
                _apply_paragraph_format_meta(cur, "subtitle", typo)
                structured.append(cur)
                i += 1
                continue

            is_hd, lvl = _looks_like_unstyled_heading(
                cur,
                nxt,
                has_h1_above=has_h1_above,
                has_large_h1_tier=has_large_h1_tier,
            )
            if is_hd:
                role = (
                    "title"
                    if i == 0
                    and len(text.split()) <= 10
                    and not _SINGLE_NUM_HEADING_RE.match(text)
                    and not _MULTI_NUM_HEADING_RE.match(text)
                    and not _CHAPTER_RE.match(text)
                    and (doc_title and text.lower() == doc_title.strip().lower() or lvl == 1)
                    else f"h{min(max(lvl, 1), 4)}"
                )
                if role == "h1":
                    has_h1_above = True
                cur["type"] = "heading"
                cur["level"] = 1 if role == "title" else min(max(lvl, 1), 4)
                _apply_paragraph_format_meta(cur, role, typo)
                structured.append(cur)
                i += 1
                continue

            # Detect unformatted point sequences under a cue heading or colon lead-in
            prev_blk = structured[-1] if structured else None
            should_group, group_kind, end_idx = _should_group_unformatted_points(prev_blk, expanded, i)
            if should_group and end_idx > i:
                grouped_items = [str(expanded[k].get("text") or "").strip() for k in range(i, end_idx)]
                list_blk = {
                    "id": cur.get("id") or str(uuid.uuid4()),
                    "type": "numbered_list" if group_kind == "numbered" else "bullet_list",
                    "text": "",
                    "items": grouped_items,
                    "origin": cur.get("origin") or "original",
                    "meta": {
                        **(cur.get("meta") or {}),
                        "paragraph_format": {"item_levels": [0] * len(grouped_items)},
                    },
                }
                _apply_paragraph_format_meta(list_blk, "normal", typo)
                structured.append(list_blk)
                i = end_idx
                continue

            # Captions & inline notes/definitions
            if _CAPTION_RE.match(text):
                _apply_paragraph_format_meta(cur, "caption", typo)
            elif _NOTE_PREFIX_RE.match(text) and len(text.split()) <= 45:
                _apply_paragraph_format_meta(cur, "callout", typo)
                colon_idx = text.find(":")
                if colon_idx > 0 and not (cur.get("meta") or {}).get("rich_runs"):
                    cur["meta"]["rich_runs"] = [
                        {"text": text[: colon_idx + 1], "bold": True},
                        {"text": text[colon_idx + 1 :]},
                    ]
            else:
                _apply_paragraph_format_meta(cur, "normal", typo)
            structured.append(cur)
            i += 1
            continue

        if btype in ("bullet_list", "numbered_list"):
            _apply_paragraph_format_meta(cur, "normal", typo)
        structured.append(cur)
        i += 1

    # Step 3: Ensure Title heading exists or Title metadata matches first block cleanly
    return structured, typo
