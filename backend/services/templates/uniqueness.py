"""Pairwise 7-attribute structural uniqueness enforcement (colour never counts)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class TemplateUniquenessVector:
    template_id: str
    archetype: str
    title_block: str
    heading_system: str
    font_pairing: str
    header_footer_layout: str
    table_style: str
    spacing_rhythm: str

    def as_tuple(self) -> tuple[str, str, str, str, str, str, str]:
        return (
            self.archetype,
            self.title_block,
            self.heading_system,
            self.font_pairing,
            self.header_footer_layout,
            self.table_style,
            self.spacing_rhythm,
        )


def compute_uniqueness_vector(cfg: dict[str, Any]) -> TemplateUniquenessVector:
    """Compute the 7 structural dimensions for a template config (colour excluded)."""
    tid = str(cfg.get("id") or cfg.get("slug") or "")
    page = cfg.get("page") or {}
    layout = cfg.get("layout") or {}
    tokens = cfg.get("tokens") or {}
    fonts = tokens.get("fonts") or {}
    tscale = tokens.get("typeScalePt") or {}
    styles = cfg.get("styles") or {}
    header = cfg.get("header") or {}
    footer = cfg.get("footer") or {}

    orient = str(page.get("orientation") or "portrait")
    cols = int(layout.get("columns") or 1)
    arch = f"{layout.get('archetype', 'single-column')}|c{cols}|{orient}"
    title_blk = str(layout.get("titleBlock") or "left-rule")

    body_pt = float(tscale.get("body") or 10.5)
    h1_pt = float(tscale.get("h1") or 22.0)
    ratio_bucket = (
        "compact"
        if (h1_pt / max(1.0, body_pt)) < 1.9
        else "editorial"
        if (h1_pt / max(1.0, body_pt)) >= 2.25
        else "balanced"
    )
    heading_sys = f"{styles.get('headingNumbering', 'none')}|{ratio_bucket}|{round(h1_pt, 1)}/{round(body_pt, 1)}"

    font_pair = f"{fonts.get('heading', '')}|{fonts.get('body', '')}|{fonts.get('mono', '')}"

    h_state = "H1" if header.get("enabled", True) else "H0"
    h_align = str(header.get("alignment") or "right")
    f_state = "F1" if footer.get("enabled", True) else "F0"
    f_diff = "D1" if footer.get("differentFirstPage", False) else "D0"
    f_place = str(footer.get("placement") or "right")
    hf_layout = f"{h_state}-{h_align}|{f_state}-{f_diff}-{f_place}"

    tbl_style = (
        f"{styles.get('table', 'horizontal-rules')}|{styles.get('lists', 'disc-dash')}|{styles.get('caption', 'below')}"
    )

    margins = tuple(int(round(float(x))) for x in (page.get("marginsMm") or [25, 25, 25, 25]))
    lh = round(float(tokens.get("lineHeight") or 1.4), 2)
    ps = round(float(tokens.get("paragraphSpacingPt") or 6.0), 1)
    spacing = f"M{margins}|LH{lh}|PS{ps}"

    return TemplateUniquenessVector(
        template_id=tid,
        archetype=arch,
        title_block=title_blk,
        heading_system=heading_sys,
        font_pairing=font_pair,
        header_footer_layout=hf_layout,
        table_style=tbl_style,
        spacing_rhythm=spacing,
    )


def pair_distance(a: TemplateUniquenessVector, b: TemplateUniquenessVector) -> int:
    """Count how many of the 7 non-colour attributes differ between two templates."""
    return sum(1 for x, y in zip(a.as_tuple(), b.as_tuple(), strict=True) if x != y)


def find_uniqueness_violations(
    configs: list[dict[str, Any]],
    *,
    min_diff: int = 3,
) -> list[tuple[str, str, int]]:
    """Return every pair (id_a, id_b, diff_count) violating diff_count >= min_diff."""
    vectors = [compute_uniqueness_vector(c) for c in configs]
    violations: list[tuple[str, str, int]] = []
    n = len(vectors)
    for i in range(n):
        va = vectors[i]
        for j in range(i + 1, n):
            vb = vectors[j]
            diff = pair_distance(va, vb)
            if diff < min_diff:
                violations.append((va.template_id, vb.template_id, diff))
    return violations
