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
