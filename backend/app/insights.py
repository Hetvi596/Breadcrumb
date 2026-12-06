"""Insights computed only from stored results. Fixture-agent runs are kept apart from AI-model runs:
they demonstrate the pipeline and never count as evidence about AI capability."""
from __future__ import annotations

import csv
import io
import math
from collections import Counter, defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m

MIN_RUNS_FOR_CLAIM = 5


def _wilson(k: int, n: int, z: float = 1.96) -> list[float] | None:
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0, c - h), 3), round(min(1, c + h), 3)]


def _rate(rows) -> dict:
    n = len(rows)
    k = sum(1 for r in rows if r["success"])
    return {"n": n, "successes": k, "rate": round(k / n, 3) if n else None, "ci95": _wilson(k, n),
            "mean_layer_score": round(sum(r["layer_score"] or 0 for r in rows) / n, 1) if n else None}


def collect_runs(db: Session, owner_id: int, repo_id: int | None = None) -> list[dict]:
    q = (select(m.EvaluationRun, m.Task, m.AgentConfig).join(m.Task, m.Task.id == m.EvaluationRun.task_id)
         .join(m.AgentConfig, m.AgentConfig.id == m.EvaluationRun.agent_id)
         .where(m.EvaluationRun.status == "done", m.EvaluationRun.owner_id == owner_id))
    if repo_id:
        q = q.where(m.Task.repository_id == repo_id)
    out = []
    for run, task, agent in db.execute(q).all():
        out.append({"run_id": run.id, "task_id": task.id, "task_key": task.key, "category": task.category, "scope": task.spec.get("scope"),
                    "path_length": task.path_length, "required_files": len(task.required_files), "patch_lines": task.patch_lines,
                    "agent": agent.name, "agent_key": agent.key, "provider": agent.provider, "model": agent.model, "is_ai_model": agent.is_ai_model,
                    "mode": run.mode, "success": bool(run.success), "layer_score": run.layer_score, "regression_ok": run.regression_ok,
                    "tool_calls": run.metrics.get("tool_calls"), "duration_s": run.metrics.get("duration_s"),
                    "tokens_in": run.metrics.get("tokens_in"), "tokens_out": run.metrics.get("tokens_out"), "cost_usd": run.metrics.get("cost_usd"),
                    "missed_files": run.metrics.get("required_files_missed", []), "layers": [(l.layer, l.passed) for l in run.layers],
                    "tampering": bool(run.tampering), "created_at": run.created_at.isoformat() if run.created_at else None})
    return out


def compute(db: Session, owner_id: int, repo_id: int | None, include_fixture: bool) -> dict:
    all_runs = collect_runs(db, owner_id, repo_id)
    ai_runs = [r for r in all_runs if r["is_ai_model"]]
    runs = all_runs if include_fixture else ai_runs

    def group(key):
        g = defaultdict(list)
        for r in runs:
            g[r[key]].append(r)
        return {str(k): _rate(v) for k, v in sorted(g.items(), key=lambda kv: str(kv[0]))}

    layer_fail = Counter()
    layer_total = Counter()
    missed = Counter()
    for r in runs:
        for layer, passed in r["layers"]:
            layer_total[layer] += 1
            layer_fail[layer] += 0 if passed else 1
        missed.update(r["missed_files"])

    # matched pairs: same agent and mode, short vs long task of similar size
    pairs = db.scalars(select(m.TaskPair)).all()
    pair_rows = []
    by_task_agent = defaultdict(list)
    for r in runs:
        by_task_agent[(r["task_id"], r["agent_key"], r["mode"])].append(r)
    for p in pairs:
        for (tid, akey, mode), rs in by_task_agent.items():
            if tid != p.short_task_id:
                continue
            long_rs = by_task_agent.get((p.long_task_id, akey, mode), [])
            if long_rs:
                pair_rows.append({"pair_id": p.id, "agent": rs[0]["agent"], "mode": mode, "criteria": p.criteria, "is_ai_model": rs[0]["is_ai_model"],
                                  "short": _rate(rs), "long": _rate(long_rs)})

    # repository-side measures
    analysis = None
    if repo_id:
        analysis = db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.repository_id == repo_id, m.AnalysisRun.status == "done").order_by(m.AnalysisRun.id.desc())).first()
    tasks = db.scalars(select(m.Task).where(m.Task.repository_id == repo_id, m.Task.analysis_id == analysis.id)).all() if analysis else []
    cert = Counter(t.status for t in tasks)
    rt = (analysis.stats or {}).get("runtime", {}) if analysis else {}
    hotspots = []
    if analysis:
        paths = db.scalars(select(m.DataPath).where(m.DataPath.analysis_id == analysis.id)).all()
        miss_total = sum(missed.values()) or 1
        for f, n in missed.most_common(8):
            hotspots.append({"file": f, "missed_in_runs": n, "share_of_misses": round(n / miss_total, 3),
                             "on_data_paths": sum(1 for p in paths if f in p.files)})

    readiness = None
    if analysis:
        st = analysis.stats or {}
        parse_cov = st.get("parse_coverage", 0)
        rt_cov = (rt.get("call_edges_verified", 0) / rt["call_edges"]) if rt.get("call_edges") else 0
        layer_completion = (sum(r["layer_score"] or 0 for r in runs) / len(runs) / 100) if runs else None
        parts = {"parse_coverage": round(parse_cov, 3), "runtime_verified_call_edges": round(rt_cov, 3)}
        if layer_completion is not None:
            parts["mean_agent_layer_completion"] = round(layer_completion, 3)
        readiness = {"score": round(100 * sum(parts.values()) / len(parts), 1), "components": parts,
                     "formula": "Mean of the listed components, times 100. Components: share of files parsed without errors; share of static call edges confirmed at runtime; mean layer completion of the evaluation runs in scope (only when runs exist)."}

    weakest = None
    if layer_total:
        layer, fails = max(((l, layer_fail[l] / layer_total[l]) for l in layer_total), key=lambda t: t[1])
        top_missed = missed.most_common(1)
        weakest = {"layer": layer, "failure_rate": round(fails, 3), "runs": layer_total[layer],
                   "most_missed_file": top_missed[0][0] if top_missed else None, "most_missed_count": top_missed[0][1] if top_missed else 0}

    recommendations = []
    if weakest and weakest["failure_rate"] > 0:
        recommendations.append({"title": f"Investigate the {weakest['layer']} layer",
                                "detail": f"It fails in {round(100 * weakest['failure_rate'])}% of {weakest['runs']} evaluated runs."
                                          + (f" {weakest['most_missed_file']} is the required file agents miss most often." if weakest["most_missed_file"] else "")})
    if rt and rt.get("call_edges") and rt.get("call_edges_verified", 0) / rt["call_edges"] < 0.7:
        recommendations.append({"title": "Add cross-layer integration tests", "detail": f"Only {rt.get('call_edges_verified')} of {rt.get('call_edges')} static call edges were observed while running the test suite."})
    if hotspots:
        recommendations.append({"title": "Make the data path explicit", "detail": f"Document or simplify how data reaches {hotspots[0]['file']}, for example by naming the dependency in the calling layer."})

    long_short = None
    ai_pairs = [p for p in pair_rows if p["is_ai_model"]]
    if len(ai_runs) >= MIN_RUNS_FOR_CLAIM:
        long_short = "See the matched-pair table; each pair reports both success rates with 95% intervals."
    return {
        "scope": {"include_fixture": include_fixture, "runs_in_scope": len(runs), "ai_model_runs": len(ai_runs), "fixture_runs": len(all_runs) - len(ai_runs),
                  "note": None if ai_runs else "No AI-model runs yet. Figures below come from deterministic fixture agents and demonstrate the pipeline only; they are not evidence about AI models."},
        "success_by_path_length": group("path_length"),
        "success_by_category": group("scope"),
        "by_agent": group("agent"),
        "by_mode": group("mode"),
        "layer_failure": {l: {"failures": layer_fail[l], "runs": layer_total[l], "rate": round(layer_fail[l] / layer_total[l], 3)} for l in layer_total},
        "missed_files": dict(missed.most_common(10)),
        "matched_pairs": pair_rows,
        "matched_pairs_ai": len(ai_pairs),
        "hypothesis_status": long_short or f"Not enough AI-model runs to assess the path-length hypothesis (need at least {MIN_RUNS_FOR_CLAIM}).",
        "certification": dict(cert),
        "efficiency": {"mean_tool_calls": _mean([r["tool_calls"] for r in runs]), "mean_duration_s": _mean([r["duration_s"] for r in runs]),
                       "estimated_cost_usd": round(sum(r["cost_usd"] for r in runs if isinstance(r["cost_usd"], (int, float))), 6),
                       "runs_with_cost": sum(isinstance(r["cost_usd"], (int, float)) for r in runs)},
        "hotspots": hotspots,
        "runtime_coverage": rt,
        "readiness": readiness,
        "weakest": weakest,
        "recommendations": recommendations,
    }


def _mean(xs):
    xs = [x for x in xs if isinstance(x, (int, float))]
    return round(sum(xs) / len(xs), 2) if xs else None


def to_csv(rows: list[dict]) -> str:
    buf = io.StringIO()
    cols = ["run_id", "task_key", "scope", "path_length", "required_files", "patch_lines", "agent", "provider", "model", "is_ai_model", "mode",
            "success", "layer_score", "regression_ok", "tool_calls", "duration_s", "tokens_in", "tokens_out", "cost_usd", "tampering", "created_at"]
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return buf.getvalue()


def to_markdown(data: dict, repo_name: str) -> str:
    s = data["scope"]
    lines = [f"# Breadcrumb report: {repo_name}", "", f"Runs in scope: {s['runs_in_scope']} (AI-model runs: {s['ai_model_runs']}, fixture runs: {s['fixture_runs']})."]
    if s.get("note"):
        lines += ["", f"> {s['note']}"]
    lines += ["", "## Success by path length", "", "| Layers | Runs | Success rate | 95% CI | Mean layer score |", "|---|---|---|---|---|"]
    for k, v in data["success_by_path_length"].items():
        lines.append(f"| {k} | {v['n']} | {v['rate']} | {v['ci95']} | {v['mean_layer_score']} |")
    lines += ["", "## Layer failure frequency", "", "| Layer | Failures | Runs |", "|---|---|---|"]
    for k, v in data["layer_failure"].items():
        lines.append(f"| {k} | {v['failures']} | {v['runs']} |")
    lines += ["", "## Matched pairs (similar size, different path length)", ""]
    if data["matched_pairs"]:
        lines += ["| Agent | Mode | Short path | Long path |", "|---|---|---|---|"]
        for p in data["matched_pairs"]:
            lines.append(f"| {p['agent']} | {p['mode']} | {p['short']['successes']}/{p['short']['n']} | {p['long']['successes']}/{p['long']['n']} |")
    else:
        lines.append("No matched pairs have runs on both tasks yet.")
    lines += ["", f"Hypothesis status: {data['hypothesis_status']}", "", "## Recommendations", ""]
    lines += [f"- **{r['title']}**: {r['detail']}" for r in data["recommendations"]] or ["- None yet."]
    if data.get("readiness"):
        lines += ["", f"## AI-readiness score: {data['readiness']['score']}", "", data["readiness"]["formula"]]
    return "\n".join(lines) + "\n"
