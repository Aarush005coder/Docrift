"""Diagram validator, safe Mermaid DSL compiler, and vector SVG/PNG renderer."""

from __future__ import annotations

import hashlib
import html
import io
import json
import re
import shutil
import subprocess
import tempfile
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import matplotlib
from django.conf import settings
from matplotlib.patches import Circle, FancyArrowPatch, FancyBboxPatch, Patch, Polygon

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams["font.sans-serif"] = ["Nirmala UI", "Noto Sans Devanagari", "DejaVu Sans"]

from config.exceptions import DocuPolishError  # noqa: E402
from schemas.suggestions import DiagramEdgeSchema, DiagramNodeSchema, DiagramSpecSchema  # noqa: E402
from services.storage import write_bytes  # noqa: E402

_UNSAFE_MERMAID_RE = re.compile(
    r"(?:<script|javascript:|onerror\s*=|onload\s*=|\bclick\b\s+\w+\s+http)",
    re.IGNORECASE,
)
_SAFE_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


@dataclass
class RenderedDiagram:
    spec_hash: str
    mermaid_code: str
    svg_storage_key: str
    png_storage_key: str


def _sanitize_node_label(text: str) -> str:
    cleaned = re.sub(r"[\"'`<>{}]", "", text).strip()
    return cleaned[:90] or "Step"


def _effective_direction(spec: DiagramSpecSchema) -> str:
    if spec.orientation == "vertical":
        return "TD"
    if spec.orientation == "horizontal":
        return "LR"
    if spec.orientation == "auto":
        if spec.diagram_pattern in ("vertical_process", "multi_level_branching", "hierarchy_tree"):
            return "TD"
        return "TD" if len(spec.nodes) >= 5 else "LR"
    return "TD" if spec.direction == "TD" else "LR"


def validate_flowchart_spec(spec: DiagramSpecSchema) -> list[str]:
    """Validate unique node IDs, valid endpoints, duplicate edges, and warn on cycles."""
    warnings: list[str] = []
    seen_ids: set[str] = set()
    for node in spec.nodes:
        if node.id in seen_ids:
            raise DocuPolishError(
                f"Duplicate flowchart node ID: {node.id}",
                code="invalid_flowchart",
                status_code=400,
            )
        seen_ids.add(node.id)

    seen_edges: set[tuple[str, str]] = set()
    adj: dict[str, list[str]] = {nid: [] for nid in seen_ids}
    for edge in spec.edges:
        if edge.source not in seen_ids or edge.target not in seen_ids:
            raise DocuPolishError(
                f"Flowchart edge references missing node ({edge.source} -> {edge.target}).",
                code="invalid_flowchart_edge",
                status_code=400,
            )
        pair = (edge.source, edge.target)
        if pair in seen_edges:
            raise DocuPolishError(
                f"Duplicate connection between {edge.source} and {edge.target}.",
                code="duplicate_flowchart_edge",
                status_code=400,
            )
        seen_edges.add(pair)
        adj[edge.source].append(edge.target)

    # Detect cycles using DFS colors (0=unvisited, 1=visiting, 2=done)
    color_map: dict[str, int] = {nid: 0 for nid in seen_ids}

    def _has_cycle(u: str) -> bool:
        color_map[u] = 1
        for v in adj.get(u, []):
            if color_map[v] == 1:
                return True
            if color_map[v] == 0 and _has_cycle(v):
                return True
        color_map[u] = 2
        return False

    if any(color_map[nid] == 0 and _has_cycle(nid) for nid in seen_ids):
        warnings.append("Cycle detected in flowchart connections.")
    return warnings


def _format_mermaid_node(safe_id: str, label: str, shape: str) -> str:
    if shape == "rectangle":
        return f'  {safe_id}["{label}"]'
    if shape == "diamond":
        return f'  {safe_id}{{"{label}"}}'
    if shape == "circle":
        return f'  {safe_id}(("{label}"))'
    if shape == "terminator":
        return f'  {safe_id}(["{label}"])'
    return f'  {safe_id}("{label}")'


def compile_safe_mermaid(spec: DiagramSpecSchema) -> str:
    """Compile validated nodes/edges into strict-safe Mermaid DSL."""
    if spec.mermaid_code.strip():
        if _UNSAFE_MERMAID_RE.search(spec.mermaid_code):
            raise DocuPolishError(
                "Diagram syntax contains disallowed directives or scripts.",
                code="unsafe_diagram_syntax",
                status_code=400,
            )
        if spec.diagram_kind == "timeline" or not spec.nodes:
            return spec.mermaid_code.strip()

    validate_flowchart_spec(spec)
    direction = _effective_direction(spec)
    lines = [f"flowchart {direction}"]
    for node in spec.nodes:
        safe_id = re.sub(r"[^A-Za-z0-9_]", "_", node.id)
        safe_lbl = _sanitize_node_label(node.label)
        lines.append(_format_mermaid_node(safe_id, safe_lbl, node.shape))
        if node.color and _SAFE_HEX_RE.match(node.color):
            lines.append(f"  style {safe_id} fill:{node.color},stroke:#C7C4D8,color:#1B1B24")
    for edge in spec.edges:
        src = re.sub(r"[^A-Za-z0-9_]", "_", edge.source)
        tgt = re.sub(r"[^A-Za-z0-9_]", "_", edge.target)
        if edge.label.strip():
            lbl = _sanitize_node_label(edge.label)
            lines.append(f"  {src} -->|{lbl}| {tgt}")
        else:
            lines.append(f"  {src} --> {tgt}")
    return "\n".join(lines)


def _compute_layered_layout(
    nodes: list[DiagramNodeSchema],
    edges: list[DiagramEdgeSchema],
    vertical: bool,
) -> tuple[dict[str, tuple[float, float]], float, float]:
    """Compute non-overlapping layered coordinates for horizontal (LR) or vertical (TD) graphs."""
    ids = [n.id for n in nodes]
    id_set = set(ids)
    in_deg: dict[str, int] = {nid: 0 for nid in ids}
    adj: dict[str, list[str]] = {nid: [] for nid in ids}
    for e in edges:
        if e.source in id_set and e.target in id_set and e.source != e.target:
            adj[e.source].append(e.target)
            in_deg[e.target] += 1

    roots = [nid for nid in ids if in_deg[nid] == 0] or (ids[:1] if ids else [])
    layer: dict[str, int] = {}
    q: deque[str] = deque()
    for r in roots:
        layer[r] = 0
        q.append(r)

    visited_edges: set[tuple[str, str]] = set()
    while q:
        u = q.popleft()
        for v in adj.get(u, []):
            if (u, v) in visited_edges:
                continue
            visited_edges.add((u, v))
            cand = layer[u] + 1
            if v not in layer or (cand > layer[v] and cand <= len(ids)):
                layer[v] = cand
                q.append(v)

    for nid in ids:
        if nid not in layer:
            layer[nid] = 0

    buckets: dict[int, list[str]] = {}
    for nid in ids:
        buckets.setdefault(layer[nid], []).append(nid)

    max_depth = max(buckets.keys(), default=0) + 1
    max_breadth = max((len(b) for b in buckets.values()), default=1)
    coords: dict[str, tuple[float, float]] = {}

    if vertical:
        x_step = 2.45
        y_step = 1.65
        width = max(6.4, max_breadth * x_step + 1.2)
        height = max(3.6, max_depth * y_step + 1.1)
        for lvl, bucket in buckets.items():
            cy = height - 1.15 - lvl * y_step
            total_w = (len(bucket) - 1) * x_step
            start_x = width / 2.0 - total_w / 2.0
            for idx, nid in enumerate(bucket):
                coords[nid] = (start_x + idx * x_step, cy)
        return coords, width, height

    x_step = 2.55
    y_step = 1.55
    width = max(6.8, max_depth * x_step + 1.0)
    height = max(3.2, max_breadth * y_step + 1.1)
    for lvl, bucket in buckets.items():
        cx = 1.35 + lvl * x_step
        usable_h = height - 0.85
        total_h = (len(bucket) - 1) * y_step
        top_y = usable_h / 2.0 + total_h / 2.0
        for idx, nid in enumerate(bucket):
            coords[nid] = (cx, top_y - idx * y_step)
    return coords, width, height


def _normalize_events(spec: DiagramSpecSchema) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if spec.events:
        for idx, ev in enumerate(spec.events):
            period = str(ev.get("period") or ev.get("date") or f"Step {idx + 1}")
            title = str(ev.get("title") or ev.get("label") or "Milestone")
            desc = str(ev.get("description") or "")
            out.append({"period": period, "title": title, "description": desc})
        return out
    for idx, node in enumerate(spec.nodes):
        if ":" in node.label:
            period, title = node.label.split(":", 1)
        else:
            period, title = f"Event {idx + 1}", node.label
        out.append({"period": period.strip(), "title": title.strip(), "description": ""})
    return out


def _render_timeline_figure(spec: DiagramSpecSchema, accent_hex: str) -> tuple[bytes, bytes]:
    """Chronological horizontal timeline renderer distinct from flowcharts."""
    events = _normalize_events(spec) or [{"period": "Phase 1", "title": spec.title, "description": ""}]
    n = len(events)
    fig_w = max(7.2, min(13.0, n * 2.25))
    fig_h = 3.2
    fig, ax = plt.subplots(figsize=(fig_w, fig_h), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, fig_w)
    ax.set_ylim(0, fig_h)
    ax.axis("off")

    ax.text(0.25, fig_h - 0.25, spec.title, fontsize=11, fontweight="bold", color="#1B1B24", va="top")

    axis_y = fig_h * 0.45
    margin_x = 1.05
    span_w = max(1.0, fig_w - 2 * margin_x)
    ax.plot([margin_x * 0.6, fig_w - margin_x * 0.6], [axis_y, axis_y], color="#C7C4D8", linewidth=2.2, zorder=1)

    for idx, ev in enumerate(events):
        cx = fig_w / 2 if n == 1 else margin_x + idx * (span_w / (n - 1))
        above = idx % 2 == 0
        dot_fill = accent_hex if idx == 0 else "#FFFFFF"
        ax.scatter([cx], [axis_y], s=95, color=dot_fill, edgecolor=accent_hex, linewidth=2, zorder=3)
        pill_y = axis_y + (0.28 if above else -0.32)
        ax.text(
            cx,
            pill_y,
            ev["period"][:22],
            ha="center",
            va="center",
            fontsize=8,
            fontweight="bold",
            color=accent_hex,
            bbox={"boxstyle": "round,pad=0.22", "facecolor": "#F5F2FF", "edgecolor": "#C7C4D8", "linewidth": 0.9},
        )
        title_txt = "\n".join([ev["title"][i : i + 20] for i in range(0, min(len(ev["title"]), 40), 20)])
        desc_txt = ev["description"][:42]
        body = f"{title_txt}\n{desc_txt}".strip() if desc_txt else title_txt
        card_y = axis_y + (0.78 if above else -0.82)
        ax.text(
            cx,
            card_y,
            body,
            ha="center",
            va="center",
            fontsize=8,
            color="#1B1B24",
            bbox={"boxstyle": "round,pad=0.35", "facecolor": "#FFFFFF", "edgecolor": "#C7C4D8", "linewidth": 1.0},
        )

    fig.tight_layout()
    try:
        svg_buf = io.BytesIO()
        fig.savefig(svg_buf, format="svg", bbox_inches="tight")
        png_buf = io.BytesIO()
        fig.savefig(png_buf, format="png", dpi=300, bbox_inches="tight")
        return svg_buf.getvalue(), png_buf.getvalue()
    finally:
        plt.close(fig)


def _render_sequence_figure(spec: DiagramSpecSchema, accent_hex: str) -> tuple[bytes, bytes]:
    """Chronological participant lifeline + message arrow sequence diagram renderer."""
    nodes = spec.nodes or [DiagramNodeSchema(id="N1", label="Client"), DiagramNodeSchema(id="N2", label="Server")]
    n_parts = max(2, len(nodes))
    edges = spec.edges or [
        DiagramEdgeSchema(id="E1", source=nodes[0].id, target=nodes[-1].id, label="Request"),
    ]
    fig_w = max(7.0, n_parts * 2.2)
    fig_h = max(3.8, 1.8 + len(edges) * 0.72)
    fig, ax = plt.subplots(figsize=(min(13.5, fig_w), min(11.0, fig_h)), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, fig_w)
    ax.set_ylim(0, fig_h)
    ax.axis("off")

    edge_stroke = (
        spec.connector_color
        if spec.connector_color and _SAFE_HEX_RE.match(spec.connector_color)
        else accent_hex
    )
    ax.text(0.25, fig_h - 0.18, spec.title, fontsize=11, fontweight="bold", color="#1B1B24", va="top")

    col_step = (fig_w - 1.4) / max(1, n_parts - 1) if n_parts > 1 else 0
    x_by_id: dict[str, float] = {}
    top_y = fig_h - 0.85
    bot_y = 0.4
    for idx, node in enumerate(nodes):
        cx = 0.7 + idx * col_step
        x_by_id[node.id] = cx
        fill = node.color if node.color and _SAFE_HEX_RE.match(node.color) else "#F5F2FF"
        stroke = node.border_color if node.border_color and _SAFE_HEX_RE.match(node.border_color) else edge_stroke
        txt_col = node.text_color if node.text_color and _SAFE_HEX_RE.match(node.text_color) else "#1B1B24"
        box = FancyBboxPatch(
            (cx - 0.78, top_y - 0.35),
            1.56,
            0.52,
            boxstyle="round,pad=0.04,rounding_size=0.08",
            facecolor=fill,
            edgecolor=stroke,
            linewidth=1.3,
            zorder=3,
        )
        ax.add_patch(box)
        ax.text(cx, top_y - 0.09, node.label[:20], ha="center", va="center", fontsize=8.2, color=txt_col, zorder=4)
        ax.plot([cx, cx], [top_y - 0.38, bot_y], linestyle="--", color="#C7C4D8", linewidth=1.2, zorder=1)

    for m_idx, edge in enumerate(edges):
        sx = x_by_id.get(edge.source)
        tx = x_by_id.get(edge.target)
        if sx is None or tx is None:
            continue
        my = top_y - 0.75 - m_idx * 0.62
        arrow = FancyArrowPatch(
            (sx, my),
            (tx, my),
            arrowstyle="-|>,head_length=5,head_width=3",
            linewidth=1.5,
            color=edge_stroke,
            zorder=3,
        )
        ax.add_patch(arrow)
        lbl = f"{m_idx + 1}. {edge.label}".strip() if edge.label else f"Step {m_idx + 1}"
        ax.text(
            (sx + tx) / 2,
            my + 0.14,
            lbl[:34],
            ha="center",
            va="bottom",
            fontsize=7.6,
            color="#1B1B24",
            bbox={"boxstyle": "round,pad=0.12", "facecolor": "#FFFFFF", "edgecolor": "#EAE6F4"},
            zorder=4,
        )

    fig.tight_layout()
    try:
        svg_buf = io.BytesIO()
        fig.savefig(svg_buf, format="svg", bbox_inches="tight")
        png_buf = io.BytesIO()
        fig.savefig(png_buf, format="png", dpi=300, bbox_inches="tight")
        return svg_buf.getvalue(), png_buf.getvalue()
    finally:
        plt.close(fig)


def _render_vector_diagram_figure(spec: DiagramSpecSchema, accent_hex: str = "#3525CD") -> tuple[bytes, bytes]:
    """Deterministic Matplotlib vector flowchart/diagram renderer (SVG + 300 DPI PNG)."""
    if spec.diagram_kind == "timeline":
        return _render_timeline_figure(spec, accent_hex)
    if spec.diagram_pattern == "sequence_diagram":
        return _render_sequence_figure(spec, accent_hex)

    nodes: list[DiagramNodeSchema] = spec.nodes or [DiagramNodeSchema(id="N1", label=spec.title)]
    vertical = _effective_direction(spec) == "TD"
    has_lanes = any(n.lane.strip() for n in nodes) or spec.diagram_pattern in (
        "swimlane_flowchart",
        "cross_functional",
    )
    if has_lanes:
        lane_names = list(dict.fromkeys([n.lane.strip() or "General" for n in nodes]))
        lane_buckets: dict[str, list[DiagramNodeSchema]] = {ln: [] for ln in lane_names}
        for n in nodes:
            lane_buckets[n.lane.strip() or "General"].append(n)
        max_cols = max((len(v) for v in lane_buckets.values()), default=1)
        width = max(7.2, max_cols * 2.55 + 1.8)
        height = max(3.6, len(lane_names) * 1.55 + 0.9)
        centers = {}
        for l_idx, ln in enumerate(lane_names):
            cy = height - 1.15 - l_idx * 1.55
            for c_idx, node in enumerate(lane_buckets[ln]):
                centers[node.id] = (2.15 + c_idx * 2.45, cy)
    else:
        centers, width, height = _compute_layered_layout(nodes, spec.edges, vertical=vertical)

    fig, ax = plt.subplots(figsize=(min(13.5, width), min(11.0, height)), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, width)
    ax.set_ylim(0, height)
    ax.axis("off")

    if has_lanes:
        lane_names = list(dict.fromkeys([n.lane.strip() or "General" for n in nodes]))
        for l_idx, ln in enumerate(lane_names):
            cy = height - 1.15 - l_idx * 1.55
            band = FancyBboxPatch(
                (0.18, cy - 0.68),
                width - 0.36,
                1.36,
                boxstyle="round,pad=0.02,rounding_size=0.06",
                facecolor="#F8F7FC" if l_idx % 2 == 0 else "#FFFFFF",
                edgecolor="#E3E0F4",
                linewidth=1.0,
                zorder=0,
            )
            ax.add_patch(band)
            ax.text(0.32, cy, ln[:18], fontsize=8.2, fontweight="bold", color="#3525CD", va="center", zorder=2)

    ax.text(0.25, height - 0.18, spec.title, fontsize=11, fontweight="bold", color="#1B1B24", va="top")

    box_w = 1.85
    box_h = 0.86

    edge_stroke = (
        spec.connector_color
        if spec.connector_color and _SAFE_HEX_RE.match(spec.connector_color)
        else accent_hex
    )

    for idx, node in enumerate(nodes):
        cx, cy = centers[node.id]
        fill = node.color if node.color and _SAFE_HEX_RE.match(node.color) else ("#F5F2FF" if idx == 0 else "#FFFFFF")
        stroke = (
            node.border_color
            if node.border_color and _SAFE_HEX_RE.match(node.border_color)
            else (accent_hex if node.shape in ("diamond", "terminator") or idx == 0 else "#C7C4D8")
        )
        text_rgb = (
            node.text_color if node.text_color and _SAFE_HEX_RE.match(node.text_color) else "#1B1B24"
        )

        patch: Patch
        if node.shape == "diamond":
            hw, hh = box_w * 0.56, box_h * 0.62
            patch = Polygon(
                [(cx, cy + hh), (cx + hw, cy), (cx, cy - hh), (cx - hw, cy)],
                closed=True,
                linewidth=1.4,
                edgecolor=stroke,
                facecolor=fill,
                zorder=2,
            )
        elif node.node_type == "input_output" or node.shape == "input_output":
            hw, hh = box_w * 0.5, box_h * 0.48
            skew = 0.22
            patch = Polygon(
                [
                    (cx - hw + skew, cy + hh),
                    (cx + hw + skew, cy + hh),
                    (cx + hw - skew, cy - hh),
                    (cx - hw - skew, cy - hh),
                ],
                closed=True,
                linewidth=1.35,
                edgecolor=stroke,
                facecolor=fill,
                zorder=2,
            )
        elif node.shape == "circle":
            patch = Circle(
                (cx, cy),
                radius=box_h * 0.54,
                linewidth=1.4,
                edgecolor=stroke,
                facecolor=fill,
                zorder=2,
            )
        else:
            rounding = 0.35 if node.shape == "terminator" else (0.02 if node.shape == "rectangle" else 0.12)
            patch = FancyBboxPatch(
                (cx - box_w / 2, cy - box_h / 2),
                box_w,
                box_h,
                boxstyle=f"round,pad=0.04,rounding_size={rounding}",
                linewidth=1.35,
                edgecolor=stroke,
                facecolor=fill,
                zorder=2,
            )
        ax.add_patch(patch)

        wrapped = "\n".join([node.label[i : i + 18] for i in range(0, min(len(node.label), 54), 18)])
        align = node.text_align if node.text_align in ("left", "center", "right") else "center"
        tx_offset = -box_w * 0.36 if align == "left" else (box_w * 0.36 if align == "right" else 0.0)
        ax.text(
            cx + tx_offset,
            cy,
            wrapped,
            ha=align,
            va="center",
            fontsize=8.2,
            color=text_rgb,
            zorder=3,
        )

    for edge in spec.edges:
        if edge.source in centers and edge.target in centers:
            sx, sy = centers[edge.source]
            tx, ty = centers[edge.target]
            if vertical:
                start = (sx, sy - box_h * 0.54)
                end = (tx, ty + box_h * 0.54)
            else:
                start = (sx + box_w * 0.52, sy)
                end = (tx - box_w * 0.52, ty)
            arrow = FancyArrowPatch(
                start,
                end,
                arrowstyle="-|>,head_length=5,head_width=3",
                linewidth=1.4,
                color=edge_stroke,
                connectionstyle="arc3,rad=0.06" if sx != tx and sy != ty else "arc3,rad=0.0",
                zorder=1,
            )
            ax.add_patch(arrow)
            if edge.label.strip():
                mx, my = (start[0] + end[0]) / 2, (start[1] + end[1]) / 2
                ax.text(
                    mx,
                    my + 0.08,
                    edge.label.strip()[:24],
                    ha="center",
                    va="center",
                    fontsize=7.2,
                    fontweight="bold",
                    color=edge_stroke,
                    bbox={
                        "boxstyle": "round,pad=0.14",
                        "facecolor": "#FFFFFF",
                        "edgecolor": "#C7C4D8",
                        "linewidth": 0.7,
                    },
                    zorder=4,
                )

    fig.tight_layout()
    try:
        svg_buf = io.BytesIO()
        fig.savefig(svg_buf, format="svg", bbox_inches="tight")
        png_buf = io.BytesIO()
        fig.savefig(png_buf, format="png", dpi=300, bbox_inches="tight")
        return svg_buf.getvalue(), png_buf.getvalue()
    finally:
        plt.close(fig)


def _try_mermaid_cli_png(mermaid_code: str) -> bytes | None:
    mmdc = getattr(settings, "MERMAID_CLI_PATH", "") or shutil.which("mmdc")
    if not mmdc:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        in_file = Path(tmp) / "diagram.mmd"
        out_file = Path(tmp) / "diagram.png"
        in_file.write_text(mermaid_code, encoding="utf-8")
        try:
            proc = subprocess.run(
                [str(mmdc), "-i", str(in_file), "-o", str(out_file), "-s", "2"],
                capture_output=True,
                timeout=20,
                check=False,
            )
            if proc.returncode == 0 and out_file.exists():
                return out_file.read_bytes()
        except Exception:
            return None
    return None


def render_diagram_assets(raw_spec: dict[str, Any], accent_hex: str = "#3525CD") -> RenderedDiagram:
    """Validate diagram spec, compile safe Mermaid DSL, and store SVG + high-DPI PNG."""
    spec = DiagramSpecSchema.model_validate(raw_spec)
    mermaid_code = compile_safe_mermaid(spec)
    spec_hash = hashlib.sha256(json.dumps(spec.model_dump(), sort_keys=True).encode("utf-8")).hexdigest()

    svg_bytes, png_bytes = _render_vector_diagram_figure(spec, accent_hex=accent_hex)
    mmdc_png = _try_mermaid_cli_png(mermaid_code)
    if mmdc_png:
        png_bytes = mmdc_png

    # Ensure SVG string has no unsafe tags
    svg_text = svg_bytes.decode("utf-8", errors="replace")
    if "<script" in svg_text.lower():
        svg_bytes = html.escape(svg_text).encode("utf-8")

    svg_key, _ = write_bytes("processed", ".svg", svg_bytes)
    png_key, _ = write_bytes("processed", ".png", png_bytes)
    return RenderedDiagram(
        spec_hash=spec_hash,
        mermaid_code=mermaid_code,
        svg_storage_key=svg_key,
        png_storage_key=png_key,
    )
