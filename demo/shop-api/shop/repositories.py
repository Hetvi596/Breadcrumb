"""Data access for orders."""
from __future__ import annotations

import sqlite3

from .models import Order, OrderItem


class OrderRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn

    def add(self, order: Order) -> Order:
        cur = self.conn.execute(
            "INSERT INTO orders (customer, total_amount, status) VALUES (?, ?, ?)",
            (order.customer, order.total_amount, order.status),
        )
        order.id = cur.lastrowid
        self.conn.executemany(
            "INSERT INTO order_items (order_id, sku, quantity, unit_price) VALUES (?, ?, ?, ?)",
            [(order.id, i.sku, i.quantity, i.unit_price) for i in order.items],
        )
        self.conn.commit()
        return order

    def get(self, order_id: int) -> Order | None:
        row = self.conn.execute(
            "SELECT id, customer, total_amount, status FROM orders WHERE id = ?", (order_id,)
        ).fetchone()
        if row is None:
            return None
        return self._hydrate(row)

    def list(self) -> list[Order]:
        rows = self.conn.execute("SELECT id, customer, total_amount, status FROM orders ORDER BY id").fetchall()
        return [self._hydrate(r) for r in rows]

    def _hydrate(self, row: sqlite3.Row) -> Order:
        items = [
            OrderItem(sku=i["sku"], quantity=i["quantity"], unit_price=i["unit_price"])
            for i in self.conn.execute(
                "SELECT sku, quantity, unit_price FROM order_items WHERE order_id = ?", (row["id"],)
            )
        ]
        return Order(
            id=row["id"],
            customer=row["customer"],
            items=items,
            total_amount=row["total_amount"],
            status=row["status"],
        )
