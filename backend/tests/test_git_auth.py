from types import SimpleNamespace

from app import sandbox


def test_private_github_token_stays_out_of_clone_arguments(tmp_path, monkeypatch):
    observed = {}

    def fake_run(cmd, **kwargs):
        observed["cmd"] = cmd
        observed["env"] = kwargs["env"]
        return SimpleNamespace(returncode=0, stderr="")

    monkeypatch.setenv("BREADCRUMB_GITHUB_TOKEN", "private-test-token")
    monkeypatch.setattr(sandbox.subprocess, "run", fake_run)
    monkeypatch.setattr(sandbox, "head_commit", lambda _: "abc123")
    assert sandbox.git_clone("https://github.com/org/private", tmp_path / "clone") == "abc123"
    assert "private-test-token" not in " ".join(observed["cmd"])
    assert "private-test-token" not in " ".join(str(x) for x in observed["env"].keys())
    assert observed["env"]["GIT_CONFIG_VALUE_0"].startswith("Authorization: Basic ")
