# Remaining Vue migration and release gates

The single-document workspace is still opt-in at `/?shell=spa#/dashboard`.
A route appearing inside the Vue shell is not evidence that its controls,
rendering and editor state are owned by Vue. The standard workspace and
`?ui=legacy` remain rollback paths; do not remove them during these ports.
Plain JavaScript that does not own UI (date calculation, record normalization,
HTTP and storage/revision handling), and scoped browser integrations (native
dialogs, speech, files, and the isolated HTML preview) do not need to be
rewritten just to change their file extensions.

| Surface | Migration status | Coverage required for cutover |
| --- | --- | --- |
| Sign-in | Vue UI. Laravel still handles sessions, CSRF, passwords, throttling and redirects. The native form is an intentional accessibility and asset-loss fallback. | Successful and failed sign-in, intended redirects, disabled/missing JS, anonymous access limited to the sign-in asset. |
| Todo, Habittify, Settings | Vue-owned SPA route UI and drafts, with existing data/API contracts. | CRUD, retaining unsaved work, conflicts, roles, translations and actual signed-in storage. |
| Calendar, Growth | Vue SPA routes. | All deep links, default and explicit Growth dimensions across Back/Forward, review drafts, calendar mode changes and export. |
| Notepad | Vue SPA route. | Tabs, history, local/remote conflict, HTML sandbox, speech support and save/reload. |
| Kanban | Board editor moved into Vue; existing board/card controller, drag/drop, uploads, labels/checklists and card dialogs are not yet fully ported. | Preserve linked-card navigation, independent drafts, permissions, revision guards and attachments. |
| Goals | Existing Vue widgets are still orchestrated by the legacy UI controller. | Wizard and all progress, cadence, habit connections, exports and draft cases. |
| Notes | Legacy editor/controller remains in the SPA. | Rich text, mind maps, files, export, search and revision conflicts. |
| Finance | Ledger period, rows, budget totals and row menu are Vue-owned; dialogs, obligations and import/export still use scoped legacy controllers. | Payment linking and periods, amounts, charts, Excel, export and editable transactions. |

Do not claim the migration complete or make the new SPA the default until the
remaining UI controllers are removed from the normal SPA path and the build,
frontend tests, Chromium functional suite and authenticated Laravel contract
pass. Keep specialist upload/export/chart/speech and mobile keyboard testing
separate from the general navigation smoke test. Keep prior hashed assets
available during cutover so open tabs can finish saving.
