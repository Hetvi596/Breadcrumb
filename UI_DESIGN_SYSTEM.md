# UI design system: Obsidian & Amber

Derived from the approved Command Center reference and the approved logo. Tokens live in `frontend/src/app/globals.css` (`@theme`).

## Colour

| Token | Value | Use |
|---|---|---|
| `obsidian` | #0D0A07 | Page background |
| `night` | #15100B | Secondary background, inputs |
| `ember` | #21170F | Widget surface |
| `raised` | #302013 | Elevated surface inside widgets (chips, stat boxes) |
| `amber` | #FFB52E | Primary accent, active trail, links |
| `gold` | #FFD36B | Highlights, hover state, lit endpoints |
| `amber-deep` | #B97519 | Gradient ends, dark amber |
| `champagne` | #F5D394 | Icons, secondary headings |
| `ivory` | #FFF4E5 | Primary text |
| `mute` | #C5BAAC | Secondary text |
| `faint` | #8C8073 | Tertiary text |
| `line` | #49351F | Borders |
| `ok` / `bad` | #57B965 / #EF4444 | Verified success / genuine failure only |

Illumination is reserved: the active nav pill, primary buttons, the execution trail, important checkpoints, connector endpoints and the selected element glow. Everything else uses hairline amber borders.

## Typography

| Role | Face | Notes |
|---|---|---|
| Brand wordmark, page titles | Cormorant Garamond 600–700 *italic* | "Repository Overview", page H1s |
| Widget titles | Cormorant Garamond 700 upright | Matches the reference's upright serif widget titles |
| Navigation, buttons, labels, metadata | Barlow Semi Condensed 500–600 | Eyebrows are uppercase with tracking (e.g. WORKSPACE) |
| Body text | Barlow 400–500 | |
| Source code (globe, viewers, diffs) | JetBrains Mono 400–500 | Never used for prose |

All fonts are self-hosted through Fontsource, so the app renders identically offline.

## Components

- **`.widget`** — layered surface (radial amber light in the top-left corner over a vertical ember gradient), 1px amber hairline, inner top highlight, soft amber halo. Used by every panel.
- **`.icon-orb`** — round gold gradient badge for widget icons and the avatar.
- **`.nav-active`** — filled amber pill with glow for the current page.
- **`.capsule-ref`** — pill capsules around the globe: dark translucent fill, amber border, brighter on hover or selection.
- **Panel / PanelHeader** (`components/ui/kit.tsx`) — widget shell with pointer-following border light, icon orb, serif title, condensed subtitle, circular arrow link.
- **AmbientCurves** — the golden light arcs behind every page.
- **TransitionLink** — navigation with shared-element view transitions.
- **Logo** — SVG mark (curved trail, seven checkpoints growing toward the present) and italic wordmark with curved underline; favicon in `public/favicon.svg`.

## Layout

The Command Center reproduces the reference at ≥1280px with a 540px stage, laid out at 1552px and scaled to fit one screen (`FitToViewport`): title top-left, repository/branch selectors top-right, a 720×560 globe canvas centred, five capsules placed at the reference's relative positions with curved connectors, Code Map (22% wide) and Evaluations (21%) at mid-height, and a bottom row of Task Lab, Agent Replay and Insights in a 1 : 1.2 : 1 ratio. Below 1280px the stage reflows into a vertical stack with the capsules as a centred row; below 1024px the navigation collapses into a menu.
