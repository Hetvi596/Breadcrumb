"""Field-propagation task template for repositories that follow the routes -> schemas -> services ->
repositories -> models/db -> reports architecture (the bundled demo).

For a field spec and a scope it produces:
- the natural-language instruction and expected behaviour,
- a reference implementation (full file contents for each changed file, grouped by verification layer),
- hidden layer tests and a hidden integration test, parameterised by a seed so hard-coded values fail.

Repositories without these anchors get uncertifiable candidates (see engine.py), never fake references."""
from __future__ import annotations

import re
from dataclasses import dataclass

VERIFY_LAYERS = ["api", "validation", "business", "database", "reporting"]
LAYER_FILES = {
    "validation": ["shop/schemas.py"],
    "business": ["shop/services.py"],
    "database": ["shop/models.py", "shop/db.py", "shop/repositories.py"],
    "reporting": ["shop/reports.py"],
}

ANCHORS = {
    "shop/models.py": ['    status: str = "pending"\n'],
    "shop/db.py": ["    status TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS order_items"],
    "shop/repositories.py": ['"INSERT INTO orders (customer, total_amount, status) VALUES (?, ?, ?)",', "(order.customer, order.total_amount, order.status),",
                             "SELECT id, customer, total_amount, status FROM orders", 'status=row["status"],'],
    "shop/services.py": ["            total_amount=total,\n"],
    "shop/schemas.py": ["    return {\n        \"customer\": customer,\n        \"items\": clean_items,\n", '        "status": order.status,\n'],
    "shop/reports.py": ['CSV_COLUMNS = ["id", "customer", "total_amount", "status"]', 'order.status])'],
    "shop/routes.py": ["        order = self.service.create_order(payload)\n        return 201, serialize_order(order)\n"],
}


@dataclass(frozen=True)
class FieldSpec:
    name: str
    label: str
    pytype: str
    sqltype: str
    default: object
    valid: tuple  # (raw, normalised) pairs
    invalid: tuple
    rule: str
    validation_code: str
    needs_re: bool = False


SPECS = {
    "currency": FieldSpec("currency", "currency", "str", "TEXT", "USD",
                          (("eur", "EUR"), ("INR", "INR"), (" gbp ", "GBP"), ("jpy", "JPY"), ("aud", "AUD")), ("EURO", "E1R", "us"),
                          "a three-letter ISO 4217 code, stored upper-case; default USD",
                          '    currency = str(payload.get("currency", "USD")).strip().upper()\n'
                          '    if not re.fullmatch(r"[A-Z]{3}", currency):\n'
                          '        raise ValidationError("currency must be a three-letter ISO code")\n', True),
    "channel": FieldSpec("channel", "sales channel", "str", "TEXT", "web",
                         (("Store", "store"), ("app", "app"), (" WEB ", "web")), ("fax", "phone", "kiosk"),
                         "one of web, store or app, stored lower-case; default web",
                         '    channel = str(payload.get("channel", "web")).strip().lower()\n'
                         '    if channel not in ("web", "store", "app"):\n'
                         '        raise ValidationError("channel must be web, store or app")\n'),
    "priority": FieldSpec("priority", "priority", "int", "INTEGER", 3,
                          (("4", 4), (1, 1), (5, 5), ("2", 2)), (0, 9, "high"),
                          "a whole number from 1 to 5; default 3",
                          '    try:\n'
                          '        priority = int(payload.get("priority", 3))\n'
                          '    except (TypeError, ValueError):\n'
                          '        raise ValidationError("priority must be a whole number") from None\n'
                          '    if not 1 <= priority <= 5:\n'
                          '        raise ValidationError("priority must be between 1 and 5")\n'),
    "gift_note": FieldSpec("gift_note", "gift note", "str", "TEXT", "",
                           (("  Happy birthday!  ", "Happy birthday!"), ("Leave at door", "Leave at door"), ("Thanks", "Thanks")), ("x" * 121,),
                           "free text, trimmed, at most 120 characters; default empty",
                           '    gift_note = str(payload.get("gift_note", "")).strip()\n'
                           '    if len(gift_note) > 120:\n'
                           '        raise ValidationError("gift_note must be at most 120 characters")\n'),
}

SCOPES = {
    # scope: (verification layers, api style, description)
    "full": (["api", "validation", "business", "database", "reporting"], "serialize",
             "accept it on order creation, validate it, store it with the order, return it from the order endpoints and include it as a column in the CSV export"),
    "persisted": (["api", "validation", "business", "database"], "serialize",
                  "accept it on order creation, validate it, store it with the order and return it from the order endpoints. Do not change the CSV export"),
    "stored_internal": (["validation", "business", "database"], None,
                        "accept it on order creation, validate it and store it with the order for internal use. Do not add it to API responses or the CSV export"),
    "api_echo": (["api", "validation"], "echo",
                 "accept it on order creation, validate it and echo the cleaned value in the creation response only. Do not store it or add it to reports"),
}


def supported(files: dict[str, str]) -> bool:
    return all(path in files and all(a in files[path] for a in anchors) for path, anchors in ANCHORS.items())


def _edit(text: str, old: str, new: str) -> str:
    if old not in text:
        raise ValueError(f"anchor not found: {old[:60]!r}")
    return text.replace(old, new, 1)


def apply_layers(files: dict[str, str], spec: FieldSpec, scope: str, layers: list[str], *, default_override=None, weak_validation=False) -> dict[str, str]:
    """Return changed file contents implementing `layers` of the task (used for references and mutants)."""
    s = spec
    default = s.default if default_override is None else default_override
    out = dict(files)
    api_style = SCOPES[scope][1]
    if "database" in layers:
        out["shop/models.py"] = _edit(out["shop/models.py"], '    status: str = "pending"\n', f'    status: str = "pending"\n    {s.name}: {s.pytype} = {default!r}\n')
        sql_default = f"'{default}'" if isinstance(default, str) else str(default)
        out["shop/db.py"] = _edit(out["shop/db.py"], "    status TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS order_items",
                                  f"    status TEXT NOT NULL,\n    {s.name} {s.sqltype} NOT NULL DEFAULT {sql_default}\n);\nCREATE TABLE IF NOT EXISTS order_items")
        r = out["shop/repositories.py"]
        r = _edit(r, '"INSERT INTO orders (customer, total_amount, status) VALUES (?, ?, ?)",', f'"INSERT INTO orders (customer, total_amount, status, {s.name}) VALUES (?, ?, ?, ?)",')
        r = _edit(r, "(order.customer, order.total_amount, order.status),", f"(order.customer, order.total_amount, order.status, order.{s.name}),")
        r = r.replace("SELECT id, customer, total_amount, status FROM orders", f"SELECT id, customer, total_amount, status, {s.name} FROM orders")
        r = _edit(r, 'status=row["status"],', f'status=row["status"],\n            {s.name}=row["{s.name}"],')
        out["shop/repositories.py"] = r
    if "business" in layers:
        out["shop/services.py"] = _edit(out["shop/services.py"], "            total_amount=total,\n",
                                        f"            total_amount=total,\n            {s.name}=payload.get({s.name!r}, {default!r}),\n")
    if "validation" in layers:
        code = s.validation_code.replace(repr(s.default) if not isinstance(s.default, str) else f'"{s.default}"',
                                         repr(default) if not isinstance(default, str) else f'"{default}"')
        if weak_validation:
            code = re.sub(r"\n    if [^\n]+\n        raise ValidationError\([^\n]+\)\n", "\n", code)
        sch = out["shop/schemas.py"]
        if s.needs_re and "import re\n" not in sch:
            sch = _edit(sch, "from __future__ import annotations\n", "from __future__ import annotations\n\nimport re\n")
        sch = _edit(sch, "    return {\n        \"customer\": customer,\n        \"items\": clean_items,\n",
                    code + f"    return {{\n        \"customer\": customer,\n        \"items\": clean_items,\n        \"{s.name}\": {s.name},\n")
        out["shop/schemas.py"] = sch
    if "api" in layers:
        if api_style == "serialize":
            out["shop/schemas.py"] = _edit(out["shop/schemas.py"], '        "status": order.status,\n', f'        "status": order.status,\n        "{s.name}": order.{s.name},\n')
        elif api_style == "echo":
            out["shop/routes.py"] = _edit(out["shop/routes.py"], "        order = self.service.create_order(payload)\n        return 201, serialize_order(order)\n",
                                          f"        order = self.service.create_order(payload)\n        response = serialize_order(order)\n        response[{s.name!r}] = payload[{s.name!r}]\n        return 201, response\n")
    if "reporting" in layers:
        rp = out["shop/reports.py"]
        rp = _edit(rp, 'CSV_COLUMNS = ["id", "customer", "total_amount", "status"]', f'CSV_COLUMNS = ["id", "customer", "total_amount", "status", "{s.name}"]')
        rp = _edit(rp, "order.status])", f"order.status, order.{s.name}])")
        out["shop/reports.py"] = rp
    return {k: v for k, v in out.items() if files.get(k) != v}


def required_files(scope: str) -> list[str]:
    layers, api_style, _ = SCOPES[scope]
    files: list[str] = []
    for layer in layers:
        if layer == "api":
            files.append("shop/schemas.py" if api_style == "serialize" else "shop/routes.py")
        else:
            files.extend(LAYER_FILES[layer])
    seen: list[str] = []
    for f in files:
        if f not in seen:
            seen.append(f)
    return seen


def instruction(spec: FieldSpec, scope: str) -> tuple[str, str, list[str]]:
    _, _, what = SCOPES[scope]
    title = f"Add {spec.label} to orders ({scope.replace('_', ' ')})"
    text = (f"Orders need an optional `{spec.name}` field ({spec.label}). It is {spec.rule}. "
            f"Requests with an invalid value must be rejected with HTTP 400 through the existing ValidationError. "
            f"Please {what}. Existing behaviour and existing tests must keep working.")
    behaviour = [f"`{spec.name}` is {spec.rule}", "invalid values are rejected with HTTP 400"]
    layers = SCOPES[scope][0]
    if "business" in layers:
        behaviour.append(f"OrderService.create_order sets order.{spec.name}")
    if "database" in layers:
        behaviour.append(f"the orders table stores {spec.name} and OrderRepository loads it")
    if "api" in layers:
        behaviour.append("the order creation response includes the value" + (" and GET /orders/{id} returns it" if SCOPES[scope][1] == "serialize" else ""))
    if "reporting" in layers:
        behaviour.append(f"/reports/orders.csv has a {spec.name} column")
    return title, text, behaviour


# ----------------------------------------------------------------------------- hidden tests

HIDDEN_TEMPLATE = '''"""Hidden verification tests generated by Breadcrumb. Never placed in an agent workspace."""
import os
import random
import sqlite3

import pytest

from shop.db import connect
from shop.repositories import OrderRepository
from shop.routes import App
from shop.schemas import ValidationError, validate_order_payload
from shop.services import OrderService

FIELD = {name!r}
VALID = {valid!r}
INVALID = {invalid!r}
DEFAULT = {default!r}
_rng = random.Random(int(os.environ.get("BREADCRUMB_SEED", "1")))
_CHOICES = [v for v in VALID if v[1] != DEFAULT]  # a value equal to the default could not reveal a missing layer
RAW, NORM = _CHOICES[_rng.randrange(len(_CHOICES))]
BASE = {{"customer": "Meera", "items": [{{"sku": "BOOK-{sku}", "quantity": {qty}, "unit_price": 12.5}}]}}


def _payload(**extra):
    return {{**BASE, **extra}}
'''

LAYER_TESTS = {
    "validation": '''

def test_validation__accepts_and_normalises():
    assert validate_order_payload(_payload(**{FIELD: RAW}))[FIELD] == NORM


@pytest.mark.parametrize("bad", INVALID)
def test_validation__rejects_invalid(bad):
    with pytest.raises(ValidationError):
        validate_order_payload(_payload(**{FIELD: bad}))


def test_validation__default_when_missing():
    assert validate_order_payload(_payload())[FIELD] == DEFAULT
''',
    "business": '''

def test_business__service_sets_field():
    service = OrderService(OrderRepository(connect()))
    order = service.create_order(validate_order_payload(_payload(**{FIELD: RAW})))
    assert getattr(order, FIELD) == NORM


def test_business__service_default():
    service = OrderService(OrderRepository(connect()))
    order = service.create_order(validate_order_payload(_payload()))
    assert getattr(order, FIELD) == DEFAULT
''',
    "database": '''

def test_database__column_exists():
    conn = connect()
    cols = [r[1] for r in conn.execute("PRAGMA table_info(orders)").fetchall()]
    assert FIELD in cols


def test_database__value_survives_reload():
    conn = connect()
    service = OrderService(OrderRepository(conn))
    created = service.create_order(validate_order_payload(_payload(**{FIELD: RAW})))
    fresh = OrderRepository(conn).get(created.id)
    assert getattr(fresh, FIELD) == NORM
    stored = conn.execute(f"SELECT {FIELD} FROM orders WHERE id = ?", (created.id,)).fetchone()[0]
    assert stored == NORM
''',
    "api_serialize": '''

def test_api__create_response_includes_field():
    status, body = App(connect()).handle("POST", "/orders", _payload(**{FIELD: RAW}))
    assert status == 201 and body[FIELD] == NORM


def test_api__get_returns_field():
    app = App(connect())
    _, body = app.handle("POST", "/orders", _payload(**{FIELD: RAW}))
    status, fetched = app.handle("GET", f"/orders/{body['id']}")
    assert status == 200 and fetched[FIELD] == NORM


def test_api__invalid_value_is_400():
    status, _ = App(connect()).handle("POST", "/orders", _payload(**{FIELD: INVALID[0]}))
    assert status == 400
''',
    "api_echo": '''

def test_api__create_response_echoes_field():
    status, body = App(connect()).handle("POST", "/orders", _payload(**{FIELD: RAW}))
    assert status == 201 and body[FIELD] == NORM


def test_api__invalid_value_is_400():
    status, _ = App(connect()).handle("POST", "/orders", _payload(**{FIELD: INVALID[0]}))
    assert status == 400
''',
    "reporting": '''

def test_reporting__csv_has_column_and_value():
    app = App(connect())
    app.handle("POST", "/orders", _payload(**{FIELD: RAW}))
    _, text = app.handle("GET", "/reports/orders.csv")
    header, row = text.strip().splitlines()[:2]
    cols = header.split(",")
    assert FIELD in cols
    assert row.split(",")[cols.index(FIELD)] == str(NORM)
''',
}

INTEGRATION = {
    "full": '''

def test_integration__end_to_end_export():
    app = App(connect())
    app.handle("POST", "/orders", _payload(**{FIELD: RAW}))
    app.handle("POST", "/orders", _payload())
    _, text = app.handle("GET", "/reports/orders.csv")
    lines = text.strip().splitlines()
    idx = lines[0].split(",").index(FIELD)
    assert [l.split(",")[idx] for l in lines[1:]] == [str(NORM), str(DEFAULT)]
''',
    "persisted": '''

def test_integration__round_trip_through_api():
    app = App(connect())
    _, body = app.handle("POST", "/orders", _payload(**{FIELD: RAW}))
    _, again = app.handle("GET", f"/orders/{body['id']}")
    assert again[FIELD] == NORM
    _, text = app.handle("GET", "/reports/orders.csv")
    assert FIELD not in text.splitlines()[0].split(","), "the CSV export must not change"
''',
    "stored_internal": '''

def test_integration__stored_but_not_exposed():
    conn = connect()
    app = App(conn)
    status, body = app.handle("POST", "/orders", _payload(**{FIELD: RAW}))
    assert status == 201 and FIELD not in body, "the field must not appear in API responses"
    assert getattr(OrderRepository(conn).get(body["id"]), FIELD) == NORM
''',
    "api_echo": '''

def test_integration__not_persisted():
    conn = connect()
    cols = [r[1] for r in conn.execute("PRAGMA table_info(orders)").fetchall()]
    assert FIELD not in cols, "the field must not be stored"
''',
}


def hidden_tests(spec: FieldSpec, scope: str, salt: int) -> str:
    layers, api_style, _ = SCOPES[scope]
    src = HIDDEN_TEMPLATE.format(name=spec.name, valid=spec.valid, invalid=spec.invalid, default=spec.default, sku=100 + salt, qty=1 + salt % 3)
    for layer in layers:
        key = "api_serialize" if layer == "api" and api_style == "serialize" else ("api_echo" if layer == "api" else layer)
        src += LAYER_TESTS[key]
    src += INTEGRATION[scope]
    return src
