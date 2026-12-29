<?php
declare(strict_types=1);

$base = dirname(__DIR__);
$pointer = $base.'/lifeos-deploy/current';
$id = is_file($pointer) ? trim(file_get_contents($pointer)) : '';
if (preg_match('/^[a-f0-9]{40}-[a-f0-9]{16}$/D', $id) && is_file("$base/build-$id/laravel/public/index.php")) {
    $_ENV['LARAVEL_STORAGE_PATH'] = $base.'/releaseb88e15d/laravel/storage';
    header("X-LifeOS-Release: $id");
    require "$base/build-$id/laravel/public/index.php";
} else {
    require "$base/releaseb88e15d/laravel/public/index.php";
}
