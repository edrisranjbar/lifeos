# LifeOS Vue workspace

The signed-in workspace uses Vue 3 by default. The shell (Overview and Focus), chat, and all ten page entry points compile to Vue components. Dynamic collections also use Vue rendering across Todo, Goals, Calendar, Growth, Habittify, Finance, Settings, Kanban, Notes, and Notepad. This is a staged rendering migration rather than a replacement of the data layer.

## Boundaries

- The existing Laravel session, CSRF, routes, MySQL data, MCP API, translations, and storage/revision protocol stay in place.
- Existing direct module URLs, shell hashes, and lazy same-origin frames are preserved. Frames keep their own documents for CSS isolation, in-progress forms and scroll state, and compatibility with the existing deep-link and cross-frame message handlers.
- Login is still a native Laravel form. Focus audio and third-party widgets, Markdown/isolated HTML previews, freehand canvas drawing, charting, spreadsheet import/export, attachment transfers, and some rich dialogs continue using their existing dedicated controllers.
- Adding a task in Todo and then applying a chat mutation now syncs canonical revisions before enqueueing the confirmed operation. The server still rejects a proposal if the underlying data changed after it was prepared. There is no automatic replay.
- The parser-rendered fallback is available with `/?ui=legacy#todo`, propagated to module links and frames, or if the Vue bundle fails to load. `?ui-chat=legacy` selects just the old chat. The older `?ui-chat=vue` pilot switch remains valid.

## Local review

From a local copy with Laravel dependencies and a **test** database:

```sh
npm ci --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
composer install --working-dir=laravel
php -S localhost:8000 -t laravel/public laravel/public/index.php
```

Sign in at `http://localhost:8000/`, then compare a normal visit with `/?ui=legacy#todo`. Neither is a production deployment. Use the existing Laravel fixture for isolated server-side tests; don't point tests at a real workspace.

To edit module structure, update the matching file under `frontend/src/views/`, then run:

```sh
node frontend/scripts/sync-workspace-fallback.mjs
node frontend/scripts/sync-workspace-fallback.mjs --check
```

The generated fallback is checked in so rollback does not require the Vue bundle. Do not edit the duplicated body markup by hand. Page head scripts, stylesheets and post-view controller bootstraps remain in their corresponding HTML files. Node is build-only: container and release workflows package the generated assets for PHP.

## Regression checks

The [browser test guide](../frontend/e2e/README.md) covers browser fixtures and the optional real Laravel fixture. Check both fallback modes, direct links, frame navigation, small-screen Persian RTL, focus restoration, add/complete tasks, two-stage confirmed chat updates, time-log mutations, and linked Calendar destinations. Unit/component tests separately exercise Goals, Habits, Growth review, settings and Finance fields, Notes/Notepad and Kanban.

Before deployment on staging, also run the workflows that depend on local providers or real user files: XLSX import/export and ledger printing; voice and audio devices; uploads, downloads and rich-text/file attachments; and cross-device editing with two authenticated sessions. These need explicit staging QA, not simulated production data.

## Single-document workspace pilot

This is the first rollout milestone, not the frame retirement. The existing
framed workspace is still the default. After a successful frontend build open
`/?shell=spa#/todo` on your authenticated **local or staging** instance. Overview,
Focus, and the workspace shell stay mounted; Todo loads as a Vue route in the
same document. The other nine tools are still lazy frames. Old hashes such as
`#todo`, direct URLs such as `/todo/index.html`, and the independent chat switch
still work. Removing `shell=spa` restores the framed workspace; `?ui=legacy` takes
precedence. A failed SPA entry falls back before starting the shell controllers.
The Todo route can also be disabled at build time with `VITE_LIFEOS_SPA_TODO=0`.

### Verify locally

```sh
npm ci --prefix frontend --no-audit --no-fund
npm run build --prefix frontend
npm test --prefix frontend
node frontend/scripts/sync-workspace-fallback.mjs --check
node --test tests/*.test.mjs
```

See `frontend/e2e/README.md` for the disposable Chromium and Laravel/MySQL
fixtures. Try this before expanding the pilot: start Focus, type an unsubmitted
Todo, visit Finance, then press Back. The draft must remain and Focus should
still be running. Submit the Todo once, reload, and confirm the task is present.
To test conflict handling, change a Todo document in another disposable
client before the first client's write. The first client must keep its draft
and refuse to replay a stale write. Copy its text before switching to the old
shell or refreshing. A transient save error can be retried from the status
control. Do not exercise these failure paths against real workspace records.

### State and assets

The SPA router owns hash navigation. Shared Todo state still uses the
authenticated Laravel endpoint and the existing revision/write queue. The
native editor pins the displayed revision and exposes confirmed writes to
other routes and chat; it does not put task drafts in local storage. The Todo
style is scoped; preview isolation, credentials, attachment routes, and
database schemas are unchanged.

Publish the SPA entry and its hashed chunks together under
`public_html/assets/vue-spa/`, alongside the existing `assets/vue/` fallback.
Publish dependencies before entry HTML and keep the previous hashed files for
open tabs. Do not make the SPA the default until each remaining module and the
signed-in parity and performance gates pass. This pilot does not establish
the 30-switch memory or p95 latency targets or complete a production
observation cycle.
