<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use PDOException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class UsersController extends BrowserEndpoint
{
    public function handle(Request $request): Response
    {
        try {
            $db = $this->database->connection();
            $actor = $request->attributes->get('lifeos.account');
            if ($actor['role'] !== 'admin') {
                return $this->reply(['error' => 'Account administration is unavailable.'], 403);
            }
            $method = $request->method();
            if ($method === 'GET') {
                return $this->reply(['users' => array_map($this->publicUser(...), $db->query('SELECT id, username, role, active, created_at FROM app_users ORDER BY id')->fetchAll()), 'current_user_id' => life_os_user_id(), 'csrf' => $request->session()->token()]);
            }
            if ($method !== 'POST') {
                return $this->reply(['error' => 'Method not allowed.'], 405);
            }
            if (! $this->csrf($request)) {
                return $this->reply(['error' => 'Reload Settings and try again.'], 403);
            }
            $raw = $this->rawBody($request, 8000);
            if (strlen($raw) > 8000) {
                return $this->reply(['error' => 'Request is too large.'], 413);
            }
            $input = json_decode($raw, true);
            if (! is_array($input)) {
                return $this->reply(['error' => 'Invalid account request.'], 400);
            }
            foreach (['action', 'username', 'password', 'confirm_password', 'current_password', 'role'] as $field) {
                if (isset($input[$field]) && ! is_string($input[$field])) {
                    return $this->reply(['error' => 'Invalid account details.'], 400);
                }
            }
            $action = $input['action'] ?? '';
            if (! in_array($action, ['create', 'update'], true)) {
                return $this->reply(['error' => 'Invalid account action.'], 400);
            }
            $name = trim($input['username'] ?? '');
            $password = $input['password'] ?? '';
            if ($name === '' || strlen($name) > 190 || preg_match('/[\x00-\x20\x7f]/', $name)) {
                return $this->reply(['error' => 'Use a username of 1–190 characters without spaces.'], 400);
            }
            if (($action === 'create' || $password !== '') && (strlen($password) < 12 || strlen($password) > 72)) {
                return $this->reply(['error' => 'Use a password of 12–72 bytes.'], 400);
            }
            if ($password !== '' && ! hash_equals($password, $input['confirm_password'] ?? '')) {
                return $this->reply(['error' => 'The passwords do not match.'], 400);
            }
            if (isset($input['active']) && ! is_bool($input['active'])) {
                return $this->reply(['error' => 'Invalid account status.'], 400);
            }
            // Every account is an administrator with a separate private workspace.
            if (isset($input['role']) && $input['role'] !== 'admin') {
                return $this->reply(['error' => 'Every account must be an administrator.'], 400);
            }
            $id = filter_var($input['id'] ?? 0, FILTER_VALIDATE_INT);
            $active = $input['active'] ?? true;
            // Serialize account administration, including the last active administrator guard.
            $db->beginTransaction();
            $all = $db->query('SELECT id, username, password_hash, role, active FROM app_users ORDER BY id FOR UPDATE')->fetchAll();
            $current = null;
            $target = null;
            foreach ($all as $user) {
                if ((int) $user['id'] === life_os_user_id()) {
                    $current = $user;
                }
                if ((int) $user['id'] === $id) {
                    $target = $user;
                }
            }
            if (! $current || ! (bool) $current['active'] || $current['role'] !== 'admin' || ! password_verify($input['current_password'] ?? '', $current['password_hash'])) {
                $db->rollBack();

                return $this->reply(['error' => 'Your current password is incorrect.'], 403);
            }
            if ($action === 'create') {
                $query = $db->prepare('INSERT INTO app_users(username, password_hash, role, active) VALUES (?, ?, ?, 1)');
                $query->execute([$name, password_hash($password, PASSWORD_DEFAULT), 'admin']);
                $id = (int) $db->lastInsertId();
            } else {
                if (! $target) {
                    $db->rollBack();

                    return $this->reply(['error' => 'Account not found.'], 404);
                }
                if ($id === life_os_user_id()) {
                    $db->rollBack();

                    return $this->reply(['error' => 'Use My account to change your own sign-in details.'], 400);
                }
                $role = 'admin';
                $admins = count(array_filter($all, fn ($u) => (bool) $u['active'] && $u['role'] === 'admin'));
                $losesAdmin = (bool) $target['active'] && $target['role'] === 'admin' && (! $active || $role !== 'admin');
                if ($losesAdmin && $admins <= 1) {
                    $db->rollBack();

                    return $this->reply(['error' => 'Keep at least one active administrator.'], 409);
                }
                $hash = $password === '' ? $target['password_hash'] : password_hash($password, PASSWORD_DEFAULT);
                $query = $db->prepare('UPDATE app_users SET username = ?, password_hash = ?, role = ?, active = ? WHERE id = ?');
                $query->execute([$name, $hash, $role, (int) $active, $id]);
            }
            $db->commit();

            return $this->reply(['ok' => true, 'id' => $id], $action === 'create' ? 201 : 200);
        } catch (HttpResponseException $response) {
            throw $response;
        } catch (Throwable $error) {
            if (isset($db) && $db->inTransaction()) {
                $db->rollBack();
            }
            if ($error instanceof PDOException && $error->getCode() === '23000') {
                return $this->reply(['error' => 'That username is already in use.'], 409);
            }
            error_log('LifeOS account administration failed: '.get_class($error));

            return $this->reply(['error' => 'Unable to manage accounts. Try again.'], 503);
        }
    }

    private function publicUser(array $row): array
    {
        return ['id' => (int) $row['id'], 'username' => $row['username'], 'role' => $row['role'],
            'active' => (bool) $row['active'], 'created_at' => $row['created_at']];
    }
}
