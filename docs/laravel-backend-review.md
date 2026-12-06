# LifeOS backend migration review

Baseline: `cae6873`. This is a separate, test-only Laravel runtime, not a production cutover. One pull request contains the migration; commits within it isolate reviewable changes. Existing public browser paths, static UI, MCP tool definitions and MySQL tables stay stable.

## Contract inventory

| Boundary | Current behavior to preserve |
| --- | --- |
| Login, logout, browser routes | Local-only redirects, active-account check and credential fingerprint, regenerated sessions, throttling by client address, private browser assets and response headers. A test-runtime cutover can require one fresh browser login; it must not change existing passwords. |
| Browser JSON | `state.php`, `users.php`, `credentials.php`, `habittify/api.php`, `kanban.php`, `finance-obligations.php`, `notepad-history.php`, `mail.php`, `weather.php`, and `attachments.php`. Verify routes, status/error shapes, body and upload limits, no-store responses, CSRF, revision conflicts and transactional multi-document edits. |
| Bearer API + MCP | Separate operator bearer token, explicit active-account binding, stable `/api/v1` methods and shapes, private Notes gating, no inherited browser authentication. MCP still calls only the public HTTP contract. |
| Persistence | MySQL/MariaDB 8+/10.4+, dedicated habit tables, scoped JSON state with SHA-256 revisions and locks, immutable Notepad revisions, credential hashes, and per-account encrypted integration secrets. Avoid an ORM rewrite or data rewrite in this PR. Keep attachment volume location and encryption key in any future deployment. |
| External adapters | Mail/IMAP, AI summaries, weather, local disk, and the CLI digest. Preserve server-side secrets and same-origin use. CI should stub external web services instead of making network calls. |

## Architecture and gates

Use Laravel at the HTTP boundary (explicit routes, middleware, request/response objects, server-side sessions). Keep tested domain operations and storage invariants framework-independent. Bridge account identity only within the authenticated request scope and clear it in a finally block; do not enable long-lived workers until the legacy process-global helpers are removed. A route may be tested only after its request, response and authorization contract is covered. Never include full credentials, notes, authorization headers or full SQL parameters in logs.

Do not enable on live data until a copied MySQL fixture proves account isolation, stale-write rejection, blocked private Note API reads, login throttling, password-change revocation, and attachment ownership. Run the existing PHP, frontend and MCP suites; add black-box verification for the Laravel runtime and retain the current runtime for rollback. Existing hosting on PHP 8.1 needs a runtime upgrade for Laravel 13. Keep deployment and the production database unchanged for this experiment.

## Release risk review

- Compatibility is the goal of the preview, not framework substitution for its own sake. The UI, SQL migrations, legacy Docker entry point, release tags and MCP implementation are not changed. The new runtime is opt-in and shares the same persistent formats. A separate Laravel session cookie avoids accidentally accepting a previous session after swapping runtimes.
- Verified test coverage includes both anonymous and authenticated routing, separate bearer auth, active accounts, private Notes, safe redirects, login/logout CSRF, account-data isolation, stale revisions, password-change revocation, login throttling, and cross-account attachment access. The smoke tests also check that the legacy HTTP runtime can read state written via Laravel.
- Baseline is not fully green: the existing frontend suite reports six failures around due alerts and translation parity; MCP tests expecting 15 tool schemas see 18; the original schema regression expects four migrations although HEAD registers five. These failures are outside the Laravel directories and not changed by this migration. They should be fixed separately before replacing the default runtime.
- Still required before deployment: production-like reverse proxy and secure cookies, a sanitized existing-data rehearsal with state backups and attachment volumes, and mock plus staging validation of actual IMAP, AI and weather workflows. Do not mark the draft safe to merge because the test-only HTTP contract passes.
