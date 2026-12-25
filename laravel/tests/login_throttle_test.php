<?php

declare(strict_types=1);

// The HTTP contract runner provisions the disposable loopback database.
require dirname(__DIR__).'/app/Infrastructure/LoginThrottle.php';

use LifeOS\Infrastructure\LoginThrottle;

function fixtureConnection(): PDO
{
    $name = getenv('LIFEOS_TEST_DB_NAME');
    $port = getenv('LIFEOS_TEST_DB_PORT');
    $password = getenv('LIFEOS_TEST_DB_PASSWORD');
    if (!is_string($name) || !preg_match('/^lifeos_laravel_test_[a-f0-9]{12}$/D', $name)
        || !is_string($port) || !ctype_digit($port) || (int) $port < 1 || (int) $port > 65535
        || !is_string($password)) {
        throw new RuntimeException('Use the disposable localhost fixture.');
    }
    return new PDO('mysql:host=127.0.0.1;port='.(int) $port.';dbname='.$name, 'root', $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$db = fixtureConnection();
$throttle = new LoginThrottle();

if (($argv[1] ?? '') === '--worker') {
    $deadline = microtime(true) + 20;
    while (!file_exists($argv[4])) {
        if (microtime(true) >= $deadline) {
            throw new RuntimeException('Worker barrier timed out.');
        }
        usleep(1000);
        clearstatcache(true, $argv[4]);
    }
    echo $throttle->reserve($db, $argv[2], $argv[3])['retryAfter'];
    exit;
}

// Failed reservations are not released. A valid account on the same address
// must not reset them, and equivalent IP and username encodings share a budget.
for ($i = 0; $i < 4; $i++) {
    check($throttle->reserve($db, '192.0.2.45', 'Victim')['retryAfter'] === 0, 'Initial attempt blocked.');
}
$valid = $throttle->reserve($db, '192.0.2.45', 'other');
check($valid['retryAfter'] === 0, 'Unrelated account blocked.');
$throttle->releaseSuccess($db, $valid['windows']);
check($throttle->reserve($db, '::ffff:192.0.2.45', ' victim ')['retryAfter'] === 0, 'Fifth attempt blocked.');
check($throttle->reserve($db, '192.0.2.45', 'VICTIM')['retryAfter'] > 0, 'Account budget reset or bypassed.');
$valid = $throttle->reserve($db, '192.0.2.45', 'other');
check($valid['retryAfter'] === 0, 'Account lockout affects unrelated account.');
$throttle->releaseSuccess($db, $valid['windows']);

// The broader address limit also catches attempts spread across accounts.
for ($i = 0; $i < 25; $i++) {
    check($throttle->reserve($db, '192.0.2.46', 'spray-'.$i)['retryAfter'] === 0, 'IP budget too small.');
}
check($throttle->reserve($db, '192.0.2.46', 'spray-extra')['retryAfter'] > 0, 'IP budget bypassed.');

// A success from an expired window must not release a newer reservation.
$old = $throttle->reserve($db, '192.0.2.47', 'expiry');
$age = $db->prepare('UPDATE login_throttle SET first_failure_at = ? WHERE throttle_key = ?');
$read = $db->prepare('SELECT failures FROM login_throttle WHERE throttle_key = ?');
$oldWindowStart = time() - 901;
foreach ($old['windows'] as $key => $first) {
    $age->execute([$oldWindowStart, $key]);
}
$new = $throttle->reserve($db, '192.0.2.47', 'expiry');
check($new['retryAfter'] === 0, 'Expired window did not reset.');
// Use the deliberately aged timestamp for the stale in-flight request.
$throttle->releaseSuccess($db, array_fill_keys(array_keys($old['windows']), $oldWindowStart));
foreach ($new['windows'] as $key => $first) {
    $read->execute([$key]);
    check((int) $read->fetchColumn() === 1, 'Stale release removed new reservation.');
}
$throttle->releaseSuccess($db, $new['windows']);
foreach ($new['windows'] as $key => $first) {
    $read->execute([$key]);
    check((int) $read->fetchColumn() === 0, 'Success did not release its reservation.');
}

// Independent processes start together and contend for the same database rows.
$barrier = tempnam(sys_get_temp_dir(), 'lifeos-throttle-');
check($barrier !== false, 'Unable to create worker barrier.');
unlink($barrier);
$workers = [];
try {
    for ($i = 0; $i < 12; $i++) {
        $process = proc_open([PHP_BINARY, __FILE__, '--worker', '2001:db8::45', 'concurrent', $barrier],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        check(is_resource($process), 'Unable to start worker.');
        fclose($pipes[0]);
        $workers[] = [$process, $pipes[1], $pipes[2]];
    }
    touch($barrier);
    $admitted = 0;
    $blocked = 0;
    foreach ($workers as [$process, $out, $err]) {
        $result = stream_get_contents($out);
        $error = stream_get_contents($err);
        fclose($out);
        fclose($err);
        check(proc_close($process) === 0 && $error === '' && ctype_digit($result), 'Concurrent reservation failed.');
        if ((int) $result === 0) {
            $admitted++;
        } else {
            $blocked++;
        }
    }
    check($admitted === 5 && $blocked === 7, 'Concurrent sign-ins exceeded the account budget.');
} finally {
    if (file_exists($barrier)) {
        unlink($barrier);
    }
}

echo "PASS: account/IP login throttle isolation, expiry, and concurrent reservations\n";
