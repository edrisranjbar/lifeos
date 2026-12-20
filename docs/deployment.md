# Deployment guide

[← Project overview](../README.md)

## Upgrade to LifeOS 2

Laravel 13 is the only HTTP runtime for the app, REST API and MCP. **PHP 8.3+** is required outside Docker. Existing passwords, MySQL tables, attachments, settings and mail encryption keys stay in place; there is no data import or change of API URLs. The new session cookie requires a fresh browser sign-in.

1. Back up the database, private attachments (including hidden encryption-key files), and your configuration. Keep the same Compose project name, database credentials and named volumes.
2. Docker users: refresh `docker-compose.image.yml` from the release source, **keep your existing `.env`**, optionally pin `LIFEOS_VERSION=2.0.0`, then pull and recreate the app. Do not run `docker compose down -v`.
3. Native hosting: update code and dependencies together at the same install path. Keep `config.php` and your private attachment directory. Use the packaged zip or run Composer as below. Preserve your usual PHP worker user and enable PHP 8.3+.
4. Sign in, open a saved item and download an existing attachment. If using MCP, verify the existing bearer token against `/api/v1/dashboard` and restart the MCP client to pick up any tool-description changes.

For rollback, restore your previous code or pin the prior Docker image (`LIFEOS_VERSION=1.2.0`) and use your verified backup if a schema difference or data question prevents a clean downgrade. Never delete or reset volumes; take a fresh backup before restoring an older database so post-upgrade changes are not silently lost.

## Docker

`docker-compose.yml` runs Laravel 13 on PHP 8.3 + Apache with MySQL 8.4:

```sh
cp .env.example .env    # set LIFEOS_USERNAME, LIFEOS_PASSWORD and both database passwords
docker compose up -d
```

### Prebuilt image (no clone, no build)

Every release is also published as a multi-architecture image (`linux/amd64` and `linux/arm64`, so it runs on a Raspberry Pi) at `ghcr.io/edrisranjbar/lifeos`. `docker-compose.image.yml` is the same stack as `docker-compose.yml`, except that the app service pulls that image:

```sh
curl -fsSLO https://raw.githubusercontent.com/edrisranjbar/lifeos/main/docker-compose.image.yml
curl -fsSL https://raw.githubusercontent.com/edrisranjbar/lifeos/main/.env.example -o .env    # then edit it
docker compose -f docker-compose.image.yml up -d
```

- **Tags:** `latest` is the newest release and is what you get by default. Each release also publishes fixed versions (`2.0.0`, `2.0`); pin one with `LIFEOS_VERSION=2.0.0` in `.env`. `edge` is the current `main` if you want changes before they are released.
- **Upgrade:** `docker compose -f docker-compose.image.yml pull && docker compose -f docker-compose.image.yml up -d`. Keep the same project and volumes; take a backup first and follow the upgrade steps above.
- **Backups** below work the same way. Add `-f docker-compose.image.yml` to the compose commands if you started the stack from that file.

The app listens on `LIFEOS_PORT` (default 8080). Configuration comes from environment variables through `docker/config.php`, so no `config.php` is needed. Set `LIFEOS_API_TOKEN` to enable the HTTP API and MCP server; leave it empty to disable the API.

Data lives in two named volumes: `mysql` (the database) and `attachments` (Kanban files). Back up both. To upgrade, `git pull` and run `docker compose up -d --build`.

The `app` service has a healthcheck that requests `/login.php`, so `docker compose ps` reports `healthy`/`unhealthy` once Apache and PHP are actually serving pages, and `docker compose up --wait` (used in CI) waits for that instead of just the container starting.

Put a TLS-terminating reverse proxy (Caddy, Traefik or Nginx) in front of the container before exposing it to the internet. Prefer `LIFEOS_TRUSTED_PROXIES` with the proxy addresses/CIDRs **as seen by the app**. When this list is nonempty it takes precedence over `LIFEOS_TRUST_PROXY`. The app uses only `X-Forwarded-Proto` and `X-Forwarded-For` from trusted proxies: HTTPS gets a Secure session cookie and sign-in limits are applied to the client address. Never include a public client subnet. For an existing isolated single-proxy deployment, `LIFEOS_TRUST_PROXY=true` retains compatibility. Keep it false when clients can connect to the app directly.

The Laravel cookie key is stored in the private attachment volume if `LIFEOS_APP_KEY` is unset. You may set a stable `LIFEOS_APP_KEY` (non-Docker: `APP_KEY`) instead. Generate a separate value with `php -r 'echo "base64:".base64_encode(random_bytes(32)), PHP_EOL;'`. Do not reuse the API token or `LIFEOS_SECRET_KEY`; changing the cookie key signs out existing sessions. A container replacement can also clear local session files.

### Reverse proxy examples

Both examples assume the Docker container is listening on the host on port `8080` (the default `LIFEOS_PORT`). Change `example.com` to your domain and `8080` if you configured a different `LIFEOS_PORT`.

With `LIFEOS_TRUST_PROXY=true`, the container must be reachable only through the proxy. Otherwise anyone could connect to port 8080 directly and send their own `X-Forwarded-For`. Docker publishes the port on every interface by default, so bind it to localhost in `.env`:

```sh
LIFEOS_PORT=127.0.0.1:8080
```

#### Caddy (`Caddyfile`)

Caddy automatically provisions and renews TLS certificates and forwards standard proxy headers:

```caddy
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

#### Nginx (`/etc/nginx/conf.d/lifeos.conf`)

An nginx virtual host block with TLS termination:

```nginx
server {
    listen 80;
    server_name example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name example.com;

    ssl_certificate /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Sign-in credentials after setup

Schema version 3 adds multiple administrator accounts and assigns all existing personal records to the original account (`id=1`). Login and credential changes then use `app_users`; `app_credentials` is retained as a legacy bootstrap table. New accounts start without personal records. See [account management and migration](accounts.md) before upgrading an existing host. Deploy the backend, storage helper and versioned browser entry pages together; the migration runs on the first database connection.

The configured sign-in `username` and `password` (Docker: `LIFEOS_USERNAME` and `LIFEOS_PASSWORD`) are required only when creating the initial `app_credentials` row. After setup, you can remove these bootstrap values from `config.php` or `.env`; keep all database connection credentials. For Docker, recreate the app container to remove the old values from its environment. Login and session validation use the username and password hash stored in MySQL; changing bootstrap values does not reset an existing account. Manage sign-in credentials in Settings.

An empty credentials table still requires non-empty bootstrap values and fails with an explicit setup error if either is missing. Restore the credentials row with your database backup when recovering an installation. LifeOS 2 does not reuse legacy session cookies. Existing accounts sign in again with their current passwords.

## Shared hosting release zip

Each tagged release publishes a `lifeos-<version>.zip` with Composer dependencies included.

1. Extract the zip into the dedicated install directory, above the web root. Use `laravel/public` as the document root when you control it. If Apache/cPanel fixes the web root to `public_html`, the included rewrite rules and `router.php` forward requests to Laravel. Keep `laravel/`, `config.php` and private storage out of the web root.
2. For a fresh install, copy `config.example.php` to `config.php` and enter MySQL details and initial sign-in. For an upgrade, use a clean release tree instead of extracting on top of old code, so deleted standalone PHP files are not left behind. Preserve the existing config.php, private attachment/key directory, and Laravel storage. Keep the same final installation path when using the default path-derived private storage directory.
3. Ensure the PHP worker can write to `laravel/storage/`, `laravel/bootstrap/cache/`, and the existing private attachment/key directory. If the private directory is missing and cannot be created by PHP, create it for the worker outside the document root.
4. Open your site and sign in. The first database connection initializes or updates the existing schema.

For a source checkout, run `composer install --working-dir=laravel --no-dev --optimize-autoloader` and create the writable directories if needed:

```sh
mkdir -p laravel/bootstrap/cache laravel/storage/framework/{cache,sessions,views} laravel/storage/logs
```

To build the same zip locally, run `bash tools/build-release.sh /absolute/path/lifeos.zip` from a committed checkout. Building the ZIP needs Node 22.12+ (22.x) or Node 24 and npm in addition to Composer. Installing the prebuilt ZIP does not require either Node or npm. A raw GitHub source archive does not bundle Composer dependencies or Vue assets.

### Apache and Nginx

For Apache, enable rewrites and the supplied `.htaccess` configuration. For Nginx/PHP-FPM set the root to `laravel/public` and use the standard single-front-controller rule (`try_files $uri /index.php?$query_string;`). Pass the authorization header to PHP for bearer requests and do not route arbitrary PHP files. Run regular PHP workers rather than persistent Laravel Octane workers.

A flattened installation with the private backend under the web root is not supported. Use an install directory above the document root, or Docker.

### Coordinated updates

Deploy `state.php`, `lib/`, and `assets/storage.js` together. Browser saves carry revisions; clients without revisions are rejected to protect newer data. Reload already-open clients after deployment.

Deploy the matching Laravel controller and Kanban browser assets together. The mutation transfers the complete card and updates attachment board associations transactionally.

## Configuration

| Setting | Purpose |
| --- | --- |
| `db_host`, `db_port`, `db_name` | Database connection location |
| `db_user`, `db_password` | Database account |
| `username`, `password` | Initial browser sign-in credentials |
| `api_token` | Dedicated bearer token for external clients |
| `api_allow_secret_notes` | Explicitly allow secret-note API access; default is false |

`LIFEOS_API_TOKEN` on the PHP process takes precedence over the configured API token. An empty environment value disables API access. See the [API reference](api.md) for token requirements.

After initial setup, manage the browser username and password through **Settings → Sign-in credentials**. Editing the seed credentials in the configuration does not replace an existing database login.

## Backups and recovery

Back up these resources together:

- The MySQL database, including `app_state`, habit tables, sign-in credentials, and attachment metadata.
- Private attachment files.
- Deployment configuration (`.env` or `config.php`), stored securely outside the repository.

> **Note**: Backups contain private notes, credentials, and attachments. Store backup files securely with restricted file permissions.

### Docker backup commands

From the directory containing your `docker-compose.yml` and `.env`:

1. **Dump the MySQL database**:
   ```sh
   docker compose exec -T db sh -c 'exec mysqldump -u lifeos -p"$MYSQL_PASSWORD" lifeos' > lifeos-db-backup.sql
   ```
   *(Or using root credentials: `docker compose exec -T db sh -c 'exec mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" lifeos' > lifeos-db-backup.sql`)*

2. **Back up the attachments volume**:
   ```sh
   docker run --rm -v lifeos_attachments:/data/attachments -v "$(pwd)":/backup alpine tar czf /backup/lifeos-attachments-backup.tar.gz -C /data/attachments .
   ```
   *(If your Compose project name differs from `lifeos`, use `docker volume ls` to find your `<project>_attachments` volume name).*

3. **Back up configuration**:
   ```sh
   cp .env lifeos-env-backup
   ```

### Docker restore commands

To restore into a fresh installation:

1. **Restore configuration and start database container**:
   ```sh
   cp lifeos-env-backup .env
   docker compose up -d db
   ```

2. **Restore MySQL database**:
   ```sh
   docker compose exec -T db sh -c 'exec mysql -u lifeos -p"$MYSQL_PASSWORD" lifeos' < lifeos-db-backup.sql
   ```

3. **Restore attachments volume**:
   ```sh
   docker run --rm -v lifeos_attachments:/data/attachments -v "$(pwd)":/backup alpine tar xzf /backup/lifeos-attachments-backup.tar.gz -C /data/attachments
   ```

4. **Start all services**:
   ```sh
   docker compose up -d
   ```

### Verify your backup

To verify that the backup is valid and intact:
1. Run `docker compose ps` and confirm both `app` and `db` report `healthy`.
2. Open `http://localhost:8080` (or your configured `LIFEOS_PORT`), sign in with your credentials, and verify existing habits, notes, and boards display as expected.

Attachment files are stored outside the public directory in a `.lifeos-files-*` directory derived from the backend location (or mounted at `/data/attachments` in the container). Moving the backend can change that derived path; restore the uploaded files into the directory used by the new deployment.

Existing browser data is imported once. Conflicting older snapshots are retained as `legacy_backup_*` rows in `app_state`. Preserve these records when backing up or migrating.

## Migrating Habittify from SQLite

Run the migration **before opening Habittify** against the new MySQL database:

```sh
php migrate-sqlite.php /absolute/path/to/habits.db
```

The migration requires PHP `pdo_sqlite` and empty target categories, habits, and habit-log tables. It refuses a populated target and leaves the SQLite source unchanged. Opening Habittify first can seed defaults, so migration order matters.

## External services

### Notepad revision storage

Schema version 5 adds the private `notepad_revisions` table and seeds a baseline
for existing notes on upgrade. Deploy `notepad-history.php`, `lib/schema.php`,
`lib/state_store.php`, `lib/notepad_history.php`, the Laravel controllers and the Notepad
assets together. The flattened-host deployment allowlist must include
`notepad-history.php`. Database backups must include this table to preserve history.

History is captured in the same transaction as browser and MCP state writes.
Title, body and format changes create versions; navigation and timestamps alone
do not. Deleting a document retains its text in history. No history is pruned
automatically, so storage grows with edits. Versions before installation cannot
be reconstructed automatically. History is scoped to the authenticated user,
excluded from general app-state sync, and includes paginated metadata plus
on-demand snapshots. Restore requires session CSRF and the current state revision;
it retains the overwritten content and changes only the selected document.

The weather endpoint requires PHP cURL and outbound verified HTTPS access to Open-Meteo.

The optional MCP server runs separately as a Node.js stdio process. It communicates with the application over HTTPS and needs only the application URL and API token. See the [MCP guide](../mcp/README.md).

## Single-document Vue workspace rollout

The release ZIP and Docker image carry both the existing `assets/vue/`
bundles and the opt-in `assets/vue-spa/` entry and hashed chunks. On a
shared host, upload the release assets before replacing the workspace entry
HTML, and leave the previous hashed chunks available for open tabs. Use an
authenticated staging instance for `/?shell=spa#/dashboard`. Removing the
query flag restores the framed workspace; `?ui=legacy` restores the static
fallback. Neither rollback changes database schema or restores old records.
See [Vue workspace testing and release gates](vue-workspace.md) before any
default cutover.
