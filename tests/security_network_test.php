<?php

declare(strict_types=1);

require_once dirname(__DIR__).'/lib/ai_client.php';
require_once dirname(__DIR__).'/lib/imap_client.php';

$count = 0;
function secure_check(bool $condition, string $message): void {
    global $count;
    if (!$condition) throw new RuntimeException('FAIL: '.$message);
    $count++;
}
function secure_reject(callable $fn, string $message): void {
    try { $fn(); } catch (RuntimeException) { secure_check(true, $message); return; }
    throw new RuntimeException('FAIL: accepted '.$message);
}
// All fixtures are pure validation, with no external network connections.
foreach (['127.0.0.1','10.0.0.1','169.254.169.254','100.64.0.1','192.168.0.1','192.0.2.1','224.0.0.1','::1','::ffff:127.0.0.1','64:ff9b::a9fe:a9fe','2002:7f00:1::','2002:a00:1::','2002:808:808::','2002:0:0:0:0:0:0:0','3fff::1','3FFF:0FFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF','ff02::1','fc00::1','fe80::1'] as $address) {
    secure_check(!lifeos_public_address($address), 'reject special-use '.$address);
}
secure_check(lifeos_public_address('8.8.8.8'), 'public IPv4');
secure_check(lifeos_public_address('2606:4700:4700::1111'), 'public IPv6');
foreach (['2130706433','0177.0.0.1','0x7f000001','127.1','localhost','%31%32%37.0.0.1','example.com\\anything'] as $host) secure_reject(fn () => lifeos_public_ip($host, fn () => ['8.8.8.8']), 'ambiguous host '.$host);
secure_reject(fn () => lifeos_public_ip('example.com', fn () => ['8.8.8.8','127.0.0.1']), 'mixed public/private DNS records');
foreach (['2002:7f00:1::','2002:a00:1::','3fff::1'] as $address) {
    // The full record set is checked even when it also contains a usable IPv4 address.
    secure_reject(fn () => lifeos_public_ip('example.com', fn () => ['8.8.8.8', $address]), 'special-use DNS record '.$address);
    secure_reject(fn () => lifeos_public_ip($address), 'special-use IP literal '.$address);
    secure_reject(fn () => ai_request_target('https://['.$address.']/v1/models'), 'special-use AI URL '.$address);
    secure_reject(fn () => ai_request_target('https://api.example.com/v1/models', fn () => [$address]), 'special-use AI DNS record '.$address);
}
secure_reject(fn () => lifeos_public_ip('example.com', fn () => []), 'empty DNS');
$target = ai_request_target('https://api.example.com:8443/v1/models', fn () => ['8.8.8.8']);
secure_check($target['resolve'] === 'api.example.com:8443:8.8.8.8', 'pin validated address and actual port');
$target = ai_request_target('https://api.example.com/v1/models', fn () => ['2606:4700:4700::1111']);
secure_check($target['resolve'] === 'api.example.com:443:[2606:4700:4700::1111]', 'pin IPv6 with brackets');
foreach (['https://169.254.169.254/v1/models','https://[::1]/v1/models','http://example.com/v1/models','https://example.com\\@127.0.0.1/v1/models','https://foo:bar@example.com/v1/models'] as $url) secure_reject(fn () => ai_request_target($url, fn () => ['8.8.8.8']), 'blocked URL '.$url);
putenv('LIFEOS_LOCAL_AI_BASE_URL');
secure_reject(fn () => ai_request_target('http://localhost:11434/v1/models'), 'local model disabled by default');
putenv('LIFEOS_LOCAL_AI_BASE_URL=http://localhost:11434/v1');
secure_check(ai_request_target('http://localhost:11434/v1/models')['resolve'] === 'localhost:11434:127.0.0.1', 'explicit local model opt-in');
secure_reject(fn () => ai_request_target('http://localhost:8080/v1/models'), 'unapproved local port');
secure_reject(fn () => ai_request_target('http://localhost:11434/admin/models'), 'unapproved local path');
secure_reject(fn () => ai_http('GET', 'http://localhost:11434/v1/models', ["Authorization: test\r\nX-Injected: yes"], null), 'header injection before network');
putenv('LIFEOS_LOCAL_AI_BASE_URL');
// Confirm the actual IMAP connection boundary fails closed even when called directly.
secure_reject(fn () => new ImapSocketTransport('127.0.0.1', 993, 1), 'IMAP rejects private address');
echo "security network checks passed: $count\n";
