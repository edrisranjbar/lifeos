# Finance periods

Finance follows the calendar and timezone saved in Settings. Opening Finance
creates the current **Gregorian or Jalali** month if absent and selects that
newly created period. Subsequent visits preserve the selected period, including
historical periods; opening after the calendar preference changes can create the
current month in the newly selected calendar. Creation occurs when Finance
opens, not by a background server job. Existing periods are never converted or
migrated automatically.

The period selector includes Create period. Enter a year/month in the selected
calendar, such as 2026/12 (Gregorian) or 1405/08 (Jalali); Persian and Arabic
digits are supported. Selecting an existing month opens it without replacing
records. Navigation arrows follow the selected calendar. Historical monthly
periods retain calendar metadata, including when their names are edited;
legacy free-form period names remain available. Edit period can rename or delete
a historical period after the user confirms deletion. The current month cannot
be deleted because it is automatically generated (reset its data instead), and
at least one finance period must remain. Undo linked payments or receipts in
Debts & credits before renaming or deleting their period.

## Currency and budget defaults

New months begin with empty income and expense lists. Toman retains its
traditional default category targets. Other currencies start with editable,
neutral uncapped categories instead of guessing exchange rates. If a prior
period's budgets are explicitly tagged with the same currency, they may roll
forward; untagged historical budgets are only copied automatically for Toman.

To choose defaults for a currency, edit the category targets in the selected
period and choose **Finance Settings → Save defaults for this currency**. New
periods in that currency use the saved category template, including category
names, IDs and Unlimited flags. A template does not alter older periods,
records or other currencies. The API/MCP uses the same currency's neutral or
saved template when first initializing a ledger.

Changing currency changes the displayed unit, not the numeric values. No
automatic balance carryover, exchange-rate conversion, or transaction migration
occurs. Review legacy category targets before saving them as a new currency's
template.

Persian month names are stored as Unicode; the application's MySQL connection
uses utf8mb4. Configure external SQL clients to use utf8mb4 if Persian
text displays as question marks instead of editing the stored ledger manually.
