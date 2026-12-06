"""The container execution command applies the intended limits."""
from types import SimpleNamespace

from app import sandbox
from app.config import settings


def test_container_command_is_restricted(monkeypatch):
    workspace = settings.workspaces_dir / "container-command-test"
    workspace.mkdir(exist_ok=True)
    observed = {}

    def fake_run(cmd, **kwargs):
        observed["cmd"] = cmd
        return SimpleNamespace(returncode=0, stdout="ok", stderr="")

    monkeypatch.setattr(sandbox, "container_ready", lambda: True)
    monkeypatch.setattr(sandbox.subprocess, "run", fake_run)
    result = sandbox.run_python(workspace, ["-m", "pytest", "tests"], env={"BREADCRUMB_SEED": "17"})
    cmd = observed["cmd"]
    assert result.code == 0
    assert cmd[:2] == ["docker", "run"]
    for flag, value in [("--network", "none"), ("--user", "10001:10001"), ("--pids-limit", "64")]:
        assert cmd[cmd.index(flag) + 1] == value
    assert "--read-only" in cmd and "--cap-drop" in cmd
    assert "BREADCRUMB_SEED=17" in cmd
