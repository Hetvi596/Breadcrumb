"""A custom Python task can pass the generic seven-gate certifier."""
import json

from app import models as m
from app.db import Base, SessionLocal, engine
from app.tasks.certify import certify


def test_manual_task_certification(tmp_path):
    Base.metadata.create_all(engine)
    root = tmp_path / "repo"
    (root / "tests").mkdir(parents=True)
    (root / "calc.py").write_text("def double(x):\n    return x\n", encoding="utf-8")
    (root / "tests" / "test_existing.py").write_text("from calc import double\ndef test_zero():\n    assert double(0) == 0\n", encoding="utf-8")
    ref = tmp_path / "reference"
    hidden = tmp_path / "hidden"
    ref.mkdir()
    hidden.mkdir()
    (ref / "changes.json").write_text(json.dumps({"calc.py": "def double(x):\n    return x * 2\n"}), encoding="utf-8")
    (hidden / "test_hidden.py").write_text(
        "from calc import double\n"
        "def test_business__double():\n    assert double(3) == 6\n"
        "def test_integration__double():\n    assert double(4) == 8\n", encoding="utf-8")
    with SessionLocal() as db:
        user = m.User(name="manual-task-test", api_token="manual-task-test-token")
        db.add(user)
        db.flush()
        repo = m.Repository(owner_id=user.id, name="simple", source="local", local_path=str(root), trusted=True)
        db.add(repo)
        db.flush()
        task = m.Task(key="manual-task-test", repository_id=repo.id, baseline_commit="test", category="custom",
                      title="Double numbers", instruction="Make double return twice the input.", required_files=["calc.py"],
                      required_layers=["business"], expected_path=[], path_length=1, patch_lines=1,
                      spec={"layer_files": {"business": ["calc.py"]}}, reference_dir=str(ref), hidden_tests_dir=str(hidden),
                      generator="manual", status="candidate")
        db.add(task)
        db.commit()
        assert certify(db, task, root), [(g.gate, g.detail) for g in task.gates]
        assert len(task.gates) == 7
