"""Background work without blocking API requests. State lives in the database (analysis runs, task
statuses, evaluation runs), so a browser refresh or reconnect never loses progress or results."""
from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy import select, update

from . import models as m
from .db import SessionLocal

log = logging.getLogger("breadcrumb.jobs")
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="bc-job")
_eval_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="bc-eval")
_cert_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="bc-cert")
_repo_locks: dict[int, threading.Lock] = {}


def recover_interrupted() -> None:
    with SessionLocal() as db:
        msg = "Interrupted by a server restart."
        db.execute(update(m.EvaluationRun).where(m.EvaluationRun.status.in_(["queued", "running"])).values(status="failed", error=msg, finished_at=m.now()))
        db.execute(update(m.AnalysisRun).where(m.AnalysisRun.status.in_(["queued", "running"])).values(status="failed", error=msg))
        db.execute(update(m.Repository).where(m.Repository.status.in_(["analysing", "certifying", "generating"])).values(status="ready"))
        db.commit()


def submit_pipeline(repo_id: int, analysis_id: int, *, generate: bool = True, certify: bool = True) -> None:
    _pool.submit(_pipeline, repo_id, analysis_id, generate, certify)


def submit_certify(task_ids: list[int]) -> None:
    for tid in task_ids:
        _cert_pool.submit(_certify_one, tid)


def submit_eval(run_id: int) -> None:
    from .agents.runner import execute
    _eval_pool.submit(execute, run_id)


def _pipeline(repo_id: int, analysis_id: int, generate: bool, certify: bool) -> None:
    from .analysis.pipeline import analyse
    from .sandbox import head_commit
    from .tasks.engine import generate_tasks
    lock = _repo_locks.setdefault(repo_id, threading.Lock())
    with lock, SessionLocal() as db:
        run = db.get(m.AnalysisRun, analysis_id)
        repo = db.get(m.Repository, repo_id)
        try:
            run.status, repo.status = "running", "analysing"
            db.commit()

            def progress(stage: str) -> None:
                run.stage = stage
                db.commit()
            analyse(db, run, progress)
            run.status, run.stage = "done", "complete"
            repo.status = "ready"
            db.commit()
            if generate:
                repo.status = "generating"
                db.commit()
                tasks = generate_tasks(db, repo, run, head_commit(Path(repo.local_path)))
                repo.status = "ready"
                db.commit()
                if certify:
                    ids = [t.id for t in tasks if t.reference_dir]
                    if ids:
                        repo.status = "certifying"
                        db.commit()
                        futures = [_cert_pool.submit(_certify_one, tid) for tid in ids]
                        for f in futures:
                            f.result()
                        repo.status = "ready"
                        db.commit()
        except Exception as exc:  # noqa: BLE001
            log.exception("pipeline failed")
            db.rollback()
            run = db.get(m.AnalysisRun, analysis_id)
            repo = db.get(m.Repository, repo_id)
            run.status, run.error = "failed", f"{type(exc).__name__}: {exc}"[:2000]
            repo.status = "error"
            db.commit()


def _certify_one(task_id: int) -> None:
    from .sandbox import can_execute
    from .tasks.certify import certify
    with SessionLocal() as db:
        task = db.get(m.Task, task_id)
        if task is None:
            return
        repo = db.get(m.Repository, task.repository_id)
        if not can_execute(repo.trusted):
            task.status = "rejected"
            task.gates.clear()
            task.gates.append(m.QualityGateResult(order=1, gate="Execution safety", passed=False,
                                                  detail="Certification requires a trusted repository or an isolated execution environment."))
            db.commit()
            return
        task.status = "certifying"
        db.commit()
        try:
            certify(db, task, Path(repo.local_path))
        except Exception as exc:  # noqa: BLE001
            log.exception("certification failed")
            db.rollback()
            task = db.get(m.Task, task_id)
            task.status = "rejected"
            task.gates.clear()
            task.gates.append(m.QualityGateResult(order=1, gate="Certification error", passed=False, detail=f"{type(exc).__name__}: {exc}"[:1000]))
            db.commit()


def pending_counts(repo_id: int) -> dict:
    with SessionLocal() as db:
        tasks = db.scalars(select(m.Task.status).where(m.Task.repository_id == repo_id)).all()
        return {s: tasks.count(s) for s in set(tasks)}
