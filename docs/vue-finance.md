# Finance in the Vue workspace

The retained Vue Finance route owns the ledger, editor forms, searchable
category picker, period selector, charts, Excel workflow, print view, and
debts/credits UI. The standalone legacy document remains available as a
rollback path; the Vue route does not import its scripts.

The Laravel endpoints and document keys are unchanged. Ledger edits pin the
canonical periods revision and recheck relevant dependency snapshots before
using `writeChecked`. A failed canonical save keeps the editor open. The
active-period and single-ledger compatibility keys are projections and are
updated separately with checked revisions, not transactionally with the
canonical save. A canonical save is not rolled back if projection fails.

There is also an existing cross-client edge case: a payment or receipt linked
to an unchanged existing entry can update the obligations document without
changing the canonical periods revision. If that link lands between the
editor's final sync and its PUT, the single-document endpoint cannot enforce
both revisions together. The Finance editor guards against existing links and
detects changes already visible at sync, but an exact server-side guard would
require a cross-document transaction.

The Excel import retains the Budget-sheet parser and isolated period behavior.
Export emits Summary, Budgets, Expenses, and Income sheets. The third-party
workbook codec is loaded on demand; workbook transforms and UI state live in
the Vue route. No workbook data is uploaded to that codec provider.
