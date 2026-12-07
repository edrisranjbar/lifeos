<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use DateTimeImmutable;
use Illuminate\Http\Request;
use StateStore;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class ObligationsController extends BrowserEndpoint
{
    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/state_store.php';
        require_once dirname(__DIR__, 4).'/lib/obligations.php';
        $query = $request->query();
        try {
            $store = new StateStore($this->database->connection());
            return life_os_with_workspace_dates($store, function () use ($store, $request, $query): Response {
                $method = $request->method();
                $this->method($request, ['GET', 'POST']);
                if ($method === 'POST') {
                    if (! $this->csrf($request)) {
                        throw new ApiException(403, 'invalid_request_token', 'Reload before saving.');
                    }

                    return $this->envelope(obligation_mutate($store, $this->body($request)));
                }
                if (isset($query['occurrence'])) {
                    return $this->envelope(obligation_find($store->get(OBLIGATIONS_KEY, obligations_default()), $query['occurrence'], finance_periods($store)));
                }
                $start = api_date($query['start'] ?? substr(api_today(), 0, 7).'-01', 'start');
                $end = api_date($query['end'] ?? (new DateTimeImmutable($start ?? api_today()))->modify('last day of this month')->format('Y-m-d'), 'end');
                if (! $start || ! $end || $start > $end || $end > (new DateTimeImmutable(api_today()))->modify('+5 years')->format('Y-m-d') || (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days > 366) {
                    throw new ApiException(422, 'validation_error', 'Choose a date range of at most one year, up to five years ahead.');
                }

                return $this->envelope(obligation_view($store->get(OBLIGATIONS_KEY, obligations_default()), finance_periods($store), $start, $end));
            });
        } catch (ApiException $error) {
            return $this->failure($error->status, $error->errorCode, $error->getMessage());
        } catch (Throwable $error) {
            error_log('LifeOS obligations: '.get_class($error));

            return $this->failure(503, 'obligations_unavailable', 'Unable to load or save financial commitments.');
        }
    }
}
