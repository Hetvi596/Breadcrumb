"""Workspace isolation and controlled execution.

Isolation levels
- Per-run containers are not implemented; installing Docker alone does not isolate execution.
- "process": a temporary workspace, no shell, a minimal environment with no credentials, a wall-clock
  timeout and output caps. This is NOT a security boundary for hostile code, so it is only used for
  repositories marked trusted (the bundled demo) unless BREADCRUMB_ALLOW_UNTRUSTED_EXEC=true.
"""
from __future__ import annotations

import os
import base64
import functools
import shutil
import subprocess
import sys
import tempfile
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path

from .analysis.parsers import SKIP_DIRS
from .config import settings

MAX_OUTPUT = 200_000


class SandboxError(RuntimeError):
    pass


@dataclass
class ExecResult:
    code: int
    stdout: str
    stderr: str
    timed_out: bool
    duration_s: float


def isolation_mode() -> str:
    return "container" if container_ready() else "process"


@functools.lru_cache(maxsize=1)
def container_ready() -> bool:
    if not settings.container_exec or not settings.docker_available:
        return False
    try:
        daemon = subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"], capture_output=True, timeout=8)
        image = subprocess.run(["docker", "image", "inspect", settings.sandbox_image], capture_output=True, timeout=8)
        return daemon.returncode == 0 and image.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def can_execute(trusted: bool) -> bool:
    return trusted or container_ready() or settings.allow_untrusted_execution


def new_workspace(src: Path, label: str) -> Path:
    """Copy a repository into a fresh workspace, skipping VCS and dependency folders."""
    dest = settings.workspaces_dir / f"{label}-{uuid.uuid4().hex[:10]}"
    shutil.copytree(src, dest, ignore=shutil.ignore_patterns(*SKIP_DIRS, ".git"))
    return dest


def remove_workspace(path: Path) -> None:
    root = settings.workspaces_dir.resolve()
    p = path.resolve()
    if root in p.parents:
        shutil.rmtree(p, ignore_errors=True)


def safe_join(root: Path, rel: str) -> Path:
    """Resolve rel inside root, rejecting traversal, absolute paths and symlink escapes."""
    if not rel or rel.startswith(("/", "\\")) or ":" in rel:
        raise SandboxError(f"path not allowed: {rel!r}")
    p = (root / rel).resolve()
    r = root.resolve()
    if p != r and r not in p.parents:
        raise SandboxError(f"path escapes workspace: {rel!r}")
    return p


def _clean_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    keep = {"PATH", "SYSTEMROOT", "TEMP", "TMP", "COMSPEC", "PATHEXT", "WINDIR", "LANG"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONHASHSEED"] = "0"
    env["NO_PROXY"] = "*"
    env["HTTP_PROXY"] = env["HTTPS_PROXY"] = "http://127.0.0.1:9"  # best-effort: break outbound HTTP for tools that honour proxies
    if extra:
        env.update(extra)
    return env


def run_python(workspace: Path, args: list[str], timeout: int | None = None, env: dict[str, str] | None = None) -> ExecResult:
    """Run the backend's Python interpreter with args inside workspace. Never uses a shell."""
    import time
    if container_ready():
        root = settings.workspaces_dir.resolve()
        if root not in workspace.resolve().parents:
            raise SandboxError("container workspace must be a disposable workspace")
        cmd = ["docker", "run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL",
               "--security-opt", "no-new-privileges", "--pids-limit", "64", "--memory", "1g", "--cpus", "1",
               "--user", "10001:10001", "--tmpfs", "/tmp:rw,nosuid,size=64m", "--workdir", "/workspace",
               "--mount", f"type=bind,source={workspace.resolve()},target=/workspace", "--entrypoint", "python"]
        for key, value in (env or {}).items():
            if key == "BREADCRUMB_SEED":
                cmd += ["--env", f"{key}={value}"]
        cmd += [settings.sandbox_image, "-B", *args]
    else:
        cmd = [sys.executable, "-B", *args]
    t0 = time.perf_counter()
    try:
        p = subprocess.run(cmd, cwd=workspace, env=_clean_env(None if container_ready() else env), capture_output=True, text=True,
                           timeout=(timeout or settings.exec_timeout_s) + (10 if container_ready() else 0), stdin=subprocess.DEVNULL)
        return ExecResult(p.returncode, p.stdout[-MAX_OUTPUT:], p.stderr[-MAX_OUTPUT:], False, time.perf_counter() - t0)
    except subprocess.TimeoutExpired as exc:
        out = (exc.stdout or b"") if isinstance(exc.stdout, bytes) else (exc.stdout or "").encode()
        return ExecResult(-1, out.decode("utf-8", "replace")[-MAX_OUTPUT:], "timed out", True, time.perf_counter() - t0)


def safe_extract_zip(zip_path: Path, dest: Path, max_files: int = 20_000, max_bytes: int = 300_000_000) -> None:
    """Extract an archive, rejecting traversal, absolute paths, links and zip bombs."""
    dest.mkdir(parents=True, exist_ok=True)
    total = 0
    with zipfile.ZipFile(zip_path) as zf:
        infos = zf.infolist()
        if len(infos) > max_files:
            raise SandboxError("archive has too many files")
        for info in infos:
            name = info.filename
            if name.endswith("/"):
                continue
            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                raise SandboxError(f"symlink in archive: {name}")
            total += info.file_size
            if total > max_bytes:
                raise SandboxError("archive expands beyond the size limit")
            target = safe_join(dest, name.replace("\\", "/"))
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, open(target, "wb") as out:
                shutil.copyfileobj(src, out)


def git_clone(url: str, dest: Path, branch: str | None = None) -> str:
    """Shallow HTTPS clone; a backend GitHub token can authenticate private repositories."""
    import re
    if not re.fullmatch(r"https://(github\.com|gitlab\.com|bitbucket\.org)/[\w.-]+/[\w.-]+(\.git)?/?", url):
        raise SandboxError("only https URLs on github.com, gitlab.com or bitbucket.org are accepted")
    if branch and not re.fullmatch(r"[\w./-]{1,100}", branch):
        raise SandboxError("invalid branch name")
    cmd = ["git", "clone", "--depth", "1", "--no-tags", "--single-branch"]
    if branch:
        cmd += ["--branch", branch]
    cmd += ["--", url, str(dest)]
    env = {k: v for k, v in os.environ.items() if k.upper() in {"PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE"}}
    env["GIT_TERMINAL_PROMPT"] = "0"
    token = os.environ.get("BREADCRUMB_GITHUB_TOKEN", "") if url.startswith("https://github.com/") else ""
    if token:
        credential = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        env.update({"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
                    "GIT_CONFIG_VALUE_0": f"Authorization: Basic {credential}"})
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180, env=env, stdin=subprocess.DEVNULL)
    if p.returncode != 0:
        raise SandboxError(f"git clone failed: {p.stderr.replace(token, '<redacted>').strip()[:300] if token else p.stderr.strip()[:300]}")
    return head_commit(dest)


def head_commit(path: Path) -> str:
    try:
        p = subprocess.run(["git", "rev-parse", "HEAD"], cwd=path, capture_output=True, text=True, timeout=20)
        return p.stdout.strip() if p.returncode == 0 else "unversioned"
    except (OSError, subprocess.SubprocessError):
        return "unversioned"


def branches(path: Path) -> list[str]:
    try:
        p = subprocess.run(["git", "branch", "--format=%(refname:short)"], cwd=path, capture_output=True, text=True, timeout=20)
        return [b for b in p.stdout.split() if b] or ["main"]
    except (OSError, subprocess.SubprocessError):
        return ["main"]


def tempdir(prefix: str) -> Path:
    return Path(tempfile.mkdtemp(prefix=prefix, dir=settings.workspaces_dir))
