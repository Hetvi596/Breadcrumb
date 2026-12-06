"""Task generation: turns discovered data paths into benchmark tasks and builds matched task pairs."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models as m
from ..config import settings
from . import fieldprop as fp

LAYER_TO_ARCH = {"api": "api", "validation": "validation", "business": "business", "database": "data_access", "reporting": "reporting"}


def generate_tasks(db: Session, repo: m.Repository, analysis: m.AnalysisRun, commit: str) -> list[m.Task]:
    root = Path(repo.local_path)
    files = {p: (root / p).read_text(encoding="utf-8") for p in fp.ANCHORS if (root / p).exists()}
    paths = db.scalars(select(m.DataPath).where(m.DataPath.analysis_id == analysis.id)).all()
    order_path = next((p for p in paths if p.entity == "Order"), paths[0] if paths else None)
    created: list[m.Task] = []
    has_reference = fp.supported(files)

    if not paths:
        return created
    if not has_reference:
        # Candidates only: the path is real, but no reference generator exists for this architecture.
        for p in paths[:5]:
            key = f"{repo.id}-{analysis.id}-{p.entity.lower()}-candidate"
            t = m.Task(key=key, repository_id=repo.id, analysis_id=analysis.id, data_path_id=p.id, baseline_commit=commit,
                       category="field_propagation", title=f"Propagate a new field through the {p.entity} path",
                       instruction=f"Add a new field to {p.entity} and carry it through: " + " -> ".join(p.files),
                       expected_behavior=[], required_files=p.files, required_layers=p.layers, expected_path=p.nodes,
                       path_length=len(p.layers), patch_lines=0, difficulty=_difficulty(len(p.layers)),
                       spec={"note": "Candidate only. Breadcrumb has no reference generator for this repository's architecture, so it cannot be certified."},
                       status="candidate", generator="path_discovery")
            db.add(t)
            created.append(t)
        db.commit()
        return created

    salt = 0
    for field_name, spec in fp.SPECS.items():
        for scope, (layers, _, _) in fp.SCOPES.items():
            salt += 1
            reference = fp.apply_layers(files, spec, scope, layers)
            title, text, behaviour = fp.instruction(spec, scope)
            req_files = fp.required_files(scope)
            arch_layers = [LAYER_TO_ARCH[l] for l in layers]
            path_nodes = [n for n in (order_path.nodes if order_path else []) if n.split("::")[0] in req_files or (n.split("::")[0] == "shop/routes.py")]
            patch_lines = sum(_changed_lines(files[f], reference[f]) for f in reference)
            key = f"{repo.id}-{analysis.id}-{field_name}-{scope}"
            t = m.Task(key=key, repository_id=repo.id, analysis_id=analysis.id, data_path_id=order_path.id if order_path else None,
                       baseline_commit=commit, category="field_propagation", title=title, instruction=text, expected_behavior=behaviour,
                       required_files=req_files, required_layers=layers, expected_path=path_nodes, path_length=len(layers),
                       patch_lines=patch_lines, difficulty=_difficulty(len(layers)),
                       spec={"field": field_name, "scope": scope, "arch_layers": arch_layers, "layer_files": {l: _files_for(l, scope) for l in layers}},
                       status="candidate", generator="template:field_propagation")
            db.add(t)
            db.flush()
            hidden_root = settings.hidden_dir / f"task-{t.id}"
            (hidden_root / "reference").mkdir(parents=True, exist_ok=True)
            (hidden_root / "tests").mkdir(parents=True, exist_ok=True)
            (hidden_root / "reference" / "changes.json").write_text(json.dumps(reference, indent=1), encoding="utf-8")
            (hidden_root / "reference" / "patch.diff").write_text(_unified(files, reference), encoding="utf-8")
            (hidden_root / "tests" / "test_hidden.py").write_text(fp.hidden_tests(spec, scope, salt), encoding="utf-8")
            t.reference_dir = str(hidden_root / "reference")
            t.hidden_tests_dir = str(hidden_root / "tests")
            created.append(t)
    db.commit()
    build_pairs(db, repo.id, analysis.id)
    return created


def _files_for(layer: str, scope: str) -> list[str]:
    if layer == "api":
        return ["shop/schemas.py"] if fp.SCOPES[scope][1] == "serialize" else ["shop/routes.py"]
    return fp.LAYER_FILES[layer]


def _difficulty(n: int) -> str:
    return "easy" if n <= 2 else ("medium" if n <= 4 else "hard")


def _changed_lines(a: str, b: str) -> int:
    import difflib
    return sum(1 for l in difflib.unified_diff(a.splitlines(), b.splitlines(), lineterm="", n=0) if l[:1] in "+-" and not l.startswith(("+++", "---")))


def _unified(files: dict[str, str], changes: dict[str, str]) -> str:
    import difflib
    out = []
    for f, new in changes.items():
        out.extend(difflib.unified_diff(files[f].splitlines(keepends=True), new.splitlines(keepends=True), fromfile=f"a/{f}", tofile=f"b/{f}"))
    return "".join(out)


def build_pairs(db: Session, repo_id: int, analysis_id: int | None = None) -> list[m.TaskPair]:
    """Match tasks of similar size (file count within 1, patch size ratio <= 1.6, same field and category)
    whose path length differs. Pairs are only created where such a match genuinely exists."""
    q = select(m.Task).where(m.Task.repository_id == repo_id, m.Task.reference_dir.is_not(None))
    if analysis_id is not None:
        q = q.where(m.Task.analysis_id == analysis_id)
    tasks = db.scalars(q).all()
    pairs = []
    for a in tasks:
        for b in tasks:
            if a.id >= b.id or a.category != b.category or a.spec.get("field") != b.spec.get("field"):
                continue
            short, long_ = (a, b) if a.path_length < b.path_length else (b, a)
            if short.path_length == long_.path_length:
                continue
            fdiff = abs(len(a.required_files) - len(b.required_files))
            ratio = max(a.patch_lines, b.patch_lines) / max(1, min(a.patch_lines, b.patch_lines))
            if fdiff <= 1 and ratio <= 1.6:
                p = m.TaskPair(short_task_id=short.id, long_task_id=long_.id,
                               criteria={"file_count": [len(short.required_files), len(long_.required_files)], "patch_lines": [short.patch_lines, long_.patch_lines],
                                         "path_length": [short.path_length, long_.path_length], "language": "python", "category": a.category})
                db.add(p)
                pairs.append(p)
    db.commit()
    return pairs
