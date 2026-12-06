"""Builds the directed multigraph of a codebase and discovers multi-layer data paths."""
from __future__ import annotations

import os
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import networkx as nx

from .layers import LAYER_ORDER, LAYERS, classify
from .parsers import MAX_FILE_BYTES, PARSERS, SKIP_DIRS, ParsedFile

GENERIC_NAMES = {"id", "name", "items", "value", "data", "self", "cls", "get", "list", "add", "append", "join", "strip", "split", "format", "keys", "values", "commit", "execute", "fetchone", "fetchall", "error", "path", "body", "text", "conn", "row", "sum", "round", "int", "str", "float", "dict", "len", "print"}


@dataclass
class Edge:
    source: str
    target: str
    kind: str
    is_data_flow: bool = False
    confidence: float = 0.5
    provenance: str = "static"
    verification: str = "static_inferred"
    evidence: list[dict] = field(default_factory=list)


@dataclass
class CodeGraph:
    files: dict[str, ParsedFile]
    layers: dict[str, str]  # file path -> layer
    nodes: dict[str, dict]  # node id -> attrs
    edges: list[Edge]

    def nx(self) -> nx.MultiDiGraph:
        g = nx.MultiDiGraph()
        for nid, attrs in self.nodes.items():
            g.add_node(nid, **attrs)
        for e in self.edges:
            g.add_edge(e.source, e.target, kind=e.kind, data_flow=e.is_data_flow)
        return g


def scan_files(root: Path) -> list[Path]:
    out: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]
        for fn in filenames:
            p = Path(dirpath) / fn
            if p.suffix in PARSERS and p.stat().st_size <= MAX_FILE_BYTES:
                out.append(p)
    return sorted(out)


def language_stats(root: Path) -> dict[str, int]:
    stats: dict[str, int] = defaultdict(int)
    ext_lang = {".py": "Python", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".ts": "TypeScript", ".tsx": "TypeScript",
                ".java": "Java", ".go": "Go", ".rb": "Ruby", ".cs": "C#", ".php": "PHP", ".rs": "Rust", ".kt": "Kotlin"}
    for _dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]
        for fn in filenames:
            lang = ext_lang.get(Path(fn).suffix)
            if lang:
                stats[lang] += 1
    return dict(stats)


def build_graph(root: Path) -> CodeGraph:
    files: dict[str, ParsedFile] = {}
    for p in scan_files(root):
        rel = p.relative_to(root).as_posix()
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        files[rel] = PARSERS[p.suffix](rel, text)

    layers = {path: classify(path) for path in files}
    nodes: dict[str, dict] = {}
    for pf in files.values():
        for s in pf.symbols:
            nodes[s.node_id] = {"file": pf.path, "name": s.name, "kind": s.kind, "language": pf.language, "layer": layers[pf.path],
                                "line_start": s.line_start, "line_end": s.line_end, "meta": s.meta}

    edges: list[Edge] = []
    module_index = _module_index(files)
    by_name: dict[str, list[str]] = defaultdict(list)
    for nid, a in nodes.items():
        if a["kind"] in ("function", "method", "class"):
            by_name[a["name"]].append(nid)

    # --- imports
    file_imports: dict[str, dict[str, str]] = {}  # file -> local alias -> target node or module path
    for pf in files.values():
        aliases: dict[str, str] = {}
        for imp in pf.imports:
            target_mod = _resolve_module(pf.path, imp, module_index)
            if target_mod is None:
                continue
            edges.append(Edge(pf.path, target_mod, "import", evidence=[{"file": pf.path, "line": imp["line"], "note": f"imports {imp['module'] or '.'}"}], confidence=0.95))
            if imp["names"]:
                for name, alias in imp["names"]:
                    sym = f"{target_mod}::{name}"
                    if sym in nodes:
                        aliases[alias] = sym
                    else:
                        sub = _resolve_module(pf.path, {**imp, "module": (imp["module"] + "." if imp["module"] else "") + name}, module_index)
                        if sub:
                            aliases[alias] = sub
            elif imp.get("alias"):
                aliases[imp["alias"]] = target_mod
        file_imports[pf.path] = aliases

    # --- calls
    for pf in files.values():
        aliases = file_imports.get(pf.path, {})
        local_classes = {n for n in nodes if nodes[n]["file"] == pf.path and nodes[n]["kind"] == "class"}
        for call in pf.calls:
            if call.callee_name in GENERIC_NAMES and call.receiver is None:
                continue
            targets, conf, how = _resolve_call(call, pf.path, aliases, nodes, by_name, local_classes)
            for t in targets:
                if t == call.caller:
                    continue
                edges.append(Edge(call.caller, t, "call", confidence=conf, evidence=[{"file": pf.path, "line": call.line, "note": how}]))

    # --- inheritance
    for nid, a in nodes.items():
        if a["kind"] == "class":
            for base in a["meta"].get("bases", []):
                for t in by_name.get(base.split(".")[-1], []):
                    if nodes[t]["kind"] == "class" and t != nid:
                        edges.append(Edge(nid, t, "inherits", confidence=0.8, evidence=[{"file": a["file"], "line": a["line_start"], "note": f"class {a['name']}({base})"}]))

    # --- field propagation (data flow), anchored on model/entity fields
    model_fields: dict[str, str] = {}  # field name -> owning class node
    for nid, a in nodes.items():
        if a["kind"] == "class" and (a["layer"] == "models" or a["meta"].get("dataclass")):
            for f in a["meta"].get("fields", []):
                if f not in GENERIC_NAMES and len(f) > 2:
                    model_fields.setdefault(f, nid)
    refs: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for pf in files.values():
        if layers[pf.path] == "test":
            continue
        for fr in pf.fields:
            owner_cls = model_fields.get(fr.name)
            if owner_cls is None or fr.how == "annotation":
                continue
            refs[(owner_cls, fr.owner)].append({"file": pf.path, "line": fr.line, "field": fr.name, "how": fr.how})
    for (cls_id, owner), ev in refs.items():
        if owner == cls_id or owner not in nodes:
            continue
        writes = any(e["how"] in ("keyword", "sql") for e in ev)
        kind = "writes" if writes else "reads"
        conf = min(0.9, 0.4 + 0.1 * len({e["field"] for e in ev}))
        edges.append(Edge(cls_id, owner, "field_flow", is_data_flow=True, confidence=round(conf, 2), evidence=ev[:12]))
        if kind == "writes":
            edges.append(Edge(owner, cls_id, "writes", is_data_flow=True, confidence=round(conf, 2), evidence=ev[:6]))

    return CodeGraph(files=files, layers=layers, nodes=nodes, edges=edges)


def _module_index(files: dict[str, ParsedFile]) -> dict[str, str]:
    idx: dict[str, str] = {}
    for path in files:
        p = Path(path)
        parts = list(p.with_suffix("").parts)
        if parts and parts[-1] in ("__init__", "index"):
            parts = parts[:-1]
        for i in range(len(parts)):
            idx.setdefault(".".join(parts[i:]), path)
        idx.setdefault(p.with_suffix("").as_posix(), path)
    return idx


def _resolve_module(src: str, imp: dict, idx: dict[str, str]) -> str | None:
    mod = imp["module"]
    if mod.startswith("."):  # JS relative path
        base = (Path(src).parent / mod).as_posix()
        base = os.path.normpath(base).replace("\\", "/")
        for cand in (base, base + "/index"):
            if cand in idx:
                return idx[cand]
        return None
    level = imp.get("level", 0)
    if level:
        pkg = Path(src).parent
        for _ in range(level - 1):
            pkg = pkg.parent
        dotted = ".".join([*pkg.parts, *([mod] if mod else [])])
        return idx.get(dotted)
    return idx.get(mod)


def _resolve_call(call, file_path, aliases, nodes, by_name, local_classes):
    name, recv = call.callee_name, call.receiver
    if recv is None:
        if name in aliases:
            return [aliases[name]], 0.95, f"calls {name}() (imported)"
        local = f"{file_path}::{name}"
        if local in nodes:
            return [local], 0.95, f"calls {name}() (same file)"
        return [], 0, ""
    root = recv.split(".")[0]
    if root in aliases and "::" not in aliases[root] and recv == root:  # module.attr()
        sym = f"{aliases[root]}::{name}"
        if sym in nodes:
            return [sym], 0.95, f"calls {recv}.{name}()"
    caller_qual = call.caller.split("::", 1)[1] if "::" in call.caller else ""
    caller_cls = f"{file_path}::{caller_qual.rsplit('.', 1)[0]}" if "." in caller_qual else None
    if recv in ("self", "this") and caller_cls:
        own = f"{caller_cls}.{name}"
        if own in nodes:
            return [own], 0.95, f"calls {recv}.{name}() (same class)"
    is_member_chain = recv.startswith(("self.", "this."))
    if not is_member_chain and root not in aliases and name in GENERIC_NAMES:
        return [], 0, ""  # e.g. payload.get(), item.items(): builtin containers, not project methods
    cands = [c for c in by_name.get(name, []) if nodes[c]["kind"] == "method"]
    if is_member_chain and caller_cls:
        cands = [c for c in cands if not c.startswith(caller_cls + ".")]
    if not cands:
        return [], 0, ""
    imported_files = {a.split("::")[0] for a in aliases.values()} | {file_path}
    near = [c for c in cands if nodes[c]["file"] in imported_files]
    pool = near or cands
    if len(pool) > 4:
        return [], 0, ""
    conf = 0.8 if len(pool) == 1 else 0.45
    return pool, conf, f"calls {recv}.{name}() (resolved by method name{'' if len(pool) == 1 else ', ambiguous'})"


# ----------------------------------------------------------------------------- data paths

def discover_paths(g: CodeGraph) -> list[dict]:
    """Entity lifecycle paths: for each model class, walk the layers in architectural order and pick
    the function in each layer that touches the most of the entity's fields, preferring nodes linked
    by call edges. Returns paths with at least three layers."""
    calls = defaultdict(set)
    for e in g.edges:
        if e.kind == "call":
            calls[e.source].add(e.target)
    flows = defaultdict(lambda: defaultdict(int))  # cls -> node -> refs
    for e in g.edges:
        if e.kind == "field_flow":
            flows[e.source][e.target] += len({ev.get("field") for ev in e.evidence})
    paths = []
    for cls_id, touched in flows.items():
        by_layer: dict[str, list[tuple[int, str]]] = defaultdict(list)
        for nid, n in touched.items():
            layer = g.nodes[nid]["layer"]
            if layer in LAYER_ORDER and g.nodes[nid]["kind"] in ("function", "method"):
                by_layer[layer].append((n, nid))
        # API handlers rarely touch fields directly; include callers of validation/business nodes
        api_cands = []
        for nid, a in g.nodes.items():
            if a["layer"] == "api" and a["kind"] in ("function", "method"):
                hit = sum(1 for t in calls[nid] if t in touched)
                if hit:
                    api_cands.append((hit, nid))
        if api_cands:
            by_layer["api"] = api_cands + by_layer.get("api", [])
        chain: list[str] = []
        for layer in LAYERS:
            if layer == "models":
                chain.append(cls_id)
                continue
            cands = sorted(by_layer.get(layer, []), key=lambda t: (-(1 if chain and t[1] in calls[chain[-1]] else 0), -t[0], t[1]))
            if cands:
                chain.append(cands[0][1])
        layers_seen = [g.nodes[n]["layer"] for n in chain]
        if len(set(layers_seen)) < 3:
            continue
        files = []
        for n in chain:
            f = g.nodes[n]["file"]
            if f not in files:
                files.append(f)
        paths.append({"entity": g.nodes[cls_id]["name"], "nodes": chain, "files": files, "layers": layers_seen,
                      "score": round(sum(t for t in touched.values()) / max(1, len(chain)), 2)})
    return sorted(paths, key=lambda p: (-len(p["layers"]), -p["score"]))
