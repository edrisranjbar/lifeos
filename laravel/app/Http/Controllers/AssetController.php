<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class AssetController
{
    private const MODULES = [
        'calendar', 'finance', 'goals', 'growth', 'habittify',
        'kanban', 'notepad', 'notes', 'settings', 'todo',
    ];

    private const MIME = [
        'html' => 'text/html; charset=utf-8', 'css' => 'text/css; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8', 'mjs' => 'application/javascript; charset=utf-8',
        'svg' => 'image/svg+xml', 'png' => 'image/png', 'webp' => 'image/webp', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
        'ico' => 'image/x-icon', 'woff' => 'font/woff', 'woff2' => 'font/woff2', 'ttf' => 'font/ttf',
        'mp3' => 'audio/mpeg', 'm4a' => 'audio/mp4', 'ogg' => 'audio/ogg', 'wav' => 'audio/wav',
    ];

    public function loginBundle(Request $request): Response
    {
        $bundle = $this($request, 'assets/vue/login.mjs');
        // This unversioned URL is shared only for credential-free build output.
        $bundle->headers->set('Cache-Control', 'public, max-age=0, must-revalidate');

        return $bundle;
    }

    public function sharedNotePage(Request $request): Response
    {
        $response = $this($request, 'shared-note.html');
        $response->headers->set('Cache-Control', 'no-store');
        return $response;
    }

    public function sharedNoteBundle(Request $request): Response
    {
        $response = $this($request, 'assets/vue/shared-note.mjs');
        $response->headers->set('Cache-Control', 'no-store');
        return $response;
    }

    public function sharedNoteStyle(Request $request): Response
    {
        $response = $this($request, 'assets/shared-note.css');
        $response->headers->set('Cache-Control', 'no-store');
        return $response;
    }

    public function __invoke(Request $request, string $path = ''): Response
    {
        $root = realpath(dirname(__DIR__, 4).'/public_html');
        $relative = trim($path, '/');
        if (! $root || preg_match('~(?:^|/)(?:\.|storage(?:/|$))~i', $relative)) {
            abort(404);
        }

        // Resolve old bookmarks before checking for physical directories.
        $module = preg_replace('~/index\.html$~D', '', $relative);
        if (in_array($module, self::MODULES, true)) {
            $query = $request->getQueryString();
            $target = '/#/'.$module.($query === null ? '' : '?'.$query);

            return redirect($target)->header('Cache-Control', 'private, no-store');
        }

        $file = $root.'/'.($relative ?: 'index.html');
        if (is_dir($file)) {
            if (! str_ends_with($request->getPathInfo(), '/')) {
                $qs = $request->getQueryString();

                $path = '/'.implode('/', array_map('rawurlencode', explode('/', $relative))).'/';

                return redirect($path.($qs === null ? '' : '?'.$qs));
            }
            $file .= '/index.html';
        }
        $resolved = realpath($file);
        if (! $resolved || ! str_starts_with($resolved, $root.DIRECTORY_SEPARATOR) || ! is_file($resolved)
            || str_contains($resolved, DIRECTORY_SEPARATOR.'storage'.DIRECTORY_SEPARATOR)) {
            abort(404);
        }

        $ext = strtolower(pathinfo($resolved, PATHINFO_EXTENSION));
        $mime = self::MIME[$ext] ?? (preg_match('~^assets/i18n/(fa|ar|fr)\.json$~D', $relative) ? 'application/json; charset=utf-8' : null);
        if ($mime === null) {
            abort(404);
        }

        require_once dirname(__DIR__, 4).'/lib/http_cache.php';

        return response()->file($resolved, ['Content-Type' => $mime, 'Cache-Control' => life_os_static_cache($ext, $request->query())]);
    }
}
