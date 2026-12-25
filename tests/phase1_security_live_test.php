<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

function fail(string $message): never
{
    fwrite(STDERR, "[FAIL] {$message}\n");
    exit(1);
}

function assert_true(bool $condition, string $message): void
{
    if (!$condition) {
        fail($message);
    }
}

function assert_status(array $response, int $expected, string $label): void
{
    if ($response['status'] !== $expected) {
        fail("{$label}: expected HTTP {$expected}, got {$response['status']} | body={$response['body']}");
    }
}

function start_test_server(int $port, array $extraEnv): mixed
{
    $env = getenv();
    if (!is_array($env)) {
        $env = [];
    }
    foreach ($extraEnv as $k => $v) {
        $env[$k] = (string)$v;
    }

    $nullDev = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
    $cmd = [PHP_BINARY, '-S', "127.0.0.1:{$port}"];
    $proc = proc_open(
        $cmd,
        [
            0 => ['file', $nullDev, 'r'],
            1 => ['file', $nullDev, 'w'],
            2 => ['file', $nullDev, 'w'],
        ],
        $pipes,
        realpath(__DIR__ . '/..') ?: __DIR__ . '/..',
        $env
    );
    if (!is_resource($proc)) {
        fail('Không thể khởi chạy PHP test server.');
    }

    $deadline = microtime(true) + 5.0;
    while (microtime(true) < $deadline) {
        $conn = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
        if (is_resource($conn)) {
            fclose($conn);
            return ['proc' => $proc];
        }
        usleep(100000);
    }
    proc_terminate($proc);
    fail("PHP test server không sẵn sàng trên cổng {$port}.");
}

function stop_test_server(array $server): void
{
    if (isset($server['proc']) && is_resource($server['proc'])) {
        proc_terminate($server['proc']);
        proc_close($server['proc']);
    }
}

function http_req(
    int $port,
    string $method,
    string $path,
    string $cookie = '',
    ?string $csrf = null,
    ?array $jsonBody = null,
    array $extraHeaders = []
): array {
    $headers = [];
    if ($cookie !== '') {
        $headers[] = 'Cookie: ' . $cookie;
    }
    if ($csrf !== null && $csrf !== '') {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $content = '';
    if ($jsonBody !== null) {
        $headers[] = 'Content-Type: application/json';
        $content = (string)json_encode($jsonBody, JSON_UNESCAPED_UNICODE);
    }
    foreach ($extraHeaders as $h) {
        $headers[] = $h;
    }

    $context = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $content,
            'ignore_errors' => true,
            'timeout' => 15,
        ],
    ]);

    $rawBody = @file_get_contents("http://127.0.0.1:{$port}{$path}", false, $context);
    if ($rawBody === false) {
        fail("HTTP request lỗi tới {$method} {$path}");
    }
    $rawHeaders = $http_response_header ?? [];
    $status = 0;
    $parsedHeaders = [];
    $setCookies = [];
    $nextCookie = $cookie;
    foreach ($rawHeaders as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
            $status = (int)$m[1];
            continue;
        }
        $pos = strpos($line, ':');
        if ($pos === false) {
            continue;
        }
        $name = strtolower(trim(substr($line, 0, $pos)));
        $val = trim(substr($line, $pos + 1));
        $parsedHeaders[$name] = $val;
        if ($name === 'set-cookie') {
            $setCookies[] = $val;
            if (preg_match('/^PHPSESSID=([^;]+)/i', $val, $cm)) {
                $nextCookie = 'PHPSESSID=' . $cm[1];
            }
        }
    }

    return [
        'status' => $status,
        'body' => $rawBody,
        'json' => json_decode($rawBody, true),
        'headers' => $parsedHeaders,
        'set_cookies' => $setCookies,
        'cookie' => $nextCookie,
    ];
}

function get_public_session(int $port, array $extraHeaders = []): array
{
    $res = http_req($port, 'GET', '/api/auth.php?action=session', '', null, null, $extraHeaders);
    assert_status($res, 200, 'GET public session');
    $csrf = (string)($res['json']['csrf_token'] ?? '');
    assert_true($res['cookie'] !== '' && $csrf !== '', 'Public session phải trả cookie và csrf_token.');
    return ['cookie' => $res['cookie'], 'csrf' => $csrf, 'res' => $res];
}

$port = 18094;
$server = start_test_server($port, [
    'SESSION_IDLE_TIMEOUT_SECONDS' => 2,
    'SESSION_ABSOLUTE_TIMEOUT_SECONDS' => 5,
    'TRUST_PROXY' => 1,
    'LOGIN_RATE_LIMIT_EMAIL' => 3,
    'LOGIN_RATE_LIMIT_IP' => 20,
]);

$suffix = bin2hex(random_bytes(5));
$emailA = "phase1_a_{$suffix}@test.local";
$emailB = "phase1_b_{$suffix}@test.local";
$passA = 'Phase1Pass!123';
$passANew = 'Phase1NewPass!456';
$passB = 'Phase1Pass!789';
$createdEmails = [$emailA, $emailB];

try {
    // 1. Security headers (CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS on trusted HTTPS)
    $pubHttp = get_public_session($port);
    $h = $pubHttp['res']['headers'];
    assert_true(isset($h['content-security-policy']), 'Thiếu Content-Security-Policy header.');
    assert_true(($h['x-content-type-options'] ?? '') === 'nosniff', 'Sai X-Content-Type-Options.');
    assert_true(($h['x-frame-options'] ?? '') === 'DENY', 'Sai X-Frame-Options.');
    assert_true(isset($h['permissions-policy']), 'Thiếu Permissions-Policy header.');
    assert_true(!isset($h['strict-transport-security']), 'Không nên gửi HSTS trên HTTP thường.');

    $pubHttps = get_public_session($port, ['X-Forwarded-Proto: https']);
    assert_true(isset($pubHttps['res']['headers']['strict-transport-security']), 'Thiếu HSTS khi HTTPS qua trusted proxy.');
    $cookieHeader = implode(' | ', $pubHttps['res']['set_cookies']);
    assert_true(stripos($cookieHeader, 'HttpOnly') !== false, 'Cookie thiếu HttpOnly.');
    assert_true(stripos($cookieHeader, 'SameSite=Lax') !== false, 'Cookie thiếu SameSite=Lax.');
    assert_true(stripos($cookieHeader, 'Secure') !== false, 'Cookie thiếu Secure khi HTTPS.');

    // 2. Register CSRF enforcement
    $regNoCsrf = http_req($port, 'POST', '/api/auth.php?action=register', $pubHttp['cookie'], null, [
        'full_name' => 'Phase1 User A',
        'email' => $emailA,
        'password' => $passA,
    ]);
    assert_status($regNoCsrf, 403, 'Register thiếu CSRF phải trả 403');

    $regOkA = http_req($port, 'POST', '/api/auth.php?action=register', $pubHttp['cookie'], $pubHttp['csrf'], [
        'full_name' => 'Phase1 User A',
        'email' => $emailA,
        'password' => $passA,
    ]);
    assert_status($regOkA, 201, 'Register User A với CSRF hợp lệ');
    $rotatedCsrf = (string)($regOkA['json']['csrf_token'] ?? '');
    assert_true($rotatedCsrf !== '' && $rotatedCsrf !== $pubHttp['csrf'], 'Register phải xoay CSRF token.');

    $regOkB = http_req($port, 'POST', '/api/auth.php?action=register', $pubHttp['cookie'], $rotatedCsrf, [
        'full_name' => 'Phase1 User B',
        'email' => $emailB,
        'password' => $passB,
    ]);
    assert_status($regOkB, 201, 'Register User B');

    // 3. Login CSRF & Origin/Referer enforcement
    $loginNoCsrf = http_req($port, 'POST', '/api/auth.php?action=login', $pubHttp['cookie'], null, [
        'email' => $emailA,
        'password' => $passA,
    ]);
    assert_status($loginNoCsrf, 403, 'Login thiếu CSRF phải trả 403');

    $loginEvilOrigin = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pubHttp['cookie'],
        (string)$regOkB['json']['csrf_token'],
        ['email' => $emailA, 'password' => $passA],
        ['Origin: https://evil.example']
    );
    assert_status($loginEvilOrigin, 403, 'Login sai Origin phải trả 403');

    $loginNullOrigin = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pubHttp['cookie'],
        (string)$regOkB['json']['csrf_token'],
        ['email' => $emailA, 'password' => $passA],
        ['Origin: null']
    );
    assert_status($loginNullOrigin, 403, 'Login Origin: null phải trả 403');

    $loginEvilReferer = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pubHttp['cookie'],
        (string)$regOkB['json']['csrf_token'],
        ['email' => $emailA, 'password' => $passA],
        ['Referer: https://evil.example/form']
    );
    assert_status($loginEvilReferer, 403, 'Login sai Referer phải trả 403');

    // Valid same-origin login + verify session ID regeneration & CSRF rotation
    $pubLogin = get_public_session($port);
    $loginA = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pubLogin['cookie'],
        $pubLogin['csrf'],
        ['email' => $emailA, 'password' => $passA],
        ["Origin: http://127.0.0.1:{$port}"]
    );
    assert_status($loginA, 200, 'Login User A hợp lệ');
    assert_true($loginA['cookie'] !== $pubLogin['cookie'], 'Login phải regenerate session ID.');
    $csrfA = (string)($loginA['json']['csrf_token'] ?? '');
    assert_true($csrfA !== '' && $csrfA !== $pubLogin['csrf'], 'Login phải xoay CSRF token.');

    // 4. Logout server-side invalidation
    $meBeforeLogout = http_req($port, 'GET', '/api/auth.php?action=me', $loginA['cookie']);
    assert_status($meBeforeLogout, 200, 'Session hợp lệ trước logout');

    $logoutRes = http_req($port, 'POST', '/api/auth.php?action=logout', $loginA['cookie'], $csrfA);
    assert_status($logoutRes, 200, 'Logout hợp lệ');

    $meAfterLogout = http_req($port, 'GET', '/api/auth.php?action=me', $loginA['cookie']);
    assert_status($meAfterLogout, 401, 'Session cũ sau logout phải bị từ chối 401');

    // 5. Cross-device session revocation when password changes
    $pDev1 = get_public_session($port);
    $dev1 = http_req($port, 'POST', '/api/auth.php?action=login', $pDev1['cookie'], $pDev1['csrf'], [
        'email' => $emailA,
        'password' => $passA,
    ]);
    assert_status($dev1, 200, 'Device 1 login');

    $pDev2 = get_public_session($port);
    $dev2 = http_req($port, 'POST', '/api/auth.php?action=login', $pDev2['cookie'], $pDev2['csrf'], [
        'email' => $emailA,
        'password' => $passA,
    ]);
    assert_status($dev2, 200, 'Device 2 login');

    $chgPwd = http_req($port, 'POST', '/api/auth.php?action=change_password', $dev1['cookie'], (string)$dev1['json']['csrf_token'], [
        'current_password' => $passA,
        'new_password' => $passANew,
    ]);
    assert_status($chgPwd, 200, 'Device 1 đổi mật khẩu');

    $dev1Me = http_req($port, 'GET', '/api/auth.php?action=me', $chgPwd['cookie']);
    assert_status($dev1Me, 200, 'Device 1 vẫn giữ phiên sau khi đổi mật khẩu');

    $dev2Me = http_req($port, 'GET', '/api/auth.php?action=me', $dev2['cookie']);
    assert_status($dev2Me, 401, 'Device 2 phải bị thu hồi phiên (401) khi mật khẩu thay đổi');

    // 6. Live Idle Timeout (2s) with real MySQL
    $pIdle = get_public_session($port);
    $idleLogin = http_req($port, 'POST', '/api/auth.php?action=login', $pIdle['cookie'], $pIdle['csrf'], [
        'email' => $emailA,
        'password' => $passANew,
    ]);
    assert_status($idleLogin, 200, 'Idle test login');
    assert_status(http_req($port, 'GET', '/api/auth.php?action=me', $idleLogin['cookie']), 200, 'Idle test before wait');
    sleep(3);
    assert_status(http_req($port, 'GET', '/api/auth.php?action=me', $idleLogin['cookie']), 401, 'Idle timeout sau 3s phải trả 401');

    // 7. Live Absolute Timeout (5s) cannot be reset by activity
    $pAbs = get_public_session($port);
    $absLogin = http_req($port, 'POST', '/api/auth.php?action=login', $pAbs['cookie'], $pAbs['csrf'], [
        'email' => $emailA,
        'password' => $passANew,
    ]);
    assert_status($absLogin, 200, 'Absolute test login');
    $expiredByAbsolute = false;
    for ($i = 0; $i < 6; $i++) {
        sleep(1);
        $tick = http_req($port, 'GET', '/api/auth.php?action=me', $absLogin['cookie']);
        if ($tick['status'] === 401) {
            $expiredByAbsolute = true;
            break;
        }
        assert_status($tick, 200, "Absolute test tick {$i}");
    }
    assert_true($expiredByAbsolute, 'Absolute timeout (5s) phải hết hạn dù người dùng vẫn hoạt động mỗi giây.');

    // 8. Proxy-safe rate limit: XFF spoofing prevented & per-email lock does not lock other users on same NAT IP
    $realClientIp = '198.51.100.' . random_int(10, 200);
    $pRl = get_public_session($port);
    for ($attempt = 1; $attempt <= 3; $attempt++) {
        $spoofedXff = "1.1.1.{$attempt}, {$realClientIp}, 10.0.0.5";
        $bad = http_req(
            $port,
            'POST',
            '/api/auth.php?action=login',
            $pRl['cookie'],
            $pRl['csrf'],
            ['email' => $emailA, 'password' => 'WrongPass!999'],
            ["X-Forwarded-For: {$spoofedXff}"]
        );
        assert_status($bad, 401, "Failed login attempt {$attempt}");
    }

    // Verify audit_logs recorded the REAL rightmost untrusted IP, not spoofed 1.1.1.x
    $ipCheckStmt = $pdo->prepare(
        "SELECT DISTINCT ip_address FROM audit_logs WHERE action = 'login_failed' AND entity_id = ?"
    );
    $ipCheckStmt->execute([$emailA]);
    $loggedIps = $ipCheckStmt->fetchAll(PDO::FETCH_COLUMN);
    assert_true($loggedIps === [$realClientIp], 'Audit log phải ghi đúng IP thực ' . $realClientIp . ', nhận được: ' . implode(',', $loggedIps));

    // 4th attempt for User A must be rate-limited (429)
    $blockedA = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pRl['cookie'],
        $pRl['csrf'],
        ['email' => $emailA, 'password' => $passANew],
        ["X-Forwarded-For: {$realClientIp}"]
    );
    assert_status($blockedA, 429, 'User A vượt ngưỡng phải bị 429');

    // User B from the EXACT SAME NAT/proxy IP must still be able to login cleanly (200)
    $pUserB = get_public_session($port);
    $okUserB = http_req(
        $port,
        'POST',
        '/api/auth.php?action=login',
        $pUserB['cookie'],
        $pUserB['csrf'],
        ['email' => $emailB, 'password' => $passB],
        ["X-Forwarded-For: {$realClientIp}"]
    );
    assert_status($okUserB, 200, 'User B cùng IP proxy không được bị khóa oan');

    echo "phase1_security_live_test: ALL 8 SCENARIOS PASS\n";
} finally {
    stop_test_server($server);
    $delAudit = $pdo->prepare('DELETE FROM audit_logs WHERE entity_id IN (?, ?)');
    $delAudit->execute([$emailA, $emailB]);
    $uidStmt = $pdo->prepare('SELECT user_id FROM users WHERE email IN (?, ?)');
    $uidStmt->execute([$emailA, $emailB]);
    $uids = $uidStmt->fetchAll(PDO::FETCH_COLUMN);
    if ($uids) {
        $in = implode(',', array_fill(0, count($uids), '?'));
        $pdo->prepare("DELETE FROM audit_logs WHERE user_id IN ({$in})")->execute($uids);
        $pdo->prepare("DELETE FROM wallets WHERE user_id IN ({$in})")->execute($uids);
        $pdo->prepare("DELETE FROM users WHERE user_id IN ({$in})")->execute($uids);
    }
}
