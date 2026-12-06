# Test report

Run on 2 December 2026, Windows 11, Python 3.14.2, Node 24.19, pnpm 10.34. Every result below comes from a command that was actually run.

## Summary

| Check | Command | Result |
|---|---|---|
| Backend unit, security and integration tests | `cd backend; .venv\Scripts\python -m pytest -q` | **25 passed** (2 min 19 s) |
| Backend static checks | `.venv\Scripts\python -m ruff check app tests` | **All checks passed** |
| Migrations | `alembic revision --autogenerate`, `alembic upgrade head` on an empty database, `alembic check` | **Applied; no drift** between models and migrations |
| Frontend lint | `pnpm lint` (ESLint, next/core-web-vitals + TypeScript rules) | **0 problems** |
| Frontend types | `pnpm typecheck` | **0 errors** |
| Frontend unit and component tests | `pnpm test` (Vitest + Testing Library) | **10 passed** |
| Production build | `pnpm build` (Next.js 15.5.29) | **Succeeded**, 10 routes |
| End-to-end | `npx playwright test` (desktop 1600×960 and Pixel 7) | **5 passed** (5 min 12 s) |

## Backend tests

- `test_unit.py` (21): layer classification (11 cases), Python parser symbols/calls/fields, syntax-error reporting, Tree-sitter JavaScript parsing, demo graph (call resolution, no false `payload.get` → repository links, field-flow edges, the 6-layer Order path), template references for all four scopes, seeded hidden tests covering every layer, path traversal blocked, ZIP slip rejected, ZIP expansion limit, Wilson interval.
- `test_integration.py` (4):
  - requests without or with a wrong token get 401;
  - a `file://` URL and a URL with shell metacharacters are rejected;
  - a malicious ZIP upload is rejected;
  - **full chain**: analysis (runtime tracing executed, >10 call edges verified) → 16 tasks generated → two tasks certified through all seven gates → three evaluation runs → the standard fixture fails the 5-layer task with a "never opened" diagnosis naming `shop/models.py` → the graph-guided fixture scores 100% → event sequence is contiguous and edit events carry diffs → no tampering flagged → replay endpoint → insights label fixture-only data → CSV export → a second user gets 404 for the first user's repository and run.

## End-to-end tests (Playwright)

1. **Full journey (15 steps)**: landing → enter workspace → load demo repository → wait for analysis and certification → Code Map with the Order data path → Task Lab showing a certified task and gate 7 → run an evaluation with the fixture explorer → layer results → open the replay → step and jump to the end → failure diagnosis → Insights → CSV export downloaded → **no console errors**.
2. Command Center renders the 3D Codebase Universe canvas and all five widgets; screenshot saved to `frontend/test-results/command-center.png`.
3. No horizontal overflow on any of the nine pages on desktop.
4. No horizontal overflow on any of the nine pages on a mobile viewport.
5. Keyboard: the first Tab stop is the "Skip to content" link.

## Demonstration data produced on this machine

- Demo analysis: 9 files, 6 layers, 26 of 48 static call edges confirmed at runtime (the rest are test-file calls and dataclass constructors, whose generated code is not traceable), 2 data paths.
- 16 tasks generated, **16 certified**.
- 32 fixture-agent runs (both fixtures on every task). These demonstrate the pipeline; they are **not** AI-model results:

| Fixture agent | 2 layers | 3 layers | 4 layers | 5 layers |
|---|---|---|---|---|
| Call-chain explorer (standard) | 4/4 | 0/4 | 0/4 | 0/4 |
| Graph-guided (graph-assisted) | 4/4 | 4/4 | 4/4 | 4/4 |

The pattern follows from how the fixtures are written (the explorer opens only the handler's direct dependencies), so it says nothing about AI agents.

## Defects found by testing and fixed

| Found by | Defect | Fix |
|---|---|---|
| Smoke test | Runtime tracer recorded Python internals (`<frozen ...>` frames resolved inside the repository path) | Skip synthetic filenames and site-packages |
| Smoke test | `payload.get()` resolved to `OrderRepository.get` | Same-class `self` resolution; builtin container methods ignored |
| Gate 5 (mutation testing) | Hidden tests could sample the default value, letting a missing business layer pass (`channel`, full) | Sample only non-default values; all 16 tasks then certified |
| Dev server | Framer Motion and `motion-dom` version mismatch broke the bundle | Aligned framer-motion 12.43 |
| Dev server | Google Fonts requests timed out | Self-hosted fonts via Fontsource |
| Install | Next.js 15.5.4 carries a published security advisory | Upgraded to 15.5.29 |
| Visual check | Code on the globe too large; globe cropped | 4096 px texture with smaller type; camera moved back |
| Visual check | Replay autoplay stopped before events loaded | Wait for events before ending playback |
| E2E | Busy API reset one polling request; ambiguous form labels | Poll tolerates transient errors; stable field IDs |

## Not executed here

- **Docker and Docker Compose**: Docker is not installed on this machine; the Dockerfiles and Compose file were written but not built.
- **GitHub Actions**: the workflow was written but not run.
- **Real AI providers**: the Claude (official SDK), OpenAI, Gemini and Ollama adapters were not exercised because no credentials are configured. No AI-model evaluation results exist yet.
- **PostgreSQL**: only SQLite was used.
- **Execution timeouts and workspace-escape attempts by a live agent**: guarded in code (`safe_join`, subprocess timeouts) and the traversal guard is unit-tested, but no adversarial agent was run.
- **Large-repository performance** and 60 FPS profiling of the globe were not measured.

## Acceptance audit

| Criterion | Status |
|---|---|
| Frontend, backend and database start | Met |
| Approved homepage closely reproduced; custom logo | Met (see `test-results/command-center.png`) |
| Interactive globe; code follows the curvature; data-driven interactions | Met |
| All pages accessible | Met (9 pages, overflow and keyboard checks) |
| Repository analysed; real code map; runtime evidence | Met for Python (demo); static only for untrusted imports without Docker |
| Multi-layer task generated and passing all gates | Met (16 of 16) |
| Agent or labelled demonstration adapter executes a task | Met (fixture agents); AI adapters untested |
| Independent hidden tests decide the score | Met |
| Replay reflects recorded operations; missed dependency diagnosed with evidence | Met |
| Insights derived from stored results | Met |
| Critical workflows covered by automated tests | Met |
| No blocking build errors; no misleading claims | Met |
| Reproducible from documented setup | Documented; Docker path unverified |
