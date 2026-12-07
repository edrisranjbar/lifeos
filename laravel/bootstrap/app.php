<?php

declare(strict_types=1);

use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;
use Illuminate\Foundation\Http\Middleware\TrimStrings;
use Illuminate\Http\Middleware\TrustProxies;
use LifeOS\Http\Middleware\SecureSessionCookie;
use LifeOS\Http\Middleware\TrustedProxy;
use Illuminate\Session\Middleware\StartSession;
use LifeOS\Http\Middleware\SecurityHeaders;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(web: __DIR__.'/../routes/web.php')
    ->withMiddleware(function (Middleware $middleware): void {
        // LifeOS browsers already use the CSRF token from state.php.
        // Validate that contract explicitly at the session boundary instead of running two token checks.
        $middleware->group('web', [EncryptCookies::class, AddQueuedCookiesToResponse::class, SecureSessionCookie::class, StartSession::class]);
        $middleware->remove([TrimStrings::class, ConvertEmptyStringsToNull::class]);
        $middleware->replace(TrustProxies::class, TrustedProxy::class);
        $middleware->append(SecurityHeaders::class);
    })
    ->withExceptions()
    ->create();
