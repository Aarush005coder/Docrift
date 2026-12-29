"""Deterministic Decimal arithmetic calculator for Finance & Billing templates."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

TWO_PLACES = Decimal("0.01")


def _to_decimal(val: Any, default: str = "0") -> Decimal:
    try:
        return Decimal(str(val).replace(",", "").strip())
    except (InvalidOperation, AttributeError, ValueError):
        return Decimal(default)


def money_round(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class FinanceTotals:
    subtotal: Decimal
    discount_amount: Decimal
    taxable_amount: Decimal
    tax_lines: list[dict[str, str]]
    total_tax: Decimal
    grand_total: Decimal


def compute_finance_totals(
    items: list[dict[str, Any]],
    *,
    discount_pct: Any = 0,
    tax_rates: list[dict[str, Any]] | None = None,
) -> FinanceTotals:
    """Compute exact invoice/quotation/PO totals using Decimal (never float)."""
    subtotal = Decimal("0.00")
    for item in items:
        qty = _to_decimal(item.get("qty", item.get("quantity", 1)), "1")
        rate = _to_decimal(item.get("unit_price", item.get("rate", 0)), "0")
        line_total = money_round(qty * rate)
        subtotal += line_total

    subtotal = money_round(subtotal)
    disc_rate = _to_decimal(discount_pct, "0") / Decimal("100")
    discount_amount = money_round(subtotal * disc_rate)
    taxable_amount = money_round(max(Decimal("0.00"), subtotal - discount_amount))

    resolved_taxes: list[dict[str, str]] = []
    total_tax = Decimal("0.00")
    for tr in tax_rates or []:
        label = str(tr.get("label") or "Tax")
        rate_pct = _to_decimal(tr.get("rate_pct", 0), "0")
        tax_amt = money_round(taxable_amount * (rate_pct / Decimal("100")))
        total_tax += tax_amt
        resolved_taxes.append(
            {
                "label": f"{label} ({rate_pct.normalize()}%)",
                "amount": f"{tax_amt:.2f}",
            }
        )

    total_tax = money_round(total_tax)
    grand_total = money_round(taxable_amount + total_tax)
    return FinanceTotals(
        subtotal=subtotal,
        discount_amount=discount_amount,
        taxable_amount=taxable_amount,
        tax_lines=resolved_taxes,
        total_tax=total_tax,
        grand_total=grand_total,
    )
