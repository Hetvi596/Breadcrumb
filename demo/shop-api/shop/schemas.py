"""Request validation and response serialisation."""
from __future__ import annotations

from .models import Order


class ValidationError(ValueError):
    pass


def validate_order_payload(payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise ValidationError("payload must be an object")
    customer = str(payload.get("customer", "")).strip()
    if not customer:
        raise ValidationError("customer is required")
    items = payload.get("items") or []
    if not items:
        raise ValidationError("at least one item is required")
    clean_items = []
    for item in items:
        quantity = int(item.get("quantity", 0))
        unit_price = float(item.get("unit_price", -1))
        if quantity <= 0 or unit_price < 0:
            raise ValidationError("items need a positive quantity and a non-negative price")
        clean_items.append({"sku": str(item["sku"]), "quantity": quantity, "unit_price": unit_price})
    return {
        "customer": customer,
        "items": clean_items,
    }


def serialize_order(order: Order) -> dict:
    return {
        "id": order.id,
        "customer": order.customer,
        "items": [{"sku": i.sku, "quantity": i.quantity, "unit_price": i.unit_price} for i in order.items],
        "total_amount": order.total_amount,
        "status": order.status,
    }
