"""Runtime configuration, read from environment variables (see .env.example)."""
from __future__ import annotations

import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


def _load_env_file(path: Path) -> None:
    """Minimal .env reader: KEY=VALUE lines, # comments. Real environment variables win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if key.strip() and value:
            os.environ.setdefault(key.strip(), value)


if not os.environ.get("BREADCRUMB_SKIP_DOTENV"):
    _load_env_file(BACKEND_DIR / ".env")


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


@dataclass(frozen=True)
class Settings:
    database_url: str = field(default_factory=lambda: _env("BREADCRUMB_DATABASE_URL", f"sqlite:///{(BACKEND_DIR / 'data' / 'breadcrumb.db').as_posix()}"))
    data_dir: Path = field(default_factory=lambda: Path(_env("BREADCRUMB_DATA_DIR", str(BACKEND_DIR / "data"))))
    demo_repo_dir: Path = field(default_factory=lambda: ROOT_DIR / "demo" / "shop-api")
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(o for o in _env("BREADCRUMB_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o))
    # Execution limits for untrusted-or-agent code
    exec_timeout_s: int = field(default_factory=lambda: int(_env("BREADCRUMB_EXEC_TIMEOUT", "60")))
    agent_max_tool_calls: int = field(default_factory=lambda: int(_env("BREADCRUMB_AGENT_MAX_TOOL_CALLS", "40")))
    agent_max_tokens: int = field(default_factory=lambda: int(_env("BREADCRUMB_AGENT_MAX_TOKENS", "120000")))
    # Optional USD per million tokens. Missing rates mean cost is unknown, not free.
    input_price_per_million: float | None = field(default_factory=lambda: float(v) if (v := _env("BREADCRUMB_INPUT_USD_PER_MILLION")) else None)
    output_price_per_million: float | None = field(default_factory=lambda: float(v) if (v := _env("BREADCRUMB_OUTPUT_USD_PER_MILLION")) else None)
    # Provider configuration. Model names come from the environment so nothing is hard-coded.
    anthropic_model: str = field(default_factory=lambda: _env("ANTHROPIC_MODEL"))
    openai_model: str = field(default_factory=lambda: _env("OPENAI_MODEL"))
    gemini_model: str = field(default_factory=lambda: _env("GEMINI_MODEL"))
    ollama_model: str = field(default_factory=lambda: _env("OLLAMA_MODEL"))
    ollama_url: str = field(default_factory=lambda: _env("OLLAMA_URL", "http://localhost:11434"))
    allow_untrusted_execution: bool = field(default_factory=lambda: _env("BREADCRUMB_ALLOW_UNTRUSTED_EXEC", "false").lower() == "true")
    team_mode: bool = field(default_factory=lambda: _env("BREADCRUMB_TEAM_MODE", "false").lower() == "true")
    container_exec: bool = field(default_factory=lambda: _env("BREADCRUMB_CONTAINER_EXEC", "false").lower() == "true")
    sandbox_image: str = field(default_factory=lambda: _env("BREADCRUMB_SANDBOX_IMAGE", "breadcrumb-runner:local"))

    @property
    def workspaces_dir(self) -> Path:
        return self.data_dir / "workspaces"

    @property
    def repos_dir(self) -> Path:
        return self.data_dir / "repos"

    @property
    def hidden_dir(self) -> Path:
        """Hidden tests and reference patches. Never copied into an agent workspace."""
        return self.data_dir / "hidden"

    @property
    def docker_available(self) -> bool:
        return shutil.which("docker") is not None

    def provider_status(self) -> dict[str, dict[str, object]]:
        def has(var: str) -> bool:
            return bool(os.environ.get(var))
        return {
            "anthropic": {"configured": has("ANTHROPIC_API_KEY") and bool(self.anthropic_model), "model": self.anthropic_model or None, "key_var": "ANTHROPIC_API_KEY", "model_var": "ANTHROPIC_MODEL"},
            "openai": {"configured": has("OPENAI_API_KEY") and bool(self.openai_model), "model": self.openai_model or None, "key_var": "OPENAI_API_KEY", "model_var": "OPENAI_MODEL"},
            "gemini": {"configured": has("GEMINI_API_KEY") and bool(self.gemini_model), "model": self.gemini_model or None, "key_var": "GEMINI_API_KEY", "model_var": "GEMINI_MODEL"},
            "ollama": {"configured": bool(self.ollama_model), "model": self.ollama_model or None, "key_var": None, "model_var": "OLLAMA_MODEL"},
        }


settings = Settings()
for d in (settings.data_dir, settings.workspaces_dir, settings.repos_dir, settings.hidden_dir):
    d.mkdir(parents=True, exist_ok=True)
