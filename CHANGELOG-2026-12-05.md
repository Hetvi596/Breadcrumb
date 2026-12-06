# Changes made on 5 December 2026

This is the change log for `Breadcrumb-updated.zip`, based on the supplied `Breadcrumb-final.zip`.

## Functionality

- Added optional local team mode: password sign-in, seven-day sessions, administrator-created users, password changes that revoke sessions, project membership, and owner-only project changes. Added a database migration and browser pages for sign-in and account management.
- Added GitHub token authentication for private clones. The token stays in the backend environment. Added **Sync latest** and branch selection for GitHub projects.
- Preserved past tasks and evaluation runs when a repository is reanalysed or synced. Current task lists now select the latest completed analysis, and evaluations cannot start against an older version.
- Added manual custom Python tasks. Project owners supply instructions, changed source files, layer mappings, and hidden pytest tests. The task passes through baseline, reference, regression, omission, integrity, and repeatability checks before certification.
- Added an optional Docker runner with network and resource restrictions. Imported code executes only when the runner image and daemon are ready, unless the existing explicit unsafe override is enabled. The runner image definition is `backend/Dockerfile.runner`.
- Added configurable token-based model cost estimates to evaluation results, Insights and CSV export.
- Repaired the frontend package lockfiles and moved pnpm overrides to `frontend/pnpm-workspace.yaml`. Set one compiler worker to make Windows builds more reliable.

## Verification

- Backend: 35 tests passed; Ruff passed.
- Frontend: 15 tests passed; ESLint, TypeScript and production build passed.
- Database: clean SQLite migration reached the new revision.
- Dependencies: npm audit reported zero known vulnerabilities; npm install dry run and pnpm frozen lockfile check passed.
- Browser: ten routes rendered; the demo certified 16 tasks, a fixture evaluation completed and Insights loaded. A separate browser check passed administrator and member sign-in, account creation and sign-out.
- The archive was integrity checked after packaging.

## Limits

- No paid provider call was made, as requested. Real model performance remains unmeasured.
- Docker was unavailable on the delivery machine, so container execution needs validation on the target host.
- Private GitHub cloning was tested for credential handling but not against a live private repository.
- Custom tasks are authored manually. Automatic reference and test generation for arbitrary repositories remains future work.
- Team mode is for a trusted local installation. Public deployment still needs TLS, login throttling, recovery and hardened session transport.

See `FEATURES_2026-12-05.md` for setup details and `run-windows.bat` for the Windows launcher.
