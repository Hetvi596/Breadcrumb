# UI test report (redesign)

Run on 2 December 2026, before the 3 December Command Center changes (see HANDOFF.md), against the production build (`pnpm build` then `pnpm start`), backend on :8000.

| Check | Command | Result |
|---|---|---|
| Lint | `pnpm lint` | 0 problems |
| Types | `pnpm typecheck` | 0 errors |
| Unit and component tests | `pnpm test` | 10 passed |
| Production build | `pnpm build` | Succeeded |
| End-to-end and visual | `npx playwright test` | **11 passed** (7.3 min, after the page re-compositions) |

End-to-end coverage: full 15-step journey (landing → Enter Workspace → demo analysis → Code Map → Task Lab → evaluation → replay → insights → CSV export) with no console errors; Command Center renders the 3D canvas and all widgets; capsule hover preview and click to `/code-map?layer=api`; profile menu → Settings; Watch Demo → replay; keyboard skip link; compact mobile navigation; no horizontal overflow on all nine pages at desktop and mobile widths; console-error-free visual capture of every page at 1600×900 and of the landing page and Command Center at 1920×1080 and 1366×768.

## Visual comparison with the reference

Screenshots: `frontend/test-results/visual/*.png`. Compared by eye with the approved Command Center image (the globe and trail are animated, so a pixel diff is not meaningful).

| Area | Result |
|---|---|
| Navigation: logo, divider, evenly spaced items, filled amber active pill, bell and avatar only | Matches |
| WORKSPACE eyebrow, italic serif "Repository Overview", description | Matches |
| Repository and branch selectors top-right | Matches |
| Globe size and centring, curved real source code, golden rim, grid, trail, checkpoints, red failure marker, rings, CODEBASE UNIVERSE label | Matches in composition; trail shape follows the real data path rather than the mockup's drawn curve |
| Capsules: positions, pill shape, icons, titles, subtitles, curved connectors with lit endpoints | Matches |
| Code Map and Evaluations widgets at mid-height | Matches |
| Bottom row Task Lab / Agent Replay / Insights with 1 : 1.2 : 1 widths and reference inner content | Matches; the row is about 20 px taller than the mockup, so at 1600×900 its bottom edge sits slightly below the fold |
| Background golden arcs | Present on both sides, animated |

Issues found and fixed during verification: oversized globe text and glows; collapsed file tree; logo hydration mismatch (session check moved after mount); hydration mismatches on Suspense-wrapped pages (`useHydrated` gate); e2e locators for the new Enter Workspace button.

## Not verified

- Frame rate was not profiled; the browser pane used here throttles hidden tabs, and headless Chromium renders WebGL in software.
- View-transition morphs were exercised by navigation tests but not frame-captured.
- Safari and Firefox (no View Transitions in some versions) were not tested; they fall back to normal navigation by design.

## Page re-compositions (second pass)

| Page | New composition | Verified |
|---|---|---|
| Code Map | Toolbar of layer capsules and filters; full-height graph stage with glowing path nodes, floating Data paths card, legend, and a slide-in inspector for source and edge evidence | Screenshot; journey test selects a path and renders nodes |
| Task Lab | Task rail grouped by path length with depth meters; task sheet with the seven gates drawn as a certification trail (click a checkpoint for its evidence); reference patch, required layers, hidden-test names only, matched pairs | Screenshot; journey test asserts "Certification trail: 7 of 7 gates passed" |
| Evaluations | Four-step launch console (task, agent, mode, launch); live run with a pipeline trail driven by the backend stage, terminal-style SSE log, per-layer result orbs and diagnosis; filterable history with per-layer bars | Screenshot; journey test runs an evaluation to completion |
| Insights | Report header with an animated AI-readiness gauge and its formula; path-length columns with 95% interval whiskers and sample sizes; standard vs graph-assisted bars; layer failure strip; hotspots; matched pairs; recommendation cards (Recharts removed, page JS 104 kB → 10 kB) | Screenshot; journey test exports CSV |

Fixed during this pass: gate labels clipped at the top of the trail; chart scaling with a single data bucket; Data paths card covering the first column; a console error from an animated SVG line without an initial value.
