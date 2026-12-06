"""Business logic for orders."""
from __future__ import annotations

from .models import Order, OrderItem
from .repositories import OrderRepository


class OrderService:
    def __init__(self, repo: OrderRepository) -> None:
        self.repo = repo

    def create_order(self, payload: dict) -> Order:
        items = [OrderItem(**item) for item in payload["items"]]
        total = round(sum(i.quantity * i.unit_price for i in items), 2)
        order = Order(
            id=None,
            customer=payload["customer"],
            items=items,
            total_amount=total,
        )
        return self.repo.add(order)

    def get_order(self, order_id: int) -> Order | None:
        return self.repo.get(order_id)

    def list_orders(self) -> list[Order]:
        return self.repo.list()
