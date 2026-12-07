<?php

declare(strict_types=1);

namespace LifeOS\Http;

use Illuminate\Http\JsonResponse;

final class ApiResponses
{
    public static function success(mixed $data, int $status): JsonResponse
    {
        return self::json(['data' => $data], $status);
    }

    public static function error(int $status, string $code, string $message, array $details = []): JsonResponse
    {
        return self::json(['error' => ['code' => $code, 'message' => $message, 'details' => (object) $details]], $status);
    }

    private static function json(array $payload, int $status): JsonResponse
    {
        return response()->json($payload, $status, ['Cache-Control' => 'no-store'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
