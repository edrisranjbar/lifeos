<?php

declare(strict_types=1);

require getenv('LIFEOS_TEST_AUTOLOAD') ?: dirname(__DIR__).'/vendor/autoload.php';
require_once dirname(__DIR__).'/app/Infrastructure/Database.php';
require_once dirname(__DIR__).'/app/Http/Middleware/TrustedProxy.php';
require_once dirname(__DIR__).'/app/Http/Middleware/SecurityHeaders.php';

use Illuminate\Http\Request;
use LifeOS\Http\Middleware\SecurityHeaders;
use LifeOS\Http\Middleware\TrustedProxy;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;

$proxy = new TrustedProxy(new Database());
$headers = new SecurityHeaders();
foreach (['0.0.0.0/0'=>false, '::/0'=>false, '192.0.2.10/32'=>true] as $setting => $trusted) {
    putenv('LIFEOS_TRUSTED_PROXIES='.$setting);
    $req = Request::create('http://example.test/', 'GET', [], [], [], ['REMOTE_ADDR'=>'192.0.2.10', 'HTTP_X_FORWARDED_PROTO'=>'https', 'HTTP_X_FORWARDED_FOR'=>'198.51.100.1']);
    $result = $proxy->handle($req, fn ($request) => $headers->handle($request, fn () => new Response('ok')));
    if ($req->isSecure() !== $trusted || $result->headers->has('Strict-Transport-Security') !== $trusted) throw new RuntimeException('Unexpected proxy trust for '.$setting);
    if ($req->ip() !== ($trusted ? '198.51.100.1' : '192.0.2.10')) throw new RuntimeException('Unexpected client address for '.$setting);
    if (!str_contains($result->headers->get('Content-Security-Policy'), "script-src 'self';")) throw new RuntimeException('Unsafe script policy');
}
putenv('LIFEOS_TRUSTED_PROXIES');
foreach (['/shared-note', '/shared-note.php', '/notepad-shares.php', '/assets/vue/shared-note.mjs', '/assets/shared-note.css'] as $path) {
    $req = Request::create('https://example.test'.$path, 'GET');
    $result = $headers->handle($req, fn () => new Response('fixture'));
    if ($result->headers->get('Referrer-Policy') !== 'no-referrer' || !$result->headers->hasCacheControlDirective('no-store')
        || $result->headers->get('X-Frame-Options') !== 'DENY'
        || !str_contains($result->headers->get('Content-Security-Policy'), "frame-ancestors 'none'")) {
        throw new RuntimeException('Unsafe shared note security headers');
    }
}
echo "security middleware proxy, CSP, HSTS and shared-note headers passed\n";
