<?php

declare(strict_types=1);

namespace LifeOS\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class TrustedProxy
{
    public function __construct(private Database $database) {}

    public function handle(Request $request, Closure $next): Response
    {
        $configured = trim((string) getenv('LIFEOS_TRUSTED_PROXIES'));
        if ($configured !== '') {
            // Only explicit addresses/CIDRs. Never accept a wildcard from this list.
            $proxies = array_values(array_filter(array_map('trim', explode(',', $configured)), static function (string $entry): bool {
                [$address, $prefix] = array_pad(explode('/', $entry, 2), 2, null);
                if (! filter_var($address, FILTER_VALIDATE_IP)) {
                    return false;
                }

                return $prefix === null || (ctype_digit($prefix) && (int) $prefix > 0 && (int) $prefix <= (str_contains($address, ':') ? 128 : 32));
            }));
        } else {
            // Compatibility with operators who enabled the existing single-proxy mode.
            $proxies = $this->trustSingleProxy() ? [(string) $request->server('REMOTE_ADDR')] : [];
        }
        Request::setTrustedProxies($proxies, Request::HEADER_X_FORWARDED_FOR | Request::HEADER_X_FORWARDED_PROTO);

        return $next($request);
    }
    private function trustSingleProxy(): bool
    {
        $environment = getenv('LIFEOS_TRUST_PROXY');
        if ($environment !== false) {
            return $environment === 'true';
        }
        try {
            return ($this->database->config()['trust_proxy'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }
}
