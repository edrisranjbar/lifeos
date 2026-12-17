# LifeOS workspace chat

Open the round chat button at the bottom right of the workspace. It stays in your current LifeOS view. It understands a small set of requests
in English and Persian, without an AI provider or API key.

Try questions or requests like:

- **Show my tasks**
- **Show my goals**
- **Add a task: Call the supplier**
- **Set the progress of "Read ten books" to 40%**

For a change, LifeOS first previews what it will do. Select **Confirm change** to commit
it or **Cancel** to leave your workspace unchanged. Use the goal's exact name if
multiple goals have similar names. Numeric progress applies only to goals that
support editing a progress value; checklist and habit-based goals take their
progress from the underlying activity.

The chat is not a general-purpose assistant. It cannot delete your data, send
messages, or execute arbitrary operations. Supported local requests don't share
your workspace with any external service.

## Review locally

Check out `codex/lifeos-quick-chat` in a fresh clone and use the repository's
[local setup](../README.md#quick-start) with a disposable database. For Windows
Docker users, the [isolated PowerShell recipe](time-logging.md#review-this-branch-without-touching-an-existing-checkout)
also works after replacing the branch and giving the checkout, Compose project,
image, and loopback port their own names.

1. Open a few LifeOS views. The same chat button should be available on each.
2. Ask to add a task, cancel it, and confirm Todo did not change.
3. Ask again and apply it. Verify the task is visible in Todo without adding
   it manually or opening a new page.
4. Create a test goal with a numeric measure if one does not exist. Update it
   through the chat and confirm the new value appears in Goals.
5. Check the button and composer on a narrow screen, and with Persian/RTL enabled.
