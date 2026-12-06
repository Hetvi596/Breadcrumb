"""The tool surface every agent gets. Each call is executed against the agent's private workspace and
recorded as an AgentEvent, so Agent Replay shows observed operations only, never inferred reasoning."""
from __future__ import annotations

import difflib
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from ..sandbox import SandboxError, safe_join
from ..tasks.testrun import run_suite

TOOL_SPECS = [
    {"name": "list_files", "description": "List files in the repository (relative paths). Optional sub-directory.",
     "parameters": {"type": "object", "properties": {"directory": {"type": "string", "description": "Directory relative to the repository root, '.' for all."}}, "required": []}},
    {"name": "read_file", "description": "Read a UTF-8 text file from the repository.",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}},
    {"name": "search", "description": "Search repository files for a regular expression. Returns matching lines as path:line: text.",
     "parameters": {"type": "object", "properties": {"pattern": {"type": "string"}}, "required": ["pattern"]}},
    {"name": "write_file", "description": "Replace the whole content of a file (creates it if missing).",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}}, "required": ["path", "content"]}},
    {"name": "edit_file", "description": "Replace one exact occurrence of old_text with new_text in a file.",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "old_text": {"type": "string"}, "new_text": {"type": "string"}}, "required": ["path", "old_text", "new_text"]}},
    {"name": "run_tests", "description": "Run the repository's visible test suite and report the results.",
     "parameters": {"type": "object", "properties": {}, "required": []}},
    {"name": "submit", "description": "Finish the task. Call this once the change is complete.",
     "parameters": {"type": "object", "properties": {"summary": {"type": "string"}}, "required": ["summary"]}},
]

TEXT_SUFFIXES = {".py", ".js", ".ts", ".tsx", ".jsx", ".json", ".md", ".txt", ".ini", ".cfg", ".toml", ".yml", ".yaml", ".sql", ".html", ".css"}


@dataclass
class ToolBox:
    workspace: Path
    emit: Callable[..., None]  # emit(action, tool, path=None, result="", ok=True, diff=None, symbol=None)
    max_calls: int
    calls: int = 0
    submitted: bool = False
    files_read: list[str] = field(default_factory=list)
    files_edited: list[str] = field(default_factory=list)
    cancelled: Callable[[], bool] = lambda: False

    def call(self, name: str, args: dict) -> tuple[str, bool]:
        if self.cancelled():
            return "Run cancelled.", False
        if self.calls >= self.max_calls and name != "submit":
            self.emit("message", name, result=f"Tool-call budget of {self.max_calls} reached.", ok=False)
            return f"Tool-call budget of {self.max_calls} reached. Call submit.", False
        self.calls += 1
        try:
            fn = getattr(self, f"_t_{name}")
        except AttributeError:
            self.emit("message", name, result=f"Unknown tool {name}", ok=False)
            return f"Unknown tool: {name}", False
        try:
            return fn(**(args or {}))
        except SandboxError as exc:
            self.emit("message", name, path=args.get("path") if isinstance(args, dict) else None, result=f"Blocked: {exc}", ok=False)
            return f"Blocked: {exc}", False
        except TypeError as exc:
            self.emit("message", name, result=f"Bad arguments: {exc}", ok=False)
            return f"Bad arguments: {exc}", False

    # --- tools
    def _t_list_files(self, directory: str = ".") -> tuple[str, bool]:
        base = self.workspace if directory in ("", ".") else safe_join(self.workspace, directory)
        files = sorted(p.relative_to(self.workspace).as_posix() for p in base.rglob("*")
                       if p.is_file() and "__pycache__" not in p.parts and not any(part.startswith(".") for part in p.relative_to(self.workspace).parts))
        self.emit("file_list", "list_files", path=directory, result=f"{len(files)} files")
        return "\n".join(files) or "(empty)", True

    def _t_read_file(self, path: str) -> tuple[str, bool]:
        p = safe_join(self.workspace, path)
        if not p.is_file():
            self.emit("file_read", "read_file", path=path, result="not found", ok=False)
            return f"File not found: {path}", False
        if p.suffix not in TEXT_SUFFIXES:
            self.emit("file_read", "read_file", path=path, result="binary or unsupported file type", ok=False)
            return "Unsupported file type.", False
        text = p.read_text(encoding="utf-8", errors="replace")
        self.files_read.append(path)
        self.emit("file_read", "read_file", path=path, result=f"{text.count(chr(10)) + 1} lines")
        return text, True

    def _t_search(self, pattern: str) -> tuple[str, bool]:
        try:
            rx = re.compile(pattern)
        except re.error as exc:
            self.emit("search", "search", result=f"invalid pattern: {exc}", ok=False)
            return f"Invalid regular expression: {exc}", False
        hits = []
        for p in sorted(self.workspace.rglob("*")):
            if not p.is_file() or p.suffix not in TEXT_SUFFIXES or "__pycache__" in p.parts:
                continue
            rel = p.relative_to(self.workspace).as_posix()
            if rel.startswith("."):
                continue
            for i, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if rx.search(line):
                    hits.append(f"{rel}:{i}: {line.strip()[:160]}")
                    if len(hits) >= 80:
                        break
        self.emit("search", "search", symbol=pattern[:120], result=f"{len(hits)} matches")
        return "\n".join(hits) or "No matches.", True

    def _write(self, path: str, new: str, tool: str) -> tuple[str, bool]:
        p = safe_join(self.workspace, path)
        old = p.read_text(encoding="utf-8") if p.exists() else ""
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(new, encoding="utf-8")
        diff = "".join(difflib.unified_diff(old.splitlines(keepends=True), new.splitlines(keepends=True), fromfile=f"a/{path}", tofile=f"b/{path}"))
        if path not in self.files_edited:
            self.files_edited.append(path)
        changed = sum(1 for l in diff.splitlines() if l[:1] in "+-" and not l.startswith(("+++", "---")))
        self.emit("file_edit", tool, path=path, result=f"{changed} lines changed", diff=diff[:20000])
        return f"Updated {path} ({changed} lines changed).", True

    def _t_write_file(self, path: str, content: str) -> tuple[str, bool]:
        return self._write(path, content, "write_file")

    def _t_edit_file(self, path: str, old_text: str, new_text: str) -> tuple[str, bool]:
        p = safe_join(self.workspace, path)
        if not p.is_file():
            self.emit("file_edit", "edit_file", path=path, result="file not found", ok=False)
            return f"File not found: {path}", False
        text = p.read_text(encoding="utf-8")
        n = text.count(old_text)
        if n != 1:
            self.emit("file_edit", "edit_file", path=path, result=f"old_text found {n} times", ok=False)
            return f"old_text must appear exactly once; found {n} times.", False
        return self._write(path, text.replace(old_text, new_text, 1), "edit_file")

    def _t_run_tests(self) -> tuple[str, bool]:
        self.emit("test_run", "run_tests", result="running visible tests")
        res = run_suite(self.workspace, "tests")
        if not res.ran:
            self.emit("test_failed", "run_tests", result="test run failed to start", ok=False)
            return "Tests could not run:\n" + res.stderr[-1500:], False
        for o in res.outcomes:
            self.emit("test_passed" if o.passed else "test_failed", "run_tests", symbol=o.name, result=o.message or "ok", ok=o.passed)
        summary = f"{res.passed}/{len(res.outcomes)} visible tests passed."
        fails = [f"- {o.name}: {o.message}" for o in res.outcomes if not o.passed]
        return summary + ("\n" + "\n".join(fails) if fails else ""), True

    def _t_submit(self, summary: str = "") -> tuple[str, bool]:
        self.submitted = True
        self.emit("submit", "submit", result=summary[:2000] or "submitted")
        return "Submitted.", True
