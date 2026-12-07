<?php

declare(strict_types=1);

namespace LifeOS\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use LifeOS\Application\AccountScope;
use LifeOS\Application\BrowserAccounts;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class BrowserAccount
{
    public function __construct(private BrowserAccounts $accounts, private AccountScope $scope) {}

    public function handle(Request $request, Closure $next): Response
    {
        try {
            $row = $this->accounts->current($request->session());
        } catch (Throwable $error) {
            error_log('LifeOS browser identity unavailable: '.get_class($error));
            $row = null;
        }
        if (! $row) {
            if ($request->expectsJson() || in_array($request->path(), ['habittify/api.php', 'state.php', 'credentials.php'], true)) {
                return response()->json(['error' => 'Authentication required.'], 401)->header('Cache-Control', 'no-store');
            }

            return redirect('/login.php?redirect='.rawurlencode($request->getRequestUri()))->header('Cache-Control', 'no-store');
        }

        require_once dirname(__DIR__, 4).'/lib/user_context.php';
        $request->attributes->set('lifeos.account', $row);

        return $this->scope->run((int) $row['id'], fn () => $next($request));
    }
}
