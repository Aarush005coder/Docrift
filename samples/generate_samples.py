"""Generate public, non-private synthetic DOCX test corpus in C:/DocuPolish/samples."""
from __future__ import annotations

from pathlib import Path

from docx import Document

SAMPLES_DIR = Path(__file__).resolve().parent


def build_q3_report() -> None:
    doc = Document()
    doc.add_heading("Q3 Sustainability & Operations Report", level=1)
    doc.add_heading("1. Executive Summary", level=2)
    doc.add_paragraph(
        "Northstar Logistics completed solar retrofits across two regional hubs and expanded "
        "electric last-mile delivery routes by 24% during Q3 2026, lowering per-shipment "
        "emissions while maintaining 99.2% on-time performance."
    )
    doc.add_heading("2. Supply Chain Emissions", level=2)
    doc.add_paragraph(
        "Quarterly solar generation grew from 140 MWh in Q1 2026 to 210 MWh in Q2 2026 "
        "and 280 MWh in Q3 2026. Grid draw fell from 410 MWh in Q1 to 385 MWh in Q2 and "
        "334 MWh in Q3."
    )
    table = doc.add_table(rows=3, cols=3)
    headers = ["Facility", "Solar Share", "kWh / Pallet"]
    rows = [
        ["Portland Hub", "62%", "1.42"],
        ["Denver Hub", "54%", "1.58"],
    ]
    for c_idx, h in enumerate(headers):
        table.rows[0].cells[c_idx].text = h
    for r_idx, row in enumerate(rows, start=1):
        for c_idx, val in enumerate(row):
            table.rows[r_idx].cells[c_idx].text = val

    doc.add_heading("3. Fleet Electrification", level=2)
    doc.add_paragraph(
        "Cargo EV vans averaged 215 miles per charge compared to 170 miles for electric box trucks."
    )
    doc.add_heading("4. Q4 Rollout Plan", level=2)
    doc.add_paragraph(
        "In October 2026, charger commissioning completes in Seattle; November 2026 transitions "
        "18 regional vans to overnight off-peak charging; December 2026 publishes the audited "
        "annual carbon ledger."
    )
    doc.save(str(SAMPLES_DIR / "q3_operations_report.docx"))


def build_table_heavy_budget() -> None:
    doc = Document()
    doc.add_heading("Annual Department Budget Summary", level=1)
    doc.add_paragraph("Consolidated operational and infrastructure allocations for FY 2026.")
    for dept, q_vals in [
        ("Engineering", [["Q1", "120000"], ["Q2", "135000"], ["Q3", "142000"], ["Q4", "150000"]]),
        ("Operations", [["Q1", "85000"], ["Q2", "88000"], ["Q3", "91000"], ["Q4", "94000"]]),
    ]:
        doc.add_heading(f"{dept} Quarterly Spend (USD)", level=2)
        tbl = doc.add_table(rows=len(q_vals) + 1, cols=2)
        tbl.rows[0].cells[0].text = "Quarter"
        tbl.rows[0].cells[1].text = "Allocation (USD)"
        for idx, (q, v) in enumerate(q_vals, start=1):
            tbl.rows[idx].cells[0].text = q
            tbl.rows[idx].cells[1].text = v
    doc.save(str(SAMPLES_DIR / "table_heavy_budget.docx"))


def build_unicode_devanagari() -> None:
    doc = Document()
    doc.add_heading("सतत ऊर्जा और रसद रिपोर्ट (Sustainability Report)", level=1)
    doc.add_paragraph(
        "2026 की तीसरी तिमाही में पोर्टलैंड और डेनवर केंद्रों में सौर ऊर्जा उत्पादन 45% बढ़ा। "
        "सभी इकाइयों में समय पर डिलीवरी दर 99.2% रही।"
    )
    tbl = doc.add_table(rows=3, cols=2)
    tbl.rows[0].cells[0].text = "केंद्र (Hub)"
    tbl.rows[0].cells[1].text = "सौर हिस्सा"
    tbl.rows[1].cells[0].text = "पोर्टलैंड (Portland)"
    tbl.rows[1].cells[1].text = "62%"
    tbl.rows[2].cells[0].text = "डेनवर (Denver)"
    tbl.rows[2].cells[1].text = "54%"
    doc.save(str(SAMPLES_DIR / "unicode_devanagari.docx"))


def build_long_50p() -> None:
    doc = Document()
    doc.add_heading("Long Technical Benchmark Document", level=1)
    for sec in range(1, 21):
        doc.add_heading(f"Section {sec}: Telemetry & Pipeline Diagnostics", level=2)
        for p in range(1, 10):
            doc.add_paragraph(
                f"Section {sec}, paragraph {p}: Automated throughput measured {100 + sec * 5 + p} "
                f"events/sec in batch {p} during Q{(sec % 4) + 1} 2026 with 99.5% reliability. "
                "Each stage validates schema invariants before committing downstream state."
            )
    doc.save(str(SAMPLES_DIR / "long_technical_50p.docx"))


if __name__ == "__main__":
    build_q3_report()
    build_table_heavy_budget()
    build_unicode_devanagari()
    build_long_50p()
    print("Generated sample DOCX files in", SAMPLES_DIR)
