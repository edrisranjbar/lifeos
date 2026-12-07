<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Request;
use LifeOS\Application\BrowserAccounts;
use LifeOS\Application\UpdateOwnCredentials;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class CredentialsController extends BrowserEndpoint
{
    public function __construct(Database $database, private BrowserAccounts $accounts, private UpdateOwnCredentials $update)
    {
        parent::__construct($database);
    }

    public function handle(Request $request): Response
    {
        $row = $request->attributes->get('lifeos.account');
        $session = $request->session();

        if ($request->isMethod('GET')) {
            return $this->reply(['username' => $row['username'], 'user_id' => (int) $row['id'], 'role' => $row['role'], 'csrf' => $session->token()]);
        }
        if (! $request->isMethod('POST')) {
            return $this->reply(['error' => 'Method not allowed.'], 405, ['Allow' => 'GET, POST']);
        }
        if (! $this->csrf($request)) {
            return $this->reply(['error' => 'Refresh the page and try again.'], 403);
        }

        $raw = $this->rawBody($request, 20_000);
        if (strlen($raw) > 20_000) {
            return $this->reply(['error' => 'Request is too large.'], 413);
        }
        $input = json_decode($raw, true);
        if (! is_array($input)) {
            return $this->reply(['error' => 'Invalid request.'], 400);
        }
        foreach (['current_password', 'new_username', 'new_password', 'confirm_password'] as $name) {
            if (isset($input[$name]) && ! is_string($input[$name])) {
                return $this->reply(['error' => 'Invalid request.'], 400);
            }
        }

        $password = $input['current_password'] ?? '';
        $newUser = trim($input['new_username'] ?? '');
        $newPass = $input['new_password'] ?? '';
        if ($password === '') {
            return $this->reply(['error' => 'Enter your current password to confirm this change.'], 400);
        }
        if ($newUser === '' || strlen($newUser) > 190 || preg_match('/[\x00-\x20\x7f]/', $newUser)) {
            return $this->reply(['error' => 'Choose a username of 1–190 characters with no spaces.'], 400);
        }
        if ($newPass !== '' && (strlen($newPass) < 12 || strlen($newPass) > 72)) {
            return $this->reply(['error' => 'A new password must be between 12 and 72 bytes.'], 400);
        }
        if ($newPass !== '' && ! hash_equals($newPass, $input['confirm_password'] ?? '')) {
            return $this->reply(['error' => 'The new passwords do not match.'], 400);
        }

        try {
            $credentials = $this->update->run((int) $row['id'], $password, $newUser, $newPass);
            $session->regenerate(true);
            $this->accounts->refreshCredential($session, $credentials);

            return $this->reply(['ok' => true, 'username' => $newUser, 'csrf' => $session->token()]);
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage()], $error->status);
        } catch (Throwable $error) {
            error_log('LifeOS credential update failed: '.get_class($error));

            return $this->reply(['error' => 'Could not update sign-in credentials.'], 500);
        }
    }
}
