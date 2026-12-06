"""Deterministic fixture agents for offline demonstrations.

They are NOT AI models and their results are never presented as model evaluations. They exist so the
whole pipeline (workspace, tools, recording, hidden-test verification, replay) runs without credentials.

- Call-chain explorer (standard mode): starts from the API handler and follows imported modules that the
  handler calls, to a fixed depth of 1. It edits only files it has opened.
- Graph-guided (graph-assisted mode): reads every file Breadcrumb's code map links to the entity being
  changed (data-path files plus files with field-flow edges), then edits them.

Edits use Breadcrumb's field-propagation template restricted to the layers whose files the agent opened,
so a missed file produces a genuinely incomplete patch, verified by the same hidden tests as any agent."""
from __future__ import annotations

import re

from ..tasks import fieldprop as fp
from .tools import ToolBox


def _imports(text: str) -> list[str]:
    mods = re.findall(r"^from \.(\w*) import ([\w, ]+)", text, re.M)
    out = []
    for mod, names in mods:
        if mod:
            out.append(f"shop/{mod}.py")
        else:
            out.extend(f"shop/{n.strip()}.py" for n in names.split(","))
    return out


def _implement(tb: ToolBox, task, opened: set[str]) -> None:
    spec = fp.SPECS[task.spec["field"]]
    scope = task.spec["scope"]
    layers = [l for l in task.required_layers if all(f in opened for f in task.spec["layer_files"][l])]
    current = {}
    for f in fp.ANCHORS:
        p = tb.workspace / f
        if p.exists():
            current[f] = p.read_text(encoding="utf-8")
    try:
        changes = fp.apply_layers(current, spec, scope, layers)
    except ValueError as exc:
        tb.emit("message", "plan", result=f"could not apply template: {exc}", ok=False)
        return
    tb.emit("message", "plan", result=f"implementing layers it has seen: {', '.join(layers) or 'none'}")
    for path, text in changes.items():
        tb.call("write_file", {"path": path, "content": text})


def run_explorer(task, tb: ToolBox, context: dict) -> dict:
    tb.call("list_files", {"directory": "."})
    hits, _ = tb.call("search", {"pattern": r"def create_order"})
    entry = next((h.split(":")[0] for h in hits.splitlines() if "routes" in h), "shop/routes.py")
    text, ok = tb.call("read_file", {"path": entry})
    opened = {entry} if ok else set()
    handler = text.split("def create_order", 1)[1] if "def create_order" in text else text
    for mod in _imports(text):
        stem = mod.rsplit("/", 1)[-1][:-3]
        called = re.search(rf"\b({stem}\.|validate_\w+|serialize_\w+|self\.service)", handler)
        if called and (stem in ("schemas",) or (stem == "services" and "self.service" in handler)):
            _, ok = tb.call("read_file", {"path": mod})
            if ok:
                opened.add(mod)
    _implement(tb, task, opened)
    tb.call("run_tests", {})
    tb.call("submit", {"summary": f"Implemented the change in {len(tb.files_edited)} files after following the request handler."})
    return {"tokens_in": None, "tokens_out": None, "note": "deterministic fixture, no model"}


def run_graph_guided(task, tb: ToolBox, context: dict) -> dict:
    tb.call("list_files", {"directory": "."})
    opened = set()
    for path in context.get("files", []):
        _, ok = tb.call("read_file", {"path": path})
        if ok:
            opened.add(path)
    _implement(tb, task, opened)
    tb.call("run_tests", {})
    tb.call("submit", {"summary": f"Implemented the change along the mapped data path ({len(tb.files_edited)} files)."})
    return {"tokens_in": None, "tokens_out": None, "note": "deterministic fixture, no model"}
