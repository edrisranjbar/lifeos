<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use LifeOS\Infrastructure\Database;
use Symfony\Component\HttpFoundation\Response;

abstract class BrowserEndpoint
{
    public function __construct(protected Database $database) {}

    final public function __invoke(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/api_response.php';

        return $this->handle($request);
    }

    abstract public function handle(Request $request): Response;

    protected function reply(array $payload, int $status = 200, array $headers = []): Response
    {
        return response()->json(
            $payload, $status, $headers + ['Cache-Control' => 'no-store'],
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
        );
    }

    protected function envelope(mixed $payload, int $status = 200): Response
    {
        return $this->reply(['data' => $payload], $status);
    }

    protected function failure(int $status, string $code, string $message, array $details = []): Response
    {
        return $this->reply(['error' => ['code' => $code, 'message' => $message, 'details' => (object) $details]], $status);
    }

    protected function rawBody(Request $request, int $limit = 1_000_000): string
    {
        $raw = stream_get_contents($request->getContent(true), $limit + 1);

        return is_string($raw) ? $raw : '';
    }

    protected function body(Request $request): array
    {
        if ((int) $request->header('Content-Length') > 1_000_000) {
            throw new ApiException(413, 'payload_too_large', 'Request exceeds 1 MB.');
        }

        return api_decode_body($this->rawBody($request));
    }

    protected function csrf(Request $request): bool
    {
        $token = $request->session()->token();

        return is_string($token) && $token !== '' && hash_equals($token, (string) $request->header('X-CSRF-Token'));
    }

    protected function method(Request $request, array $allowed): void
    {
        if (! $request->isMethodSafe() || $request->isMethod('GET')) {
            if (in_array($request->method(), $allowed, true)) {
                return;
            }
        }
        throw new HttpResponseException($this->failure(405, 'method_not_allowed', 'Method not allowed.')
            ->header('Allow', implode(', ', $allowed)));
    }
}
