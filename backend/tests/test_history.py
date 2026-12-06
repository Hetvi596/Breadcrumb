"""Reanalysis keeps tasks referenced by past evaluations."""
from app import models as m
from app.db import Base, SessionLocal, engine
from app.tasks.engine import generate_tasks

from .conftest import DEMO


def test_regeneration_preserves_old_tasks_and_runs():
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        user = m.User(name="history-test", api_token="history-test-token")
        db.add(user)
        db.flush()
        repo = m.Repository(owner_id=user.id, name="history-demo", source="demo", local_path=str(DEMO), trusted=True)
        db.add(repo)
        db.flush()
        first = m.AnalysisRun(repository_id=repo.id, status="done")
        db.add(first)
        db.flush()
        db.add(m.DataPath(analysis_id=first.id, entity="Order", nodes=[], files=[], layers=["api"], support="static_inferred"))
        db.commit()
        older = generate_tasks(db, repo, first, "old")
        agent = m.AgentConfig(key="history-fixture", name="History", provider="fixture", is_ai_model=False)
        db.add(agent)
        db.flush()
        past_run = m.EvaluationRun(owner_id=user.id, task_id=older[0].id, agent_id=agent.id, mode="standard", status="done")
        db.add(past_run)
        db.commit()
        old_task_id, run_id = older[0].id, past_run.id
        second = m.AnalysisRun(repository_id=repo.id, status="done")
        db.add(second)
        db.flush()
        db.add(m.DataPath(analysis_id=second.id, entity="Order", nodes=[], files=[], layers=["api"], support="static_inferred"))
        db.commit()
        newer = generate_tasks(db, repo, second, "new")
        assert len(newer) == 16
        assert db.get(m.Task, old_task_id) is not None
        assert db.get(m.EvaluationRun, run_id).task_id == old_task_id
        assert all(task.analysis_id == second.id for task in newer)
