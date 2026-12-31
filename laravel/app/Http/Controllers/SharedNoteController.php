<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Request;
use Illuminate\Http\Exceptions\HttpResponseException;
use LifeOS\Application\BrowserAccounts;
use LifeOS\Infrastructure\Database;
use NotepadShares;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class SharedNoteController extends BrowserEndpoint
{
    public function __construct(Database $database, private BrowserAccounts $accounts)
    {
        parent::__construct($database);
    }

    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/notepad_shares.php';
        try {
            $this->method($request, ['GET', 'POST']);
            $account = $this->accounts->current($request->session());
            if ($request->isMethod('GET')) {
                return $this->reply(['csrf' => $request->session()->token(), 'authenticated' => $account !== null]);
            }
            if (!$this->csrf($request)) throw new ApiException(403, 'invalid_request_token', 'Invalid request token. Reload and try again.');
            $body = $this->body($request);
            $shares = new NotepadShares($this->database->connection());
            $actor = $account === null ? null : (int) $account['id'];
            if (($body['action'] ?? null) === 'list') {
                api_fields($body, ['action']);
                if ($actor === null) throw new ApiException(401, 'authentication_required', 'Sign in to access your shared notes.');
                return $this->reply(['notes' => $shares->listForRecipient($actor)]);
            }
            return $this->reply($shares->access($actor, $body));
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage(), 'code' => $error->errorCode], $error->status);
        } catch (HttpResponseException $response) {
            throw $response;
        } catch (Throwable $error) {
            // No content, request data, token, email, account ID, or SQL details are logged.
            error_log('LifeOS shared note: '.get_class($error));
            return $this->reply(['error' => 'Unable to access the shared note.'], 503);
        }
    }
}
