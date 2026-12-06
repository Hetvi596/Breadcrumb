"""Database schema. Every table carries timestamps; heavy artefacts (patches, hidden tests) live on disk
under data/hidden and are referenced by path, never copied into agent workspaces."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    api_token: Mapped[str] = mapped_column(String(80), unique=True, index=True)


class UserCredential(Base):
    __tablename__ = "user_credentials"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)


class ApiSession(Base):
    __tablename__ = "api_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RepositoryMember(Base):
    __tablename__ = "repository_members"
    __table_args__ = (UniqueConstraint("repository_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class Repository(TimestampMixin, Base):
    __tablename__ = "repositories"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(20))  # demo | github | zip | local
    url: Mapped[str | None] = mapped_column(String(500))
    local_path: Mapped[str] = mapped_column(String(500))
    trusted: Mapped[bool] = mapped_column(Boolean, default=False)  # only trusted repos may execute code without containers
    default_branch: Mapped[str] = mapped_column(String(120), default="main")
    languages: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(30), default="imported")
    snapshots: Mapped[list[CommitSnapshot]] = relationship(back_populates="repository", cascade="all, delete-orphan")
    analyses: Mapped[list[AnalysisRun]] = relationship(back_populates="repository", cascade="all, delete-orphan")


class Branch(TimestampMixin, Base):
    __tablename__ = "branches"
    __table_args__ = (UniqueConstraint("repository_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    head_commit: Mapped[str | None] = mapped_column(String(64))


class CommitSnapshot(TimestampMixin, Base):
    __tablename__ = "commit_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    branch: Mapped[str] = mapped_column(String(120))
    commit: Mapped[str] = mapped_column(String(64), index=True)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    repository: Mapped[Repository] = relationship(back_populates="snapshots")


class AnalysisRun(TimestampMixin, Base):
    __tablename__ = "analysis_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("commit_snapshots.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(30), default="queued")  # queued | running | done | failed
    stage: Mapped[str] = mapped_column(String(60), default="")
    stats: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str | None] = mapped_column(Text)
    repository: Mapped[Repository] = relationship(back_populates="analyses")
    files: Mapped[list[CodeFile]] = relationship(cascade="all, delete-orphan")


class CodeFile(Base):
    __tablename__ = "code_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    path: Mapped[str] = mapped_column(String(500))
    language: Mapped[str] = mapped_column(String(30))
    layer: Mapped[str] = mapped_column(String(30))
    lines: Mapped[int] = mapped_column(Integer, default=0)
    parse_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    parse_error: Mapped[str | None] = mapped_column(Text)


class CodeSymbol(Base):
    __tablename__ = "code_symbols"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    node_id: Mapped[str] = mapped_column(String(500), index=True)
    file_path: Mapped[str] = mapped_column(String(500))
    name: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(30))  # module | class | function | method | endpoint | field
    language: Mapped[str] = mapped_column(String(30))
    layer: Mapped[str] = mapped_column(String(30))
    line_start: Mapped[int] = mapped_column(Integer, default=0)
    line_end: Mapped[int] = mapped_column(Integer, default=0)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class DependencyEdge(Base):
    __tablename__ = "dependency_edges"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(500), index=True)
    target: Mapped[str] = mapped_column(String(500), index=True)
    kind: Mapped[str] = mapped_column(String(30))  # import | call | inherits | reads | writes | field_flow
    is_data_flow: Mapped[bool] = mapped_column(Boolean, default=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.5)
    provenance: Mapped[str] = mapped_column(String(30), default="static")
    verification: Mapped[str] = mapped_column(String(30), default="static_inferred")  # runtime_verified | static_inferred | unverified | conflicting
    evidence: Mapped[list] = mapped_column(JSON, default=list)


class RuntimeEvidence(Base):
    __tablename__ = "runtime_evidence"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    caller: Mapped[str] = mapped_column(String(500))
    callee: Mapped[str] = mapped_column(String(500))
    count: Mapped[int] = mapped_column(Integer, default=1)
    test_id: Mapped[str] = mapped_column(String(300))


class DataPath(Base):
    __tablename__ = "data_paths"
    id: Mapped[int] = mapped_column(primary_key=True)
    analysis_id: Mapped[int] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    entity: Mapped[str] = mapped_column(String(200))
    nodes: Mapped[list] = mapped_column(JSON, default=list)  # ordered node ids
    files: Mapped[list] = mapped_column(JSON, default=list)
    layers: Mapped[list] = mapped_column(JSON, default=list)
    support: Mapped[str] = mapped_column(String(30))  # runtime_verified | static_inferred | mixed
    score: Mapped[float] = mapped_column(Float, default=0.0)


class Task(TimestampMixin, Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"), index=True)
    analysis_id: Mapped[int | None] = mapped_column(ForeignKey("analysis_runs.id", ondelete="SET NULL"))
    data_path_id: Mapped[int | None] = mapped_column(ForeignKey("data_paths.id", ondelete="SET NULL"))
    baseline_commit: Mapped[str] = mapped_column(String(64))
    category: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(300))
    instruction: Mapped[str] = mapped_column(Text)
    expected_behavior: Mapped[list] = mapped_column(JSON, default=list)
    required_files: Mapped[list] = mapped_column(JSON, default=list)
    required_layers: Mapped[list] = mapped_column(JSON, default=list)
    expected_path: Mapped[list] = mapped_column(JSON, default=list)
    path_length: Mapped[int] = mapped_column(Integer, default=0)
    patch_lines: Mapped[int] = mapped_column(Integer, default=0)
    difficulty: Mapped[str] = mapped_column(String(20), default="medium")
    spec: Mapped[dict] = mapped_column(JSON, default=dict)
    reference_dir: Mapped[str | None] = mapped_column(String(500))  # under data/hidden
    hidden_tests_dir: Mapped[str | None] = mapped_column(String(500))  # under data/hidden
    status: Mapped[str] = mapped_column(String(20), default="candidate")  # candidate | certified | rejected
    generator: Mapped[str] = mapped_column(String(40), default="template")
    gates: Mapped[list[QualityGateResult]] = relationship(cascade="all, delete-orphan", order_by="QualityGateResult.order")


class QualityGateResult(Base):
    __tablename__ = "quality_gate_results"
    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    order: Mapped[int] = mapped_column(Integer)
    gate: Mapped[str] = mapped_column(String(60))
    passed: Mapped[bool] = mapped_column(Boolean)
    detail: Mapped[str] = mapped_column(Text, default="")
    evidence: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TaskPair(Base):
    __tablename__ = "task_pairs"
    id: Mapped[int] = mapped_column(primary_key=True)
    short_task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    long_task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"))
    criteria: Mapped[dict] = mapped_column(JSON, default=dict)


class AgentConfig(TimestampMixin, Base):
    __tablename__ = "agent_configs"
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    provider: Mapped[str] = mapped_column(String(30))  # fixture | anthropic | openai | gemini | ollama
    model: Mapped[str | None] = mapped_column(String(120))
    is_ai_model: Mapped[bool] = mapped_column(Boolean, default=True)
    params: Mapped[dict] = mapped_column(JSON, default=dict)


class EvaluationRun(TimestampMixin, Base):
    __tablename__ = "evaluation_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("agent_configs.id", ondelete="CASCADE"))
    mode: Mapped[str] = mapped_column(String(20))  # standard | graph_assisted
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued | running | done | failed | cancelled
    stage: Mapped[str] = mapped_column(String(60), default="")
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    success: Mapped[bool | None] = mapped_column(Boolean)
    layer_score: Mapped[float | None] = mapped_column(Float)
    regression_ok: Mapped[bool | None] = mapped_column(Boolean)
    tampering: Mapped[list] = mapped_column(JSON, default=list)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)
    diagnosis: Mapped[list] = mapped_column(JSON, default=list)
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    events: Mapped[list[AgentEvent]] = relationship(cascade="all, delete-orphan", order_by="AgentEvent.seq")
    layers: Mapped[list[LayerResult]] = relationship(cascade="all, delete-orphan")
    tests: Mapped[list[TestResult]] = relationship(cascade="all, delete-orphan")


class AgentEvent(Base):
    __tablename__ = "agent_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("evaluation_runs.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    action: Mapped[str] = mapped_column(String(30))  # file_list | file_read | search | file_edit | command | test_run | test_passed | test_failed | submit | message
    tool: Mapped[str] = mapped_column(String(40))
    path: Mapped[str | None] = mapped_column(String(500))
    symbol: Mapped[str | None] = mapped_column(String(300))
    result: Mapped[str] = mapped_column(Text, default="")
    ok: Mapped[bool] = mapped_column(Boolean, default=True)
    diff: Mapped[str | None] = mapped_column(Text)


class LayerResult(Base):
    __tablename__ = "layer_results"
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("evaluation_runs.id", ondelete="CASCADE"), index=True)
    layer: Mapped[str] = mapped_column(String(30))
    passed: Mapped[bool] = mapped_column(Boolean)
    tests_passed: Mapped[int] = mapped_column(Integer, default=0)
    tests_total: Mapped[int] = mapped_column(Integer, default=0)
    files: Mapped[list] = mapped_column(JSON, default=list)


class TestResult(Base):
    __tablename__ = "test_results"
    __test__ = False  # stop pytest collecting this ORM class
    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("evaluation_runs.id", ondelete="CASCADE"), index=True)
    suite: Mapped[str] = mapped_column(String(30))  # hidden_layer | hidden_integration | regression
    name: Mapped[str] = mapped_column(String(300))
    layer: Mapped[str | None] = mapped_column(String(30))
    passed: Mapped[bool] = mapped_column(Boolean)
    message: Mapped[str] = mapped_column(Text, default="")


class AppSetting(Base):
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
