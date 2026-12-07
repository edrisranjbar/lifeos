<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use RuntimeException;

final class SessionKey
{
    /** Bootstrap only this runtime's cookie key; never replace the mail/API keys. */
    public static function resolve(mixed $configured): string
    {
        if (is_string($configured) && $configured !== '') {
            return $configured;
        }

        $root = dirname(__DIR__, 3);
        $directory = dirname($root).'/.lifeos-files-'.substr(hash('sha256', $root), 0, 12);
        $mask = umask(0077);
        try {
            if (! is_dir($directory) && ! @mkdir($directory, 0700, true) && ! is_dir($directory)) {
                throw new RuntimeException('LifeOS private storage is not writable. Set APP_KEY or grant write access.');
            }

            $file = @fopen($directory.'/.laravel-app-key', 'c+b');
            if ($file === false) {
                throw new RuntimeException('LifeOS session key cannot be opened.');
            }
            try {
                if (! flock($file, LOCK_EX)) {
                    throw new RuntimeException('LifeOS session key cannot be locked.');
                }
                $stored = stream_get_contents($file);
                if ($stored === '') {
                    $stored = base64_encode(random_bytes(32));
                    if (fwrite($file, $stored) !== strlen($stored) || ! fflush($file)) {
                        throw new RuntimeException('LifeOS session key could not be saved.');
                    }
                }
                $key = is_string($stored) ? base64_decode(trim($stored), true) : false;
                if ($key === false || strlen($key) !== 32) {
                    throw new RuntimeException('LifeOS session key is invalid; do not overwrite it without a backup.');
                }

                return 'base64:'.base64_encode($key);
            } finally {
                fclose($file);
            }
        } finally {
            umask($mask);
        }
    }
}
