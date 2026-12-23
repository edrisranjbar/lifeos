<?php

declare(strict_types=1);

// Use the real config/seeding code with disposable SQLite data; never read config.php.
$directory = sys_get_temp_dir() . '/lifeos_credentials_' . bin2hex(random_bytes(6));
mkdir($directory);
copy(dirname(__DIR__) . '/db.php', $directory . '/db.php');
$config = ['db_host' => 'localhost', 'db_name' => 'fixture', 'db_user' => 'fixture', 'db_password' => ''];
file_put_contents($directory . '/config.php', '<?php return ' . var_export($config, true) . ';');
require $directory . '/db.php';

// Adapt only MySQL's insert-ignore spelling; constraints and stored hashes are real.
final class CredentialTestDb extends PDO
{
    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return parent::prepare(str_replace('INSERT IGNORE', 'INSERT OR IGNORE', $query), $options);
    }
}
$checks = 0;
function check(bool $condition, string $message): void
{
    global $checks;
    if (!$condition) throw new RuntimeException($message);
    $checks++;
}
try {
    check(life_os_config() === $config, 'Configuration does not require bootstrap credentials.');
    $db = new CredentialTestDb('sqlite:' . $directory . '/credentials.db');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('CREATE TABLE app_credentials (credential_id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT)');
    foreach ([[], ['username' => 'initial'], ['username' => 'initial', 'password' => ''], ['username' => '', 'password' => 'fixture-password'], ['username' => 'initial', 'password' => 123], ['username' => 'initial', 'password' => 'short'], ['username' => 'initial', 'password' => 'change-me-to-a-long-password'], ['username' => 'initial', 'password' => 'your_app_password']] as $input) {
        try {
            life_os_initialize_credentials($db, $input);
            throw new RuntimeException('Invalid first-run credentials were accepted.');
        } catch (RuntimeException $error) {
            check(str_starts_with($error->getMessage(), 'Initial sign-in setup requires configuration:'), 'First-run setup fails clearly without valid credentials.');
        }
        check((int) $db->query('SELECT COUNT(*) FROM app_credentials')->fetchColumn() === 0, 'Failed setup does not create credentials.');
    }
    life_os_initialize_credentials($db, ['username' => 'initial', 'password' => 'fixture-password']);
    $original = $db->query('SELECT * FROM app_credentials')->fetch(PDO::FETCH_ASSOC);
    check($original['username'] === 'initial' && password_verify('fixture-password', $original['password_hash']), 'First-run setup stores a valid hash.');
    check($original['password_hash'] !== 'fixture-password', 'The stored credential is not plaintext.');
    foreach ([[], ['password' => ''], ['username' => 'replacement', 'password' => 'replacement-password']] as $input) {
        life_os_initialize_credentials($db, $input);
        check($db->query('SELECT * FROM app_credentials')->fetch(PDO::FETCH_ASSOC) === $original, 'Existing credentials remain unchanged without bootstrap values or with changed values.');
    }

    echo "credentials_test: $checks checks passed\n";
} finally {
    $db = null;
    unset($error);
    gc_collect_cycles();
    foreach (glob($directory . '/*') as $file) unlink($file);
    rmdir($directory);
}
