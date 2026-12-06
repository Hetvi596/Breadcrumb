"""Report and export generation."""
from __future__ import annotations

import csv
import io

from .models import Order

CSV_COLUMNS = ["id", "customer", "total_amount", "status"]


def orders_csv(orders: list[Order]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    for order in orders:
        writer.writerow([order.id, order.customer, f"{order.total_amount:.2f}", order.status])
    return buf.getvalue()


def revenue_summary(orders: list[Order]) -> dict:
    total = round(sum(o.total_amount for o in orders), 2)
    return {"orders": len(orders), "revenue": total}
