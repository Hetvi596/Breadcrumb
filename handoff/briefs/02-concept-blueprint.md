Concept: "Blueprint", a dataflow-aware task factory
Point it at any repo. It maps the architecture, then automatically creates coding tasks that need real understanding of how data moves through the system, and checks whether AI agents can solve them.
Pipeline

1. Map the repo. Parse it (tree-sitter works across languages) into a graph of modules, functions, calls and data paths. This is your original idea's engine.
2. Pick task sites. Use the graph to find interesting spots: long call chains, data that passes through 4+ files, shared utilities with many dependents.
3. Generate tasks. Each task type comes from the graph:
   * Propagation: "Add a `currency` field to Order and carry it through API, service, DB and report layers."
   * Break and fix: mutate a function deep in a chain, then ask the agent to find why an endpoint fails.
   * Impact analysis: "Change this function's signature and update every caller."
   * Comprehension: "Which modules does user input reach before it's saved?" The graph holds the true answer.
4. Verify automatically. Hidden tests decide pass or fail for code tasks, and the graph decides for comprehension tasks. Also confirm every task is solvable (a reference solution passes) and not trivial (the untouched repo fails).
5. Evaluate agents. Run Claude, GPT and others, then score results against graph features like hop count, number of files touched and fan-out.

Demo
Show the interactive architecture map, with task paths and agent failures overlaid in red. That shows clearly where agents break down, for example "success drops sharply beyond 3 file hops". Your visualisation survives as the explanation layer.
Why it scores well

* It's a factory: reusable on any repo, not hand-written tasks.
* Every answer is verified mechanically, which is what Innodata sells.
* Difficulty is controllable (you dial hop count up or down), so the benchmark doesn't saturate.
* It gives a clear research finding to present, not just a tool.

Scope tip: For the build phase, stick to 2 or 3 Python repos and 2 task types (propagation and break-and-fix). A tight, working, verified pipeline beats a broad unfinished one.

for this idea, can you suggest a few features we can add?
How can we make it unique and interesting?