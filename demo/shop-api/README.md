# shop-api (Breadcrumb demonstration repository)

A deliberately small, layered order service written with only the Python standard library.

| Layer | File |
|---|---|
| API (routes) | `shop/routes.py` |
| Validation and serialisation | `shop/schemas.py` |
| Business logic | `shop/services.py` |
| Data access | `shop/repositories.py` |
| Models and database | `shop/models.py`, `shop/db.py` |
| Reporting and export | `shop/reports.py` |

Run the tests with `python -m pytest -q` from this folder.
