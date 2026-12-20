# LifeOS browser regression

This suite opens the shipped, compiled workspace in Chromium against a
loopback-only, disposable HTTP fixture. It never writes to a real workspace.
Start with a clean checkout and build locally:

```sh
npm ci --prefix frontend
npm run build --prefix frontend
npm install --prefix /tmp/lifeos-browser playwright-core@1.65.2
node /tmp/lifeos-browser/node_modules/playwright-core/cli.js install chromium
LIFEOS_PLAYWRIGHT_MODULE=/tmp/lifeos-browser/node_modules/playwright-core/index.mjs \
  node frontend/e2e/workspace-browser.mjs
```

Set `LIFEOS_CHROMIUM` to an installed Chromium executable if the Playwright
download is unavailable. A `playwright-core` installed in `frontend/node_modules`
resolves without `LIFEOS_PLAYWRIGHT_MODULE`. Use a separate dependency target
or CI cache rather than modifying the project's lockfile.

Verified in the browser fixture: Overview, lazy hash navigation, all ten direct
modules, Calendar→Kanban card navigation, habit completion, Finance entry and
exact totals, Settings dialog, Focus timer controls, Time Log start/stop and
completed row, Goals wizard, Todo entry, Vue chat confirmation
with a fresh iframe revision, stale proposal rejection, mobile Persian RTL,
Escape and focus, explicit legacy opt-out, and missing-asset recovery. Local
storage mutations enforce fixture CSRF and canonical revisions. External
services and charts are stubbed; rich editor, drag/drop, attached files,
charts, export downloads, hardware/browser permission prompts, and
non-Chromium rendering are not exhaustively covered here.

Run the existing authenticated Laravel/MySQL HTTP contract separately to
verify login, account isolation, real persistence and write authorization,
application asset serving, and API routes. Use a disposable loopback database
only; see `laravel/tests/run-http-contract.sh` and the
`.github/workflows/laravel-preview.yml` workflow.

For a real browser check of the signed-in Laravel path, run
`node frontend/e2e/workspace-laravel.mjs` inside the disposable contract shell
after its Node HTTP contract, while its web server is still running. Set the
same Playwright environment shown above. This optional check exercises the Blade
sign-in page, authenticated assets, Vue mounting, and Todo persistence across a
reload. It refuses to run without the fixture's randomized database name.

The same loopback suite also covers the single-document workspace: all ten
routes, zero navigation frames, shared state and Focus across route changes,
Calendar card targets, Finance balances, the mobile drawer, and HTML preview
isolation. For only this part, set `LIFEOS_TEST_SPA_ONLY=1`. Set
`LIFEOS_TEST_BROWSER=1` when invoking `laravel/tests/run-http-contract.sh` to
run the authenticated browser smoke test inside that disposable server's
lifetime; the Laravel HTTP contract workflow enables it.
