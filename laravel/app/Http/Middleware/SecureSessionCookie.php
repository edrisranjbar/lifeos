<?php

declare(strict_types=1);

namespace LifeOS\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class SecureSessionCookie
{
    public function handle(Request $request, Closure $next): Response
    {
        // Retain explicit HTTPS-only deployments; never emit an insecure cookie over HTTPS.
        $original = config('session.secure');
        config(['session.secure' => $request->isSecure() || $original === true]);
        try {
            return $next($request);
        } finally {
            config(['session.secure' => $original]);
        }
    }
}
