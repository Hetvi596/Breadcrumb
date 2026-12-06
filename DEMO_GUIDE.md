# Demo guide (three minutes)

Before the demo: start both servers (README), open http://localhost:3000/repositories, choose **Load demo workspace** and
wait until it shows 16 certified tasks. Queue a few fixture runs (or real model runs if keys are configured) so Insights has data.

| Time | Screen | What to show and say |
|---|---|---|
| 0:00 | Landing | "Every change leaves a trail. See where agents lose it." Hover the trail preview: red checkpoints are required files the agent never opened. |
| 0:20 | Command Center | Watch the intro, then the globe: real source from the repository wraps the sphere; the amber trail is the Order data path; checkpoints are coloured by the latest run. Click a capsule (Reports) to highlight its layer, click a red checkpoint to inspect the file. |
| 0:50 | Code Map | Choose "Order lifecycle". Green edges were observed at runtime; dashed amber ones are static only. Click an edge: the evidence panel shows the source line and the runtime count. |
| 1:15 | Task Lab | Open "Add currency to orders (full)": instruction, required layers, reference patch, hidden test names and all seven gates with their evidence. Mention the task gate 5 once rejected and how the template was fixed. |
| 1:40 | Evaluations | Start a run (fixture explorer, or Claude if configured). Stages and the live log stream in. Result: layer bars from hidden tests. |
| 2:10 | Agent Replay | Press play. The orange trail follows the actual reads and edits; at the end `models.py`, `db.py` and `reports.py` turn red. The diagnosis names the files never opened and the failing tests. Compare with the graph-guided run. |
| 2:40 | Insights | Success by path length with intervals, matched pairs, hotspots, readiness score. Point out the banner: fixture results demonstrate the pipeline and are not AI evidence. Export the report. |

Honesty points to make: fixture agents are not AI; no research finding is claimed without AI-model runs; untrusted repositories are analysed statically unless containers are available.
