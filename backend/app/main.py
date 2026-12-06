"""FastAPI application entry point."""
from __future__ import annotations

import logging
import os
import secrets
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from . import models as m
from .auth import hash_password
from .api import router
from .config import settings
from .db import Base, SessionLocal, engine
from .jobs import recover_interrupted

logging.basicConfig(level=os.environ.get("BREADCRUMB_LOG_LEVEL", "INFO"), format='{"ts":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}')

FIXTURE_AGENTS = [
    {"key": "fixture-explorer", "name": "Fixture · Call-chain explorer", "params": {"policy": "explorer", "mode": "standard"}},
    {"key": "fixture-graph", "name": "Fixture · Graph-guided", "params": {"policy": "graph", "mode": "graph_assisted"}},
]


def seed() -> None:
    Base.metadata.create_all(engine)  # migrations live in alembic/; create_all keeps fresh dev databases usable
    with SessionLocal() as db:
        if settings.team_mode:
            password = os.environ.get("BREADCRUMB_ADMIN_PASSWORD", "")
            if len(password) < 12:
                raise RuntimeError("Set BREADCRUMB_ADMIN_PASSWORD to at least 12 characters for team mode.")
            admin = db.scalar(select(m.User).where(m.User.name == "admin"))
            if admin is None:
                admin = m.User(name="admin", api_token=secrets.token_urlsafe(40))
                db.add(admin)
                db.flush()
            credential = db.get(m.UserCredential, admin.id)
            if credential is None:
                db.add(m.UserCredential(user_id=admin.id, password_hash=hash_password(password), is_admin=True))
        else:
            token = os.environ.get("BREADCRUMB_API_TOKEN") or "dev-local-token"
            user = db.scalar(select(m.User).where(m.User.name == "local"))
            if user is None:
                db.add(m.User(name="local", api_token=token))
            elif user.api_token != token:
                user.api_token = token
        for spec in FIXTURE_AGENTS:
            if not db.scalar(select(m.AgentConfig).where(m.AgentConfig.key == spec["key"])):
                db.add(m.AgentConfig(key=spec["key"], name=spec["name"], provider="fixture", model=None, is_ai_model=False, params=spec["params"]))
        for provider, st in settings.provider_status().items():
            key = f"{provider}-default"
            agent = db.scalar(select(m.AgentConfig).where(m.AgentConfig.key == key))
            label = {"anthropic": "Claude", "openai": "OpenAI", "gemini": "Gemini", "ollama": "Ollama"}[provider]
            if agent is None:
                db.add(m.AgentConfig(key=key, name=f"{label} ({st['model'] or 'not configured'})", provider=provider, model=st["model"], is_ai_model=True, params={}))
            elif agent.model != st["model"]:
                agent.model, agent.name = st["model"], f"{label} ({st['model'] or 'not configured'})"
        db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    seed()
    recover_interrupted()
    yield


app = FastAPI(title="Breadcrumb API", version="1.0.0", lifespan=lifespan,
              description="Maps codebases, generates certified coding tasks, runs AI coding agents in isolated workspaces and explains where they fail.")
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_credentials=False,
                   allow_methods=["GET", "POST", "DELETE"], allow_headers=["Authorization", "Content-Type"])
app.include_router(router)


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Invalid request.", "errors": [{"field": ".".join(str(p) for p in e["loc"]), "message": e["msg"]} for e in exc.errors()]})


@app.get("/")
def root():
    return {"name": "Breadcrumb API", "docs": "/docs", "health": "/api/v1/health"}
