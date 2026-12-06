# Development status

Last updated: 2 December 2026. Later work is listed in HANDOFF.md.

## Phases

| # | Phase | Status |
|---|---|---|
| 1 | Foundation: FastAPI, SQLAlchemy, Alembic, Next.js 15, pinned dependencies and lockfiles | Done |
| 2 | Design system and branding: Obsidian and Amber tokens, Cormorant/Barlow/JetBrains Mono (self-hosted), SVG logo, favicon | Done |
| 3 | Landing page and Command Center with the 3D Codebase Universe | Done |
| 4 | Repository analysis: import (demo, public Git, ZIP), parsing, graph, data paths, persistence | Done |
| 5 | Runtime verification for executable repositories | Done (trusted repositories; see limitations) |
| 6 | Code Map workspace | Done |
| 7 | Task generation, reference patches, hidden tests, seven gates, mutation testing, matched pairs | Done for the supported architecture |
| 8 | Agent engine: tools, recording, fixture agents, Claude/OpenAI/Gemini/Ollama adapters, standard and graph-assisted modes | Done; AI adapters not exercised (no credentials on this machine) |
| 9 | Evaluations, layer scoring, live progress (SSE), history, comparison | Done |
| 10 | Agent Replay with playback, diffs, diagnosis and comparison | Done |
| 11 | Insights and exports (JSON, CSV, Markdown) | Done |
| 12 | Integration and polish | Done |
| 13 | Testing | See TEST_REPORT.md |
| 14 | Deployment preparation: Dockerfiles, Compose, CI, env templates, docs | Written; Docker and CI not executed here |
| 15 | Acceptance audit | See the bottom of TEST_REPORT.md |

## Architectural decisions

See ARCHITECTURE.md ("Key decisions"). In short: SQLite by default (PostgreSQL by URL), thread pools instead of Redis,
Server-Sent Events, a process sandbox restricted to trusted repositories when Docker is absent, a template reference generator
validated by the gates, deterministic fixture agents for offline demos, Framer Motion (GSAP only for the background curves).

## Known limitations and pending work

- **Isolation**: per-run containers are not implemented. Without Docker, imported repositories are analysed statically only.
- **Reference generation** exists only for the routes → schemas → services → repositories → models/db → reports architecture.
  Other repositories get real data paths and uncertifiable task candidates, never invented references.
- **Languages**: Python is fully supported (AST plus runtime tracing). JavaScript and TypeScript are parsed with the Tree-sitter
  JavaScript grammar; TypeScript-only syntax is reported as a partial parse. Java files are counted but not parsed.
- **Private repositories** are not supported (no credential storage).
- **Branch selection** records and pins the branch; analysing another branch requires re-importing that branch.
- **AI-model evaluations** have not been run on this machine because no API keys are configured, so no research finding exists yet.
  All stored results come from the fixture agents and are labelled as such.
- **Cost estimates** are not computed (`cost_usd` is null); token counts are recorded when the provider returns them.
- **Shared-element transitions** are limited to the navigation highlight and staged entrances; widgets do not morph into pages.
- **Monaco** loads from its CDN; offline it falls back to the built-in highlighted viewer.
- The Command Center hides the floating layer capsules below the `md` breakpoint (they reappear as the layer list in Code Map).

## Test results

See TEST_REPORT.md.
