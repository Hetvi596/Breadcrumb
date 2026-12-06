# Breadcrumb: project handoff

You are taking over a working project. Read this file first. It says what Breadcrumb is, what works, what is missing, and what to do next. Written 4 December 2026.

**The submission closes on 6 December 2026 at 11:59 PM IST.**

## 1. What Breadcrumb is

Breadcrumb is an entry for the Innodata Frontier AI Hackathon 2026, in the **Coding Task Factory** track. It does four things:

1. Maps a codebase and finds how data moves through it, for example API → validation → business logic → database → reports.
2. Turns those paths into coding tasks, such as "add a `currency` field to orders and carry it through every layer". Each task has a working reference solution and hidden tests for each layer. A task is certified only after passing seven quality gates.
3. Runs coding agents on the tasks and scores them layer by layer.
4. Replays every file the agent opened or edited, and shows the files it needed but never opened.

The question it is built to test is whether AI agents fail more often as the data path gets longer. **There is no answer yet, because no AI model has been run.**

## 2. Hackathon facts

Read from the public page, https://hack2skill.com/event/innodata, on 28 November 2026. Check it again before submitting.

| Item | Detail |
|---|---|
| Deadline | 6 December 2026, 11:59 PM IST, through the Participant Dashboard |
| After that | Shortlisting 7–14 December, mentor connect 15 December, finale 20 December in New Delhi |
| Submit | Source code, setup instructions, sample outputs, validation evidence, brief technical explanation |
| Judging | Working implementation 25%, accuracy and validation 25%, meaningful variation 20%, originality and engineering 15%, practical impact and clarity 15% |
| Team | 1–4 people, aged 18+, from India |
| AI credits | Finalists only |

**Unconfirmed, and the biggest risk:** the owner's original notes say the coding track uses a repository and task interface supplied by the organisers. The public page only says "an existing codebase". The owner has not yet said what their Participant Dashboard shows. Task generation currently works only on the bundled demo repository.

## 3. What to do next, in order

1. **Ask the owner to check the Participant Dashboard** for a supplied repository, a required task format, and the exact deliverables (video, slides, public repository). If a repository is required, adapting task generation to it comes before everything else here (section 7).
2. **Run at least one real AI model.** Put a key and model name in `backend/.env` (see `backend/.env.example`) and restart the API. The provider adapters have never been run, so start with one task. Then run all 16 tasks in both modes. Ask the owner before spending money on API calls.
3. **Put the project on GitHub.** The project folder is not a Git repository yet, but `demo/shop-api` contains its own `.git` folder. Delete that inner `.git` before the first commit. Otherwise GitHub stores an empty link and anyone who clones the project gets no demo. (Tested: with it deleted, a fresh clone passes all backend tests.)
4. **Write the submission material:** a brief technical explanation, plus a demo video if required. `DEMO_GUIDE.md` has a three-minute script. `handoff/sample-outputs/` has the 16 certified tasks with their gate results.
5. **Re-run the full tests** before submitting (section 6).

Lower priority: more task types than "add a field", and tasks on a second repository. Both would help the "meaningful variation" score.

## 4. Run it

You need Python 3.12+ (built on 3.14), Node 22+, pnpm 10 and Git. From the project folder in PowerShell:

```powershell
python handoff/restore_data.py      # optional: loads the saved tasks and runs
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

In a second terminal:

```powershell
cd frontend
copy .env.example .env.local
pnpm install
pnpm build
pnpm start
```

Open http://localhost:3000. On macOS or Linux, use `.venv/bin/python` and `cp`.

- **Saved data:** `restore_data.py` loads the demo project, its 16 certified tasks and 33 runs. It never overwrites an existing database. Without it, the app starts empty; choose **Load demo workspace** to rebuild the tasks in 3–6 minutes.
- **"Load demo workspace" on an existing project deletes its evaluation runs**, because it regenerates the tasks. The end-to-end test does this too. Copy `backend/data` first, with the API stopped.
- **No keys are included or needed** for the demo. `dev-local-token` is a local default, not a secret.

## 5. What works and what does not

| Area | State |
|---|---|
| Landing page, Command Center, Code Map, Task Lab, Evaluations, Agent Replay, Insights, Repositories, Settings | Working |
| Mapping the demo project, with call links checked against real test runs | Working |
| Task generation and certification | Working on the demo: 16 of 16 certified |
| Evaluations with the two fixture agents | Working. These are fixed scripts, **not AI**, and are labelled that way |
| New project from a public GitHub link | Working: tested with a small public repository |
| New project from a ZIP file | Built. The upload through the new form is untested |
| The owner's own or other imported projects | Mapped without being run. No certified tasks, no evaluations |
| Claude, OpenAI, Gemini and Ollama agents | Written, never run |
| Docker, Docker Compose, GitHub Actions, PostgreSQL | Written, never run |
| Private repositories | Not supported; use a ZIP |

**Saved results (fixture agents only):** the call-chain explorer solved 4 of 17 runs and the graph-guided agent 16 of 16. Their behaviour is programmed, so this shows that the pipeline works and nothing about AI models.

## 6. Tests

```powershell
cd backend;  .venv\Scripts\python -m pytest -q
cd backend;  .venv\Scripts\python -m ruff check app tests
cd frontend; pnpm lint; pnpm typecheck; pnpm test; pnpm build
cd frontend; npx playwright install chromium; pnpm e2e
```

Last results: on 4 December this package was unzipped into an empty folder on the same Windows PC and set up with the steps above. All 25 backend and 12 frontend tests passed, frontend lint, types and the production build were clean, and a fixture evaluation ran. The end-to-end suite last passed (11 tests) on 2 December, **before** the Command Center rework and the New project form. `pnpm e2e` needs the API running, and deletes saved runs as described above.

## 7. Where things are

| Path | What it is |
|---|---|
| `backend/app/analysis/` | Code parsing, dependency graph, data paths, runtime tracing |
| `backend/app/tasks/fieldprop.py` | The task template: fields (`SPECS`), scopes (`SCOPES`), reference solutions and hidden tests |
| `backend/app/tasks/engine.py`, `certify.py` | Task creation and matched pairs; the seven gates |
| `backend/app/agents/` | Agent tools and recording, fixture agents, AI provider adapters, scoring |
| `backend/app/api.py`, `models.py` | All API routes; database tables |
| `frontend/src/app/(app)/` | One folder per page. `command/page.tsx` is the home page |
| `frontend/src/components/globe/` | The 3D globe: `CodebaseUniverse.tsx` (scene), `codeTexture.ts` (the code on it) |
| `frontend/src/components/NewProject.tsx` | The New project form |
| `demo/shop-api/` | The demo repository |
| `handoff/briefs/` | The owner's original instructions, word for word |
| `handoff/references/` | The approved home page design and logo |
| `demo-tour/` | Screenshots of the pages |

More detail: `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `SECURITY.md`, `RESEARCH_METHODOLOGY.md`, `UI_DESIGN_SYSTEM.md`, `TEST_REPORT.md`. If one disagrees with this file, trust this file.

**To support another repository:** `fieldprop.py` edits specific lines in the demo's files (`ANCHORS`), and `supported()` checks that they are present. A new repository needs its own template providing the same pieces: the edits for each layer, the instruction text, the required files and the hidden tests. `engine.py`, `certify.py` and `fixture.py` currently refer to the field template directly. The repository must also be marked `trusted` before its code can run.

## 8. The owner's rules

- **Never invent results or research claims.** Label demo and fixture data clearly.
- Never run untrusted repository code on the host machine. Never expose secrets. Do not bypass security limits or permission prompts.
- Do not disable failing tests. Keep the existing backend and API working when changing the interface.
- The design must not look AI-generated or like a generic dashboard. Match `handoff/references/command-center-approved.jpg`: dark background, amber light, the globe in the centre.
- Do not reuse or repackage the owner's earlier project, Tessera (I/O signal mapping).
- The owner prefers short explanations in simple words.

The briefs in `handoff/briefs/` say "start building now". That work is done; use them as requirements, not as a fresh order. `02-concept-blueprint.md` uses the project's old name.

**Home page decisions made with the owner. Keep them:**

- Everything fits on one screen without scrolling on desktop.
- The whole globe is visible, with no cut-off top.
- Code and the gold trail go all the way round the globe.
- A red ✕ marks the first file the agent missed.
- No dark edges around the glowing dots.

## 9. Traps already hit

- **Globe glows** use light-only blending that never writes alpha. Texture-based glow planes bring back the dark squares.
- **Globe size:** the page is scaled with CSS (`FitToViewport`), so the Canvas needs `resize={{ offsetSize: true }}`.
- **Globe code not changing between projects:** the shader material needs `key={tex.uuid}`.
- **Buttons over the globe** need a higher `z-index`, or the canvas takes the click.
- **Data after analysis:** `useRefreshAfterAnalysis` reloads everything when mapping finishes. Without it, new projects look empty.
- **Screenshots:** animation pauses in a hidden tab. Use headless Playwright with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
- **Hidden tests** must sample non-default values. A default value lets a missing layer pass.
