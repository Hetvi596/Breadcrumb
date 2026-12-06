"""HTTP-style route handlers. `handle` takes a method, path and JSON body and returns (status, body)."""
from __future__ import annotations

import sqlite3

from . import reports
from .repositories import OrderRepository
from .schemas import ValidationError, serialize_order, validate_order_payload
from .services import OrderService


class App:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.service = OrderService(OrderRepository(conn))

    def handle(self, method: str, path: str, body: dict | None = None) -> tuple[int, object]:
        if method == "POST" and path == "/orders":
            return self.create_order(body or {})
        if method == "GET" and path.startswith("/orders/"):
            return self.get_order(int(path.rsplit("/", 1)[1]))
        if method == "GET" and path == "/reports/orders.csv":
            return 200, reports.orders_csv(self.service.list_orders())
        if method == "GET" and path == "/reports/summary":
            return 200, reports.revenue_summary(self.service.list_orders())
        return 404, {"error": "not found"}

    def create_order(self, body: dict) -> tuple[int, object]:
        try:
            payload = validate_order_payload(body)
        except ValidationError as exc:
            return 400, {"error": str(exc)}
        order = self.service.create_order(payload)
        return 201, serialize_order(order)

    def get_order(self, order_id: int) -> tuple[int, object]:
        order = self.service.get_order(order_id)
        if order is None:
            return 404, {"error": "not found"}
        return 200, serialize_order(order)
