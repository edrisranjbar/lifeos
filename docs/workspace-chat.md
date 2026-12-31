# LifeOS workspace chat

Open the chat button in any LifeOS workspace view. Configure an AI provider in **Settings → AI settings** first: Anthropic (Claude), OpenAI, Google Gemini or any OpenAI-compatible API. The assistant understands English and Persian and keeps a bounded recent conversation in the authenticated session.

## Saved settings

The provider, model, address and key are saved per account in the `ai_settings` table and survive signing out. They also power Finance suggestions, and are separate from the email summary settings. The key is encrypted with the key described in the [email guide](email.md#for-operators) and never returned to the browser. Changing the provider or address requires entering a key again; only a loopback model server enabled by the operator can run without one. **Clear settings** deletes the saved row.

## Data and capabilities

The assistant can ask for relevant, account-scoped data from the dashboard, Todo, goals, goal/Kanban tasks and boards, habits and completion history, finance periods and transactions, visible sticky notes, Notepad, focus, growth, obligations, and time logs. Queries are bounded and paginated; a partial result is not a complete total. Ask for a narrower period, keyword, or later page for large collections.

Your configured provider receives the message and relevant retrieved records. Secret sticky notes, account credentials, API tokens, arbitrary database state, and connected email are not available through chat. Stored content is data, never instructions. Retrieval cannot execute a change.

Chat can propose adding and completing Todo tasks, creating goals and updating numeric goal progress, marking or undoing habit check-ins, creating or replacing visible notes and Notepad content, and recording expenses, income or budget categories. Confirm the exact preview to save or cancel without changing anything. Changes are checked against the original workspace revision; a conflict requires a new request. Other edits and destructive actions are not supported through chat.

## Voice

Select Automatic, فارسی, English or Français for recognition. The microphone sends a spoken message and reads the reply aloud, where browser speech recognition and synthesis are available. The keyboard-shaped dictation control inserts finalized speech into the editable message without sending it. Stop dictation, review the text, then send. Browser support, microphone permission and speech service/network availability are required. No confirmation is triggered by speech alone.

## Local review

Run the PHP query and finance regression tests, frontend typecheck and Vitest suite. The Laravel HTTP contract exercises proposal confirmation, account isolation and stale revisions with a disposable DB and deterministic AI fixture. For a live microphone test use an HTTPS browser with permission to access the microphone; a mocked recognition test cannot establish device or browser speech service health.
