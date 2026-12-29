"""Server-side Matplotlib chart renderer supporting all 16 chart types (SVG + 300 DPI PNG)."""

from __future__ import annotations

import hashlib
import io
import json
import math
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
    "#009E73",  # Bluish green
    "#D55E00",  # Vermilion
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


def _style_axes(ax: Any, spec: ChartSpecSchema, *, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#C7C4D8")
    ax.spines["bottom"].set_color("#C7C4D8")
    if spec.show_grid:
        if grid_axis == "both":
            ax.grid(True, color="#EAE6F4", linewidth=0.7)
        else:
            ax.grid(axis=grid_axis, color="#EAE6F4", linewidth=0.7)
    ax.tick_params(colors="#464555", labelsize=9)
    title_pad = 18 if spec.subtitle else 10
    ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", loc="left", pad=title_pad)
    if spec.subtitle:
        ax.text(0.0, 1.02, spec.subtitle[:90], transform=ax.transAxes, fontsize=8.5, color="#58579B")
    if spec.x_label:
        ax.set_xlabel(spec.x_label, fontsize=9, color="#464555")
    if spec.y_label or spec.unit:
        ax.set_ylabel(spec.y_label or spec.unit, fontsize=9, color="#464555")


def _build_figure(spec: ChartSpecSchema, accent_hex: str | None = None) -> plt.Figure:
    palette = list(spec.colors) if spec.colors else list(COLOR_BLIND_PALETTE)
    if accent_hex and not spec.colors:
        palette[0] = accent_hex

    fig_h = max(2.8, min(6.2, round(spec.height_px / 76.0, 2)))
    labels = spec.labels
    n_labels = len(labels)
    x_positions = list(range(n_labels))

    if spec.chart_type == "radar":
        n_vars = max(3, n_labels)
        angles = [i * (2 * math.pi / n_vars) for i in range(n_vars)]
        angles_closed = angles + angles[:1]
        fig, ax = plt.subplots(figsize=(5.6, max(3.8, fig_h)), dpi=150, subplot_kw={"polar": True})
        fig.patch.set_facecolor("#FFFFFF")
        ax.set_facecolor("#FFFFFF")
        for idx, s in enumerate(spec.series):
            vals = [float(s.values[i]) if i < len(s.values) else 0.0 for i in range(n_vars)]
            vals_closed = vals + vals[:1]
            col = palette[idx % len(palette)]
            ax.plot(angles_closed, vals_closed, linewidth=2, color=col, label=s.name)
            ax.fill(angles_closed, vals_closed, color=col, alpha=0.14)
        padded_labels = [labels[i] if i < n_labels else f"Dim {i + 1}" for i in range(n_vars)]
        ax.set_xticks(angles, padded_labels)
        ax.tick_params(colors="#464555", labelsize=8.5)
        ax.grid(color="#EAE6F4", linewidth=0.8)
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", pad=16)
        if spec.show_legend and len(spec.series) > 1:
            ax.legend(frameon=False, fontsize=8, loc="upper right", bbox_to_anchor=(1.2, 1.12))
        fig.tight_layout()
        return fig

    fig, ax = plt.subplots(figsize=(6.4, fig_h), dpi=150)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")

    if spec.chart_type in ("pie", "donut"):
        values = [max(0.0, float(v)) for v in spec.series[0].values[:n_labels]]
        if sum(values) <= 0:
            values = [1.0 for _ in labels]
        wedgeprops = {"width": 0.45, "edgecolor": "#FFFFFF"} if spec.chart_type == "donut" else {"edgecolor": "#FFFFFF"}
        ax.pie(
            values,
            labels=labels if spec.show_data_labels else None,
            autopct="%1.1f%%" if spec.show_data_labels else None,
            colors=[palette[i % len(palette)] for i in range(len(values))],
            wedgeprops=wedgeprops,
            textprops={"fontsize": 9, "color": "#1B1B24"},
        )
        if spec.chart_type == "donut":
            donut_lbl = f"{sum(values):g}\n{spec.unit}".strip()
            ax.text(0, 0, donut_lbl, ha="center", va="center", fontsize=9, color="#1B1B24")
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", pad=10)
        if spec.show_legend:
            ax.legend(labels[: len(values)], frameon=False, fontsize=8, loc="best")

    elif spec.chart_type == "horizontal_bar":
        n_series = len(spec.series)
        height = 0.65 / max(n_series, 1)
        for idx, s in enumerate(spec.series):
            vals = s.values[:n_labels]
            offset = (idx - (n_series - 1) / 2) * height
            ys = [p + offset for p in x_positions]
            bars = ax.barh(ys, vals, height=height * 0.9, color=palette[idx % len(palette)], label=s.name)
            if spec.show_data_labels:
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
        ax.set_yticks(x_positions, labels)
        ax.invert_yaxis()
        _style_axes(ax, spec, grid_axis="x")
        if spec.show_legend and n_series > 1:
            ax.legend(frameon=False, fontsize=8)

    elif spec.chart_type == "stacked_bar":
        bottoms = [0.0] * n_labels
        for idx, s in enumerate(spec.series):
            vals = [float(s.values[i]) if i < len(s.values) else 0.0 for i in range(n_labels)]
            bars = ax.bar(
                x_positions,
                vals,
                bottom=bottoms,
                width=0.58,
                color=palette[idx % len(palette)],
                label=s.name,
            )
            bottoms = [b + v for b, v in zip(bottoms, vals, strict=False)]
            if spec.show_data_labels and idx == len(spec.series) - 1:
                for bar, tot in zip(bars, bottoms, strict=False):
                    ax.text(bar.get_x() + bar.get_width() / 2, tot, f"{tot:g}", ha="center", va="bottom", fontsize=8)
        ax.set_xticks(x_positions, labels)
        _style_axes(ax, spec, grid_axis="y")
        if spec.show_legend:
            ax.legend(frameon=False, fontsize=8)

    elif spec.chart_type == "waterfall":
        vals = [float(spec.series[0].values[i]) if i < len(spec.series[0].values) else 0.0 for i in range(n_labels)]
        running = 0.0
        starts: list[float] = []
        bar_colors: list[str] = []
        for idx, v in enumerate(vals):
            if idx == len(vals) - 1 and n_labels > 2 and labels[idx].lower().startswith(("total", "net")):
                starts.append(0.0)
                bar_colors.append(palette[0])
            else:
                starts.append(running)
                bar_colors.append("#009E73" if v >= 0 else "#D55E00")
                running += v
        bars = ax.bar(x_positions, vals, bottom=starts, width=0.58, color=bar_colors)
        if spec.show_data_labels:
            for bar, st, v in zip(bars, starts, vals, strict=False):
                top = st + v if v >= 0 else st
                ax.text(bar.get_x() + bar.get_width() / 2, top, f"{v:+g}", ha="center", va="bottom", fontsize=8)
        ax.axhline(0, color="#C7C4D8", linewidth=1)
        ax.set_xticks(x_positions, labels)
        _style_axes(ax, spec, grid_axis="y")

    elif spec.chart_type == "histogram":
        raw_vals = [float(v) for s in spec.series for v in s.values]
        bins = min(10, max(4, int(math.sqrt(max(4, len(raw_vals))))))
        counts, _edges, raw_patches = ax.hist(raw_vals, bins=bins, color=palette[0], edgecolor="#FFFFFF", linewidth=1.0)
        patches: Any = raw_patches
        if spec.show_data_labels:
            for cnt, patch in zip(counts, patches, strict=False):
                if cnt > 0:
                    ax.text(
                        patch.get_x() + patch.get_width() / 2,
                        cnt,
                        f"{int(cnt)}",
                        ha="center",
                        va="bottom",
                        fontsize=8,
                    )
        _style_axes(ax, spec, grid_axis="y")

    elif spec.chart_type == "box_plot":
        datasets = [[float(v) for v in s.values] for s in spec.series if s.values]
        series_names = [s.name for s in spec.series if s.values]
        if len(datasets) == 1 and len(datasets[0]) >= 6 and n_labels >= 2:
            chunk = max(2, len(datasets[0]) // n_labels)
            datasets = [datasets[0][i : i + chunk] for i in range(0, len(datasets[0]), chunk)][:n_labels]
            series_names = labels[: len(datasets)]
        bp = ax.boxplot(datasets, tick_labels=series_names, patch_artist=True)
        for idx, box in enumerate(bp["boxes"]):
            box.set_facecolor(palette[idx % len(palette)])
            box.set_alpha(0.35)
            box.set_edgecolor(palette[idx % len(palette)])
        _style_axes(ax, spec, grid_axis="y")

    elif spec.chart_type == "heatmap":
        matrix = [[float(s.values[i]) if i < len(s.values) else 0.0 for i in range(n_labels)] for s in spec.series]
        im = ax.imshow(matrix, cmap="Purples", aspect="auto")
        ax.set_xticks(range(n_labels), labels)
        ax.set_yticks(range(len(spec.series)), [s.name for s in spec.series])
        if spec.show_data_labels:
            for r_i, row in enumerate(matrix):
                for c_i, val in enumerate(row):
                    ax.text(c_i, r_i, f"{val:g}", ha="center", va="center", fontsize=8, color="#1B1B24")
        fig.colorbar(im, ax=ax, fraction=0.04, pad=0.04)
        ax.set_title(spec.title, fontsize=11, fontweight="bold", color="#1B1B24", loc="left", pad=10)

    elif spec.chart_type in ("scatter", "bubble"):
        ys = spec.series[0].values[:n_labels]
        xs = spec.x_values[: len(ys)] if len(spec.x_values) >= len(ys) else list(range(1, len(ys) + 1))
        if spec.chart_type == "bubble":
            raw_sizes = (
                spec.sizes[: len(ys)]
                if len(spec.sizes) >= len(ys)
                else (spec.series[1].values[: len(ys)] if len(spec.series) > 1 else [abs(y) + 10 for y in ys])
            )
            max_sz = max(1.0, max(abs(z) for z in raw_sizes))
            s_pts = [max(45.0, (abs(z) / max_sz) * 420.0) for z in raw_sizes]
            ax.scatter(xs, ys, s=s_pts, color=palette[0], alpha=0.72, edgecolors="#FFFFFF", linewidth=1.2, zorder=3)
        else:
            ax.scatter(xs, ys, s=72, color=palette[0], edgecolors="#FFFFFF", linewidth=1.2, zorder=3)
        if spec.show_data_labels:
            for idx, (xv, yv) in enumerate(zip(xs, ys, strict=False)):
                lbl_txt = labels[idx][:18] if idx < len(labels) else ""
                ax.annotate(
                    lbl_txt,
                    (xv, yv),
                    textcoords="offset points",
                    xytext=(0, 7),
                    ha="center",
                    fontsize=7.5,
                    color="#464555",
                )
        _style_axes(ax, spec, grid_axis="both")

    elif spec.chart_type in ("line", "area", "stacked_area"):
        if spec.chart_type == "stacked_area":
            stacks = [[float(s.values[i]) if i < len(s.values) else 0.0 for i in range(n_labels)] for s in spec.series]
            ax.stackplot(
                x_positions,
                *stacks,
                labels=[s.name for s in spec.series],
                colors=[palette[i % len(palette)] for i in range(len(spec.series))],
                alpha=0.72,
            )
        else:
            for idx, s in enumerate(spec.series):
                vals = s.values[:n_labels]
                color = palette[idx % len(palette)]
                ax.plot(x_positions, vals, marker="o", linewidth=2, color=color, label=s.name)
                if spec.chart_type == "area":
                    ax.fill_between(x_positions, vals, alpha=0.16, color=color)
                if spec.show_data_labels:
                    for xp, yv in zip(x_positions, vals, strict=False):
                        ax.annotate(
                            f"{yv:g}",
                            (xp, yv),
                            textcoords="offset points",
                            xytext=(0, 6),
                            ha="center",
                            fontsize=7.5,
                            color="#1B1B24",
                        )
        ax.set_xticks(x_positions, labels)
        _style_axes(ax, spec, grid_axis="y")
        if spec.show_legend and len(spec.series) > 1:
            ax.legend(frameon=False, fontsize=8)

    else:
        # bar or grouped_bar
        n_series = len(spec.series)
        width = 0.65 / max(n_series, 1)
        for idx, s in enumerate(spec.series):
            vals = s.values[:n_labels]
            offset = (idx - (n_series - 1) / 2) * width
            xs = [x + offset for x in x_positions]
            bars = ax.bar(xs, vals, width=width * 0.9, color=palette[idx % len(palette)], label=s.name)
            if spec.show_data_labels:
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
        _style_axes(ax, spec, grid_axis="y")
        if spec.show_legend and n_series > 1:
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
