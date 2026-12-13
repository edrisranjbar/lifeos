<?php

declare(strict_types=1);

namespace LifeOS\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use LifeOS\Application\AccountScope;
use LifeOS\Http\ApiResponses;
use LifeOS\Infrastructure\Database;
use PDOException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class BearerAccount
{
    public function __construct(private Database $database, private AccountScope $scope) {}

    public function handle(Request $request, Closure $next): Response
    {
        require_once dirname(__DIR__, 4).'/lib/api_token.php';

        try {
            $config = $this->database->config();
            if (! api_token_valid((string) $request->header('Authorization'), api_configured_token($config))) {
                return ApiResponses::error(401, 'unauthorized', 'A valid API bearer token is required.')
                    ->header('WWW-Authenticate', 'Bearer realm="LifeOS"');
            }
            $id = filter_var($config['api_user_id'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id === false) {
                return ApiResponses::error(401, 'unauthorized', 'The API account is unavailable.');
            }

            $query = $this->database->connection()->prepare('SELECT id FROM app_users WHERE id = ? AND active = 1');
            $query->execute([$id]);
            if (! $query->fetchColumn()) {
                return ApiResponses::error(401, 'unauthorized', 'The API account is unavailable.');
            }
        } catch (PDOException $error) {
            error_log('LifeOS API database failure ('.$error->getCode().').');

            return ApiResponses::error(503, 'database_unavailable', 'Database unavailable.');
        } catch (Throwable $error) {
            error_log('LifeOS API authentication failure: '.get_class($error));

            return ApiResponses::error(500, 'internal_error', 'Unable to process this request.');
        }

        return $this->scope->run($id, fn () => $next($request));
    }
}
