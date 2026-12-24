# Review the LifeOS Overview planner

Open **Overview** (`/#dashboard`) on a local LifeOS checkout. The redesign puts
the three-day planner and Inbox above the existing metrics and weather. Both
surfaces follow the workspace theme; the dark navigation is unchanged. It
keeps the existing module navigation and does not change the database.

- Use the arrows to move in three-day steps and **Today** to return to the
  workspace’s current date. Timed entries appear in the relevant hour; date-only
  items appear in the all-day row. Today is highlighted, and a time line marks
  the current workspace time while it is in view. Each day shows a count of
  its visible items.
- Press `/` or click the search field to filter the visible planner and Inbox.
  Open a row to inspect the existing record in Todo, Kanban, Goals, or Finance.
- Try English, Persian and French in Settings. On narrow screens the planner can
  scroll horizontally inside its card without moving the whole page. Overview
  uses a consistent title and detail scale, aligned numerals for times and
  counts, and the bundled Vazirmatn for Persian without a font CDN.
- Existing Overview metrics and time tracking are below the planner.

Build and start the app as described in the [Vue workspace guide](vue-workspace.md).
The [browser test guide](../frontend/e2e/README.md) explains the disposable
fixture setup. With the same Chromium configuration, use:

```sh
node frontend/e2e/overview-browser.mjs
```

Set `LIFEOS_OVERVIEW_SCREENSHOTS` to an output directory if you want to inspect
the desktop and mobile captures. The browser fixture uses synthetic records,
not a real account.
