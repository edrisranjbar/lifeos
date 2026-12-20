# Single-document Vue workspace: verification and rollout

Open `/?shell=spa#/dashboard` in an authenticated development or staging
instance to use the single-document workspace. All ten tools, Overview, Focus,
time logging, due alerts, mobile navigation, and chat now render and handle
their interactions in Vue. Sign-in uses Vue with an intentional Blade form
fallback. The framed workspace and `?ui=legacy` remain rollback paths during
rollout; the Notepad HTML preview is intentionally isolated in a sandboxed
content iframe.

Do not rewrite pure date/scoring/normalization functions, the shared storage and
revision queue, or standard browser capabilities (such as native dialogs, Canvas,
audio, clipboard, and speech recognition) just to change languages. The active
Vue workspace should not request the rollback UI controllers. The browser test
checks this as well as the absence of workspace-navigation iframes.

## Verification matrix

| Surface | Critical parity checks |
| --- | --- |
| Sign-in | Vue, native no-JavaScript POST, failed attempts, intended redirects, CSRF, throttling, and only the single login asset anonymously available. |
| Todo, Goals, Habittify | Record CRUD, keyboard and dialogs, challenge linkage, retained drafts, server revision conflicts, canonical reload. |
| Calendar, Growth, Overview | Search and schedule, theme/RTL/mobile layout, exact card/payment links, browser Back for the default Growth dimension, plan and review drafts. |
| Finance | Exact currency/amounts, budgets, category keyboard picker, parked forms, period and ledger links, historical payments, read/write safety and workbook import/export. |
| Kanban | Board and list CRUD, drag/drop, exact deep links and independent drafts, checklists/comments, attachment download, cross-board move and conversion to a Goal. |
| Notes, Notepad | Sticky cards, links, world-coordinate drawing/images, mind maps, history, conflict-aware saves and sandboxed HTML. |
| Focus, time logging, Due and settings | Start/pause/complete across navigation, sound playlist, logged totals/CSRF, local notification preference, user/credential actions, language reload guard. |
| Overview extras | Current metrics, saved Growth summary, temperature/forecast/tide, safe mailbox links and explicit digest generation. |

First run the build, static fallback sync check, frontend and Node tests, and
Chromium fixture. Separately run the authenticated Laravel HTTP and Chromium
fixture using a disposable database. Do not exercise mutations using real
accounts or real attachments in automated checks. The Finance ledger’s existing
multi-client limitation is documented in [Finance compatibility](vue-finance.md).

Production remains on the existing default until staging checks exercise actual
browser/device permissions, external mail/weather providers, audio, XLSX/print,
and realistic authenticated multi-device editing. Keep previous hashed chunks
available through rollout; publish dependencies before the entry. Review staging
performance and keep rollback at hand before switching production defaults.
