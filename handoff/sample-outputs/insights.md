# Breadcrumb report: shop-api

Runs in scope: 33 (AI-model runs: 0, fixture runs: 33).

> No AI-model runs yet. Figures below come from deterministic fixture agents and demonstrate the pipeline only; they are not evidence about AI models.

## Success by path length

| Layers | Runs | Success rate | 95% CI | Mean layer score |
|---|---|---|---|---|
| 2 | 8 | 1.0 | [0.676, 1] | 100.0 |
| 3 | 8 | 0.5 | [0.215, 0.785] | 66.7 |
| 4 | 8 | 0.5 | [0.215, 0.785] | 62.5 |
| 5 | 9 | 0.444 | [0.189, 0.733] | 55.6 |

## Layer failure frequency

| Layer | Failures | Runs |
|---|---|---|
| api | 9 | 25 |
| validation | 0 | 33 |
| business | 13 | 25 |
| database | 13 | 25 |
| reporting | 5 | 9 |

## Matched pairs (similar size, different path length)

| Agent | Mode | Short path | Long path |
|---|---|---|---|
| Fixture · Call-chain explorer | standard | 0/1 | 0/2 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/2 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |
| Fixture · Call-chain explorer | standard | 0/1 | 0/1 |
| Fixture · Graph-guided | graph_assisted | 1/1 | 1/1 |

Hypothesis status: Not enough AI-model runs to assess the path-length hypothesis (need at least 5).

## Recommendations

- **Investigate the reporting layer**: It fails in 56% of 9 evaluated runs. shop/models.py is the required file agents miss most often.
- **Add cross-layer integration tests**: Only 26 of 48 static call edges were observed while running the test suite.
- **Make the data path explicit**: Document or simplify how data reaches shop/models.py, for example by naming the dependency in the calling layer.

## AI-readiness score: 75.0

Mean of the listed components, times 100. Components: share of files parsed without errors; share of static call edges confirmed at runtime; mean layer completion of the evaluation runs in scope (only when runs exist).
