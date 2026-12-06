"""Architectural layer classification from paths and symbol names."""
from __future__ import annotations

import re

LAYERS = ["api", "validation", "business", "data_access", "models", "reporting"]
LAYER_LABELS = {
    "api": "Routes",
    "validation": "Schemas",
    "business": "Services",
    "data_access": "Repositories",
    "models": "Models",
    "reporting": "Reports",
    "test": "Tests",
    "other": "Other",
}
LAYER_ORDER = {name: i for i, name in enumerate(LAYERS)}

_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("test", re.compile(r"(^|/)(tests?|__tests__|spec)(/|$)|(^|/)test_[^/]+$|[._-](test|spec)\.[a-z]+$")),
    ("api", re.compile(r"(routes?|router|controllers?|views?|endpoints?|api|handlers?)")),
    ("validation", re.compile(r"(schemas?|serializers?|validators?|validation|dto|forms?)")),
    ("business", re.compile(r"(services?|usecases?|domain|logic|managers?)")),
    ("data_access", re.compile(r"(repositor(y|ies)|dao|db|database|store|persistence|queries)")),
    ("models", re.compile(r"(models?|entities|entity|types?)")),
    ("reporting", re.compile(r"(reports?|exports?|analytics|reporting)")),
]


def classify(path: str) -> str:
    p = path.replace("\\", "/").lower()
    name = p.rsplit("/", 1)[-1]
    for layer, rx in _RULES:
        if layer == "test":
            if rx.search(p):
                return "test"
            continue
        if rx.search(name):
            return layer
    for layer, rx in _RULES[1:]:
        if rx.search(p):
            return layer
    return "other"
