"""Evaluation runs: prepare workspace -> run agent -> capture actions -> verify with hidden tests -> score."""
from __future__ import annotations

import random
import threading
import time
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from ..db import SessionLocal
from ..sandbox import can_execute, new_workspace, remove_workspace
from ..tasks.testrun import fingerprint, run_regression, run_with_hidden
from . import fixture
from .providers import AgentError, run_model_agent
from .tools import ToolBox


def estimate_cost(tokens_in: int | None, tokens_out: int | None) -> float | None:
    """Estimate USD only when usage and both configured model rates are available."""
    in_rate, out_rate = settings.input_price_per_million, settings.output_price_per_million
    if (tokens_in is None or tokens_out is None or in_rate is None or out_rate is None
            or min(tokens_in, tokens_out, in_rate, out_rate) < 0):
        return None
    return round((tokens_in * in_rate + tokens_out * out_rate) / 1_000_000, 6)

STAGES = ["Preparing environment", "Running agent", "Capturing actions", "Verifying implementation", "Generating results"]
_cancel: dict[int, threading.Event] = {}


def cancel(run_id: int) -> bool:
    ev = _cancel.get(run_id)
    if ev:
        ev.set()
        return True
    return False


def graph_context(db: Session, task: m.Task) -> dict:
    """Architecture context for graph-assisted mode: the data path plus every file with a field-flow edge
    from the entity. Never includes hidden tests or the reference patch."""
    if not task.analysis_id:
        return {"files": [], "edges": []}
    path = db.get(m.DataPath, task.data_path_id) if task.data_path_id else None
    files: list[str] = list(path.files) if path else []
    entity_nodes = [n for n in (path.nodes if path else []) if n.split("::")[-1] == (path.entity if path else "")]
    edges = db.scalars(select(m.DependencyEdge).where(m.DependencyEdge.analysis_id == task.analysis_id)).all()
    lines = []
    for e in edges:
        if e.kind == "field_flow" and e.source in entity_nodes:
            f = e.target.split("::")[0]
            if f not in files:
                files.append(f)
        if e.kind in ("call", "field_flow") and not e.source.startswith("tests") and len(lines) < 40:
            lines.append(f"{e.source} --{e.kind}--> {e.target}")
    layer_of = {cf.path: cf.layer for cf in db.scalars(select(m.CodeFile).where(m.CodeFile.analysis_id == task.analysis_id))}
    return {"files": files, "edges": lines, "layers": {f: layer_of.get(f, "") for f in files}}


def execute(run_id: int) -> None:
    db = SessionLocal()
    stop = threading.Event()
    _cancel[run_id] = stop
    ws: Path | None = None
    try:
        run = db.get(m.EvaluationRun, run_id)
        if run is None or run.status == "cancelled":
            return
        task = db.get(m.Task, run.task_id)
        agent = db.get(m.AgentConfig, run.agent_id)
        repo = db.get(m.Repository, task.repository_id)
        run.status, run.started_at = "running", m.now()
        seq = [0]

        def stage(i: int) -> None:
            run.stage = STAGES[i]
            db.commit()

        def emit(action, tool, path=None, result="", ok=True, diff=None, symbol=None):
            seq[0] += 1
            db.add(m.AgentEvent(run_id=run.id, seq=seq[0], action=action, tool=tool, path=path, symbol=symbol, result=str(result)[:4000], ok=ok, diff=diff))
            db.commit()
            if agent.provider == "fixture":
                time.sleep(0.12)  # pace fixture events so live streaming is watchable; real model calls pace themselves

        stage(0)
        if not can_execute(repo.trusted):
            raise AgentError("This repository is untrusted and no container isolation is available, so agent code cannot run. See SECURITY.md.")
        if not task.hidden_tests_dir:
            raise AgentError("This task has no hidden tests, so it cannot be scored.")
        root = Path(repo.local_path)
        ws = new_workspace(root, f"run{run.id}")
        base_fp = fingerprint(root)
        ctx = graph_context(db, task) if run.mode == "graph_assisted" else None
        run.config = {**run.config, "context_files": (ctx or {}).get("files", []), "max_tool_calls": settings.agent_max_tool_calls,
                      "token_budget": settings.agent_max_tokens, "isolation": "process (trusted repository)", "baseline_commit": task.baseline_commit}
        stage(1)
        tb = ToolBox(workspace=ws, emit=emit, max_calls=settings.agent_max_tool_calls, cancelled=stop.is_set)
        t0 = time.perf_counter()
        if agent.provider == "fixture":
            usage = (fixture.run_graph_guided if agent.params.get("policy") == "graph" else fixture.run_explorer)(task, tb, ctx or {})
        else:
            usage = run_model_agent(agent.provider, agent.model, task, tb, ctx, settings.agent_max_tokens)
        duration = time.perf_counter() - t0
        if stop.is_set():
            run.status = "cancelled"
            run.finished_at = m.now()
            db.commit()
            return

        stage(2)
        tampering = sorted(k for k in set(base_fp) | set(fingerprint(ws)) if base_fp.get(k) != fingerprint(ws).get(k))
        run.tampering = tampering

        stage(3)
        seed = random.randrange(1, 1_000_000)
        hidden = run_with_hidden(ws, Path(task.hidden_tests_dir) / "test_hidden.py", seed, f"verify{run.id}")
        regression = run_regression(ws, root, f"reg{run.id}")
        for o in hidden.outcomes:
            db.add(m.TestResult(run_id=run.id, suite="hidden_layer" if o.layer and o.layer != "integration" else "hidden_integration", name=o.name, layer=o.layer, passed=o.passed, message=o.message))
        for o in regression.outcomes:
            db.add(m.TestResult(run_id=run.id, suite="regression", name=o.name, layer=None, passed=o.passed, message=o.message))

        stage(4)
        per_layer = hidden.by_layer()
        read_set, edit_set = set(tb.files_read), set(tb.files_edited)
        passed_layers = 0
        diagnosis = []
        for layer in task.required_layers:
            outs = per_layer.get(layer, [])
            ok = bool(outs) and all(o.passed for o in outs)
            passed_layers += ok
            files = task.spec.get("layer_files", {}).get(layer, [])
            db.add(m.LayerResult(run_id=run.id, layer=layer, passed=ok, tests_passed=sum(o.passed for o in outs), tests_total=len(outs), files=files))
            if not ok:
                never = [f for f in files if f not in read_set and f not in edit_set]
                read_only = [f for f in files if f in read_set and f not in edit_set]
                ev = [f"{o.name}: {o.message}" for o in outs if not o.passed][:4]
                if never:
                    why = f"{', '.join(never)} {'was' if len(never) == 1 else 'were'} never opened by the agent."
                elif read_only:
                    why = f"{', '.join(read_only)} {'was' if len(read_only) == 1 else 'were'} read but not edited."
                else:
                    why = "The required files were edited, but the hidden tests for this layer still fail."
                diagnosis.append({"layer": layer, "files": files, "never_opened": never, "read_not_edited": read_only, "explanation": why, "evidence": ev})
        integ = per_layer.get("integration", [])
        integration_ok = bool(integ) and all(o.passed for o in integ)
        run.layer_score = round(100 * passed_layers / max(1, len(task.required_layers)), 1)
        run.regression_ok = regression.all_passed
        run.success = hidden.all_passed and passed_layers == len(task.required_layers) and integration_ok and regression.all_passed and not tampering
        req = task.required_files
        run.metrics = {
            "layers_passed": passed_layers, "layers_total": len(task.required_layers), "integration_passed": integration_ok,
            "hidden_tests_passed": hidden.passed, "hidden_tests_total": len(hidden.outcomes),
            "regression_passed": regression.passed, "regression_total": len(regression.outcomes),
            "required_files_modified": [f for f in req if f in edit_set], "required_files_missed": [f for f in req if f not in edit_set],
            "relevant_files_inspected": [f for f in req if f in read_set], "files_read": tb.files_read, "files_edited": tb.files_edited,
            "tool_calls": tb.calls, "duration_s": round(duration, 2), "submitted": tb.submitted, "seed": seed,
            "tokens_in": usage.get("tokens_in"), "tokens_out": usage.get("tokens_out"),
            "cost_usd": estimate_cost(usage.get("tokens_in"), usage.get("tokens_out")) if agent.is_ai_model else 0.0,
            "verification_error": None if hidden.ran else hidden.stderr[-800:],
        }
        if tampering:
            diagnosis.append({"layer": "integrity", "files": tampering, "explanation": "Protected test or configuration files were modified. The evaluator ignored them and used the baseline copies.", "evidence": []})
        run.diagnosis = diagnosis
        run.status = "done"
        run.finished_at = m.now()
        db.commit()
    except Exception as exc:  # noqa: BLE001 - every failure must be recorded on the run, never swallowed
        db.rollback()
        run = db.get(m.EvaluationRun, run_id)
        if run:
            run.status, run.error, run.finished_at = "failed", f"{type(exc).__name__}: {exc}"[:2000], m.now()
            db.commit()
    finally:
        _cancel.pop(run_id, None)
        if ws is not None:
            remove_workspace(ws)
        db.close()
