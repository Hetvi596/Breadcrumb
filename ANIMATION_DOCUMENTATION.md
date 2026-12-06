# Animation documentation

Every animation respects `prefers-reduced-motion`: Framer Motion via `<MotionConfig reducedMotion="user">`, GSAP effects are skipped, the globe stops rotating and skips its staged reveal, and view transitions are disabled.

| # | Animation | Where | Tool | Behaviour |
|---|---|---|---|---|
| A | Cinematic entrance | Command Center, first visit per session | Framer Motion + R3F | Background arcs → logo checkpoints and pulse (TopNav) → title → globe rim, rings, grid, curved code → trail draws → checkpoints → connectors extend (3.0 s) → capsules → side widgets → bottom row. A "Skip intro" button ends it. Later visits render immediately. |
| B | Moving code | Globe | GLSL shader | Real repository source drawn to a 4096×2048 canvas, mapped on front and back spheres; UV offset scrolls slowly; alpha fades by view angle and towards the poles; the globe sways gently. |
| C | Travelling breadcrumbs | Globe | R3F `useFrame` | Three particles loop along the reached trail; each checkpoint's flare brightens as a particle passes it. The first particle draws the trail on entry. |
| D | Failure localisation | Globe, landing trail | R3F / SVG | The trail stops at the last reached checkpoint; a dashed red segment continues to the missed files; missed checkpoints show a red ring with a restrained repeating ripple and an ✕. |
| E | Orbital rings | Globe | R3F | Five rings beneath the globe rotate at different speeds and directions, with a slow opacity breathing. |
| F | Background arcs | All pages | GSAP | Two golden arcs; a short glint travels along each on a long, staggered loop; the glow breathes; pointer parallax via `gsap.quickTo`. |
| G | Widget → page transitions | Widgets, nav | View Transitions API | Each widget title and the destination page title share a `view-transition-name` (`vt-codemap-title`, `vt-evals-title`, ...), so the title morphs into the page heading while the rest cross-fades. Falls back to normal navigation where unsupported. |
| H | Landing → Command Center | Enter Workspace | CSS + View Transitions | A light sweep crosses the button, then the workspace opens as a golden circle expanding from the button while the landing page brightens and fades. |
| I | Pointer lighting | Widgets | CSS custom properties | A radial highlight follows the pointer along each widget's border; widgets never tilt. |
| J | Agent Replay | Replay page | Framer Motion + SVG | Playback of recorded events with play/pause, restart, step, scrub and speed; the trail grows per event, the current file pulses, and missed files turn red at the end. |
| — | Capsule hover | Command Center | SVG `animateMotion` | The capsule's connector brightens and a light pulse travels to the globe; other connectors dim; matching globe checkpoints highlight; a preview lists the layer's files. |
| — | Landing trail | Landing | Framer Motion + SVG | A pulse visits API → Validation → Business logic → Data access, then models.py turns red with a ripple (labelled "Illustration"). |
| — | Logo | Navigation, landing | Framer Motion + SVG | Trail draws, checkpoints light up in sequence, one pulse runs along the trail, underline draws, then it stays still. Once per session. |

Performance: the globe canvas uses an adaptive device-pixel ratio (1–1.75), pauses rendering when the tab is hidden, disposes its texture on change, and falls back to a 2D SVG when WebGL is unavailable. The globe is dynamically imported, so it does not block the rest of the page.
