"""Versioned REST API (/api/v1). Every route requires a bearer token and only returns the caller's data."""
from __future__ import annotations

import asyncio
import json
import re
import secrets
import shutil
import uuid
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import insights as ins
from .auth import create_session, hash_password, session_user, token_hash, verify_password
from . import jobs
from . import models as m
from .analysis.layers import LAYER_LABELS
from .config import settings
from .db import SessionLocal, get_db
from .sandbox import SandboxError, branches, can_execute, container_ready, git_clone, head_commit, isolation_mode, safe_extract_zip, safe_join

router = APIRouter(prefix="/api/v1")


# ----------------------------------------------------------------------------- auth

def current_user(request: Request, db: Session = Depends(get_db)) -> m.User:
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else request.query_params.get("token", "")
    user = (session_user(db, token) if settings.team_mode else db.scalar(select(m.User).where(m.User.api_token == token))) if token else None
    if user is None:
        raise HTTPException(401, "A valid bearer token is required.")
    return user


def _repo(db: Session, user: m.User, repo_id: int) -> m.Repository:
    repo = db.get(m.Repository, repo_id)
    member = db.scalar(select(m.RepositoryMember.id).where(m.RepositoryMember.repository_id == repo_id, m.RepositoryMember.user_id == user.id)) if repo else None
    if repo is None or (repo.owner_id != user.id and not member):
        raise HTTPException(404, "Repository not found.")
    return repo


def _owner_repo(db: Session, user: m.User, repo_id: int) -> m.Repository:
    repo = _repo(db, user, repo_id)
    if repo.owner_id != user.id:
        raise HTTPException(403, "Only the project owner can change this repository.")
    return repo


def _task(db: Session, user: m.User, task_id: int) -> m.Task:
    task = db.get(m.Task, task_id)
    if task is None:
        raise HTTPException(404, "Task not found.")
    _repo(db, user, task.repository_id)
    return task


def _run(db: Session, user: m.User, run_id: int) -> m.EvaluationRun:
    run = db.get(m.EvaluationRun, run_id)
    if run is None or run.owner_id != user.id:
        raise HTTPException(404, "Evaluation run not found.")
    return run


def _latest_analysis(db: Session, repo_id: int, done_only: bool = True) -> m.AnalysisRun | None:
    q = select(m.AnalysisRun).where(m.AnalysisRun.repository_id == repo_id)
    if done_only:
        q = q.where(m.AnalysisRun.status == "done")
    return db.scalars(q.order_by(m.AnalysisRun.id.desc())).first()


# ----------------------------------------------------------------------------- serialisers

def repo_out(db: Session, r: m.Repository) -> dict:
    a = _latest_analysis(db, r.id, done_only=False)
    done = _latest_analysis(db, r.id)
    snap = db.scalars(select(m.CommitSnapshot).where(m.CommitSnapshot.repository_id == r.id).order_by(m.CommitSnapshot.id.desc())).first()
    counts = Counter(db.scalars(select(m.Task.status).where(m.Task.repository_id == r.id, m.Task.analysis_id == done.id)).all()) if done else Counter()
    return {"id": r.id, "owner_id": r.owner_id, "name": r.name, "source": r.source, "url": r.url, "trusted": r.trusted, "status": r.status,
            "default_branch": r.default_branch, "languages": r.languages, "commit": snap.commit if snap else None, "pinned": bool(snap and snap.pinned),
            "branch": snap.branch if snap else r.default_branch, "can_execute": can_execute(r.trusted),
            "analysis": {"id": a.id, "status": a.status, "stage": a.stage, "error": a.error, "updated_at": a.updated_at.isoformat()} if a else None,
            "stats": done.stats if done else None, "last_analysis_at": done.updated_at.isoformat() if done else None, "tasks": dict(counts),
            "created_at": r.created_at.isoformat()}


def task_out(t: m.Task, detail: bool = False) -> dict:
    d = {"id": t.id, "key": t.key, "title": t.title, "category": t.category, "status": t.status, "path_length": t.path_length,
         "required_layers": t.required_layers, "required_files": t.required_files, "difficulty": t.difficulty, "patch_lines": t.patch_lines,
         "spec": {k: v for k, v in t.spec.items() if k != "layer_files"}, "baseline_commit": t.baseline_commit, "generator": t.generator,
         "gates_passed": sum(g.passed for g in t.gates), "gates_total": len(t.gates), "repository_id": t.repository_id}
    if detail:
        d.update(instruction=t.instruction, expected_behavior=t.expected_behavior, expected_path=t.expected_path, layer_files=t.spec.get("layer_files", {}),
                 gates=[{"order": g.order, "gate": g.gate, "passed": g.passed, "detail": g.detail, "evidence": g.evidence} for g in t.gates])
        if t.reference_dir:
            d["reference_patch"] = (Path(t.reference_dir) / "patch.diff").read_text(encoding="utf-8")
        if t.hidden_tests_dir:
            src = (Path(t.hidden_tests_dir) / "test_hidden.py").read_text(encoding="utf-8")
            d["hidden_tests"] = re.findall(r"^def (test_\w+)", src, re.M)
    return d


def run_out(db: Session, r: m.EvaluationRun, detail: bool = False) -> dict:
    agent = db.get(m.AgentConfig, r.agent_id)
    task = db.get(m.Task, r.task_id)
    d = {"id": r.id, "task_id": r.task_id, "task_key": task.key if task else None, "task_title": task.title if task else None,
         "path_length": task.path_length if task else None, "agent": {"id": agent.id, "name": agent.name, "provider": agent.provider, "model": agent.model, "is_ai_model": agent.is_ai_model},
         "mode": r.mode, "status": r.status, "stage": r.stage, "success": r.success, "layer_score": r.layer_score, "regression_ok": r.regression_ok,
         "tampering": r.tampering, "error": r.error, "created_at": r.created_at.isoformat(),
         "started_at": r.started_at.isoformat() if r.started_at else None, "finished_at": r.finished_at.isoformat() if r.finished_at else None,
         "layers": [{"layer": l.layer, "passed": l.passed, "tests_passed": l.tests_passed, "tests_total": l.tests_total, "files": l.files} for l in r.layers]}
    if detail:
        d.update(metrics=r.metrics, diagnosis=r.diagnosis, config=r.config, required_layers=task.required_layers if task else [],
                 required_files=task.required_files if task else [], expected_path=task.expected_path if task else [],
                 layer_files=task.spec.get("layer_files", {}) if task else {},
                 tests=[{"suite": t.suite, "name": t.name, "layer": t.layer, "passed": t.passed, "message": t.message} for t in r.tests])
    return d


def event_out(e: m.AgentEvent) -> dict:
    return {"id": e.id, "seq": e.seq, "ts": e.ts.isoformat(), "action": e.action, "tool": e.tool, "path": e.path, "symbol": e.symbol, "result": e.result, "ok": e.ok, "has_diff": bool(e.diff)}


# ----------------------------------------------------------------------------- system

@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(select(1))
    return {"status": "ok", "isolation": isolation_mode()}


class LoginBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    password: str = Field(..., min_length=1, max_length=200)


@router.post("/auth/login")
def login(body: LoginBody, db: Session = Depends(get_db)):
    if not settings.team_mode:
        raise HTTPException(404, "Team sign-in is disabled.")
    user = db.scalar(select(m.User).where(m.User.name == body.name))
    credential = db.get(m.UserCredential, user.id) if user else None
    if credential is None or not verify_password(body.password, credential.password_hash):
        raise HTTPException(401, "Incorrect username or password.")
    token, session = create_session(db, user.id)
    return {"token": token, "expires_at": session.expires_at.isoformat(), "user": {"id": user.id, "name": user.name, "is_admin": credential.is_admin}}


@router.post("/auth/logout")
def logout(request: Request, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    if settings.team_mode:
        token = request.headers.get("authorization", "")[7:]
        session = db.get(m.ApiSession, token_hash(token))
        if session and session.user_id == user.id:
            db.delete(session)
            db.commit()
    return {"ok": True}


@router.get("/auth/me")
def me(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    credential = db.get(m.UserCredential, user.id)
    return {"id": user.id, "name": user.name, "is_admin": bool(credential and credential.is_admin)}


class PasswordBody(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=12, max_length=200)


@router.post("/auth/password")
def change_password(body: PasswordBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    credential = db.get(m.UserCredential, user.id)
    if credential is None or not verify_password(body.current_password, credential.password_hash):
        raise HTTPException(403, "Current password is incorrect.")
    credential.password_hash = hash_password(body.new_password)
    for session in db.scalars(select(m.ApiSession).where(m.ApiSession.user_id == user.id)):
        db.delete(session)
    db.commit()
    return {"ok": True, "sign_in_again": True}


class NewUserBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=120, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(..., min_length=12, max_length=200)


@router.post("/auth/users", status_code=201)
def create_user(body: NewUserBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    cred = db.get(m.UserCredential, user.id)
    if not settings.team_mode or not cred or not cred.is_admin:
        raise HTTPException(403, "Administrator access required.")
    if db.scalar(select(m.User.id).where(m.User.name == body.name)):
        raise HTTPException(409, "Username already exists.")
    new = m.User(name=body.name, api_token=secrets.token_urlsafe(40))
    db.add(new)
    db.flush()
    db.add(m.UserCredential(user_id=new.id, password_hash=hash_password(body.password), is_admin=False))
    db.commit()
    return {"id": new.id, "name": new.name}


@router.get("/settings")
def get_settings(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    credential = db.get(m.UserCredential, user.id)
    return {"user": {"id": user.id, "name": user.name, "is_admin": bool(credential and credential.is_admin)}, "team_mode": settings.team_mode, "isolation": isolation_mode(), "docker_available": settings.docker_available,
            "allow_untrusted_execution": settings.allow_untrusted_execution, "providers": settings.provider_status(),
            "limits": {"exec_timeout_s": settings.exec_timeout_s, "agent_max_tool_calls": settings.agent_max_tool_calls, "agent_max_tokens": settings.agent_max_tokens},
            "pricing": {"input_usd_per_million": settings.input_price_per_million, "output_usd_per_million": settings.output_price_per_million},
            "database": settings.database_url.split(":", 1)[0]}


# ----------------------------------------------------------------------------- repositories

class RepoCreate(BaseModel):
    url: str = Field(..., max_length=300)
    branch: str | None = Field(None, max_length=100)
    name: str | None = Field(None, max_length=80)


@router.post("/demo/load")
def load_demo(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    existing = db.scalars(select(m.Repository).where(m.Repository.owner_id == user.id, m.Repository.source == "demo")).first()
    if existing and existing.status in ("analysing", "generating", "certifying"):
        return repo_out(db, existing)
    if existing is None:
        root = settings.demo_repo_dir
        if not root.exists():
            raise HTTPException(500, "Demo repository is missing from the installation.")
        existing = m.Repository(owner_id=user.id, name="shop-api", source="demo", url=None, local_path=str(root), trusted=True, default_branch="main", status="imported")
        db.add(existing)
        db.flush()
        db.add(m.CommitSnapshot(repository_id=existing.id, branch="main", commit=head_commit(root), pinned=True))
        db.commit()
    return _start_analysis(db, existing)


@router.get("/repos")
def list_repos(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    shared = select(m.RepositoryMember.repository_id).where(m.RepositoryMember.user_id == user.id)
    return [repo_out(db, r) for r in db.scalars(select(m.Repository).where(or_(m.Repository.owner_id == user.id, m.Repository.id.in_(shared))).order_by(m.Repository.id))]


class MemberBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)


@router.get("/repos/{repo_id}/members")
def repo_members(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    repo = _repo(db, user, repo_id)
    rows = db.execute(select(m.RepositoryMember, m.User).join(m.User, m.User.id == m.RepositoryMember.user_id).where(m.RepositoryMember.repository_id == repo.id)).all()
    return [{"id": repo.owner_id, "name": db.get(m.User, repo.owner_id).name, "role": "owner"}] + [
        {"id": member.user_id, "name": person.name, "role": "member"} for member, person in rows]


@router.post("/repos/{repo_id}/members", status_code=201)
def add_repo_member(repo_id: int, body: MemberBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    repo = _owner_repo(db, user, repo_id)
    person = db.scalar(select(m.User).where(m.User.name == body.name))
    if person is None or person.id == repo.owner_id:
        raise HTTPException(404, "Team member not found.")
    existing = db.scalar(select(m.RepositoryMember).where(m.RepositoryMember.repository_id == repo.id, m.RepositoryMember.user_id == person.id))
    if existing:
        raise HTTPException(409, "Already a project member.")
    db.add(m.RepositoryMember(repository_id=repo.id, user_id=person.id))
    db.commit()
    return {"id": person.id, "name": person.name, "role": "member"}


@router.delete("/repos/{repo_id}/members/{member_id}", status_code=204)
def remove_repo_member(repo_id: int, member_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    _owner_repo(db, user, repo_id)
    member = db.scalar(select(m.RepositoryMember).where(m.RepositoryMember.repository_id == repo_id, m.RepositoryMember.user_id == member_id))
    if member is None:
        raise HTTPException(404, "Team member not found.")
    db.delete(member)
    db.commit()


@router.post("/repos", status_code=201)
def create_repo(body: RepoCreate, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    dest = settings.repos_dir / f"gh-{uuid.uuid4().hex[:10]}"
    try:
        commit = git_clone(body.url.strip(), dest, body.branch)
    except SandboxError as exc:
        shutil.rmtree(dest, ignore_errors=True)
        raise HTTPException(400, str(exc)) from exc
    name = (body.name or "").strip() or body.url.rstrip("/").removesuffix(".git").rsplit("/", 1)[-1]
    repo = m.Repository(owner_id=user.id, name=name, source="github", url=body.url, local_path=str(dest), trusted=False,
                        default_branch=body.branch or (branches(dest) or ["main"])[0], status="imported")
    db.add(repo)
    db.flush()
    db.add(m.CommitSnapshot(repository_id=repo.id, branch=repo.default_branch, commit=commit))
    db.commit()
    return _start_analysis(db, repo)


@router.post("/repos/upload", status_code=201)
async def upload_repo(file: UploadFile = File(...), name: str | None = Form(None, max_length=80), user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    if not (file.filename or "").lower().endswith(".zip"):
        raise HTTPException(400, "Upload a .zip archive.")
    tmp = settings.repos_dir / f"upload-{uuid.uuid4().hex[:8]}.zip"
    size = 0
    with open(tmp, "wb") as out:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > 100_000_000:
                out.close()
                tmp.unlink(missing_ok=True)
                raise HTTPException(413, "Archive is larger than 100 MB.")
            out.write(chunk)
    dest = settings.repos_dir / f"zip-{uuid.uuid4().hex[:10]}"
    try:
        safe_extract_zip(tmp, dest)
    except (SandboxError, OSError, ValueError, zipfile.BadZipFile) as exc:
        shutil.rmtree(dest, ignore_errors=True)
        raise HTTPException(400, f"Archive rejected: {exc}") from exc
    finally:
        tmp.unlink(missing_ok=True)
    kids = [p for p in dest.iterdir()]
    if len(kids) == 1 and kids[0].is_dir():  # archives usually wrap a single top folder
        dest = kids[0]
    repo = m.Repository(owner_id=user.id, name=(name or "").strip() or Path(file.filename).stem[:200], source="zip", url=None, local_path=str(dest), trusted=False, status="imported")
    db.add(repo)
    db.flush()
    db.add(m.CommitSnapshot(repository_id=repo.id, branch="main", commit=head_commit(dest)))
    db.commit()
    return _start_analysis(db, repo)


@router.get("/repos/{repo_id}")
def get_repo(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    out = repo_out(db, r)
    out["branches"] = branches(Path(r.local_path)) if (Path(r.local_path) / ".git").exists() else [r.default_branch]
    out["history"] = [{"id": a.id, "status": a.status, "stage": a.stage, "error": a.error, "stats": a.stats, "created_at": a.created_at.isoformat()}
                      for a in db.scalars(select(m.AnalysisRun).where(m.AnalysisRun.repository_id == r.id).order_by(m.AnalysisRun.id.desc()).limit(20))]
    return out


@router.delete("/repos/{repo_id}", status_code=204)
def delete_repo(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _owner_repo(db, user, repo_id)
    if r.status in ("analysing", "generating", "certifying"):
        raise HTTPException(409, "Wait for the current analysis to finish before removing this repository.")
    path = Path(r.local_path)
    db.delete(r)
    db.commit()
    if settings.repos_dir.resolve() in path.resolve().parents:
        shutil.rmtree(path, ignore_errors=True)


@router.post("/repos/{repo_id}/analyze")
def analyze_repo(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _owner_repo(db, user, repo_id)
    if r.status in ("analysing", "generating", "certifying"):
        raise HTTPException(409, "An analysis is already running for this repository.")
    return _start_analysis(db, r)


class SyncBody(BaseModel):
    branch: str | None = Field(None, max_length=100)


@router.post("/repos/{repo_id}/sync")
def sync_repo(repo_id: int, body: SyncBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    """Fetch a fresh public Git snapshot and analyse it without deleting historical runs."""
    r = _owner_repo(db, user, repo_id)
    if r.source != "github" or not r.url:
        raise HTTPException(400, "Only Git repositories can be synced.")
    if r.status in ("analysing", "generating", "certifying"):
        raise HTTPException(409, "Wait for analysis to finish before syncing.")
    active = db.scalar(select(m.EvaluationRun.id).join(m.Task).where(m.Task.repository_id == r.id, m.EvaluationRun.status.in_(["queued", "running"])))
    if active:
        raise HTTPException(409, "Wait for evaluations to finish before syncing.")
    branch = body.branch or r.default_branch
    dest = settings.repos_dir / f"gh-{uuid.uuid4().hex[:10]}"
    try:
        commit = git_clone(r.url, dest, branch)
    except SandboxError as exc:
        shutil.rmtree(dest, ignore_errors=True)
        raise HTTPException(400, str(exc)) from exc
    current = db.scalars(select(m.CommitSnapshot).where(m.CommitSnapshot.repository_id == r.id).order_by(m.CommitSnapshot.id.desc())).first()
    if current and current.commit == commit and current.branch == branch:
        shutil.rmtree(dest, ignore_errors=True)
        return repo_out(db, r)
    old_path = Path(r.local_path)
    r.local_path = str(dest)
    r.default_branch = branch
    db.add(m.CommitSnapshot(repository_id=r.id, branch=branch, commit=commit, pinned=True))
    db.commit()
    result = _start_analysis(db, r)
    if settings.repos_dir.resolve() in old_path.resolve().parents:
        shutil.rmtree(old_path, ignore_errors=True)
    return result


class PinBody(BaseModel):
    branch: str = Field(..., max_length=100)


@router.post("/repos/{repo_id}/branch")
def select_branch(repo_id: int, body: PinBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _owner_repo(db, user, repo_id)
    if r.source != "github":
        raise HTTPException(400, "Branch switching is available for Git repositories only.")
    return sync_repo(repo_id, SyncBody(branch=body.branch), user, db)


def _start_analysis(db: Session, repo: m.Repository) -> dict:
    snap = db.scalars(select(m.CommitSnapshot).where(m.CommitSnapshot.repository_id == repo.id).order_by(m.CommitSnapshot.id.desc())).first()
    run = m.AnalysisRun(repository_id=repo.id, snapshot_id=snap.id if snap else None, status="queued", stage="queued")
    repo.status = "analysing"
    db.add(run)
    db.commit()
    jobs.submit_pipeline(repo.id, run.id, generate=True, certify=True)
    return repo_out(db, repo)


@router.get("/repos/{repo_id}/tree")
def repo_tree(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    a = _latest_analysis(db, r.id)
    if not a:
        return {"files": [], "layers": []}
    files = db.scalars(select(m.CodeFile).where(m.CodeFile.analysis_id == a.id).order_by(m.CodeFile.path)).all()
    return {"analysis_id": a.id, "files": [{"path": f.path, "language": f.language, "layer": f.layer, "lines": f.lines, "parse_ok": f.parse_ok, "parse_error": f.parse_error} for f in files],
            "layers": a.stats.get("layers", []), "stats": a.stats}


SECRET_RX = re.compile(r"(?i)(api[_-]?key|secret|password|passwd|token|private[_-]?key|aws_access|authorization)\s*[:=]\s*['\"]?[^\s'\"]{6,}")


@router.get("/repos/{repo_id}/file", response_class=PlainTextResponse)
def repo_file(repo_id: int, path: str = Query(..., max_length=500), user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    try:
        p = safe_join(Path(r.local_path), path)
    except SandboxError as exc:
        raise HTTPException(400, str(exc)) from exc
    if not p.is_file() or p.name.startswith(".env") or p.stat().st_size > 400_000:
        raise HTTPException(404, "File not available.")
    text = p.read_text(encoding="utf-8", errors="replace")
    return SECRET_RX.sub(lambda mt: mt.group(0).split(mt.group(1))[0] + mt.group(1) + "=<redacted>", text)


# ----------------------------------------------------------------------------- analysis and code map

@router.get("/repos/{repo_id}/graph")
def repo_graph(repo_id: int, level: Literal["file", "symbol"] = "file", layer: str | None = None, kind: str | None = None,
               verification: str | None = None, q: str | None = None, include_tests: bool = False,
               user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    a = _latest_analysis(db, r.id)
    if not a:
        return {"nodes": [], "edges": [], "analysis_id": None}
    syms = db.scalars(select(m.CodeSymbol).where(m.CodeSymbol.analysis_id == a.id)).all()
    edges = db.scalars(select(m.DependencyEdge).where(m.DependencyEdge.analysis_id == a.id)).all()
    files = {f.path: f for f in db.scalars(select(m.CodeFile).where(m.CodeFile.analysis_id == a.id))}
    keep = lambda layer_name: include_tests or layer_name != "test"  # noqa: E731
    if level == "file":
        nodes = {}
        for f in files.values():
            if keep(f.layer) and (not layer or f.layer == layer) and (not q or q.lower() in f.path.lower()):
                nodes[f.path] = {"id": f.path, "label": f.path.rsplit("/", 1)[-1], "file": f.path, "layer": f.layer, "kind": "file", "language": f.language,
                                 "lines": f.lines, "symbols": sum(1 for s in syms if s.file_path == f.path and s.kind != "module")}
        agg: dict[tuple, dict] = {}
        for e in edges:
            s, t = e.source.split("::")[0], e.target.split("::")[0]
            if s == t or s not in nodes or t not in nodes or (kind and e.kind != kind) or (verification and e.verification != verification):
                continue
            key = (s, t, e.kind)
            cur = agg.setdefault(key, {"id": f"{s}|{t}|{e.kind}", "source": s, "target": t, "kind": e.kind, "data_flow": e.is_data_flow, "count": 0,
                                       "verification": e.verification, "confidence": e.confidence, "edge_ids": []})
            cur["count"] += 1
            cur["edge_ids"].append(e.id)
            if e.verification == "runtime_verified":
                cur["verification"] = "runtime_verified"
            elif e.verification == "conflicting" and cur["verification"] != "runtime_verified":
                cur["verification"] = "conflicting"
            cur["confidence"] = max(cur["confidence"], e.confidence)
        return {"analysis_id": a.id, "level": "file", "nodes": list(nodes.values()), "edges": list(agg.values())}
    nodes = {s.node_id: {"id": s.node_id, "label": s.name, "file": s.file_path, "layer": s.layer, "kind": s.kind, "line": s.line_start}
             for s in syms if keep(s.layer) and s.kind != "module" and (not layer or s.layer == layer) and (not q or q.lower() in s.node_id.lower())}
    out_edges = [{"id": str(e.id), "source": e.source, "target": e.target, "kind": e.kind, "data_flow": e.is_data_flow, "verification": e.verification,
                  "confidence": e.confidence, "edge_ids": [e.id]}
                 for e in edges if e.source in nodes and e.target in nodes and (not kind or e.kind == kind) and (not verification or e.verification == verification)]
    return {"analysis_id": a.id, "level": "symbol", "nodes": list(nodes.values()), "edges": out_edges}


@router.get("/edges")
def edge_detail(ids: str = Query(..., max_length=2000), user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    out = []
    for raw in ids.split(",")[:50]:
        if not raw.isdigit():
            continue
        e = db.get(m.DependencyEdge, int(raw))
        if e is None:
            continue
        a = db.get(m.AnalysisRun, e.analysis_id)
        _repo(db, user, a.repository_id)
        out.append({"id": e.id, "source": e.source, "target": e.target, "kind": e.kind, "data_flow": e.is_data_flow, "confidence": e.confidence,
                    "provenance": e.provenance, "verification": e.verification, "evidence": e.evidence})
    return out


@router.get("/repos/{repo_id}/symbols")
def file_symbols(repo_id: int, path: str = Query(..., max_length=500), user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    a = _latest_analysis(db, r.id)
    if not a:
        return []
    syms = db.scalars(select(m.CodeSymbol).where(m.CodeSymbol.analysis_id == a.id, m.CodeSymbol.file_path == path).order_by(m.CodeSymbol.line_start)).all()
    return [{"id": s.node_id, "name": s.name, "kind": s.kind, "layer": s.layer, "line_start": s.line_start, "line_end": s.line_end, "meta": s.meta} for s in syms]


@router.get("/repos/{repo_id}/paths")
def data_paths(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _repo(db, user, repo_id)
    a = _latest_analysis(db, r.id)
    if not a:
        return []
    return [{"id": p.id, "entity": p.entity, "nodes": p.nodes, "files": p.files, "layers": p.layers, "support": p.support, "score": p.score}
            for p in db.scalars(select(m.DataPath).where(m.DataPath.analysis_id == a.id))]


@router.get("/repos/{repo_id}/overview")
def overview(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    """Everything the Command Center needs in one request."""
    r = _repo(db, user, repo_id)
    a = _latest_analysis(db, r.id)
    path = None
    snippets: list[dict] = []
    capsules = []
    if a:
        p = db.scalars(select(m.DataPath).where(m.DataPath.analysis_id == a.id)).first()
        if p:
            path = {"id": p.id, "entity": p.entity, "nodes": p.nodes, "files": p.files, "layers": p.layers, "support": p.support}
        files = db.scalars(select(m.CodeFile).where(m.CodeFile.analysis_id == a.id)).all()
        by_layer = defaultdict(list)
        for f in files:
            by_layer[f.layer].append(f.path)
        for layer in ["api", "business", "data_access", "models", "reporting", "validation"]:
            if by_layer.get(layer):
                capsules.append({"layer": layer, "label": LAYER_LABELS[layer], "files": by_layer[layer]})
        root = Path(r.local_path)
        for f in (path["files"] if path else [f.path for f in files[:6]])[:6]:
            try:
                text = safe_join(root, f).read_text(encoding="utf-8", errors="replace")
            except (SandboxError, OSError):
                continue
            text = SECRET_RX.sub("<redacted>", text)
            snippets.append({"file": f, "code": "\n".join(text.splitlines()[:60])})
    latest_task = db.scalars(select(m.Task).where(m.Task.repository_id == r.id, m.Task.analysis_id == a.id).order_by((m.Task.status == "certified").desc(), m.Task.path_length.desc(), m.Task.id)).first() if a else None
    run_q = (select(m.EvaluationRun).join(m.Task, m.Task.id == m.EvaluationRun.task_id)
             .where(m.Task.repository_id == r.id, m.EvaluationRun.owner_id == user.id).order_by(m.EvaluationRun.id.desc()))
    latest_runs = db.scalars(run_q.limit(30)).all()
    latest_done = next((x for x in latest_runs if x.status == "done"), None)
    agents_summary = defaultdict(lambda: {"runs": 0, "layers_passed": 0, "layers_total": 0, "successes": 0})
    for x in latest_runs:
        if x.status != "done":
            continue
        ag = db.get(m.AgentConfig, x.agent_id)
        k = f"{ag.name} · {'graph-assisted' if x.mode == 'graph_assisted' else 'standard'}"
        s = agents_summary[k]
        s["runs"] += 1
        s["successes"] += bool(x.success)
        s["layers_passed"] += x.metrics.get("layers_passed", 0)
        s["layers_total"] += x.metrics.get("layers_total", 0)
        s["is_ai_model"] = ag.is_ai_model
    insight = ins.compute(db, user.id, r.id, include_fixture=True)
    return {"repo": repo_out(db, r), "path": path, "capsules": capsules, "snippets": snippets,
            "latest_task": task_out(latest_task, detail=True) if latest_task else None,
            "latest_run": run_out(db, latest_done, detail=True) if latest_done else None,
            "agents": [{"name": k, **v} for k, v in agents_summary.items()],
            "insight": {"weakest": insight["weakest"], "recommendations": insight["recommendations"][:2], "scope": insight["scope"]}}


# ----------------------------------------------------------------------------- tasks

@router.get("/tasks")
def list_tasks(repo_id: int, status: str | None = None, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    _repo(db, user, repo_id)
    latest = _latest_analysis(db, repo_id)
    newest = _latest_analysis(db, repo_id, done_only=False)
    if newest and latest and newest.id != latest.id:
        return []
    q = select(m.Task).where(m.Task.repository_id == repo_id, m.Task.analysis_id == latest.id) if latest else select(m.Task).where(m.Task.repository_id == repo_id, m.Task.id == -1)
    if status:
        q = q.where(m.Task.status == status)
    return [task_out(t) for t in db.scalars(q.order_by(m.Task.id))]


@router.get("/tasks/{task_id}")
def get_task(task_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    return task_out(_task(db, user, task_id), detail=True)


class GenerateBody(BaseModel):
    repo_id: int


class ManualTaskBody(BaseModel):
    repo_id: int
    title: str = Field(..., min_length=5, max_length=300)
    instruction: str = Field(..., min_length=10, max_length=10000)
    category: str = Field("custom", min_length=2, max_length=40)
    required_layers: list[str] = Field(..., min_length=1, max_length=10)
    layer_files: dict[str, list[str]]
    reference_files: dict[str, str]
    hidden_tests: str = Field(..., min_length=20, max_length=100000)


@router.post("/tasks/manual", status_code=201)
def create_manual_task(body: ManualTaskBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    """Create a custom Python task with a supplied solution and private layer tests."""
    repo = _owner_repo(db, user, body.repo_id)
    analysis = _latest_analysis(db, repo.id)
    newest = _latest_analysis(db, repo.id, done_only=False)
    if analysis is None or newest is None or newest.id != analysis.id:
        raise HTTPException(409, "Analyse the repository first.")
    if not container_ready():
        raise HTTPException(409, "Custom task certification requires a ready container sandbox.")
    if not (1 <= len(body.reference_files) <= 20) or len(set(body.required_layers)) != len(body.required_layers):
        raise HTTPException(400, "Provide 1–20 changed files and unique required layers.")
    if set(body.layer_files) != set(body.required_layers):
        raise HTTPException(400, "Map files for every required layer.")
    if any(not re.fullmatch(r"[a-z][a-z0-9_]{1,29}", layer) for layer in body.required_layers):
        raise HTTPException(400, "Invalid layer name.")
    if any(f"def test_{layer}__" not in body.hidden_tests for layer in [*body.required_layers, "integration"]):
        raise HTTPException(400, "Hidden tests need test_<layer>__ functions for each layer and integration.")
    root = Path(repo.local_path)
    baseline = {}
    try:
        for path, content in body.reference_files.items():
            if len(content) > 500_000 or not path.endswith(".py") or path.startswith("tests/") or path.startswith("_breadcrumb_hidden/"):
                raise HTTPException(400, f"Reference file is not an allowed Python source: {path}")
            target = safe_join(root, path)
            if not target.is_file():
                raise HTTPException(400, f"Reference file is missing from the repository: {path}")
            baseline[path] = target.read_text(encoding="utf-8")
        for layer, files in body.layer_files.items():
            if not files or any(path not in body.reference_files for path in files):
                raise HTTPException(400, f"Layer {layer} must map to changed reference files.")
    except (SandboxError, UnicodeError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc
    import difflib
    patch = "".join("".join(difflib.unified_diff(baseline[path].splitlines(keepends=True), content.splitlines(keepends=True),
                                                  fromfile=f"a/{path}", tofile=f"b/{path}")) for path, content in body.reference_files.items())
    if not patch:
        raise HTTPException(400, "Reference changes must differ from the baseline.")
    snap = db.scalars(select(m.CommitSnapshot).where(m.CommitSnapshot.repository_id == repo.id).order_by(m.CommitSnapshot.id.desc())).first()
    task = m.Task(key=f"{repo.id}-{analysis.id}-manual-{uuid.uuid4().hex[:12]}", repository_id=repo.id, analysis_id=analysis.id,
                  baseline_commit=snap.commit if snap else head_commit(root), category=body.category, title=body.title,
                  instruction=body.instruction, expected_behavior=[], required_files=list(body.reference_files),
                  required_layers=body.required_layers, expected_path=[], path_length=len(body.required_layers),
                  patch_lines=sum(1 for line in patch.splitlines() if line.startswith(("+", "-")) and not line.startswith(("+++", "---"))),
                  difficulty="custom", spec={"layer_files": body.layer_files}, status="certifying", generator="manual")
    db.add(task)
    db.flush()
    hidden_root = settings.hidden_dir / f"task-{task.id}"
    (hidden_root / "reference").mkdir(parents=True, exist_ok=True)
    (hidden_root / "tests").mkdir(parents=True, exist_ok=True)
    (hidden_root / "reference" / "changes.json").write_text(json.dumps(body.reference_files), encoding="utf-8")
    (hidden_root / "reference" / "patch.diff").write_text(patch, encoding="utf-8")
    (hidden_root / "tests" / "test_hidden.py").write_text(body.hidden_tests, encoding="utf-8")
    task.reference_dir = str(hidden_root / "reference")
    task.hidden_tests_dir = str(hidden_root / "tests")
    db.commit()
    jobs.submit_certify([task.id])
    return task_out(task)


@router.post("/tasks/generate")
def regenerate(body: GenerateBody, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    r = _owner_repo(db, user, body.repo_id)
    return analyze_repo(r.id, user, db)


@router.post("/tasks/{task_id}/certify")
def certify_task(task_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    t = _task(db, user, task_id)
    _owner_repo(db, user, t.repository_id)
    latest = _latest_analysis(db, t.repository_id)
    newest = _latest_analysis(db, t.repository_id, done_only=False)
    if latest is None or newest is None or newest.id != latest.id or t.analysis_id != latest.id:
        raise HTTPException(409, "This task belongs to an older repository version.")
    if not can_execute(_repo(db, user, t.repository_id).trusted):
        raise HTTPException(409, "Certification cannot execute an untrusted repository without container isolation.")
    if t.status == "certifying":
        raise HTTPException(409, "Certification already running.")
    t.status = "certifying"
    db.commit()
    jobs.submit_certify([t.id])
    return task_out(t)


@router.get("/task-pairs")
def task_pairs(repo_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    _repo(db, user, repo_id)
    latest = _latest_analysis(db, repo_id)
    ids = set(db.scalars(select(m.Task.id).where(m.Task.repository_id == repo_id, m.Task.analysis_id == latest.id)).all()) if latest else set()
    return [{"id": p.id, "short_task_id": p.short_task_id, "long_task_id": p.long_task_id, "criteria": p.criteria}
            for p in db.scalars(select(m.TaskPair)) if p.short_task_id in ids]


# ----------------------------------------------------------------------------- agents and evaluations

@router.get("/agents")
def list_agents(user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    status = settings.provider_status()
    out = []
    for a in db.scalars(select(m.AgentConfig).order_by(m.AgentConfig.id)):
        avail = a.provider == "fixture" or bool(status.get(a.provider, {}).get("configured"))
        out.append({"id": a.id, "key": a.key, "name": a.name, "provider": a.provider, "model": a.model, "is_ai_model": a.is_ai_model, "available": avail,
                    "params": a.params, "unavailable_reason": None if avail else f"Set {status.get(a.provider, {}).get('key_var') or ''} and {status.get(a.provider, {}).get('model_var')} to enable."})
    return out


class EvalCreate(BaseModel):
    task_id: int
    agent_id: int
    mode: Literal["standard", "graph_assisted"]


@router.post("/evaluations", status_code=201)
def create_eval(body: EvalCreate, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    task = _task(db, user, body.task_id)
    agent = db.get(m.AgentConfig, body.agent_id)
    if agent is None:
        raise HTTPException(404, "Agent not found.")
    if task.status != "certified":
        raise HTTPException(409, "Only certified tasks can be evaluated.")
    latest = _latest_analysis(db, task.repository_id)
    newest = _latest_analysis(db, task.repository_id, done_only=False)
    if latest is None or newest is None or newest.id != latest.id or task.analysis_id != latest.id:
        raise HTTPException(409, "This task belongs to an older repository version. Choose a current task.")
    if not can_execute(_repo(db, user, task.repository_id).trusted):
        raise HTTPException(409, "Evaluation cannot execute an untrusted repository without container isolation.")
    if agent.provider != "fixture" and not settings.provider_status().get(agent.provider, {}).get("configured"):
        raise HTTPException(409, f"{agent.name} is not configured. Add its API key and model in the backend environment.")
    if agent.provider == "fixture":
        expected = "graph_assisted" if agent.params.get("policy") == "graph" else "standard"
        if body.mode != expected:
            raise HTTPException(400, f"{agent.name} only runs in {expected.replace('_', '-')} mode.")
    run = m.EvaluationRun(owner_id=user.id, task_id=task.id, agent_id=agent.id, mode=body.mode, status="queued", stage="Queued",
                          config={"model": agent.model, "provider": agent.provider})
    db.add(run)
    db.commit()
    jobs.submit_eval(run.id)
    return run_out(db, run)


@router.get("/evaluations")
def list_evals(repo_id: int | None = None, task_id: int | None = None, agent_id: int | None = None, status: str | None = None, mode: str | None = None,
               page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=200), user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(m.EvaluationRun).join(m.Task, m.Task.id == m.EvaluationRun.task_id).where(m.EvaluationRun.owner_id == user.id)
    if repo_id:
        q = q.where(m.Task.repository_id == repo_id)
    for col, val in ((m.EvaluationRun.task_id, task_id), (m.EvaluationRun.agent_id, agent_id), (m.EvaluationRun.status, status), (m.EvaluationRun.mode, mode)):
        if val is not None:
            q = q.where(col == val)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(m.EvaluationRun.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {"total": total, "page": page, "page_size": page_size, "items": [run_out(db, r) for r in rows]}


@router.get("/evaluations/{run_id}")
def get_eval(run_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    return run_out(db, _run(db, user, run_id), detail=True)


@router.post("/evaluations/{run_id}/cancel")
def cancel_eval(run_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    from .agents.runner import cancel
    run = _run(db, user, run_id)
    if run.status not in ("queued", "running"):
        raise HTTPException(409, "Run is not active.")
    if not cancel(run.id):
        run.status, run.finished_at = "cancelled", m.now()
        db.commit()
    return run_out(db, run)


@router.get("/evaluations/{run_id}/events")
def run_events(run_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    run = _run(db, user, run_id)
    return [event_out(e) for e in run.events]


@router.get("/evaluations/{run_id}/events/{event_id}/diff", response_class=PlainTextResponse)
def event_diff(run_id: int, event_id: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    _run(db, user, run_id)
    e = db.get(m.AgentEvent, event_id)
    if e is None or e.run_id != run_id:
        raise HTTPException(404, "Event not found.")
    return e.diff or ""


@router.get("/evaluations/{run_id}/stream")
async def stream(run_id: int, request: Request, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    """Server-Sent Events: new agent events and status changes as they are persisted."""
    _run(db, user, run_id)

    async def gen():
        last_seq, last_state = 0, None
        while True:
            if await request.is_disconnected():
                break
            with SessionLocal() as s:
                run = s.get(m.EvaluationRun, run_id)
                evs = s.scalars(select(m.AgentEvent).where(m.AgentEvent.run_id == run_id, m.AgentEvent.seq > last_seq).order_by(m.AgentEvent.seq)).all()
                for e in evs:
                    last_seq = e.seq
                    yield f"event: agent_event\ndata: {json.dumps(event_out(e))}\n\n"
                state = (run.status, run.stage)
                if state != last_state:
                    last_state = state
                    yield f"event: status\ndata: {json.dumps({'status': run.status, 'stage': run.stage})}\n\n"
                if run.status in ("done", "failed", "cancelled"):
                    yield f"event: complete\ndata: {json.dumps(run_out(s, run))}\n\n"
                    break
            await asyncio.sleep(0.4)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/compare")
def compare(a: int, b: int, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    ra, rb = _run(db, user, a), _run(db, user, b)
    return {"a": run_out(db, ra, detail=True), "b": run_out(db, rb, detail=True),
            "events": {"a": [event_out(e) for e in ra.events], "b": [event_out(e) for e in rb.events]}}


# ----------------------------------------------------------------------------- insights and export

@router.get("/insights")
def get_insights(repo_id: int | None = None, include_fixture: bool = True, user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    if repo_id:
        _repo(db, user, repo_id)
    return ins.compute(db, user.id, repo_id, include_fixture)


@router.get("/insights/export")
def export(format: Literal["json", "csv", "md"] = "json", repo_id: int | None = None, include_fixture: bool = True,
           user: m.User = Depends(current_user), db: Session = Depends(get_db)):
    name = _repo(db, user, repo_id).name if repo_id else "all-repositories"
    data = ins.compute(db, user.id, repo_id, include_fixture)
    if format == "csv":
        body, mime = ins.to_csv(ins.collect_runs(db, user.id, repo_id)), "text/csv"
    elif format == "md":
        body, mime = ins.to_markdown(data, name), "text/markdown"
    else:
        body, mime = json.dumps({"insights": data, "runs": ins.collect_runs(db, user.id, repo_id)}, indent=2), "application/json"
    return PlainTextResponse(body, media_type=mime, headers={"Content-Disposition": f'attachment; filename="breadcrumb-{name}.{format}"'})
