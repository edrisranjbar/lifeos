<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use AiException;
use ApiException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class MailController extends BrowserEndpoint
{
    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/mail.php';
        $query = $request->query();
        try {
            $db = $this->database->connection();
            $method = $request->method();
            $this->method($request, ['GET', 'POST']);
            if ($method === 'GET') {
                $view = (string) ($query['view'] ?? 'settings');
                $account = mail_account($db);
                if ($view === 'settings') {
                    return $this->envelope(mail_settings_view($account));
                }
                if ($account === null) {
                    throw new ApiException(404, 'mail_not_connected', 'Connect your email in Settings.');
                }
                if ($view === 'inbox') {
                    set_time_limit(90);

                    return $this->envelope(mail_inbox($db, $account, ($query['refresh'] ?? '') === '1'));
                }
                if ($view === 'digest') {
                    return $this->envelope(['digest' => mail_digest($db), 'aiReady' => $account['ai_provider'] !== '' && $account['ai_model'] !== '']);
                }
                throw new ApiException(404, 'not_found', 'Unknown view.');
            }

            if (! $this->csrf($request)) {
                throw new ApiException(403, 'invalid_request_token', 'Invalid request token. Reload and try again.');
            }
            $body = $this->body($request);
            $action = (string) ($body['action'] ?? '');
            if ($action === 'save') {
                set_time_limit(90);

                return $this->envelope(mail_save_settings($db, $body));
            }
            if ($action === 'disconnect') {
                return $this->envelope(mail_disconnect($db));
            }
            if ($action === 'models') {
                api_fields($body, ['action', 'ai_provider', 'ai_base_url', 'ai_key']);
                $provider = (string) ($body['ai_provider'] ?? '');
                $key = (string) ($body['ai_key'] ?? '');
                $account = mail_account($db);
                try {
                    $base = $provider === 'openai_compatible' ? ai_base_url((string) ($body['ai_base_url'] ?? '')) : '';
                    // A blank key means "use the one already saved for this provider".
                    if ($key === '' && $account !== null && $account['ai_provider'] === $provider && ($provider !== 'openai_compatible' || $account['ai_base_url'] === $base)) {
                        $key = mail_ai_config($account)['key'] ?? '';
                    }
                    if ($key === '' && $provider !== 'openai_compatible') {
                        throw new ApiException(422, 'validation_error', 'Enter the API key first.');
                    }
                    return $this->envelope(['models' => ai_list_models(['provider' => $provider, 'key' => $key, 'baseUrl' => $base])]);
                } catch (AiException $error) {
                    throw new ApiException(502, 'mail_ai_failed', $error->getMessage());
                }
            }
            if ($action === 'digest') {
                $account = mail_account($db);
                if ($account === null) {
                    throw new ApiException(404, 'mail_not_connected', 'Connect your email in Settings.');
                }
                set_time_limit(240);

                return $this->envelope(['digest' => mail_generate_digest($db, $account), 'aiReady' => true]);
            }
            throw new ApiException(422, 'validation_error', 'Unknown action.');
        } catch (ApiException $error) {
            return $this->failure($error->status, $error->errorCode, $error->getMessage());
        } catch (HttpResponseException $response) {
            throw $response;
        } catch (Throwable $error) {
            error_log('LifeOS mail: '.get_class($error));

            return $this->failure(503, 'mail_failed', 'Email is unavailable right now. Please try again.');
        }
    }
}
