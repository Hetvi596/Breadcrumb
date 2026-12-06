# API

Base URL `http://localhost:8000/api/v1`. Interactive OpenAPI documentation: `http://localhost:8000/docs`.

Every request needs `Authorization: Bearer <token>` (`BREADCRUMB_API_TOKEN`, default `dev-local-token`). For `EventSource`,
which cannot set headers, `?token=` is accepted. Errors return `{"detail": "..."}` with a meaningful status; validation errors
return 422 with a list of fields.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness and isolation mode (no token needed) |
| GET | `/settings` | Provider configuration (no secrets), limits, isolation |
| POST | `/demo/load` | Create or re-analyse the demo workspace |
| GET, POST | `/repos` | List repositories; connect a public HTTPS Git repository `{url, branch?, name?}` |
| POST | `/repos/upload` | Upload a `.zip` (multipart field `file`, optional `name`) |
| GET, DELETE | `/repos/{id}` | Details with branches and analysis history; remove |
| POST | `/repos/{id}/analyze` | Re-run analysis, task generation and certification |
| POST | `/repos/{id}/branch` | Select and pin a branch `{branch}` |
| GET | `/repos/{id}/tree` | Analysed files with layers |
| GET | `/repos/{id}/file?path=` | Redacted source of one file |
| GET | `/repos/{id}/graph` | Code graph. Query: `level=file|symbol`, `layer`, `kind`, `verification`, `q`, `include_tests` |
| GET | `/edges?ids=1,2` | Edge evidence, provenance and verification |
| GET | `/repos/{id}/symbols?path=` | Symbols in a file |
| GET | `/repos/{id}/paths` | Discovered data paths |
| GET | `/repos/{id}/overview` | Everything the Command Center shows |
| GET | `/tasks?repo_id=&status=` | Tasks |
| GET | `/tasks/{id}` | Task with gates, reference patch and hidden test names |
| POST | `/tasks/generate` | Regenerate tasks `{repo_id}` |
| POST | `/tasks/{id}/certify` | Re-run the seven gates |
| GET | `/task-pairs?repo_id=` | Matched pairs and their criteria |
| GET | `/agents` | Agent configurations and availability |
| POST | `/evaluations` | Start a run `{task_id, agent_id, mode: standard|graph_assisted}` |
| GET | `/evaluations` | Paginated runs. Query: `repo_id`, `task_id`, `agent_id`, `status`, `mode`, `page`, `page_size` |
| GET | `/evaluations/{id}` | Run with layers, tests, metrics and diagnosis |
| POST | `/evaluations/{id}/cancel` | Cancel a queued or running run |
| GET | `/evaluations/{id}/events` | Recorded events (replay) |
| GET | `/evaluations/{id}/events/{event_id}/diff` | Unified diff of an edit event |
| GET | `/evaluations/{id}/stream` | Server-Sent Events: `agent_event`, `status`, `complete` |
| GET | `/compare?a=&b=` | Two runs with their events |
| GET | `/insights?repo_id=&include_fixture=` | Aggregated insights |
| GET | `/insights/export?format=json|csv|md` | Export |

Long-running work (analysis, certification, evaluation) returns immediately and continues in background workers.
