<?php

declare(strict_types=1);

// Disposable app root; never inspect a real installation's encryption key.
$fixture = sys_get_temp_dir().'/lifeos_key_test_'.bin2hex(random_bytes(6));
$app = $fixture.'/app';
mkdir($app.'/lib', 0700, true);
$app = realpath($app);
$fixture = dirname($app);
foreach (['secret_box.php','runtime_config.php'] as $name) copy(dirname(__DIR__).'/lib/'.$name, $app.'/lib/'.$name);
putenv('LIFEOS_SECRET_KEY');
$storage = $fixture.'/.lifeos-files-'.substr(hash('sha256', $app), 0, 12);
$keyFile = $storage.'/.secret-key';
try {
    require $app.'/lib/secret_box.php';
    $before = umask();
    $key = secret_box_key();
    if (strlen($key) !== 32 || base64_decode(file_get_contents($keyFile), true) !== $key || umask() !== $before) throw new RuntimeException('Key creation failed.');
    if (PHP_OS_FAMILY !== 'Windows' && (fileperms($keyFile) & 0777) !== 0600) throw new RuntimeException('Key file permissions too broad.');
    // Child process performs fresh initialization, confirming persistence without printing the key.
    $sealed = secret_box_seal('fixture plaintext', 'fixture-context');
    $code = 'require $argv[1]; exit(secret_box_open($argv[2], "fixture-context") === "fixture plaintext" ? 0 : 1);';
    $proc = proc_open([PHP_BINARY, '-r', $code, $app.'/lib/secret_box.php', $sealed], [0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']], $pipes);
    if (!is_resource($proc)) throw new RuntimeException('Unable to start persistence check.');
    foreach ($pipes as $pipe) fclose($pipe);
    if (proc_close($proc) !== 0) throw new RuntimeException('Generated key did not persist across processes.');
    echo "secret key creation, permissions and persistence passed\n";
} finally {
    foreach ([$keyFile, $app.'/lib/secret_box.php', $app.'/lib/runtime_config.php'] as $path) if (is_file($path)) unlink($path);
    foreach ([$storage, $app.'/lib', $app, $fixture] as $path) if (is_dir($path)) rmdir($path);
}
