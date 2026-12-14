"""Server-side Matplotlib chart renderer (single JSON spec -> matching SVG & 300 DPI PNG)."""

from __future__ import annotations

import hashlib
import io
import json
from dataclasses import dataclass
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams["font.sans-serif"] = ["Nirmala UI", "Noto Sans Devanagari", "DejaVu Sans"]

from schemas.suggestions import ChartSpecSchema  # noqa: E402
from services.storage import write_bytes  # noqa: E402

# Color-blind-safe Okabe-Ito-derived palette anchored to DocuPolish primary
COLOR_BLIND_PALETTE = [
    "#3525CD",  # Indigo (primary)
    "#0072B2",  # Blue
    "#D55E00",  # Vermilion
    "#009E73",  # Bluish green
    "#CC79A7",  # Reddish purple
    "#E69F00",  # Orange
]


@dataclass
class RenderedChart:
    spec_hash: str
    svg_storage_key: str
    png_storage_key: str
    svg_bytes: bytes
    png_bytes: bytes


def _build_figure(spec: ChartSpecSchema, accent_hex: str | None = None) -> plt.Figure:
    palette = list(COLOR_BLIND_PALETTE)
    if accent_hex:
        palette[0] = accent_hex

    fig, ax = plt.subplots(figsize=(6.4, 3.6), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")

    labels = spec.labels
    n_labels = len(labels)
    x_positions = list(range(n_labels))

    if spec.chart_type in ("pie", "donut"):
        values = spec.series[0].values[:n_labels]
        wedgeprops = {"width": 0.45, "edgecolor": "#FFFFFF"} if spec.chart_type == "donut" else {"edgecolor": "#FFFFFF"}
        ax.pie(
            values,
            labels=labels,
            autopct="%1.1f%%",
            colors=palette[: len(values)],
            wedgeprops=wedgeprops,
            textprops={"fontsize": 9, "color": "#1B1B24"},
        )
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", pad=10)
    elif spec.chart_type == "horizontal_bar":
        series = spec.series[0]
        vals = series.values[:n_labels]
        bars = ax.barh(labels, vals, color=palette[0], height=0.55)
        ax.invert_yaxis()
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.spines["left"].set_color("#C7C4D8")
        ax.spines["bottom"].set_color("#C7C4D8")
        ax.tick_params(colors="#464555", labelsize=9)
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", loc="left", pad=10)
        if spec.unit:
            ax.set_xlabel(spec.unit, fontsize=9, color="#464555")
        for bar in bars:
            w = bar.get_width()
            ax.text(
                w,
                bar.get_y() + bar.get_height() / 2,
                f" {w:g}{(' ' + spec.unit) if spec.unit else ''}",
                va="center",
                fontsize=8,
                color="#1B1B24",
            )
    elif spec.chart_type in ("line", "area"):
        for idx, s in enumerate(spec.series):
            vals = s.values[:n_labels]
            color = palette[idx % len(palette)]
            ax.plot(x_positions, vals, marker="o", linewidth=2, color=color, label=s.name)
            if spec.chart_type == "area":
                ax.fill_between(x_positions, vals, alpha=0.14, color=color)
        ax.set_xticks(x_positions, labels)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.spines["left"].set_color("#C7C4D8")
        ax.spines["bottom"].set_color("#C7C4D8")
        ax.grid(axis="y", color="#EAE6F4", linewidth=0.7)
        ax.tick_params(colors="#464555", labelsize=9)
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", loc="left", pad=10)
        if len(spec.series) > 1:
            ax.legend(frameon=False, fontsize=8)
    else:
        # Grouped / single vertical bar chart
        n_series = len(spec.series)
        width = 0.65 / max(n_series, 1)
        for idx, s in enumerate(spec.series):
            vals = s.values[:n_labels]
            offset = (idx - (n_series - 1) / 2) * width
            xs = [x + offset for x in x_positions]
            bars = ax.bar(xs, vals, width=width * 0.9, color=palette[idx % len(palette)], label=s.name)
            for bar in bars:
                h = bar.get_height()
                ax.text(
                    bar.get_x() + bar.get_width() / 2,
                    h,
                    f"{h:g}",
                    ha="center",
                    va="bottom",
                    fontsize=8,
                    color="#1B1B24",
                )
        ax.set_xticks(x_positions, labels)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.spines["left"].set_color("#C7C4D8")
        ax.spines["bottom"].set_color("#C7C4D8")
        ax.grid(axis="y", color="#EAE6F4", linewidth=0.7)
        ax.tick_params(colors="#464555", labelsize=9)
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", loc="left", pad=10)
        if spec.unit:
            ax.set_ylabel(spec.unit, fontsize=9, color="#464555")
        if n_series > 1:
            ax.legend(frameon=False, fontsize=8)

    fig.tight_layout()
    return fig


def render_chart_assets(raw_spec: dict[str, Any], accent_hex: str | None = None) -> RenderedChart:
    """Validate ChartSpecSchema and render matching SVG + 300 DPI PNG assets."""
    spec = ChartSpecSchema.model_validate(raw_spec)
    spec_hash = hashlib.sha256(json.dumps(spec.model_dump(), sort_keys=True).encode("utf-8")).hexdigest()

    fig = _build_figure(spec, accent_hex=accent_hex)
    try:
        svg_buf = io.BytesIO()
        fig.savefig(svg_buf, format="svg", bbox_inches="tight")
        svg_bytes = svg_buf.getvalue()

        png_buf = io.BytesIO()
        fig.savefig(png_buf, format="png", dpi=300, bbox_inches="tight")
        png_bytes = png_buf.getvalue()
    finally:
        plt.close(fig)

    svg_key, _ = write_bytes("processed", ".svg", svg_bytes)
    png_key, _ = write_bytes("processed", ".png", png_bytes)
    return RenderedChart(
        spec_hash=spec_hash,
        svg_storage_key=svg_key,
        png_storage_key=png_key,
        svg_bytes=svg_bytes,
        png_bytes=png_bytes,
    )
