"""Category-aware sample content builders & smart field substitution."""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from services.templates.finance_calc import compute_finance_totals

SMART_FIELD_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")


def resolve_smart_fields_map(
    *,
    title: str = "Untitled Document",
    author: str = "",
    organisation: str = "",
    date_str: str = "",
    extra_fields: dict[str, Any] | None = None,
    page: int = 1,
    pages: int = 1,
) -> dict[str, str]:
    today = date_str or dt.date.today().strftime("%Y-%m-%d")
    base = {
        "title": title or "Untitled Document",
        "author": author or "{{author}}",
        "organisation": organisation or "{{organisation}}",
        "organization": organisation or "{{organisation}}",
        "date": today,
        "page": str(page),
        "pages": str(pages),
    }
    if extra_fields:
        for k, v in extra_fields.items():
            if v is not None and str(v).strip():
                base[str(k)] = str(v).strip()
    return base


def substitute_smart_fields(text: str, field_map: dict[str, str]) -> str:
    if not text or "{{" not in text:
        return text

    def _repl(match: re.Match[str]) -> str:
        key = match.group(1)
        return field_map.get(key, match.group(0))

    return SMART_FIELD_RE.sub(_repl, text)


def find_unfilled_placeholders(blocks: list[dict[str, Any]], header_text: str = "", footer_text: str = "") -> list[str]:
    """Return list of unresolved {{field}} keys remaining in document blocks or header/footer."""
    found: set[str] = set()
    for txt in (header_text, footer_text):
        for m in SMART_FIELD_RE.finditer(txt or ""):
            if m.group(1) not in ("page", "pages", "title"):
                found.add(m.group(1))
    for blk in blocks:
        for field in ("text", "caption"):
            for m in SMART_FIELD_RE.finditer(str(blk.get(field) or "")):
                found.add(m.group(1))
        for item in blk.get("items") or []:
            for m in SMART_FIELD_RE.finditer(str(item)):
                found.add(m.group(1))
        for row in blk.get("rows") or []:
            for cell in row:
                for m in SMART_FIELD_RE.finditer(str(cell)):
                    found.add(m.group(1))
    return sorted(found)


def build_category_sample_blocks(
    *,
    slug: str,
    name: str,
    category: str,
    include_cover: bool = False,
    supports_devanagari: bool = True,
) -> list[dict[str, Any]]:
    """Generate authentic, domain-appropriate editable starter blocks for a template."""
    blocks: list[dict[str, Any]] = []
    if include_cover:
        blocks.append(
            {
                "id": f"{slug}-cover",
                "type": "cover_page",
                "text": name,
                "caption": "{{organisation}} · {{author}} · {{date}}",
            }
        )

    if category == "finance_billing":
        items = [
            {"desc": "Architecture & Layout Engineering", "qty": "20", "rate": "1500.00"},
            {"desc": "Template System QA & Export Audit", "qty": "12", "rate": "1250.00"},
        ]
        taxes = [{"label": "CGST", "rate_pct": "9"}, {"label": "SGST", "rate_pct": "9"}]
        totals = compute_finance_totals(
            [{"qty": i["qty"], "rate": i["rate"]} for i in items],
            discount_pct=0,
            tax_rates=taxes,
        )
        blocks.extend(
            [
                {"id": f"{slug}-h1", "type": "heading", "level": 1, "text": name},
                {
                    "id": f"{slug}-meta",
                    "type": "callout",
                    "callout_kind": "info",
                    "caption": "Document Details",
                    "text": "Issuer: {{organisation}} | Prepared for: Client Name | Reference: DOC-2026-001 | Date: {{date}}",
                },
                {
                    "id": f"{slug}-tbl",
                    "type": "table",
                    "has_header": True,
                    "rows": [
                        ["Line Item", "Qty", "Unit Rate", "Line Total"],
                        ["Architecture & Layout Engineering", "20", "1500.00", "30000.00"],
                        ["Template System QA & Export Audit", "12", "1250.00", "15000.00"],
                        ["Subtotal", "", "", f"{totals.subtotal:.2f}"],
                        *[[t["label"], "", "", t["amount"]] for t in totals.tax_lines],
                        ["Total Payable", "", "", f"{totals.grand_total:.2f}"],
                    ],
                },
                {
                    "id": f"{slug}-note",
                    "type": "paragraph",
                    "text": "Notice: Totals are computed deterministically; tax labels and percentages are user-editable placeholders and carry no claim of statutory tax compliance.",
                },
            ]
        )
        return blocks

    if category == "resume_cv":
        blocks.extend(
            [
                {"id": f"{slug}-h1", "type": "heading", "level": 1, "text": "{{author}}"},
                {
                    "id": f"{slug}-contact",
                    "type": "paragraph",
                    "text": "Bengaluru, India · email@example.org · Portfolio / GitHub Profile",
                },
                {"id": f"{slug}-sum-h", "type": "heading", "level": 2, "text": "Professional Summary"},
                {
                    "id": f"{slug}-sum-p",
                    "type": "paragraph",
                    "text": "Product-focused engineer specializing in reliable document systems, full-stack web applications, and accessible design.",
                },
                {"id": f"{slug}-exp-h", "type": "heading", "level": 2, "text": "Experience"},
                {
                    "id": f"{slug}-exp-l",
                    "type": "bullet_list",
                    "items": [
                        "Built A4 pagination and deterministic DOCX/PDF export pipelines serving structured business reports.",
                        "Reduced export layout regressions by implementing automated page dimension checks.",
                    ],
                },
                {"id": f"{slug}-edu-h", "type": "heading", "level": 2, "text": "Education & Skills"},
                {
                    "id": f"{slug}-edu-p",
                    "type": "paragraph",
                    "text": "B.Tech Computer Science · Python, TypeScript, React, Django, SQL",
                },
            ]
        )
        return blocks

    if category in ("legal_agreements", "government_applications"):
        disclaimer = (
            "Editable Draft Notice: This legal template is a starting draft for review by qualified counsel and is not legal advice."
            if category == "legal_agreements"
            else "Editable Application Draft: Review institutional/department details carefully; this is not an official government form."
        )
        hindi_sample = (
            " / विषय: अवकाश एवं आधिकारिक आवेदन प्रारूप (Devanagari test: कृपया आवश्यक स्वीकृति प्रदान करें)।"
            if supports_devanagari and category == "government_applications"
            else ""
        )
        blocks.extend(
            [
                {"id": f"{slug}-h1", "type": "heading", "level": 1, "text": name},
                {
                    "id": f"{slug}-disc",
                    "type": "callout",
                    "callout_kind": "warning",
                    "caption": "Draft Notice",
                    "text": disclaimer,
                },
                {"id": f"{slug}-s1", "type": "heading", "level": 2, "text": "1. Parties & Subject"},
                {
                    "id": f"{slug}-p1",
                    "type": "paragraph",
                    "text": f"Submitted on {{{{date}}}} by {{{{author}}}} representing {{{{organisation}}}}{hindi_sample}",
                },
                {"id": f"{slug}-s2", "type": "heading", "level": 2, "text": "2. Terms & Declarations"},
                {
                    "id": f"{slug}-l1",
                    "type": "numbered_list",
                    "items": [
                        "All enclosed particulars and dates are verified prior to submission.",
                        "Any amendments require mutual written confirmation by the signing parties.",
                    ],
                },
                {
                    "id": f"{slug}-sig",
                    "type": "callout",
                    "callout_kind": "summary",
                    "caption": "Signature Block",
                    "text": "Signed: _____________________   Date: {{date}}   Name: {{author}}",
                },
            ]
        )
        return blocks

    if category == "certificates_events":
        blocks.extend(
            [
                {"id": f"{slug}-h1", "type": "heading", "level": 1, "text": name},
                {
                    "id": f"{slug}-sub",
                    "type": "paragraph",
                    "text": "Presented to {{author}} in recognition of verified participation and contribution for {{organisation}} on {{date}}.",
                },
                {
                    "id": f"{slug}-notice",
                    "type": "callout",
                    "callout_kind": "info",
                    "caption": "Original Design Template",
                    "text": "Original Docrift layout without institutional seals or external insignia. Signatory: Programme Coordinator.",
                },
            ]
        )
        return blocks

    # Academic, technical, business, modern, design, minimal, letters, education, marketing
    has_toc = slug in (
        "thesis-document",
        "dissertation",
        "system-design-document",
        "software-requirements-specification",
    )
    if has_toc:
        blocks.append({"id": f"{slug}-toc", "type": "table_of_contents", "text": "Table of Contents"})

    blocks.extend(
        [
            {"id": f"{slug}-h1", "type": "heading", "level": 1, "text": f"{name}: Overview & Findings"},
            {
                "id": f"{slug}-p1",
                "type": "paragraph",
                "text": "Prepared for {{organisation}} by {{author}} on {{date}}. Structured A4 layout preserving hierarchy, typography, and tables cleanly across exports.",
            },
            {"id": f"{slug}-h2", "type": "heading", "level": 2, "text": "Key Observations"},
            {
                "id": f"{slug}-tbl",
                "type": "table",
                "has_header": True,
                "rows": [
                    ["Indicator", "Baseline", "Current Milestone", "Status"],
                    ["Section Clarity", "64%", "89%", "Verified"],
                    ["Table Readability", "Standard", "Repeated Header", "Verified"],
                ],
            },
        ]
    )

    if category in ("academic", "education_teaching", "technical_developer"):
        blocks.append(
            {
                "id": f"{slug}-fn",
                "type": "footnote",
                "text": "Methodology note: All benchmark figures originate solely from supplied document data.",
            }
        )
    return blocks
