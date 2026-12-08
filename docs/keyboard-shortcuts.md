# Keyboard shortcuts

Edi Life OS can be driven from the keyboard. Every shortcut below is a default: open **Settings → Keyboard shortcuts** (or press `?`) to change, turn off or reset any of them. Your changes are saved to your account, so they follow you to other browsers.

## How they work

- **Plain keys pause while you type.** In a text field, or with a dialog open, keys like `n` or `/` just type. Only the `Ctrl` shortcuts in the first table keep working there.
- **Sequences.** `G` then `F` means press `g`, release it, then press `f` within about a second. A small hint at the bottom of the screen shows the first key while it waits.
- **Tab shortcuts** only work while that tab is open. The same key can do different things in different tabs, for example `n` is "new" in Todo and "next track" on Focus.
- **Other keyboard layouts.** Letters are matched by the physical key, so shortcuts still work on a Persian or other non-Latin layout.
- **Browser keys stay yours.** Shortcuts the browser keeps for itself (`Ctrl+T`, `Ctrl+W`, `Ctrl+L`, …) can't be taken over, which is why navigation uses `G` sequences instead of `Alt+1…9`. Copy, paste, cut, undo and select all are left alone.
- On a Mac, `Ctrl` shortcuts use the Control key. Rebind them to `Meta` (Command) in Settings if you prefer.

## Anywhere

These work in every tab.

| Action | Keys | Works while typing |
| --- | --- | --- |
| Show keyboard shortcuts | `?` | no |
| Switch between dark and light | `Shift` `T` | no |
| Search in the current tab (Todo, Notepad, Calendar) | `Ctrl` `K` | yes |
| Save now: waits until pending changes reach the server and shows "Saved" | `Ctrl` `S` | yes |
| Submit the form you are typing in | `Ctrl` `Enter` | yes |

Most apps save as you type, so `Ctrl+S` is reassurance rather than a requirement. It also stops the browser's "Save page" dialog from opening.

## Go to a tab

| Tab | Keys | Tab | Keys |
| --- | --- | --- | --- |
| Overview | `G` `O` | Todo | `G` `T` |
| Growth | `G` `R` | Kanban | `G` `K` |
| Goals | `G` `G` | Calendar | `G` `C` |
| Habittify | `G` `H` | Notes | `G` `N` |
| Focus | `G` `F` | Notepad | `G` `P` |
| Finance | `G` `M` (money) | Settings | `G` `S` |

## Focus timer

Only on the Focus tab.

| Action | Keys |
| --- | --- |
| Set the length: type minutes, for example `4` `5` for 45 | digits |
| Start or pause (also applies typed minutes first) | `Enter` |
| Start or pause, second key | `Space` |
| Take a break now: switches to a short break and starts it | `Shift` `Enter` |
| Reset this interval | `R` |
| Switch to Pomodoro / short break / long break | `P` / `S` / `L` |
| Play or pause the soundtrack | `M` |
| Next track | `N` |

**Typing minutes.** Digits show up on the clock as you type (`45:00`). Press `Enter` to set the length and start straight away, or wait about two seconds and it is set without starting. `Esc` cancels and `Backspace` removes the last digit. The length applies to whichever interval is selected (Pomodoro, short or long break) and is saved like the "Timer settings" form. You can't change the length while the timer is running; pause first. Changing a half-finished interval asks you to confirm, like the buttons do.

`Enter` and `Space` act on the timer even when you have just clicked one of its buttons. On any other focused button or link they behave as normal. The ↺ reset button keeps its own `Enter`, because it asks before resetting.

## Per-tab shortcuts

| Tab | Action | Keys |
| --- | --- | --- |
| Growth | New plan | `N` |
| Growth | Start a review | `R` |
| Goals | New goal | `N` |
| Habittify | New habit | `N` |
| Habittify | Jump to today | `T` |
| Habittify | Previous / next month | `[` / `]` |
| Todo | New task (focus the add box) | `N` |
| Todo | Search tasks | `/` |
| Calendar | Jump to today | `T` |
| Calendar | Previous / next month | `[` / `]` |
| Calendar | Search | `/` |
| Notes | New note | `N` |
| Notepad | New note | `N` |
| Notepad | Search notes | `/` |

Overview, Finance, Kanban and Settings have no tab shortcuts yet. Kanban and Finance draw their add buttons with scripts, so they need separate wiring.

## Changing shortcuts

In **Settings → Keyboard shortcuts**:

1. Click **Change** next to an action.
2. Press the new key. For a sequence, press two keys one after the other. The first key waits about a second in case a second one follows.
3. `Backspace` turns the shortcut off, `Esc` cancels, and **Reset** puts one default back. **Reset all** restores everything.

A shortcut is refused if it clashes with another one that is active in the same place (a global one clashes with every tab). `Esc` is reserved. Digits are reserved on the Focus tab because they set the timer length. The `Ctrl` shortcuts that work while typing need `Ctrl`, `Alt` or `Meta` and a single key, otherwise they would break typing.

## For developers

- `public_html/assets/shortcuts.js` lists every action with its default keys, and holds the matching and conflict rules. Add a shortcut there; Settings shows it automatically.
- `public_html/assets/shortcut-runtime.js` listens in the shell and in every tab's iframe (key presses inside an iframe never reach the parent), then runs the action.
- Actions with a `target` click or focus a control inside a tab's page, picked by CSS selector. Other actions are handled in `public_html/assets/os.js`.
- Saved changes live under the `edi_shortcuts_v1` key, as `{"version": 1, "bindings": {"timer.toggle": "Space"}}`. Only differences from the defaults are stored, so new shortcuts reach everyone.
- New labels need a Persian entry in `public_html/assets/i18n/fa.json`, like any other interface text.
- Tests: `node --test tests/shortcuts.test.mjs`.
