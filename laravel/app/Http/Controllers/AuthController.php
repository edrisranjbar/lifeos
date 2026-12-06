<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use Illuminate\Http\Request;
use LifeOS\Application\BrowserAccounts;
use LifeOsLoginThrottled;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class AuthController
{
    public function __construct(private BrowserAccounts $accounts) {}

    public function login(Request $request): Response
    {
        $to = self::sameOriginPath($request->query('redirect') ?? $request->input('redirect'));
        $session = $request->session();
        $error = '';
        $status = 200;
        $headers = ['Cache-Control' => 'no-store'];

        try {
            if ($request->isMethod('POST')) {
                $token = $request->input('_token');
                if (! is_string($token) || ! hash_equals($session->token(), $token)) {
                    return response('Invalid request token.', 403, $headers);
                }

                $username = $request->input('username');
                $password = $request->input('password');
                if (is_string($username) && strlen($username) <= 190 && is_string($password) && strlen($password) <= 4096 && $this->accounts->login($session, (string) $request->server('REMOTE_ADDR'), $username, $password)) {
                    return redirect($to, 302, $headers);
                }
                $error = 'Incorrect username or password.';
            } elseif ($this->accounts->current($session)) {
                return redirect($to, 302, $headers);
            }
        } catch (LifeOsLoginThrottled $e) {
            $status = 429;
            $headers['Retry-After'] = (string) $e->retryAfter;
            $error = 'Too many sign-in attempts. Try again in '.max(1, (int) ceil($e->retryAfter / 60)).' minute(s).';
        } catch (Throwable $e) {
            error_log('LifeOS login could not run: '.get_class($e));
            $status = 503;
            $error = 'Database setup or connection is not ready. Check config.php and your MySQL access.';
        }

        return response()->view('sign-in', ['redirect' => $to, 'error' => $error], $status, $headers);
    }

    public function logout(Request $request): Response
    {
        if (! $request->isMethod('POST')) {
            return response('', 405, ['Allow' => 'POST', 'Cache-Control' => 'no-store']);
        }

        $session = $request->session();
        if (! hash_equals($session->token(), (string) $request->header('X-CSRF-Token'))) {
            return response()->json(['error' => 'Invalid request token. Reload the page.'], 403, ['Cache-Control' => 'no-store']);
        }
        $session->invalidate();
        $session->regenerateToken();

        return $request->expectsJson()
            ? response()->json(['ok' => true], 200, ['Cache-Control' => 'no-store'])
            : redirect('/login.php', 303, ['Cache-Control' => 'no-store']);
    }

    private static function sameOriginPath(mixed $path): string
    {
        if (! is_string($path) || ! str_starts_with($path, '/') || str_starts_with($path, '//')
            || str_contains(rawurldecode($path), '\\') || preg_match('/[\x00-\x20\x7f]/', $path)
            || str_starts_with(rawurldecode($path), '//')) {
            return '/';
        }

        return $path;
    }
}
