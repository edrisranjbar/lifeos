# Time logging

Time logging records what you actually spent time on. It is separate from the
Focus Pomodoro countdown and does not change the productivity score or mark
tasks complete.

- Start from Focus without creating a task or entering a title. Name and
  categorize the entry whenever it is convenient.
- Stop or switch from the running timer. Only one timer can run per account,
  and reloading the page does not reset it.
- In Overview, open Time today to see the last seven days and correct the
  title, category or times of a finished entry. The app allocates elapsed time
  across local midnight using the configured timezone. Untracked time is not
  counted; an untitled activity still counts.

## Review this branch without touching an existing checkout

In PowerShell, with Docker Desktop running:

```powershell
git clone --branch codex/lifeos-time-logging https://github.com/edrisranjbar/lifeos.git lifeos-time-review
Set-Location lifeos-time-review
@"
LIFEOS_USERNAME=review
LIFEOS_PASSWORD=$([guid]::NewGuid().ToString('N'))
LIFEOS_DB_PASSWORD=$([guid]::NewGuid().ToString('N'))
LIFEOS_DB_ROOT_PASSWORD=$([guid]::NewGuid().ToString('N'))
LIFEOS_PORT=8094
"@ | Set-Content -Encoding ascii .env
@"
services:
  app:
    image: lifeos-time-review
    ports: !override
      - "127.0.0.1:8094:80"
"@ | Set-Content -Encoding ascii compose.review.yml
docker compose -p lifeos-time-review -f docker-compose.yml -f compose.review.yml up -d --build --wait
Write-Host 'Username: review'
Select-String '^LIFEOS_PASSWORD=' .env
```

Open [localhost:8094](http://127.0.0.1:8094/) and sign in. Use a recent Docker
Compose release (2.24.4+ supports the `!override` tag). This uses a separate
image tag, MySQL volume, attachment volume, and loopback port. To stop the
preview and retain its data:

```powershell
docker compose -p lifeos-time-review -f docker-compose.yml -f compose.review.yml down
```

The example is for a fresh clone. Do not regenerate the password file when
reusing the same database volume.

### Quick manual check

1. Open Focus and start logging with a blank title. Reload and verify the
   original timer is still running. In another tab, do not start a second timer.
2. Switch to a named activity, stop it, and confirm the first interval closed
   when the second began, without doubling the elapsed time.
3. In Overview, check the totals for both categories. Edit the earlier entry
   to add a title and correct its interval. Verify the total updates.
4. Verify that Pomodoro sessions and the productivity score still behave as
   before.
