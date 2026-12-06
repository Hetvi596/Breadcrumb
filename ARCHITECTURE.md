# Architecture

```
            ┌──────────────── Next.js frontend (React 19, R3F, React Flow)           ────────────────┐
            │ Landing · Command Center (3D globe) · Code Map · Task Lab · Evaluations · Replay · ...  │
            └──────────────┬───────────────── REST /api/v1 + Server-Sent Events ─────────────────────┘
                           │  bearer token, per-user scoping
┌──────────────────────────▼─────────────────────────────── FastAPI backend ──────────────────────────┐
│ api.py ── jobs.py (thread pools; state persisted in the database)                                    │
│   │                                                                                                  │
│   ├─ analysis/ parsers ─► graph (NetworkX multigraph) ─► trace_runner (subprocess) ─► verification   │
│   │                         └─► data paths (entity lifecycle across layers)                          │
│   ├─ tasks/  engine ─► fieldprop template (reference patch + hidden tests) ─► certify (7 gates)      │
│   │                     └─► matched pairs                                                            │
│   ├─ agents/ runner ─► ToolBox (recorded tools) ─► fixture agents | provider adapters               │
│   │                     └─► hidden-test verification ─► layer scores ─► diagnosis                    │
│   └─ insights.py (aggregation, Wilson intervals, readiness score, exports)                           │
│ sandbox.py: workspace copies, path guards, no-shell subprocesses, timeouts, safe unzip/clone          │
└──────────────┬───────────────────────────────────────────────────────────────────────────────────┬─┘
               │ SQLAlchemy 2 (SQLite by default, PostgreSQL by URL; Alembic migrations)             │
               ▼                                                                                     ▼
          breadcrumb.db                                           data/hidden (reference patches, hidden tests)
                                                                  data/workspaces (disposable copies)
```

## Pipeline

1. **Import.** Demo repository (trusted), public HTTPS Git clone (shallow, host allow-list) or ZIP upload (traversal, link and size checks).
2. **Static analysis.** Python files are parsed with `ast`; JavaScript and TypeScript with Tree-sitter. The parser emits symbols,
   imports, call sites and field references. `graph.py` resolves calls (imports, same-class `self`, method names with an ambiguity
   penalty, builtin container methods excluded), adds inheritance edges and **field-flow edges** anchored on model fields
   (attribute access, keyword arguments, dict keys, SQL strings). Every edge carries kind, confidence, provenance and evidence.
3. **Runtime verification.** For repositories allowed to execute, `trace_runner.py` runs the repository's own tests under
   `sys.setprofile` in a disposable workspace and records caller→callee pairs inside the repository. Static call edges observed
   at runtime become `runtime_verified`; runtime calls the static pass missed are added; ambiguous static guesses contradicted by
   runtime become `conflicting`; field-flow edges are `runtime_verified` only when the owning function executed. An edge not
   observed is never treated as nonexistent, only as `static_inferred`.
4. **Data paths.** For each model entity, the function in each architectural layer that touches the most entity fields is chosen,
   preferring call-linked nodes, giving paths such as `routes → schemas → services → repositories → models → reports`.
5. **Task generation.** For repositories matching the supported architecture, the field-propagation template produces tasks for
   four fields × four scopes (2–5 layers), each with a natural-language instruction, expected behaviour, required files and layers,
   a reference patch and seeded hidden tests per layer plus an integration test. Other repositories receive uncertifiable
   candidates derived from their real paths; no reference is invented.
6. **Certification.** Seven gates, all executed (see RESEARCH_METHODOLOGY.md). Only fully passing tasks are certified.
7. **Evaluation.** A run copies the repository into a fresh workspace and gives the agent seven tools. Each call is recorded as
   an `AgentEvent`. The final workspace is copied again, the hidden tests are added and run with a fresh random seed, and the
   baseline's own tests are run with protected files restored from the baseline. Layer scores, regression status, tampering
   flags, metrics and an evidence-based diagnosis are stored.
8. **Replay and insights.** The replay is reconstructed purely from stored events; insights aggregate stored runs only.

## Key decisions

| Decision | Reason |
|---|---|
| SQLite by default, SQLAlchemy + Alembic | Zero-setup laptops; the same code runs on PostgreSQL by changing `BREADCRUMB_DATABASE_URL`. |
| Thread pools instead of Redis + a queue | One less service to run; job state lives in the database so refreshes and restarts lose nothing (interrupted runs are marked failed on start-up). |
| Server-Sent Events | One-way progress streams; simpler than WebSockets and reconnect-friendly. |
| Process sandbox plus trust flag | Docker is not always available. Untrusted code is not executed without containers (see SECURITY.md). |
| Template-based reference generator | A reference that does not pass its tests is worthless; the template is tested by the gates on every task. |
| Deterministic fixture agents | The full pipeline can be shown without credentials; they are labelled everywhere and excluded from research claims. |
| GSAP only for the background curves | Framer Motion handles every other animation. |
| Monaco from its CDN loader | Avoids a heavy worker build; a plain highlighted viewer is shown while it loads or if it cannot load. |

## Frontend

- **Command Center**: React Three Fiber globe. Source code from the repository's data path is drawn onto a canvas in five
  columns that go all the way round, and mapped onto the sphere by a shader that fades by viewing angle and towards the poles. Latitude/longitude
  lines, a Fresnel rim, a billboarded golden circumference and orbital rings complete it. Checkpoints are the files on the data
  path, coloured by the latest run (green edited, amber visited, red required-but-never-opened). The trail is drawn progressively
  with a moving pulse; a dashed red segment marks where the run stopped. Rendering pauses when the tab is hidden; reduced motion
  disables rotation and the staged reveal; a 2D fallback is used without WebGL.
- **Code Map**: React Flow, files (or functions) in layer columns, edges styled by verification status, evidence panel per edge,
  Monaco source inspector, data-path highlighting.
- **Agent Replay**: SVG trail map built from recorded events with full playback controls and a comparison mode.
- State: TanStack Query for server state (polling only while work is in progress), Zustand for the selected repository.
