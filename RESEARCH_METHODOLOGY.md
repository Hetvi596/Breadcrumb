# Research methodology

## Hypothesis

AI coding agents may succeed on changes that touch one or two files but fail more often as the data path they must follow gets
longer and crosses more architectural layers. Breadcrumb is built to **test** this, not to assume it.

## Tasks

Field-propagation tasks on the demo repository: four fields (currency, channel, priority, gift_note) × four scopes.

| Scope | Layers verified | Required files |
|---|---|---|
| api_echo | API, validation | 2 |
| stored_internal | validation, business, database | 5 |
| persisted | API, validation, business, database | 5 |
| full | API, validation, business, database, reporting | 6 |

Each layer has its own hidden tests; an integration test checks end-to-end behaviour and scope boundaries (for example "the CSV export must not change").

## Certification gates

1. **Baseline validity**: the untouched repository's own tests pass.
2. **Task not already solved**: hidden tests for every required layer fail on the baseline.
3. **Reference correctness**: the reference patch passes every hidden test.
4. **Regression protection**: the repository's own tests pass on the reference.
5. **Negative mutation testing**: for each layer, a reference with that layer omitted must fail that layer's tests; plus weakened validation and a wrong default.
6. **Anti-cheating**: replacing the visible tests is detected and still fails the hidden tests; a hard-coded value passes under one seed but fails under another; hidden tests are absent from the workspace.
7. **Reproducibility**: the reference passes again under a second seed.

During development gate 5 rejected one task (`channel`, full scope): the hidden test could pick the default value, which a missing business layer would also produce. The template was changed to sample only non-default values, and all 16 tasks then certified. This is the gates doing their job.

## Controlled comparison

Task pairs are matched when they share field and category, required-file counts differ by at most one, and patch sizes differ by at most a factor of 1.6, while path length differs. Pairs are only created when such a match exists (12 for the demo). Insights reports each pair's success counts for the same agent and mode.

Controlled across runs: repository and baseline commit, tool surface, tool-call budget, token budget, model configuration and isolation. Graph-assisted mode adds only the data path and relationship list; never the reference patch or hidden tests.

## Reporting

- Success rates are reported with sample size and 95% Wilson intervals.
- Layer completion (`passed required layers / required layers × 100`), overall success (all layers + integration + regressions + no tampering), regression status, files missed, tool calls, duration and tokens are stored separately.
- **Fixture agents are excluded from research conclusions.** Their behaviour is fixed by design (the call-chain explorer follows the request handler one hop; the graph-guided fixture reads every mapped file), so their results show only that the pipeline works. The Insights page says so whenever no AI-model runs exist, and the hypothesis status stays "not enough AI-model runs" until at least five exist.

## Limitations and confounders

- One repository, one language, one task category: results will not generalise without more repositories.
- Path length and file count are correlated in most of the demo tasks; matched pairs reduce but do not remove this.
- Agent sampling is stochastic; repeat runs are needed for stable estimates.
- Hidden tests verify behaviour, not code quality.
