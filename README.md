# Breadcrumb

**Every agent leaves a trace. We make it visible.** · Map. Test. Diagnose. Improve.

Breadcrumb analyses a real codebase, builds a dependency and data-flow graph (checked against runtime traces),
turns multi-layer data paths into certified coding tasks with hidden layer-by-layer tests, runs AI coding agents
on them in isolated workspaces, and replays every recorded operation to show exactly where an agent failed.

It was built for the Innodata AI Hackathon 2026, **Coding Task Factory** track.

**Continuing this project? Start with [HANDOFF.md](HANDOFF.md).**

## What is in this repository

| Path | Contents |
|---|---|
| `backend/` | FastAPI service: analysis engine, task factory, quality gates, agent runner, insights, API |
| `frontend/` | Next.js 15 app: landing page, Command Center with the 3D Codebase Universe, Code Map, Task Lab, Evaluations, Agent Replay, Insights, Repositories, Settings |
| `demo/shop-api/` | The bundled demonstration repository: a layered Python order service with its own tests |
| `docker-compose.yml` | Two-service deployment (API and web) |
| `.github/workflows/ci.yml` | Lint, type checks, tests, migration check and build |

Further documents: [ARCHITECTURE.md](ARCHITECTURE.md), [API_DOCUMENTATION.md](API_DOCUMENTATION.md), [DEMO_GUIDE.md](DEMO_GUIDE.md),
[SECURITY.md](SECURITY.md), [RESEARCH_METHODOLOGY.md](RESEARCH_METHODOLOGY.md), [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md), [TEST_REPORT.md](TEST_REPORT.md).

See [FEATURES_2026-12-05.md](FEATURES_2026-12-05.md) for the added local-team, custom-task, Git sync, sandbox and cost features and their setup limits.
See [CHANGELOG-2026-12-05.md](CHANGELOG-2026-12-05.md) for every change in the updated ZIP.

### Windows quick start

Extract the ZIP, open the `Breadcrumb` folder, and double-click `run-windows.bat`. It checks Python 3.12+, Node.js 22+, npm and Git; creates local environment files if missing; installs dependencies; restores the bundled demo on a fresh installation; applies migrations; builds the web app; then opens separate API and web server windows. Open `http://localhost:3000/command` when both servers are ready. Run `run-windows.bat --check` from a Command Prompt to check prerequisites only. To use local team accounts, edit `backend/.env` and `frontend/.env.local` as described in `FEATURES_2026-12-05.md` before launching.

## Requirements

- Python 3.12 or newer (developed on 3.14)
- Node.js 22 or newer and pnpm 10
- Git
- Optional: Docker for the Compose deployment and the separately enabled runner image. Installing Docker alone does not authorize imported code to execute.
- Optional: an API key for Anthropic, OpenAI or Gemini, or a local Ollama model

## Local setup

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python -m alembic upgrade head
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

In a second terminal:

```powershell
cd frontend
pnpm install
copy .env.example .env.local
pnpm dev
```

Open http://localhost:3000. API documentation (OpenAPI) is at http://localhost:8000/docs.

On macOS or Linux use `.venv/bin/python` and `cp` instead.

### Windows setup and navigation troubleshooting

If Windows denies pnpm's symlink creation, use the included npm lockfile:
`npm ci --legacy-peer-deps`, then `npm run build` and `npm start` from `frontend/`.
The explicit peer dependency for the test library is included. The legacy peer resolver
avoids an npm 10 resolver crash involving optional Vitest browser adapters.

Do not run a development server and a production build against the same `.next` folder.
The build configuration limits compiler workers to avoid Windows generated-directory races.
Navigation animations are optional: a slow or interrupted view transition falls back to
ordinary navigation without a framework error overlay.

## Offline demonstration

No credentials are needed. On the Repositories page (or the empty Command Center) choose **Load demo workspace**.
Breadcrumb then analyses `demo/shop-api`, generates 16 field-propagation tasks and certifies them through all seven quality gates
(about 3–6 minutes on a laptop). Two **fixture agents** can then be run from Evaluations. They are deterministic programs, not AI models,
and are labelled as such everywhere; they exist so the whole pipeline (workspace, tools, recording, verification, replay) can be demonstrated offline.
See [DEMO_GUIDE.md](DEMO_GUIDE.md) for a three-minute walkthrough.

## Real AI models

Set a key and a model in `backend/.env`, then restart the API:

| Provider | Variables |
|---|---|
| Claude (official `anthropic` SDK) | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (for example `claude-opus-5-5`) |
| OpenAI-compatible | `OPENAI_API_KEY`, `OPENAI_MODEL`, optional `OPENAI_BASE_URL` |
| Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Ollama | `OLLAMA_MODEL`, optional `OLLAMA_URL` |

The agent then appears in Evaluations and can run in standard or graph-assisted mode. For Claude models that support it,
the adapter enables the server-side refusal fallback (`fallbacks: "default"`), so a declined request is retried on a fallback model.

## Tests

```powershell
cd backend;  .venv\Scripts\python -m pytest -q          # unit, security and full-chain integration tests
cd backend;  .venv\Scripts\python -m ruff check app tests
cd frontend; pnpm lint; pnpm typecheck; pnpm test; pnpm build
cd frontend; npx playwright install chromium; pnpm e2e   # needs the API running on :8000
```

Results of the last run are in [TEST_REPORT.md](TEST_REPORT.md).

## Docker

```powershell
copy backend\.env.example backend\.env
docker compose up --build
```

The API container never receives the Docker socket; see [SECURITY.md](SECURITY.md) for what that means for execution.

## Project structure

```
backend/app/
  analysis/   parsers (Python AST, Tree-sitter JS/TS), layers, graph + data paths, runtime tracer, pipeline
  tasks/      field-propagation template, hidden-test generator, certification gates, engine, test runner
  agents/     tool surface, fixture agents, provider adapters, evaluation runner
  api.py      REST API (/api/v1), jobs.py background work, insights.py aggregation, sandbox.py isolation
frontend/src/
  app/        routes: / (landing) and (app)/command, code-map, task-lab, evaluations, replay, insights, repositories, settings
  components/ globe/ (3D Codebase Universe), Logo, TopNav, UI kit, code viewers
  lib/        API client, React Query hooks, workspace store
```
