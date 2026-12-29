# Accounts and private workspaces

[← Project overview](../README.md)

## Using Settings

The installation has one owner (stored internally as role `admin`) and zero or more members (role `user`). Each signs in with its own username and password, and has its own Finance, Focus, Goals, Growth, Kanban, calendar-derived tasks, habits, notes, uploaded attachments, themes and currency preferences.

Settings has five sections:

- **Email:** each account connects its own mailbox and AI key; nobody else can see them. See [Email and daily summary](email.md).
- **Preferences:** appearance, display currency and calendar. Currency changes labels without converting amounts; the calendar (Gregorian or Jalali) only changes how Habittify shows dates.
- **My account:** change your own username or password after confirming your current password; sign out of this browser.
- **Accounts:** only the owner can create members, change a member's username, reset its password, deactivate or reactivate access. All changes require the owner's current password. Members can change only their own sign-in details. New passwords must be 12–72 bytes. Duplicate usernames are rejected.
- **About:** project and issue links.

Deactivation preserves records and rejects both login and existing sessions. Password or username changes invalidate that account's other sessions. Your own account is edited through My account; it cannot be deactivated through account management. No permanent account deletion is provided.

The owner can reset member passwords, but members cannot reset the owner’s password or each other’s passwords. Only trust the installation owner: private workspaces restrict ordinary data access, but do not prevent a trusted owner with password-reset privileges from taking over another account. The account list exposes usernames, role, active status and creation time, never password hashes or personal records. There is no public sign-up.

### Browser sign-in protection

Browser sign-in reserves an attempt atomically before verifying a password. For each normalized username and client address, up to 5 failed or in-flight attempts are allowed during a 15-minute window. A broader address limit permits up to 25 failed or in-flight attempts across accounts in the same window. Successful sign-in releases only its own reservation; it never clears someone else’s failed attempts. An abandoned attempt expires with its window. These limits apply to browser sign-in, not bearer-token authentication. Configure trusted proxies explicitly so the correct client address is used.

## Migration and storage

Schema version 3 runs under the existing MySQL migration lock:

1. Creates `app_users` and copies the original username/password hash to administrator `id=1`. Existing sign-in details are retained.
2. Adds `user_id` to `app_state`, `habits`, `habit_logs`, `categories` and `card_attachments`. Existing rows belong to `id=1`.
3. Changes state-document uniqueness to `(user_id, state_key)` and category-name uniqueness to `(user_id, name)`. Globally unique habit and attachment IDs remain unchanged.

Schema version 6 restricts account management to a single owner. By default, the original active administrator (`id=1`, created by version 3) is retained. Every other administrator, active or inactive, becomes a member; usernames, password hashes, active statuses and workspace records are preserved. Existing members are unchanged. The owner role is never granted to an arbitrary account.

**Before upgrading a multi-account installation:** stop the old application processes and confirm the intended owner in the existing account list. To retain an active administrator other than `id=1`, set `account_owner_id` in the server's `config.php` (Docker: `LIFEOS_ACCOUNT_OWNER_ID`) to that account's numeric ID before running the migration. If the original account is inactive and no valid explicit owner is provided, migration stops before modifying account roles; choose an existing active administrator and retry. There is no automatic owner selection based on login order, username or role alone. If no active administrator remains, recover an authorized administrator through your operator database recovery process before attempting migration. The override is only read by version 6; changing it later does not transfer ownership. Owner transfers are not supported through the app and require an operator-led database recovery/maintenance procedure with deliberate authorization.

Deploy the complete release with matching frontend assets, not mixed old and new processes. After migrating, verify that the intended owner can sign in and manage members and that members retain their own workspace access. If any former administrators were not fully trusted, the owner should change their password because those accounts previously had reset privileges. The owner's reset privilege remains a sensitive trust decision; the owner cannot directly view another account’s workspace through account management.

DDL steps check existing columns/indexes so a partially applied migration can resume. MySQL DDL is not one atomic transaction. Coordinate application uploads and use your normal database migration/recovery process. Older application versions must not run against this schema: versions before 3 used unscoped reads, and versions 3–5 could create new administrators. Do not roll back code alone after migrating.

`app_credentials` remains for historical bootstrap compatibility. Restore `app_users` and the ownership columns with a database backup when recovering a version 3 installation. No account deletion or data-copy step runs during migration. SQLite import is an operator maintenance command for the original account; it is not an account-management endpoint.

All browser and API personal-data queries filter by the authenticated account. A guessed habit, category, board or attachment ID cannot access another account's data. Attachment deletion checks ownership before removing the underlying file.

Browser synchronization channels are separated by account ID. A storage refresh that detects a different signed-in account clears its cache and reloads. Unscoped legacy localStorage import runs only for the original account; new accounts never inherit old browser records.

## API and deployment

The existing operator API/MCP bearer token is bound to `config.php`'s `api_user_id`, default `1`. It never aggregates accounts. An inactive or invalid API account is rejected. New browser accounts do not receive API tokens automatically.

The browser account-management endpoint is `/users.php`: GET lists account metadata, POST accepts `create` or `update`, a username, optional target `id`, password/confirmation, optional boolean `active`, and the owner's `current_password`. POST requires the session CSRF header. New accounts are always active members. The account-management endpoint cannot grant ownership or change the owner's status or credentials; the owner uses My account for their own sign-in details. The self-service `/credentials.php` endpoint updates only the signed-in account and returns its username, user ID, role and CSRF token on GET.

Deploy the complete Laravel release and its matching browser assets together. The existing account-management URLs are served by Laravel.

## Implementation validation

The account/schema changes need functional validation on a disposable database before production deployment, including separate-user reads/writes, account creation, deactivation, password changes and legacy-owner migration. Automated migration tests (`tests/migrations_test.php`) cover the original owner, explicit owner selection, preserved account state, and invalid-owner rejection. The Laravel HTTP contract (`laravel/tests/http-contract.mjs`) covers member isolation, owner-only account management, role-grant rejection, deactivation, password changes and session invalidation. Run these against a disposable local database or CI; see [deployment guide](deployment.md).


## Sharing individual Notepad documents

Notes are private by default. A document owner may grant read-only or edit access
(explicitly limited to that single note). A share never grants the right to delete
the document, manage the owner's permissions or view the rest of the workspace.
Public links are unguessable and revocable; anyone holding an edit link can edit
that specific note. Copy a new link when creating it: the capability is stored only
as a SHA-256 hash and cannot be recovered from the grant list.

Email invitations require an operator-configured outbound PHP `mail()` transport
and these two settings in `config.php`, disabled by default:

```php
'note_share_base_url' => 'https://your-trusted-lifeos-origin.example',
'note_share_from' => 'authorized-sender@example.com',
```

Set the sender to a valid address approved by your mail server and the base URL
to the trusted, deployed HTTPS origin (without a path or trailing slash). A successful
transport submission is not a guarantee of mailbox delivery. Messages contain a
one-time invitation URL only, not note content. The recipient must already have an
active LifeOS account, sign in, and claim the invitation from their mailbox within
24 hours. Claiming binds access to that account ID; the token is destroyed. LifeOS
usernames are not assumed to be verified email addresses. If email is not configured
or submission fails, no usable invite is issued. Do not send unreviewed mail in a
production smoke test; the security suite exercises a fake transport only.

Owner and recipient writes share the same state transaction/revision protection.
Revoking a grant or deleting the note invalidates access immediately, including
when the same note ID is restored later. Sharing does not expose document history.

Rich notes support at most two embedded PNG/JPEG/WebP raster images, up to 256 KiB per image (512 KiB combined), 1600 pixels per axis, and 750 KB per note. The owner’s entire Notepad state remains subject to the 2 MB document ceiling; invitations do not expand either limit. The shared editor uses the same content and image validation.

In Docker, the equivalent optional settings are `LIFEOS_NOTE_SHARE_BASE_URL` and `LIFEOS_NOTE_SHARE_FROM`. The stock image does not include an outbound mail transfer agent. Configure an operational, authorized transport in a derived image before enabling invitations.
