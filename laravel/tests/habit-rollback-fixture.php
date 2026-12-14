<?php

declare(strict_types=1);

// Test-only DB adapter: refuse non-random databases and connect only on loopback.
$name = getenv('LIFEOS_TEST_DB_NAME');
$port = filter_var(getenv('LIFEOS_TEST_DB_PORT'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1024, 'max_range' => 65535]]);
$password = getenv('LIFEOS_TEST_DB_PASSWORD');
if (!is_string($name) || !preg_match('/^lifeos_laravel_test_[a-f0-9]{12}$/D', $name) || $port === false || $password === false) {
    throw new RuntimeException('Run the disposable Laravel contract fixture.');
}
$action = $argv[1] ?? '';
if (!in_array($action, ['arm', 'disarm'], true)) {
    throw new InvalidArgumentException('Use arm or disarm.');
}
$db = new PDO("mysql:host=127.0.0.1;port=$port;dbname=$name", 'root', $password, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$db->exec('DROP TRIGGER IF EXISTS fixture_category_rollback');
if ($action === 'arm') {
    $db->exec("CREATE TRIGGER fixture_category_rollback BEFORE DELETE ON categories FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Intentional test rollback'");
}
