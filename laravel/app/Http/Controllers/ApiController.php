<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use LifeOS\Http\ApiResponses;
use LifeOS\Infrastructure\Database;
use PDOException;
use Throwable;

final class ApiController
{
    public function __construct(private Database $database) {}

    public function __invoke(Request $request, string $path = ''): JsonResponse
    {
        require_once dirname(__DIR__, 4).'/lib/api_router.php';

        try {
            if ((int) $request->header('Content-Length') > 1_000_000) {
                throw new ApiException(413, 'payload_too_large', 'Request exceeds 1 MB.');
            }
            $body = stream_get_contents($request->getContent(true), 1_000_001);
            [$data, $status] = api_dispatch(
                $this->database->connection(),
                $request->method(),
                $path,
                api_decode_body($body === false ? '' : $body),
                $request->query(),
                $this->database->config(),
            );

            return ApiResponses::success($data, $status);
        } catch (ApiException $error) {
            return ApiResponses::error($error->status, $error->errorCode, $error->getMessage(), $error->details);
        } catch (PDOException $error) {
            error_log('LifeOS API database failure ('.$error->getCode().').');

            return ApiResponses::error(503, 'database_unavailable', 'Database unavailable.');
        } catch (Throwable $error) {
            error_log('LifeOS API internal failure: '.get_class($error));

            return ApiResponses::error(500, 'internal_error', 'Unable to process this request.');
        }
    }
}
