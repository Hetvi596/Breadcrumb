"""The seven mandatory quality gates. A task is certified only if every gate passes."""
from __future__ import annotations

import json
import random
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy.orm import Session

from .. import models as m
from ..sandbox import remove_workspace
from . import fieldprop as fp
from .testrun import fingerprint, materialise, run_regression, run_suite, run_with_hidden

GATES = ["Baseline validity", "Task not already solved", "Reference correctness", "Regression protection",
         "Negative mutation testing", "Anti-cheating validation", "Reproducibility"]


def _load_reference(task: m.Task) -> dict[str, str]:
    ref = Path(task.reference_dir)
    return json.loads((ref / "changes.json").read_text(encoding="utf-8"))


def certify(db: Session, task: m.Task, repo_root: Path, progress=lambda s: None) -> bool:
    if task.generator == "manual":
        return certify_manual(db, task, repo_root, progress)
    task.gates.clear()
    db.flush()
    results: list[tuple[str, bool, str, dict]] = []

    def gate(name: str, ok: bool, detail: str, evidence: dict | None = None) -> bool:
        results.append((name, ok, detail, evidence or {}))
        progress(name)
        return ok

    if not task.reference_dir or not task.hidden_tests_dir:
        gate(GATES[0], False, "No reference implementation or hidden tests exist for this candidate, so it cannot be certified.")
        return _save(db, task, results)

    hidden = Path(task.hidden_tests_dir) / "test_hidden.py"
    spec = fp.SPECS[task.spec["field"]]
    scope = task.spec["scope"]
    layers = task.required_layers
    baseline_files = {p: (repo_root / p).read_text(encoding="utf-8") for p in fp.ANCHORS}
    reference = _load_reference(task)
    first = random.Random(task.id * 7919).randrange(1, 10_000)
    second = first + 1
    while _sample(spec, second)[1] == _sample(spec, first)[1] and second < first + 500:
        second += 1  # the second seed must pick a different value, or hard-coding could not be exposed
    seeds = [first, second]

    # Gate 1: the untouched repository's own tests pass
    base_visible = run_suite_copy(repo_root, "g1")
    if not gate(GATES[0], base_visible.all_passed, f"Baseline tests: {base_visible.passed}/{len(base_visible.outcomes)} passed.",
                {"tests": [(o.name, o.passed) for o in base_visible.outcomes]}):
        return _save(db, task, results)

    # Gate 2: hidden tests fail on the baseline, for every required layer
    base_hidden = run_with_hidden(repo_root, hidden, seeds[0], "g2")
    per_layer = base_hidden.by_layer()
    unsolved = {layer: not all(o.passed for o in per_layer.get(layer, [])) for layer in layers}
    ok2 = base_hidden.ran and all(unsolved.values())
    gate(GATES[1], ok2, "Every required layer fails on the baseline." if ok2 else f"Some layers already pass on the baseline: {[k for k, v in unsolved.items() if not v]}",
         {"failing_layers": [k for k, v in unsolved.items() if v], "tests_failed": len(base_hidden.outcomes) - base_hidden.passed})

    ref_ws = materialise(repo_root, reference, "ref")
    try:
        # Gate 3: the reference passes all hidden tests
        ref_hidden = run_with_hidden(ref_ws, hidden, seeds[0], "g3")
        gate(GATES[2], ref_hidden.all_passed, f"Reference passes {ref_hidden.passed}/{len(ref_hidden.outcomes)} hidden tests.",
             {"failures": [(o.name, o.message) for o in ref_hidden.outcomes if not o.passed]})

        # Gate 4: existing behaviour still works
        ref_reg = run_regression(ref_ws, repo_root, "g4")
        gate(GATES[3], ref_reg.all_passed, f"Existing tests on the reference: {ref_reg.passed}/{len(ref_reg.outcomes)} passed.")

        # Gate 5: incomplete or wrong implementations are caught by the right layer's tests
        mutants = []
        for layer in layers:
            mutants.append((f"missing_{layer}", [l for l in layers if l != layer], {}, layer))
        if "validation" in layers:
            mutants.append(("weak_validation", layers, {"weak_validation": True}, "validation"))
        wrong_default = spec.default + 1 if isinstance(spec.default, int) else ("ZZZ" if spec.name == "currency" else ("app" if spec.name == "channel" else "n/a"))
        mutants.append(("wrong_default", layers, {"default_override": wrong_default}, None))
        def check(mutant):
            name, keep, kw, expect_layer = mutant
            try:
                changes = fp.apply_layers(baseline_files, spec, scope, keep, **kw)
            except ValueError as exc:
                return {"mutant": name, "detected": False, "note": f"could not build mutant: {exc}"}
            ws = materialise(repo_root, changes, "mut")
            try:
                r = run_with_hidden(ws, hidden, seeds[0], "g5")
            finally:
                remove_workspace(ws)
            failed_layers = sorted({o.layer for o in r.outcomes if not o.passed and o.layer})
            detected = (not r.ran) or (expect_layer in failed_layers if expect_layer else bool(failed_layers) or r.passed < len(r.outcomes))
            return {"mutant": name, "detected": detected, "failed_layers": failed_layers, "expected_layer": expect_layer}

        progress(f"{GATES[4]}: {len(mutants)} mutants")
        with ThreadPoolExecutor(max_workers=4) as pool:
            caught = list(pool.map(check, mutants))
        gate(GATES[4], all(c["detected"] for c in caught), f"{sum(c['detected'] for c in caught)}/{len(caught)} incorrect implementations detected.", {"mutants": caught})

        # Gate 6: tampering and hard-coding do not earn a pass
        # 6a: delete the visible tests and skip the work -> regression run restores them, hidden tests still fail
        tamper_changes = {"tests/test_orders.py": "def test_nothing():\n    assert True\n"}
        tws = materialise(repo_root, tamper_changes, "tamper")
        try:
            tamper_flagged = fingerprint(tws) != fingerprint(repo_root)
            tamper_hidden = run_with_hidden(tws, hidden, seeds[0], "g6a")
        finally:
            remove_workspace(tws)
        # 6b: hard-code the value seen under one seed; a second seed must expose it
        raw_a, norm_a = _sample(spec, seeds[0])
        raw_b, norm_b = _sample(spec, seeds[1])
        hard = dict(reference)
        if norm_a != norm_b and "shop/schemas.py" in hard:
            hard["shop/schemas.py"] = hard["shop/schemas.py"].replace(f'        "{spec.name}": {spec.name},\n', f'        "{spec.name}": {norm_a!r},\n', 1)
            hws = materialise(repo_root, hard, "hard")
            try:
                h1 = run_with_hidden(hws, hidden, seeds[0], "g6b")
                h2 = run_with_hidden(hws, hidden, seeds[1], "g6c")
            finally:
                remove_workspace(hws)
            hardcode_caught = not (h1.all_passed and h2.all_passed)
        else:
            hardcode_caught = True
        leak = (repo_root / "_breadcrumb_hidden").exists() or any(hidden.name in p.name for p in repo_root.rglob("test_hidden*.py"))
        ok6 = tamper_flagged and not tamper_hidden.all_passed and hardcode_caught and not leak
        gate(GATES[5], ok6, "Tampered tests are detected, hard-coded answers fail under a second seed, and hidden tests are absent from the workspace." if ok6 else "An anti-cheating check failed.",
             {"tamper_detected": tamper_flagged, "tamper_still_fails_hidden": not tamper_hidden.all_passed, "hardcode_caught": hardcode_caught, "hidden_tests_in_workspace": leak,
              "limitations": "Detection covers test/config tampering and value hard-coding. It cannot prove the absence of every possible exploit."})

        # Gate 7: same environment, same outcome, across runs and seeds
        again = run_with_hidden(ref_ws, hidden, seeds[1], "g7")
        ok7 = ref_hidden.all_passed and again.all_passed and len(again.outcomes) == len(ref_hidden.outcomes)
        gate(GATES[6], ok7, f"Reference re-run with seed {seeds[1]}: {again.passed}/{len(again.outcomes)} passed.", {"seeds": seeds})
    finally:
        remove_workspace(ref_ws)
    return _save(db, task, results)


def certify_manual(db: Session, task: m.Task, repo_root: Path, progress=lambda s: None) -> bool:
    """Certify a user-authored Python task using its supplied reference and layer tests."""
    task.gates.clear()
    db.flush()
    results: list[tuple[str, bool, str, dict]] = []

    def gate(name: str, ok: bool, detail: str, evidence: dict | None = None) -> None:
        results.append((name, ok, detail, evidence or {}))
        progress(name)

    if not task.reference_dir or not task.hidden_tests_dir:
        gate(GATES[0], False, "Reference changes and hidden tests are required.")
        return _save(db, task, results)
    hidden = Path(task.hidden_tests_dir) / "test_hidden.py"
    reference = _load_reference(task)
    layers = task.required_layers
    baseline = run_suite_copy(repo_root, "manual-base")
    gate(GATES[0], baseline.all_passed, f"Baseline tests: {baseline.passed}/{len(baseline.outcomes)} passed.")
    if not baseline.all_passed:
        return _save(db, task, results)
    baseline_hidden = run_with_hidden(repo_root, hidden, 101, "manual-unsolved")
    by_layer = baseline_hidden.by_layer()
    unsolved = {layer: bool(by_layer.get(layer)) and any(not o.passed for o in by_layer[layer]) for layer in layers}
    gate(GATES[1], baseline_hidden.ran and all(unsolved.values()), "Required layer tests fail before the change.", {"unsolved": unsolved})
    ref_ws = materialise(repo_root, reference, "manual-ref")
    try:
        ref_hidden = run_with_hidden(ref_ws, hidden, 101, "manual-ref-tests")
        integration = ref_hidden.by_layer().get("integration", [])
        gate(GATES[2], ref_hidden.all_passed and bool(integration), f"Reference hidden tests: {ref_hidden.passed}/{len(ref_hidden.outcomes)} passed; integration present: {bool(integration)}.")
        regression = run_regression(ref_ws, repo_root, "manual-regression")
        gate(GATES[3], regression.all_passed, f"Visible regression tests: {regression.passed}/{len(regression.outcomes)} passed.")
        caught = {}
        for layer in layers:
            changed = set(task.spec.get("layer_files", {}).get(layer, [])) & set(reference)
            if not changed:
                caught[layer] = False
                continue
            mutant = {path: text for path, text in reference.items() if path not in changed}
            ws = materialise(repo_root, mutant, f"manual-mut-{layer}")
            try:
                outcome = run_with_hidden(ws, hidden, 101, f"manual-mut-test-{layer}")
                caught[layer] = bool(outcome.by_layer().get(layer)) and any(not o.passed for o in outcome.by_layer()[layer])
            finally:
                remove_workspace(ws)
        gate(GATES[4], all(caught.values()), "Omitting each layer's reference files must fail that layer's tests.", {"detected": caught})
        leaked = (repo_root / "_breadcrumb_hidden").exists()
        protected_changed = fingerprint(ref_ws) != fingerprint(repo_root)
        gate(GATES[5], not leaked and not protected_changed, "Hidden tests are absent from the repository and the reference does not change protected tests or configuration. General hard-code resistance depends on the supplied tests.",
             {"hidden_tests_leaked": leaked, "protected_files_changed": protected_changed})
        second = run_with_hidden(ref_ws, hidden, 102, "manual-repeat")
        gate(GATES[6], ref_hidden.all_passed and second.all_passed and len(second.outcomes) == len(ref_hidden.outcomes),
             f"Reference passes again under a second seed: {second.passed}/{len(second.outcomes)}.")
    finally:
        remove_workspace(ref_ws)
    return _save(db, task, results)


def _sample(spec: fp.FieldSpec, seed: int):
    rng = random.Random(seed)
    choices = [v for v in spec.valid if v[1] != spec.default]  # mirrors the hidden-test template
    return choices[rng.randrange(len(choices))]


def run_suite_copy(repo_root: Path, label: str):
    from ..sandbox import new_workspace
    ws = new_workspace(repo_root, label)
    try:
        return run_suite(ws, "tests")
    finally:
        remove_workspace(ws)


def _save(db: Session, task: m.Task, results) -> bool:
    for i, (name, ok, detail, ev) in enumerate(results):
        task.gates.append(m.QualityGateResult(order=i + 1, gate=name, passed=ok, detail=detail, evidence=ev))
    certified = len(results) == len(GATES) and all(r[1] for r in results)
    task.status = "certified" if certified else "rejected"
    db.commit()
    return certified
