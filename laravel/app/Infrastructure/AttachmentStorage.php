<?php

declare(strict_types=1);

namespace LifeOS\Infrastructure;

use Illuminate\Http\UploadedFile;
use RuntimeException;

final class AttachmentStorage
{
    private function directory(): string
    {
        $root = dirname(__DIR__, 3);

        return dirname($root).'/.lifeos-files-'.substr(hash('sha256', $root), 0, 12);
    }

    public function path(string $id): string
    {
        if (! preg_match('/^[a-f0-9]{32}$/D', $id)) {
            throw new RuntimeException('Invalid attachment ID.');
        }

        return $this->directory().'/'.$id.'.bin';
    }

    public function put(string $id, UploadedFile $file): void
    {
        $path = $this->path($id);
        $directory = dirname($path);
        if (! is_dir($directory) && ! mkdir($directory, 0750, true) && ! is_dir($directory)) {
            throw new RuntimeException('Cannot create attachment directory.');
        }
        $file->move($directory, basename($path));
        chmod($path, 0640);
    }

    public function remove(string $id): void
    {
        $path = $this->path($id);
        if (is_file($path) && ! unlink($path)) {
            error_log('Unable to remove LifeOS attachment bytes.');
        }
    }
}
