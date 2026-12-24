# LifeOS Vue workspace

The signed-in workspace uses Vue 3 by default. The shell (Overview and Focus), chat, and all ten page entry points compile to Vue components. Dynamic collections also use Vue rendering across Todo, Goals, Calendar, Growth, Habittify, Finance, Settings, Kanban, Notes, and Notepad. This is a staged rendering migration rather than a replacement of the data layer.

## Boundaries

- The existing Laravel session, CSRF, routes, MySQL data, MCP API, translations, and storage/revision protocol stay in place.
- Workspace navigation uses Vue Router. Former module URLs redirect to Vue routes. Component tests mount the production Vue routes. Browser tests exercise the compiled workspace and Laravel handles redirects.
- Login is still a native Laravel form. Focus audio and third-party widgets, Markdown/isolated HTML previews, freehand canvas drawing, charting, spreadsheet import/export, attachment transfers, and some rich dialogs continue using their existing dedicated controllers.
- Adding a task in Todo and then applying a chat mutation now syncs canonical revisions before enqueueing the confirmed operation. The server still rejects a proposal if the underlying data changed after it was prepared. There is no automatic replay.

## Local review

From a local copy with Laravel dependencies and a **test** database:

```sh
npm ci --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
composer install --working-dir=laravel
php -S localhost:8000 -t laravel/public laravel/public/index.php
```


To edit module structure, update the matching file under `frontend/src/views/`, then run:

```sh
```

The generated fallback is checked in so rollback does not require the Vue bundle. Do not edit the duplicated body markup by hand. Page head scripts, stylesheets and post-view controller bootstraps remain in their corresponding HTML files. Node is build-only: container and release workflows package the generated assets for PHP.

### TypeScript 7 compiler compatibility

The frontend pins `typescript-native-bridge` as the `typescript` npm alias.
It runs the TypeScript 7.1.2 native checker while retaining the TypeScript 6
JavaScript compiler interfaces needed by stable `vue-tsc`/Volar. The official
TypeScript 7 npm package has no `typescript/lib/tsc` JavaScript entry, so a
plain dependency bump breaks Vue single-file component checks. Keep the
`typescript` override paired with the exact bridge version; do not skip
`vue-tsc --noEmit` in the build. The checker prints `TNB ACTIVE` when used.

The bridge supports the project's existing Node 22/24 and glibc-based Linux
build runners. Re-evaluate the official TypeScript package when Vue's stable
SFC tooling supports it directly; validate CLI type checks (including Vue
templates), tests, the production build and Docker/release checks before
changing the alias.

Upstream: [Vue's TypeScript 7 compatibility discussion](https://github.com/vuejs/language-tools/issues/5381)
and [the native checker bridge](https://github.com/johnsoncodehk/typescript-native-bridge).

### Finance periods and currency defaults

New month names and navigation follow the saved Gregorian or Jalali calendar
and workspace timezone. Historical periods keep their original keys, records
and calendar metadata; changing calendar does not migrate or convert them.
The edit-period control renames or deletes an unlinked historical period.
The last period and the automatically generated current month cannot be
deleted (the current month can be reset); undo any linked payments/receipts
before renaming or deleting their ledger. Delete requires explicit confirmation.

New non-Toman ledgers start with editable, uncapped category targets instead
of Toman-scale numbers. In Finance Settings, **Save defaults for this
currency** copies the selected period's category templates for future new
periods in that currency. No existing records or amounts are changed or
currency-converted. If no template is configured, budgets roll forward only
when their currency is known to match (legacy untagged budgets retain their
Toman behavior). API/MCP fresh-ledger defaults use the same account template
and currency preference.

## Regression checks

The [browser test guide](../frontend/e2e/README.md) covers browser fixtures and the optional real Laravel fixture. Check startup errors, direct links, Vue navigation, small-screen Persian RTL, focus restoration, add/complete tasks, two-stage confirmed chat updates, time-log mutations, and linked Calendar destinations. Unit/component tests separately exercise Goals, Habits, Growth review, settings and Finance fields, Notes/Notepad and Kanban.

Before deployment on staging, also run the workflows that depend on local providers or real user files: XLSX import/export and ledger printing; voice and audio devices; uploads, downloads and rich-text/file attachments; and cross-device editing with two authenticated sessions. These need explicit staging QA, not simulated production data.

## Single-document Vue workspace

Open `/#/dashboard`. Overview, Focus and all ten workspace tools mount in one Vue
document. Each tool's Vue component and scoped CSS load when first visited, and the tool
stays mounted while parked so its local edits and selection survive. The only
planned remaining content frame is the isolated Notepad HTML preview. It is
not a navigation frame, and the preview's sandbox and content policy are kept.

Older hashes such as `#todo` remain valid. Failed imports display an error and never start a second workspace.



### Verify locally

```sh
npm ci --prefix frontend --no-audit --no-fund
npm run build --prefix frontend
npm test --prefix frontend
node --test tests/*.test.mjs
```

See `frontend/e2e/README.md` for Chromium and signed-in Laravel/MySQL fixtures.
Begin a Focus session, type a Todo and a Notepad draft, visit Finance, then
return to each tool. The drafts and timer should remain. Check Calendar opens
the intended Kanban card, confirm a Todo save, then reload to verify it.
Exercise conflicts only in disposable accounts. A failed checked save keeps
the editor's draft instead of silently replaying behind a newer revision.

### Release and remaining gates

Laravel authentication, document contracts, attachments and database schema
stay as they are. Native routes reuse the existing application APIs and shared
storage queue. Workspace presentation and interaction state are Vue-owned; existing
framework-neutral data helpers and browser services are reused. New route code belongs in `frontend/src/spa`; add navigation
targets in `targets.ts`, and do not load route CSS or listeners at shell boot.

Publish hashed chunks before the Vue entry, then the boot module and index. Keep previous hashed chunks for open tabs. Restore the previous release to roll back.

Language changes still reload the workspace to apply direction and translate
every tool. The SPA refuses to reload while a retained editor has an unsubmitted,
pending, or conflicted draft, and it rechecks after the shared write queue drains.
Return to the editor and finish or close the draft before trying again.

See the [Vue migration parity matrix](vue-migration-parity.md) for staging coverage.
