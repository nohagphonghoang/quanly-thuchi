<?php
declare(strict_types=1);

function env_bool(string $name, bool $default = false): bool
{
    $raw = getenv($name);
    if ($raw === false || trim($raw) === '') {
        return $default;
    }
    return in_array(strtolower(trim($raw)), ['1', 'true', 'yes', 'on'], true);
}

function env_positive_int(string $name, int $default): int
{
    $raw = getenv($name);
    if ($raw === false || trim($raw) === '') {
        return $default;
    }
    $value = filter_var(trim($raw), FILTER_VALIDATE_INT);
    return $value !== false && $value > 0 ? (int)$value : $default;
}

function env_csv_list(string $name): array
{
    $raw = getenv($name);
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $items = [];
    foreach (explode(',', $raw) as $part) {
        $trimmed = trim($part);
        if ($trimmed !== '') {
            $items[] = $trimmed;
        }
    }
    return $items;
}

function ip_matches_cidr(string $ip, string $entry): bool
{
    $entry = trim($entry);
    if ($entry === '') {
        return false;
    }
    if (!str_contains($entry, '/')) {
        return strcasecmp($ip, $entry) === 0;
    }
    [$subnet, $prefixStr] = explode('/', $entry, 2);
    $ipBin = @inet_pton($ip);
    $subnetBin = @inet_pton($subnet);
    if ($ipBin === false || $subnetBin === false || strlen($ipBin) !== strlen($subnetBin)) {
        return false;
    }
    $maxBits = strlen($ipBin) * 8;
    $prefix = filter_var($prefixStr, FILTER_VALIDATE_INT);
    if ($prefix === false || $prefix < 0 || $prefix > $maxBits) {
        return false;
    }
    $fullBytes = intdiv($prefix, 8);
    $remBits = $prefix % 8;
    if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subnetBin, 0, $fullBytes)) {
        return false;
    }
    if ($remBits > 0) {
        $mask = (0xFF << (8 - $remBits)) & 0xFF;
        if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($subnetBin[$fullBytes]) & $mask)) {
            return false;
        }
    }
    return true;
}

function ip_in_list(string $ip, array $cidrs): bool
{
    if ($ip === '' || !filter_var($ip, FILTER_VALIDATE_IP)) {
        return false;
    }
    foreach ($cidrs as $cidr) {
        if (ip_matches_cidr($ip, $cidr)) {
            return true;
        }
    }
    return false;
}

const DEFAULT_TRUSTED_PROXIES = [
    '127.0.0.1/8',
    '::1',
    '10.0.0.0/8',
    '100.64.0.0/10',
    '172.16.0.0/12',
    '192.168.0.0/16',
];

function is_trusted_proxy_peer(string $remoteAddr, bool $trustProxy, array $trustedProxies = []): bool
{
    if (!$trustProxy || $remoteAddr === '' || !filter_var($remoteAddr, FILTER_VALIDATE_IP)) {
        return false;
    }
    $list = $trustedProxies ?: DEFAULT_TRUSTED_PROXIES;
    return ip_in_list($remoteAddr, $list);
}

/**
 * Proxy-safe client IP resolution:
 * - When TRUST_PROXY is off, or REMOTE_ADDR is not a trusted proxy, ignore X-Forwarded-For completely.
 * - When REMOTE_ADDR IS a trusted proxy, walk [X-Forwarded-For..., REMOTE_ADDR] from RIGHT to LEFT
 *   and return the first valid IP that is NOT a trusted proxy. This prevents client-side XFF spoofing.
 */
function resolve_client_ip(array $server, bool $trustProxy = false, array $trustedProxies = []): string
{
    $remoteAddr = is_string($server['REMOTE_ADDR'] ?? null) ? trim((string)$server['REMOTE_ADDR']) : '';
    if (!is_trusted_proxy_peer($remoteAddr, $trustProxy, $trustedProxies)) {
        return $remoteAddr;
    }

    $xff = is_string($server['HTTP_X_FORWARDED_FOR'] ?? null) ? trim((string)$server['HTTP_X_FORWARDED_FOR']) : '';
    if ($xff === '') {
        return $remoteAddr;
    }

    $proxies = $trustedProxies ?: DEFAULT_TRUSTED_PROXIES;
    $chain = [];
    foreach (explode(',', $xff) as $part) {
        $candidate = trim($part);
        if ($candidate !== '' && filter_var($candidate, FILTER_VALIDATE_IP)) {
            $chain[] = $candidate;
        }
    }
    if (!$chain) {
        return $remoteAddr;
    }

    for ($i = count($chain) - 1; $i >= 0; $i--) {
        if (!ip_in_list($chain[$i], $proxies)) {
            return $chain[$i];
        }
    }

    return $chain[0];
}

function request_is_https(array $server, bool $trustProxy = false, array $trustedProxies = []): bool
{
    if (!empty($server['HTTPS']) && strtolower((string)$server['HTTPS']) !== 'off') {
        return true;
    }
    if ((int)($server['SERVER_PORT'] ?? 0) === 443) {
        return true;
    }
    $remoteAddr = is_string($server['REMOTE_ADDR'] ?? null) ? trim((string)$server['REMOTE_ADDR']) : '';
    if (is_trusted_proxy_peer($remoteAddr, $trustProxy, $trustedProxies)) {
        $proto = strtolower(trim(explode(',', (string)($server['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
        if ($proto === 'https') {
            return true;
        }
    }
    return false;
}

function normalize_origin(string $raw): ?string
{
    $raw = trim($raw);
    if ($raw === '' || strtolower($raw) === 'null') {
        return null;
    }
    $parts = parse_url($raw);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
        return null;
    }
    $scheme = strtolower((string)$parts['scheme']);
    if (!in_array($scheme, ['http', 'https'], true)) {
        return null;
    }
    $host = strtolower((string)$parts['host']);
    $port = isset($parts['port']) ? (int)$parts['port'] : null;
    $isDefaultPort = ($scheme === 'http' && $port === 80) || ($scheme === 'https' && $port === 443);
    return $scheme . '://' . $host . ($port !== null && !$isDefaultPort ? ':' . $port : '');
}

function expected_request_origin(array $server, bool $trustProxy = false, array $trustedProxies = []): ?string
{
    $host = is_string($server['HTTP_HOST'] ?? null) ? trim((string)$server['HTTP_HOST']) : '';
    if ($host === '') {
        return null;
    }
    $scheme = request_is_https($server, $trustProxy, $trustedProxies) ? 'https' : 'http';
    return normalize_origin($scheme . '://' . $host);
}

/**
 * Verify Origin / Referer for mutating HTTP requests.
 * - Rejects explicit mismatched Origin or Referer (and Origin: null).
 * - When neither Origin nor Referer is present, allows unless $requireHeader is true
 *   (CSRF token validation still enforces request integrity).
 */
function verify_origin_header(
    array $server,
    array $allowedOrigins = [],
    bool $trustProxy = false,
    array $trustedProxies = [],
    bool $requireHeader = false
): array {
    $method = strtoupper((string)($server['REQUEST_METHOD'] ?? 'GET'));
    if (!in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
        return ['ok' => true, 'reason' => null];
    }

    $validOrigins = [];
    $expected = expected_request_origin($server, $trustProxy, $trustedProxies);
    if ($expected !== null) {
        $validOrigins[] = $expected;
    }
    foreach ($allowedOrigins as $origin) {
        $norm = normalize_origin($origin);
        if ($norm !== null && !in_array($norm, $validOrigins, true)) {
            $validOrigins[] = $norm;
        }
    }

    $originHeader = is_string($server['HTTP_ORIGIN'] ?? null) ? trim((string)$server['HTTP_ORIGIN']) : '';
    if ($originHeader !== '') {
        $normalized = normalize_origin($originHeader);
        if ($normalized === null || !in_array($normalized, $validOrigins, true)) {
            return ['ok' => false, 'reason' => 'origin_mismatch'];
        }
        return ['ok' => true, 'reason' => null];
    }

    $refererHeader = is_string($server['HTTP_REFERER'] ?? null) ? trim((string)$server['HTTP_REFERER']) : '';
    if ($refererHeader !== '') {
        $normalized = normalize_origin($refererHeader);
        if ($normalized === null || !in_array($normalized, $validOrigins, true)) {
            return ['ok' => false, 'reason' => 'referer_mismatch'];
        }
        return ['ok' => true, 'reason' => null];
    }

    if ($requireHeader) {
        return ['ok' => false, 'reason' => 'missing_origin_or_referer'];
    }
    return ['ok' => true, 'reason' => null];
}

function password_session_fingerprint(string $passwordHash): string
{
    return hash('sha256', 'fg-session-v1:' . $passwordHash);
}

function security_headers_for_api(bool $isHttps, bool $forceHsts = false): array
{
    $headers = [
        'X-Content-Type-Options' => 'nosniff',
        'X-Frame-Options' => 'DENY',
        'Referrer-Policy' => 'strict-origin-when-cross-origin',
        'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    ];
    if ($isHttps || $forceHsts) {
        $headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    }
    return $headers;
}
