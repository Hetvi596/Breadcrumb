"""End-to-end backend chain on the demo repository:
import -> analysis -> graph -> tasks -> certification -> agent run -> verification -> scoring -> replay -> insights.
Uses the deterministic fixture agents (no credentials). Takes one to three minutes."""
import time

import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.agents.runner import execute
from app.analysis.pipeline import analyse
from app.db import SessionLocal
from app.main import app
from app.tasks.certify import certify
from app.tasks.engine import generate_tasks

from .conftest import DEMO

H = {"Authorization": "Bearer test-token"}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_auth_required(client):
    assert client.get("/api/v1/repos").status_code == 401
    assert client.get("/api/v1/repos", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_invalid_github_url_rejected(client):
    r = client.post("/api/v1/repos", json={"url": "file:///etc/passwd"}, headers=H)
    assert r.status_code == 400
    r = client.post("/api/v1/repos", json={"url": "https://github.com/a/b; rm -rf /"}, headers=H)
    assert r.status_code == 400


def test_malicious_zip_upload_rejected(client):
    import io
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("../escape.py", "print(1)")
    r = client.post("/api/v1/repos/upload", files={"file": ("evil.zip", buf.getvalue(), "application/zip")}, headers=H)
    assert r.status_code == 400


def test_corrupted_zip_returns_validation_error(client):
    r = client.post("/api/v1/repos/upload", files={"file": ("broken.zip", b"not a zip", "application/zip")}, headers=H)
    assert r.status_code == 400
    assert "Archive rejected" in r.json()["detail"]


def test_cancelled_queued_run_is_not_executed(client):
    with SessionLocal() as db:
        user = db.query(m.User).filter_by(api_token="test-token").one()
        repo = m.Repository(owner_id=user.id, name="cancel-test", source="demo", local_path=str(DEMO), trusted=True)
        db.add(repo)
        db.flush()
        task = m.Task(key="cancel-test", repository_id=repo.id, title="Cancel", category="test", instruction="", baseline_commit="test", status="certified")
        db.add(task)
        db.flush()
        agent = db.query(m.AgentConfig).filter_by(key="fixture-explorer").one()
        run = m.EvaluationRun(owner_id=user.id, task_id=task.id, agent_id=agent.id, mode="standard", status="cancelled")
        db.add(run)
        db.commit()
        rid = run.id
    execute(rid)
    with SessionLocal() as db:
        assert db.get(m.EvaluationRun, rid).status == "cancelled"


def test_full_chain(client):
    with SessionLocal() as db:
        user = db.query(m.User).filter_by(api_token="test-token").one()
        repo = m.Repository(owner_id=user.id, name="shop-api", source="demo", local_path=str(DEMO), trusted=True)
        db.add(repo)
        db.flush()
        run = m.AnalysisRun(repository_id=repo.id, status="running")
        db.add(run)
        db.commit()
        analyse(db, run)
        assert run.stats["runtime"]["executed"] and run.stats["runtime"]["call_edges_verified"] > 10
        tasks = generate_tasks(db, repo, run, "test")
        assert len(tasks) == 16
        full = next(t for t in tasks if t.key.endswith("currency-full"))
        echo = next(t for t in tasks if t.key.endswith("currency-api_echo"))
        assert certify(db, full, DEMO), [(g.gate, g.detail) for g in full.gates]
        assert certify(db, echo, DEMO)
        explorer = db.query(m.AgentConfig).filter_by(key="fixture-explorer").one()
        graph = db.query(m.AgentConfig).filter_by(key="fixture-graph").one()
        runs = []
        for task, agent, mode in [(full, explorer, "standard"), (full, graph, "graph_assisted"), (echo, explorer, "standard")]:
            r = m.EvaluationRun(owner_id=user.id, task_id=task.id, agent_id=agent.id, mode=mode, status="queued")
            db.add(r)
            db.commit()
            runs.append(r.id)
        repo_id, uid = repo.id, user.id
    for rid in runs:
        execute(rid)
    with SessionLocal() as db:
        r_explore, r_graph, r_echo = (db.get(m.EvaluationRun, i) for i in runs)
        assert r_explore.status == "done", r_explore.error
        # explorer never opens models.py / db.py / reports.py on the 5-layer path -> diagnosed, not successful
        assert r_explore.success is False
        assert any("never opened" in d["explanation"] for d in r_explore.diagnosis)
        assert "shop/models.py" in r_explore.metrics["required_files_missed"]
        assert r_graph.success is True and r_graph.layer_score == 100.0
        assert r_echo.success is True
        assert [e.seq for e in r_explore.events] == list(range(1, len(r_explore.events) + 1))
        assert any(e.action == "file_edit" and e.diff for e in r_graph.events)
        assert not r_graph.tampering
    replay = client.get(f"/api/v1/evaluations/{runs[0]}/events", headers=H).json()
    assert replay and replay[0]["action"] == "file_list"
    ins = client.get(f"/api/v1/insights?repo_id={repo_id}", headers=H).json()
    assert ins["scope"]["ai_model_runs"] == 0 and ins["scope"]["fixture_runs"] == 3
    assert ins["scope"]["note"]  # fixture-only data is labelled as not evidence about AI models
    assert ins["weakest"]["layer"]
    csv_text = client.get(f"/api/v1/insights/export?format=csv&repo_id={repo_id}", headers=H).text
    assert csv_text.splitlines()[0].startswith("run_id,")
    # another user's token cannot see this repository
    with SessionLocal() as db:
        db.add(m.User(name="other", api_token="other-token"))
        db.commit()
    assert client.get(f"/api/v1/repos/{repo_id}", headers={"Authorization": "Bearer other-token"}).status_code == 404
    assert client.get(f"/api/v1/evaluations/{runs[0]}", headers={"Authorization": "Bearer other-token"}).status_code == 404
    _ = uid, time
