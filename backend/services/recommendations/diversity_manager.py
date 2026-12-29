"""Visual Diversity Manager: filters, deduplicates, and balances candidate visuals across sections."""

from __future__ import annotations

from typing import Any

from schemas.suggestions import SuggestionCandidateSchema

DENSITY_CAPS: dict[str, int] = {
    "light": 3,
    "balanced": 6,
    "rich": 10,
}


def diversify_suggestions(
    candidates: list[SuggestionCandidateSchema],
    *,
    allowed_visual_types: list[str],
    density: str = "balanced",
    audience_profile: dict[str, Any] | None = None,
) -> list[SuggestionCandidateSchema]:
    """Select relevant, non-repetitive suggestions respecting density limits and audience profile."""
    allowed = set(allowed_visual_types)
    cap = DENSITY_CAPS.get(density, 6)
    fp = (audience_profile or {}).get("formatting_profile") or {}
    preferred_order: list[str] = list(fp.get("recommended_visual_types") or [])

    def _priority_key(cand: SuggestionCandidateSchema) -> tuple[int, float]:
        pref_bonus = 1 if cand.visual_type in preferred_order else 0
        return (-pref_bonus, -cand.confidence_score)

    ordered = sorted(candidates, key=_priority_key)
    chosen: list[SuggestionCandidateSchema] = []
    seen_anchor_and_type: set[tuple[str, str]] = set()
    last_visual_type: str | None = None
    type_counts: dict[str, int] = {}

    for cand in ordered:
        if len(chosen) >= cap:
            break
        vtype = cand.visual_type
        if vtype not in allowed and not (vtype == "callout" and "visual_summary" in allowed):
            continue

        anchor = cand.insertion_position.get("anchor_block_id") or (
            cand.source_block_ids[-1] if cand.source_block_ids else ""
        )
        # Never insert two visuals of the same type for the same source block
        if (anchor, vtype) in seen_anchor_and_type:
            continue

        # Encourage visual variety: defer >2 of any non-chart type unless document only supports it
        if type_counts.get(vtype, 0) >= 3 and len(ordered) > len(chosen) + 1:
            continue

        # Avoid immediate repetition of the exact same visual type when alternatives remain
        if last_visual_type == vtype and any(
            c.visual_type != vtype
            and (
                (c.insertion_position.get("anchor_block_id") or (c.source_block_ids[-1] if c.source_block_ids else "")),
                c.visual_type,
            )
            not in seen_anchor_and_type
            for c in ordered
        ):
            continue

        seen_anchor_and_type.add((anchor, vtype))
        chosen.append(cand)
        type_counts[vtype] = type_counts.get(vtype, 0) + 1
        last_visual_type = vtype

    return chosen
