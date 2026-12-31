<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use Illuminate\Http\Request;
use Illuminate\Http\Exceptions\HttpResponseException;
use NotepadShares;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class NotepadSharesController extends BrowserEndpoint
{
    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/notepad_shares.php';
        try {
            $this->method($request, ['GET', 'POST']);
            $owner = (int) $request->attributes->get('lifeos.account')['id'];
            $shares = new NotepadShares($this->database->connection());
            $transport = notepad_invite_transport($this->database->config());
            if ($request->isMethod('GET')) {
                return $this->reply(['grants' => $shares->listForOwner($owner, $request->query('note')),
                    'csrf' => $request->session()->token(), 'emailAvailable' => $transport !== null]);
            }
            if (!$this->csrf($request)) throw new ApiException(403, 'invalid_request_token', 'Invalid request token. Reload and try again.');
            $body = $this->body($request);
            $action = api_enum($body['action'] ?? null, 'action', ['create', 'revoke']);
            if ($action === 'create') return $this->reply($shares->create($owner, $body, $transport), 201);
            api_fields($body, ['action', 'id']);
            return $this->reply($shares->revoke($owner, $body['id'] ?? null));
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage(), 'code' => $error->errorCode], $error->status);
        } catch (HttpResponseException $response) {
            throw $response;
        } catch (Throwable $error) {
            error_log('LifeOS note sharing: '.get_class($error));
            return $this->reply(['error' => 'Unable to manage note sharing.'], 503);
        }
    }
}
