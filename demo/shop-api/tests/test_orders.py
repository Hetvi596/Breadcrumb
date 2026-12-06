from shop.db import connect
from shop.routes import App

ORDER = {"customer": "Asha", "items": [{"sku": "TEA-1", "quantity": 2, "unit_price": 4.5}, {"sku": "MUG-2", "quantity": 1, "unit_price": 9.0}]}


def make_app():
    return App(connect())


def test_create_and_fetch_order():
    app = make_app()
    status, body = app.handle("POST", "/orders", ORDER)
    assert status == 201
    assert body["total_amount"] == 18.0
    status, fetched = app.handle("GET", f"/orders/{body['id']}")
    assert status == 200
    assert fetched["customer"] == "Asha"
    assert len(fetched["items"]) == 2


def test_validation_rejects_empty_items():
    status, body = make_app().handle("POST", "/orders", {"customer": "Ravi", "items": []})
    assert status == 400
    assert "item" in body["error"]


def test_csv_report_lists_orders():
    app = make_app()
    app.handle("POST", "/orders", ORDER)
    status, text = app.handle("GET", "/reports/orders.csv")
    assert status == 200
    lines = text.strip().splitlines()
    assert lines[0].startswith("id,customer,total_amount,status")
    assert "Asha" in lines[1]


def test_summary_report():
    app = make_app()
    app.handle("POST", "/orders", ORDER)
    app.handle("POST", "/orders", ORDER)
    status, summary = app.handle("GET", "/reports/summary")
    assert status == 200
    assert summary == {"orders": 2, "revenue": 36.0}
