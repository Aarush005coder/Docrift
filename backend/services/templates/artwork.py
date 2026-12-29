"""Original Pillow-rendered geometric & architectural PNG artwork for DOCX/PDF template exports."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw


def render_template_artwork_png(layout_id: str) -> bytes | None:
    """Return high-DPI abstract geometric PNG artwork for bespoke DOCX covers."""
    if layout_id == "modern-corporate":
        w, h = 1200, 560
        im = Image.new("RGB", (w, h), "#E9E6DF")
        draw = ImageDraw.Draw(im)
        draw.rectangle([68, 56, 488, 504], fill="#DCD8CE", outline="#1C1E24", width=3)
        draw.rectangle([520, 108, 860, 504], fill="#CFCCC2", outline="#1C1E24", width=3)
        draw.rectangle([888, 36, 1132, 504], fill="#E3E0D8", outline="#1C1E24", width=3)
        draw.line([(40, 504), (1160, 504)], fill="#1C1E24", width=3)
        for y in range(84, 190, 24):
            draw.line([(920, y), (1100, y)], fill="#6B6E76", width=2)
        draw.rectangle([208, 196, 348, 504], fill="#1C1E24")
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue()

    if layout_id == "creative-editorial":
        w, h = 900, 420
        im = Image.new("RGB", (w, h), "#ECEAE3")
        draw = ImageDraw.Draw(im)
        draw.ellipse([100, 60, 320, 280], fill="#6355A4")
        draw.ellipse([230, 120, 450, 340], fill="#CDB4DB", outline="#2B2D42", width=4)
        draw.rectangle([540, 70, 700, 230], fill="#2B2D42")
        draw.rectangle([640, 170, 810, 340], outline="#6355A4", width=5)
        draw.line([(40, 380), (860, 40)], fill="#8D99AE", width=3)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue()

    if layout_id == "swiss-grid":
        w, h = 360, 360
        im = Image.new("RGB", (w, h), "#D62828")
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue()

    return None
