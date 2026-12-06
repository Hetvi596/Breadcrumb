"""Analysis pipeline: parse -> graph -> runtime trace (trusted repos only) -> verification -> data paths -> persist."""
from __future__ import annotations

import json
import shutil
from collections import defaultdict
from pathlib import Path

from sqlalchemy import delete
from sqlalchemy.orm import Session

from .. import models as m
from ..sandbox import can_execute, new_workspace, remove_workspace, run_python
from .graph import build_graph, discover_paths, language_stats

TRACE_SCRIPT = Path(__file__).with_name("trace_runner.py")


def run_runtime_trace(repo_root: Path) -> dict:
    ws = new_workspace(repo_root, "trace")
    try:
        out = ws / ".breadcrumb_trace.json"
        shutil.copy2(TRACE_SCRIPT, ws / ".breadcrumb_trace_runner.py")
        res = run_python(ws, [".breadcrumb_trace_runner.py", ".", ".breadcrumb_trace.json"])
        if not out.exists():
            return {"ok": False, "error": (res.stderr or res.stdout)[-800:], "pairs": []}
        data = json.loads(out.read_text(encoding="utf-8"))
        return {"ok": True, "exit_code": data["exit_code"], "pairs": data["pairs"]}
    finally:
        remove_workspace(ws)


def analyse(db: Session, run: m.AnalysisRun, progress=lambda stage: None) -> None:
    repo = run.repository
    root = Path(repo.local_path)
    progress("parsing")
    g = build_graph(root)

    runtime = {"ok": False, "pairs": [], "skipped": None}
    if can_execute(repo.trusted):
        progress("tracing")
        runtime = run_runtime_trace(root)
    else:
        runtime["skipped"] = "Runtime tracing is disabled for untrusted repositories without container isolation."

    progress("verifying")
    observed = {(p["caller"], p["callee"]): p for p in runtime.get("pairs", [])}
    # a runtime call to Class.__init__ is evidence for a static "caller -> Class" instantiation edge
    for (c, e), p in list(observed.items()):
        if e.endswith(".__init__") and e.rsplit(".", 1)[0] in g.nodes:
            observed.setdefault((c, e.rsplit(".", 1)[0]), p)
    observed_nodes = {n for pair in observed for n in pair}
    static_calls = defaultdict(list)
    for e in g.edges:
        if e.kind == "call":
            static_calls[(e.source, e.target)].append(e)
            if (e.source, e.target) in observed:
                e.verification = "runtime_verified"
                p = observed[(e.source, e.target)]
                e.evidence.append({"runtime": True, "count": p["count"], "test": p["test"]})
            elif runtime.get("ok") and e.source in observed_nodes and e.target in observed_nodes and e.confidence < 0.6:
                # both ends ran, a different candidate was called: ambiguous static guess contradicted
                alt = [c for (s, c) in observed if s == e.source and g.nodes.get(c, {}).get("name") == g.nodes.get(e.target, {}).get("name")]
                e.verification = "conflicting" if alt else "static_inferred"
        elif e.kind == "import":
            e.verification = "static_inferred"
        elif e.is_data_flow:
            e.verification = "runtime_verified" if (runtime.get("ok") and e.target in observed_nodes) else ("unverified" if runtime.get("ok") else "static_inferred")
    # runtime-only calls the static pass missed
    for (s, t), p in observed.items():
        if (s, t) not in static_calls and s in g.nodes and t in g.nodes:
            from .graph import Edge
            g.edges.append(Edge(s, t, "call", confidence=1.0, provenance="runtime", verification="runtime_verified",
                                evidence=[{"runtime": True, "count": p["count"], "test": p["test"], "note": "observed at runtime, missed by static analysis"}]))

    progress("paths")
    paths = discover_paths(g)

    progress("saving")
    for tbl in (m.CodeFile, m.CodeSymbol, m.DependencyEdge, m.RuntimeEvidence, m.DataPath):
        db.execute(delete(tbl).where(tbl.analysis_id == run.id))
    for pf in g.files.values():
        db.add(m.CodeFile(analysis_id=run.id, path=pf.path, language=pf.language, layer=g.layers[pf.path], lines=pf.lines,
                          parse_ok=pf.error is None, parse_error=pf.error))
    for nid, a in g.nodes.items():
        db.add(m.CodeSymbol(analysis_id=run.id, node_id=nid, file_path=a["file"], name=a["name"], kind=a["kind"], language=a["language"],
                            layer=a["layer"], line_start=a["line_start"], line_end=a["line_end"], meta=a["meta"]))
    for e in g.edges:
        db.add(m.DependencyEdge(analysis_id=run.id, source=e.source, target=e.target, kind=e.kind, is_data_flow=e.is_data_flow,
                                confidence=e.confidence, provenance=e.provenance, verification=e.verification, evidence=e.evidence))
    for p in runtime.get("pairs", []):
        db.add(m.RuntimeEvidence(analysis_id=run.id, caller=p["caller"], callee=p["callee"], count=p["count"], test_id=p["test"] or ""))
    for p in paths:
        pair_status = []
        for a, b in zip(p["nodes"], p["nodes"][1:], strict=False):
            pair_status.append((a, b) in observed or (b, a) in observed)
        support = "runtime_verified" if pair_status and all(pair_status) else ("mixed" if any(pair_status) else "static_inferred")
        db.add(m.DataPath(analysis_id=run.id, entity=p["entity"], nodes=p["nodes"], files=p["files"], layers=p["layers"], support=support, score=p["score"]))

    calls = [e for e in g.edges if e.kind == "call"]
    run.stats = {
        "files": len(g.files),
        "modules": len({Path(f).parent.as_posix() for f in g.files}),
        "symbols": len(g.nodes),
        "edges": len(g.edges),
        "data_flow_edges": sum(1 for e in g.edges if e.is_data_flow),
        "layers": sorted({l for l in g.layers.values() if l not in ("test", "other")}),
        "languages": language_stats(root),
        "parse_errors": sum(1 for pf in g.files.values() if pf.error),
        "parse_coverage": round(1 - sum(1 for pf in g.files.values() if pf.error) / max(1, len(g.files)), 3),
        "runtime": {"executed": bool(runtime.get("ok")), "skipped_reason": runtime.get("skipped"), "observed_pairs": len(observed),
                    "call_edges": len(calls), "call_edges_verified": sum(1 for e in calls if e.verification == "runtime_verified"),
                    "tests_exit_code": runtime.get("exit_code"), "error": runtime.get("error")},
        "data_paths": len(paths),
    }
    repo.languages = run.stats["languages"]
    db.commit()
