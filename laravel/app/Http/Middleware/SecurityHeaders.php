<?php

declare(strict_types=1);

namespace LifeOS\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class SecurityHeaders
{
    private const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $response->headers->set('Content-Security-Policy', self::CSP);
        $response->headers->set('X-Frame-Options', 'SAMEORIGIN');
        $shared = in_array($request->path(), ['shared-note', 'shared-note.php', 'shared-note.html', 'notepad-shares.php', 'assets/vue/shared-note.mjs', 'assets/shared-note.css'], true);
        $response->headers->set('Referrer-Policy', $shared ? 'no-referrer' : 'strict-origin-when-cross-origin');
        if ($shared) {
            $response->headers->set('Cache-Control', 'private, no-store');
            $response->headers->set('X-Robots-Tag', 'noindex, nofollow');
            $response->headers->set('X-Frame-Options', 'DENY');
            $response->headers->set('Content-Security-Policy', str_replace("frame-ancestors 'self'", "frame-ancestors 'none'", self::CSP));
        }
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        if ($request->isSecure()) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000');
        }

        return $response;
    }
}
