"""Run pytest inside an isolated workspace copy and parse per-test outcomes from JUnit XML."""
from __future__ import annotations

import hashlib
import shutil
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path

from ..sandbox import new_workspace, remove_workspace, run_python, safe_join

PROTECTED = ("tests", "pytest.ini", "conftest.py", "setup.cfg", "pyproject.toml", "tox.ini")


@dataclass
class Outcome:
    name: str
    layer: str | None
    passed: bool
    message: str = ""


@dataclass
class SuiteResult:
    ran: bool
    outcomes: list[Outcome] = field(default_factory=list)
    timed_out: bool = False
    stderr: str = ""

    @property
    def passed(self) -> int:
        return sum(o.passed for o in self.outcomes)

    @property
    def all_passed(self) -> bool:
        return self.ran and bool(self.outcomes) and all(o.passed for o in self.outcomes)

    def by_layer(self) -> dict[str, list[Outcome]]:
        out: dict[str, list[Outcome]] = {}
        for o in self.outcomes:
            if o.layer:
                out.setdefault(o.layer, []).append(o)
        return out


def materialise(base: Path, changes: dict[str, str], label: str) -> Path:
    ws = new_workspace(base, label)
    for rel, text in changes.items():
        p = safe_join(ws, rel)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return ws


def run_suite(ws: Path, test_rel: str, seed: int = 1) -> SuiteResult:
    report = ws / ".breadcrumb_junit.xml"
    report.unlink(missing_ok=True)  # never accept a report left by an earlier run
    res = run_python(ws, ["-m", "pytest", "-q", "-p", "no:cacheprovider", "-o", "addopts=", "--junitxml=.breadcrumb_junit.xml", test_rel],
                     env={"BREADCRUMB_SEED": str(seed)})
    if not report.exists():
        return SuiteResult(ran=False, timed_out=res.timed_out, stderr=(res.stderr or res.stdout)[-1500:])
    outcomes = []
    for case in ET.parse(report).getroot().iter("testcase"):
        name = case.get("name", "")
        failure = case.find("failure")
        error = case.find("error")
        skipped = case.find("skipped")
        bad = failure if failure is not None else error
        layer = name[5:].split("__", 1)[0] if name.startswith("test_") and "__" in name else None
        outcomes.append(Outcome(name, layer, bad is None and skipped is None, (bad.get("message") or "")[:400] if bad is not None else ""))
    # collection errors (e.g. ImportError in a module) surface as a testcase with an error, or as no cases
    return SuiteResult(ran=res.code in (0, 1) and not res.timed_out, outcomes=outcomes, timed_out=res.timed_out, stderr=res.stderr[-1500:])


def run_with_hidden(base_ws: Path, hidden_file: Path, seed: int, label: str) -> SuiteResult:
    """Copy a workspace, add the hidden test file, run it. The original workspace is never touched."""
    ws = new_workspace(base_ws, label)
    try:
        target = ws / "_breadcrumb_hidden"
        target.mkdir()
        shutil.copy2(hidden_file, target / "test_hidden.py")
        return run_suite(ws, "_breadcrumb_hidden/test_hidden.py", seed)
    finally:
        remove_workspace(ws)


def run_regression(candidate_ws: Path, baseline: Path, label: str) -> SuiteResult:
    """Run the baseline's own tests against candidate code, restoring protected test files from the baseline."""
    ws = new_workspace(candidate_ws, label)
    try:
        for name in PROTECTED:
            src, dst = baseline / name, ws / name
            if dst.exists():
                shutil.rmtree(dst) if dst.is_dir() else dst.unlink()
            if src.exists():
                shutil.copytree(src, dst) if src.is_dir() else shutil.copy2(src, dst)
        return run_suite(ws, "tests")
    finally:
        remove_workspace(ws)


def fingerprint(root: Path) -> dict[str, str]:
    """Hashes of protected test and config files, used to detect tampering."""
    out: dict[str, str] = {}
    for name in PROTECTED:
        p = root / name
        files = [p] if p.is_file() else (sorted(x for x in p.rglob("*") if x.is_file() and "__pycache__" not in x.parts) if p.is_dir() else [])
        for f in files:
            out[f.relative_to(root).as_posix()] = hashlib.sha256(f.read_bytes()).hexdigest()
    return out
