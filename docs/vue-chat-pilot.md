# Opt-in Vue chat pilot

The floating chat is the first slice of the Vue migration. Laravel, the hash shell, existing workspaces, database, API and MCP are unchanged. The vanilla chat is still the default. The opt-in is per URL, not a stored user setting or permission.

## Review it locally

Use Node 22.22.2+ (22.x) or Node 24.15+ (24.x). Configure a disposable local LifeOS database using the contribution guide. From the repository root:

```powershell
npm ci --prefix frontend
npm run typecheck --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
composer install --working-dir=laravel
php -S localhost:8000 -t laravel/public laravel/public/index.php
```

Sign in on localhost. Open [Vue chat](http://localhost:8000/?ui-chat=vue#todo). Confirm that the floating chat appears and inspect `[data-lifeos-chat="vue"]` if you need to distinguish it from the fallback. Without the query parameter, the original vanilla chat loads and Vue is not fetched.

- Open/close with the launcher and Escape. Check focus returns to the launcher. Try a ~390px viewport, both themes, and Persian.
- Enter `Add task: Vue pilot review`. Before confirming, no task should exist. Confirm once and check Todo. Send a different task and cancel; it must not appear.
- With a fixture numeric goal named Reading, enter `Set goal Reading to 30%`. Confirm, then check Goals and the saved value after a reload. Exercise a stale proposal by changing the relevant data in another client before confirming.
- On a disposable checkout, with the browser cache disabled, rename the generated `public_html/assets/vue/assistant-chat-pilot.mjs` temporarily and reload the opt-in URL. The vanilla chat must still appear once. Restore the bundle afterward.

## Design and rollout

The frontend uses Vue single-file components and TypeScript, uses the existing chat CSS and localization, and talks to the same three session/CSRF-protected browser endpoints. Confirmation goes through the existing revision-aware `appStorage.mutateItems` queue. Goal changes use the same Goals iframe refresh event. If confirmation returns an ambiguous error, Vue does not re-send it: it drops the actionable proposal, refreshes the state where appropriate, and asks the user to check the workspace.

The one generated module is ignored by Git. Docker builds it in a Node stage and ships it into the PHP image. The release script builds it into the ZIP; self-hosters using those artifacts never need Node at runtime. PHP-only source installs without the bundle continue using the vanilla chat. The module URL version in `assistant-chat-pilot.mjs` must change if the published bundle changes; the shell and bootstrap imports carry separate cache versions. No database changes are needed for rollback: remove `ui-chat=vue` from the URL or revert this release's source/assets together. Do not remove the legacy implementation in this pilot.

This PR does not migrate time logging, workspaces, or navigation, or turn the feature on by default.
