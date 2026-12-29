# LifeOS production on DirectAdmin

This workflow runs after the Tests workflow succeeds for a main push. It builds the tested Git commit, checks the current branch head again and sends a signed ZIP over explicit FTPS on port 21. Only committed changes ship. Reconcile local changes already deployed manually before enabling this workflow.

## One-time setup

1. Verify the current domain router and storage layout before installing. The scripts expect the existing Laravel installation at releaseb88e15d beside public_html. Keep that folder as the configuration, key path, session storage and initial fallback. Back up the router, config, private files and database outside the FTP inbox. Check available disk space for the current site, a full new release, the ZIP and temporary files.
2. In the life.edii.ir domain directory create lifeos-deploy and lifeos-deploy/inbox, both private and owned by the web account. Install install.php inside lifeos-deploy, outside public_html and the inbox. Create an empty lifeos-inbox marker file in the inbox. Create a dedicated FTP account jailed to that inbox only. Verify explicit TLS works with the certificate for edii.ir. Never reuse the existing web-root FTP login.
3. Generate a fresh 64-character lowercase hex key with a password manager or openssl rand -hex 32. Save it as lifeos-deploy/signing.key with owner-only permissions (0600). Keep the key outside the repository and inbox. Use the same value for LIFEOS_SIGNING_KEY below.
4. Verify PHP CLI 8.4 with zip, curl, shared Laravel storage access and HTTPS access to the site. Schedule the following DirectAdmin cron job every minute, substituting the host's actual PHP binary and absolute domain directory.

       /usr/local/php84/bin/php /absolute/domain/lifeos-deploy/install.php >> /absolute/domain/lifeos-deploy/install.log 2>&1

5. Save the original public_html/router.php privately. Install the supplied router.php in its place. Keep .htaccess unchanged. Confirm login and authenticated access still work before enabling deployment. The first release falls back to releaseb88e15d if activation fails.
6. In GitHub protect main against direct or unreviewed changes and require review of workflow, installer and build changes. Create the production environment restricted to main. Store LIFEOS_FTP_USER, LIFEOS_FTP_PASSWORD and LIFEOS_SIGNING_KEY as environment secrets. Use a required reviewer for the first deployment if supported. Remove that approval gate only when fully automatic deployment is intended. Set the repository Actions variable LIFEOS_DEPLOY_ENABLED to true last.
7. Push to main and check both Actions runs, the private cron log and the live login. Verify existing attachments, saved integrations, and prior data. A login response alone does not verify every feature. Run database migrations separately after review. Update the private installer manually when its code changes.

## Recovery

Disable LIFEOS_DEPLOY_ENABLED and pause cron before intervening. A failed login check restores the preceding release pointer. After a successful login check the previous managed build is deleted. Redeploy by reverting the Git change and pushing to main. Retain the shared bootstrap directory and data backups. Never delete storage links recursively. An interrupted upload may leave an unsigned archive in the inbox. Remove only abandoned transfers after confirming no workflow is running. Rotate all deployment secrets if exposed.
