<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/security_policy.php';

function expect_same(mixed $expected, mixed $actual, string $label): void
{
    if ($expected !== $actual) {
        fwrite(STDERR, "{$label}: expected " . var_export($expected, true) . ', got ' . var_export($actual, true) . PHP_EOL);
        exit(1);
    }
}

// 1. Proxy-safe client IP resolution
expect_same(
    '203.0.113.10',
    resolve_client_ip([
        'REMOTE_ADDR' => '203.0.113.10',
        'HTTP_X_FORWARDED_FOR' => '1.2.3.4',
    ], false),
    'TRUST_PROXY=false must ignore XFF'
);

expect_same(
    '203.0.113.10',
    resolve_client_ip([
        'REMOTE_ADDR' => '203.0.113.10',
        'HTTP_X_FORWARDED_FOR' => '1.2.3.4',
    ], true),
    'Untrusted REMOTE_ADDR must ignore XFF even when TRUST_PROXY=true'
);

expect_same(
    '198.51.100.25',
    resolve_client_ip([
        'REMOTE_ADDR' => '127.0.0.1',
        'HTTP_X_FORWARDED_FOR' => '1.1.1.1, 198.51.100.25, 10.0.0.5',
    ], true),
    'Trusted proxy picks rightmost untrusted IP to block client XFF spoofing'
);

expect_same(
    '198.51.100.99',
    resolve_client_ip([
        'REMOTE_ADDR' => '172.20.1.5',
        'HTTP_X_FORWARDED_FOR' => '198.51.100.99',
    ], true, ['172.16.0.0/12']),
    'Custom CIDR trusted proxy works'
);

// 2. HTTPS detection
expect_same(false, request_is_https(['REMOTE_ADDR' => '203.0.113.10', 'HTTP_X_FORWARDED_PROTO' => 'https'], false), 'Untrusted X-Forwarded-Proto ignored');
expect_same(false, request_is_https(['REMOTE_ADDR' => '203.0.113.10', 'HTTP_X_FORWARDED_PROTO' => 'https'], true), 'Untrusted peer X-Forwarded-Proto ignored');
expect_same(true, request_is_https(['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_PROTO' => 'https'], true), 'Trusted proxy X-Forwarded-Proto https honored');
expect_same(true, request_is_https(['HTTPS' => 'on', 'REMOTE_ADDR' => '203.0.113.10'], false), 'Direct HTTPS honored');

// 3. Origin / Referer verification
$baseServer = [
    'REQUEST_METHOD' => 'POST',
    'HTTP_HOST' => '127.0.0.1:8091',
    'REMOTE_ADDR' => '127.0.0.1',
];

expect_same(true, verify_origin_header(array_merge($baseServer, ['HTTP_ORIGIN' => 'http://127.0.0.1:8091']))['ok'], 'Matching Origin passes');
expect_same(false, verify_origin_header(array_merge($baseServer, ['HTTP_ORIGIN' => 'https://evil.example']))['ok'], 'Mismatched Origin rejected');
expect_same('origin_mismatch', verify_origin_header(array_merge($baseServer, ['HTTP_ORIGIN' => 'null']))['reason'], 'Origin: null rejected');
expect_same(true, verify_origin_header(array_merge($baseServer, ['HTTP_REFERER' => 'http://127.0.0.1:8091/index.html']))['ok'], 'Matching Referer passes');
expect_same('referer_mismatch', verify_origin_header(array_merge($baseServer, ['HTTP_REFERER' => 'https://evil.example/page']))['reason'], 'Mismatched Referer rejected');
expect_same(true, verify_origin_header(array_merge($baseServer, ['HTTP_ORIGIN' => 'https://app.finguard.vn']), ['https://app.finguard.vn'])['ok'], 'Explicit ALLOWED_ORIGINS passes');
expect_same(true, verify_origin_header($baseServer, [], false, [], false)['ok'], 'Missing Origin/Referer allowed when not strictly required');
expect_same('missing_origin_or_referer', verify_origin_header($baseServer, [], false, [], true)['reason'], 'Missing Origin/Referer rejected when required');
expect_same(true, verify_origin_header(['REQUEST_METHOD' => 'GET', 'HTTP_HOST' => '127.0.0.1:8091', 'HTTP_ORIGIN' => 'https://evil.example'])['ok'], 'GET bypasses Origin check');

// 4. Security headers (CSP + HSTS)
$httpHeaders = security_headers_for_api(false, false);
expect_same(true, isset($httpHeaders['Content-Security-Policy']), 'CSP present on HTTP');
expect_same(false, isset($httpHeaders['Strict-Transport-Security']), 'HSTS omitted on plain HTTP');

$httpsHeaders = security_headers_for_api(true, false);
expect_same(true, isset($httpsHeaders['Strict-Transport-Security']), 'HSTS present on HTTPS');
expect_same('nosniff', $httpsHeaders['X-Content-Type-Options'], 'X-Content-Type-Options set');
expect_same('DENY', $httpsHeaders['X-Frame-Options'], 'X-Frame-Options set');

// 5. Password session fingerprint
$fp1 = password_session_fingerprint('hash_a');
$fp2 = password_session_fingerprint('hash_b');
expect_same(true, $fp1 === password_session_fingerprint('hash_a'), 'Fingerprint deterministic');
expect_same(true, $fp1 !== $fp2, 'Fingerprint changes with password hash');

// 7. Reverse proxy PaaS (Render CGNAT 100.64.0.0/10) với X-Forwarded-Proto: https
$renderServer = [
    'REQUEST_METHOD' => 'POST',
    'REMOTE_ADDR' => '100.64.12.34',
    'HTTP_HOST' => 'quanly-thuchi.onrender.com',
    'HTTP_X_FORWARDED_PROTO' => 'https',
    'HTTP_ORIGIN' => 'https://quanly-thuchi.onrender.com',
];
expect_same(true, request_is_https($renderServer, true), 'Render CGNAT proxy X-Forwarded-Proto=https được nhận diện HTTPS');
$renderOriginOk = verify_origin_header($renderServer, [], true);
expect_same(true, $renderOriginOk['ok'], 'Render HTTPS Origin khớp qua CGNAT proxy');
$renderEvil = verify_origin_header(array_merge($renderServer, ['HTTP_ORIGIN' => 'https://evil.example']), [], true);
expect_same(false, $renderEvil['ok'], 'Render proxy vẫn chặn Origin khác miền');

echo "security_policy_test: OK\n";
