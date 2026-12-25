<?php

declare(strict_types=1);

/** Resolve only unambiguous addresses and pin the result before opening a socket. */
function lifeos_public_address(string $address): bool
{
    $packed = @inet_pton($address);
    if ($packed === false || !filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE)) return false;
    // FILTER_FLAG_GLOBAL_RANGE alone permits multicast and some IPv6 translation prefixes.
    if (strlen($packed) === 4) return ord($packed[0]) < 224;
    if ((ord($packed[0]) & 0xe0) !== 0x20) return false;
    // PHP's special-purpose ranges vary by version. Exclude all 6to4 (2002::/16),
    // which can encapsulate private IPv4 addresses, and documentation (3fff::/20).
    if (str_starts_with($packed, "\x20\x02")) return false;
    if (str_starts_with($packed, "\x3f\xff") && (ord($packed[2]) & 0xf0) === 0) return false;
    return true;
}

function lifeos_outbound_host(string $host): string
{
    $host = strtolower($host);
    if (str_starts_with($host, '[') && str_ends_with($host, ']')) $host = substr($host, 1, -1);
    if (filter_var($host, FILTER_VALIDATE_IP)) return $host;
    // Reject alternate numeric IPv4 spellings, percent escapes, single labels and ambiguous hosts.
    if (strlen($host) > 253 || !filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
        || !preg_match('/\.[a-z][a-z0-9-]*$/D', $host)) throw new RuntimeException('Invalid outbound server address.');
    return $host;
}

/** @return list<string> */
function lifeos_dns_addresses(string $host): array
{
    $records = @dns_get_record($host, DNS_A | DNS_AAAA);
    if ($records === false) return [];
    return array_values(array_filter(array_map(static fn ($record) => $record['ip'] ?? $record['ipv6'] ?? null, $records), 'is_string'));
}

function lifeos_public_ip(string $host, ?callable $resolve = null): string
{
    $host = lifeos_outbound_host($host);
    $addresses = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : ($resolve ?? 'lifeos_dns_addresses')($host);
    if ($addresses === []) throw new RuntimeException('Outbound server address could not be resolved.');
    foreach ($addresses as $address) {
        if (!is_string($address) || !lifeos_public_address($address)) throw new RuntimeException('Outbound server must resolve only to public addresses.');
    }
    // Prefer IPv4 where available, but support a public IPv6-only service.
    foreach ($addresses as $address) if (filter_var($address, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) return $address;
    return $addresses[0];
}

function lifeos_socket_address(string $address): string
{
    return str_contains($address, ':') ? '['.$address.']' : $address;
}
