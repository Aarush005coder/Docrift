"""Recommend placements for user-uploaded images based on section relevance."""

from __future__ import annotations

import re

from apps.visuals.models import UploadedAsset
from schemas.document import DocumentBlockSchema

_WORD_RE = re.compile(r"[a-zA-Z0-9\u0900-\u097F]{3,}")


def _keywords(text: str) -> set[str]:
    stop = {"the", "and", "for", "with", "that", "this", "from", "png", "jpg", "jpeg", "webp"}
    return {w.lower() for w in _WORD_RE.findall(text) if w.lower() not in stop}


def recommend_asset_placements(assets: list[UploadedAsset], blocks: list[DocumentBlockSchema]) -> list[UploadedAsset]:
    """Score each uploaded asset against headings/sections and record best placement."""
    if not assets or not blocks:
        return assets

    sections: list[tuple[DocumentBlockSchema, set[str]]] = []
    current_heading: DocumentBlockSchema | None = None
    acc_words: set[str] = set()

    for b in blocks:
        if b.type == "heading":
            if current_heading is not None:
                sections.append((current_heading, acc_words))
            current_heading = b
            acc_words = _keywords(b.text)
        else:
            acc_words.update(_keywords(b.text))
            for item in b.items:
                acc_words.update(_keywords(item))

    if current_heading is not None:
        sections.append((current_heading, acc_words))
    elif blocks:
        sections.append((blocks[0], _keywords(" ".join(b.text for b in blocks[:4]))))

    for idx, asset in enumerate(assets):
        asset_words = _keywords(f"{asset.original_filename} {asset.alt_text} {asset.caption}")
        best_block = sections[idx % len(sections)][0]
        best_score = -1
        for sec_block, sec_words in sections:
            overlap = len(asset_words & sec_words)
            if overlap > best_score:
                best_score = overlap
                best_block = sec_block

        import uuid

        asset.recommended_section_block_id = uuid.UUID(str(best_block.id))
        if best_score > 0:
            asset.recommendation_reason = f"Matches keywords in section '{best_block.text[:60] or 'Document Intro'}'."
        else:
            asset.recommendation_reason = f"Suggested visual anchor after '{best_block.text[:60] or 'Document Intro'}'."
        asset.save(update_fields=["recommended_section_block_id", "recommendation_reason"])
    return assets
