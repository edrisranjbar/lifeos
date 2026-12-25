# Interface languages

Choose the interface language in **Settings → Preferences → Language**. The choice is saved with the signed-in account and reloads the workspace and its embedded apps. English uses the original interface text; Persian uses `public_html/assets/i18n/fa.json`, right-to-left layout, Persian digits, and localized dates. French uses `public_html/assets/i18n/fr.json`, left-to-right layout, French number and date formatting, and French voice recognition where the browser supports it. The French dictionary is an AI-assisted draft awaiting native-speaker review.

The shared helper `public_html/assets/i18n.js` loads the selected dictionary before `appStorageReady` resolves. Static page text and accessible labels are translated during initialization. Dynamic labels, dialogs, notifications, and summaries must use `lifeOsI18n.t(text, variables)` when they render. Finance's `__t` delegates to the same helper. `markup()` is only for static application-owned HTML; do not pass saved user content to it.

The PHP static-file handler allows JSON only at the public `assets/i18n/fa.json`, `assets/i18n/fr.json` and `assets/i18n/ar.json` paths. Other JSON files remain blocked. Deploy the handler, dictionary, helper, and versioned entry pages together.

Names, notes, descriptions, amounts, record identifiers, and stored dates are not translated or rewritten. Variable values such as usernames and task titles remain unchanged inside translated messages. Existing built-in Kanban workflow column names are translated for display while their stored names remain intact.

For interface changes, keep dictionary placeholders identical to their English keys and bump the changed browser assets' query versions. `tests/i18n-keys.mjs` collects markup, translation calls, and explicitly listed runtime keys. Run `node --test tests/i18n.test.mjs`, plus the affected browser tests. Tests check that every available language ships its dictionary and covers all interface strings and placeholders.

Arabic is not offered until its dictionary ships. Older preferences for an unavailable locale fall back to English without rewriting the account preference or changing the direction of any note content.
