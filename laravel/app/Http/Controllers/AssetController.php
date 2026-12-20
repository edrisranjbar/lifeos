<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class AssetController
{
    private const MIME = [
        'html' => 'text/html; charset=utf-8', 'css' => 'text/css; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8', 'mjs' => 'application/javascript; charset=utf-8',
        'svg' => 'image/svg+xml', 'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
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

    public function __invoke(Request $request, string $path = ''): Response
    {
        $root = realpath(dirname(__DIR__, 4).'/public_html');
        $relative = trim($path, '/');
        if (! $root || preg_match('~(?:^|/)(?:\.|storage(?:/|$))~i', $relative)) {
            abort(404);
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
        $mime = self::MIME[$ext] ?? (preg_match('~^assets/i18n/(fa|ar)\.json$~D', $relative) ? 'application/json; charset=utf-8' : null);
        if ($mime === null) {
            abort(404);
        }

        require_once dirname(__DIR__, 4).'/lib/http_cache.php';

        return response()->file($resolved, ['Content-Type' => $mime, 'Cache-Control' => life_os_static_cache($ext, $request->query())]);
    }
}
