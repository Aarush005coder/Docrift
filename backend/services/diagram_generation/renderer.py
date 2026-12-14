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
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import matplotlib
from django.conf import settings
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams["font.sans-serif"] = ["Nirmala UI", "Noto Sans Devanagari", "DejaVu Sans"]

from config.exceptions import DocuPolishError  # noqa: E402
from schemas.suggestions import DiagramNodeSchema, DiagramSpecSchema  # noqa: E402
from services.storage import write_bytes  # noqa: E402

_UNSAFE_MERMAID_RE = re.compile(
    r"(?:<script|javascript:|onerror\s*=|onload\s*=|\bclick\b\s+\w+\s+http)",
    re.IGNORECASE,
)


@dataclass
class RenderedDiagram:
    spec_hash: str
    mermaid_code: str
    svg_storage_key: str
    png_storage_key: str


def _sanitize_node_label(text: str) -> str:
    cleaned = re.sub(r"[\"'`<>{}]", "", text).strip()
    return cleaned[:90] or "Step"


def compile_safe_mermaid(spec: DiagramSpecSchema) -> str:
    """Compile validated nodes/edges into strict-safe Mermaid DSL."""
    if spec.mermaid_code.strip():
        if _UNSAFE_MERMAID_RE.search(spec.mermaid_code):
            raise DocuPolishError(
                "Diagram syntax contains disallowed directives or scripts.",
                code="unsafe_diagram_syntax",
                status_code=400,
            )
        return spec.mermaid_code.strip()

    lines = [f"flowchart {spec.direction}"]
    for node in spec.nodes:
        safe_id = re.sub(r"[^A-Za-z0-9_]", "_", node.id)
        safe_lbl = _sanitize_node_label(node.label)
        lines.append(f'  {safe_id}["{safe_lbl}"]')
    for edge in spec.edges:
        src = re.sub(r"[^A-Za-z0-9_]", "_", edge.source)
        tgt = re.sub(r"[^A-Za-z0-9_]", "_", edge.target)
        if edge.label.strip():
            lbl = _sanitize_node_label(edge.label)
            lines.append(f"  {src} -->|{lbl}| {tgt}")
        else:
            lines.append(f"  {src} --> {tgt}")
    return "\n".join(lines)


def _render_vector_diagram_figure(spec: DiagramSpecSchema, accent_hex: str = "#3525CD") -> tuple[bytes, bytes]:
    """Deterministic Matplotlib vector flowchart/timeline renderer (SVG + 300 DPI PNG)."""
    nodes: list[DiagramNodeSchema] = spec.nodes or [DiagramNodeSchema(id="N1", label=spec.title)]
    n = len(nodes)
    fig_w = max(6.4, min(10.5, n * 2.1))
    fig, ax = plt.subplots(figsize=(fig_w, 2.5), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, max(n * 2.2, 2.2))
    ax.set_ylim(0, 2.2)
    ax.axis("off")

    ax.text(
        0.1,
        1.95,
        spec.title,
        fontsize=11,
        fontweight="bold",
        color="#1B1B24",
        va="top",
    )

    box_w = 1.65
    box_h = 0.85
    y_center = 0.95
    centers: dict[str, tuple[float, float]] = {}

    for idx, node in enumerate(nodes):
        node_id = node.id
        node_lbl = node.label
        cx = 1.05 + idx * 2.15
        centers[node_id] = (cx, y_center)
        patch = FancyBboxPatch(
            (cx - box_w / 2, y_center - box_h / 2),
            box_w,
            box_h,
            boxstyle="round,pad=0.06,rounding_size=0.1",
            linewidth=1.3,
            edgecolor=accent_hex if spec.diagram_kind == "timeline" else "#C7C4D8",
            facecolor="#F5F2FF" if idx == 0 else "#FFFFFF",
        )
        ax.add_patch(patch)
        wrapped = "\n".join([node_lbl[i : i + 18] for i in range(0, min(len(node_lbl), 54), 18)])
        ax.text(
            cx,
            y_center,
            wrapped,
            ha="center",
            va="center",
            fontsize=8.5,
            color="#1B1B24",
        )

    for edge in spec.edges:
        if edge.source in centers and edge.target in centers:
            sx, sy = centers[edge.source]
            tx, ty = centers[edge.target]
            arrow = FancyArrowPatch(
                (sx + box_w / 2 + 0.05, sy),
                (tx - box_w / 2 - 0.05, ty),
                arrowstyle="-|>,head_length=5,head_width=3",
                linewidth=1.4,
                color=accent_hex,
            )
            ax.add_patch(arrow)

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
