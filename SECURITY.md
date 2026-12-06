# Security

Every imported repository and every agent-generated patch is treated as untrusted.

## Execution model

| Situation | What runs |
|---|---|
| Bundled demo repository (`trusted`) | Tests, runtime tracing and agents run in the **process sandbox**: a fresh copy of the repository under `data/workspaces`, no shell, an environment stripped of credentials and proxy-broken for HTTP, a wall-clock timeout, output caps, and automatic clean-up. |
| Imported repository, Docker not available | **Static analysis only.** Runtime tracing and agent runs are refused with an explanation. |
| Imported repository, runner image and container execution enabled | Each Python trace or test command runs in a restricted container with no network and resource limits. This path requires validation on the deployment host. |
| Imported repository with `BREADCRUMB_ALLOW_UNTRUSTED_EXEC=true` | Runs in the process sandbox. Only use this on a disposable machine. |

The process sandbox is **not a security boundary against hostile code**; that is why it is only used for the trusted demo by default.
Container isolation requires `BREADCRUMB_CONTAINER_EXEC=true` and a locally built runner image. Each invocation uses a non-root user,
no network, CPU/memory/PID limits, a read-only root, and a disposable workspace mount. The Compose file does not mount the Docker socket;
container execution therefore requires a Docker daemon accessible to the backend host. This path was not exercised on the delivery machine.

## Controls in place

- **Path traversal**: every file access by an agent or the API goes through `safe_join`, which rejects absolute paths, drive letters, `..` and symlink escapes.
- **Archives**: ZIP uploads are size-capped (100 MB), file-count-capped, expansion-capped and rejected on traversal entries or symbolic links.
- **Cloning**: only `https://` URLs on github.com, gitlab.com or bitbucket.org; branch names are validated; `git` runs without a shell, with prompts disabled.
- **Command injection**: no `shell=True` anywhere; subprocess arguments are lists.
- **Secrets**: provider keys are read on the backend only; the frontend shows whether a provider is configured, never the value. File views and the globe redact lines that look like credentials and refuse `.env` files. Workspaces receive no credentials.
- **Hidden tests**: stored under `data/hidden`, never copied into an agent workspace; verification uses a separate copy. Gate 6 checks that they are absent from the workspace.
- **Evaluation tampering**: protected files (`tests/`, `pytest.ini`, `conftest.py`, packaging config) are fingerprinted before and after a run; regression tests always run with the baseline's copies; hidden test values are re-randomised per run so hard-coded answers fail.
- **Prompt injection**: agents are told repository text is data, not instructions; their tools cannot reach anything outside the workspace or the hidden tests.
- **Access control**: every API route requires a bearer token and scopes repositories, tasks and runs to their owner (cross-user access returns 404; covered by tests).
- **HTTP headers**: the web app sends `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`.

## Known limitations

- Default single-user mode still uses a development credential in `NEXT_PUBLIC_API_TOKEN`. Optional local team mode has password-based sign-in and expiring sessions, but needs TLS, throttling and session transport hardening before public deployment.
- Without containers, outbound network access from sandboxed processes is discouraged (proxy variables) but not blocked.
- Anti-cheating checks cover test/config tampering and value hard-coding. They cannot prove that every possible exploit is absent.
