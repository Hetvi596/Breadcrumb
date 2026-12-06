"""Domain models for the shop."""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class OrderItem:
    sku: str
    quantity: int
    unit_price: float


@dataclass
class Order:
    id: int | None
    customer: str
    items: list[OrderItem] = field(default_factory=list)
    total_amount: float = 0.0
    status: str = "pending"
