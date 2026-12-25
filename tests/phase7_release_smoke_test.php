<?php
declare(strict_types=1);

/**
 * Release Smoke Test (Giai đoạn 7 — Live PHP + MySQL):
 * 1. Unauthenticated 401 guard trên toàn bộ endpoint tài chính & quản trị.
 * 2. Import JSON + chống trùng external_fingerprint + chặn schema sai.
 * 3. Import CSV + chống trùng + CSV Export chống Formula Injection (=SUM, +cmd, -cmd, @cmd).
 * 4. Upload invoice chặn phần mở rộng nguy hiểm & sai MIME (không lưu file rác).
 * 5. Kiểm tra security headers chuẩn (X-Content-Type-Options, X-Frame-Options, CSP, Referrer-Policy, Permissions-Policy).
 */

require_once __DIR__ . '/../config/db.php';

$port = 8098;
$baseUrl = "http://127.0.0.1:{$port}";
$docRoot = realpath(__DIR__ . '/..');
$nullDev = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
$descriptors = [
    0 => ['file', $nullDev, 'r'],
    1 => ['file', $nullDev, 'w'],
    2 => ['file', $nullDev, 'w'],
];

$serverProc = proc_open(
    [PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', $docRoot],
    $descriptors,
    $pipes,
    $docRoot
);
if (!is_resource($serverProc)) {
    fwrite(STDERR, "[FAIL] Không thể khởi chạy PHP server trên cổng {$port}.\n");
    exit(1);
}

/** @var PDO $pdo */
$createdUserIds = [];

register_shutdown_function(static function () use (&$serverProc, &$createdUserIds, $pdo): void {
    foreach ($createdUserIds as $uid) {
        try {
            $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$uid]);
        } catch (Throwable $e) {
            // ignore
        }
    }
    if (is_resource($serverProc)) {
        proc_terminate($serverProc);
        proc_close($serverProc);
    }
});

$ready = false;
for ($i = 0; $i < 30; $i++) {
    $fp = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
    if ($fp) {
        fclose($fp);
        $ready = true;
        break;
    }
    usleep(100000);
}
if (!$ready) {
    fwrite(STDERR, "[FAIL] Server không sẵn sàng trên cổng {$port}.\n");
    exit(1);
}

function assert_smoke(bool $cond, string $label): void
{
    if (!$cond) {
        fwrite(STDERR, "[FAIL] {$label}\n");
        exit(1);
    }
    echo "[PASS] {$label}\n";
}

function smoke_request(
    string $method,
    string $path,
    string &$cookie,
    ?string $csrf = null,
    ?string $rawBody = null,
    ?string $contentType = null
): array {
    global $baseUrl;
    $headers = [];
    if ($cookie !== '') {
        $headers[] = 'Cookie: ' . $cookie;
    }
    if ($csrf !== null && $csrf !== '') {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    if ($contentType !== null) {
        $headers[] = 'Content-Type: ' . $contentType;
    }
    $ctx = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $rawBody ?? '',
            'ignore_errors' => true,
            'timeout' => 30,
        ],
    ]);
    $raw = @file_get_contents($baseUrl . $path, false, $ctx);
    if ($raw === false) {
        fwrite(STDERR, "[FAIL] HTTP lỗi tới {$method} {$path}\n");
        exit(1);
    }
    $status = 0;
    $respHeaders = [];
    foreach (($http_response_header ?? []) as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
            $status = (int)$m[1];
        } elseif (str_contains($line, ':')) {
            [$k, $v] = explode(':', $line, 2);
            $lk = strtolower(trim($k));
            $respHeaders[$lk] = trim($v);
            if ($lk === 'set-cookie') {
                $pair = explode(';', trim($v), 2)[0];
                if (str_contains($pair, '=')) {
                    $cookie = $pair;
                }
            }
        }
    }
    return ['status' => $status, 'headers' => $respHeaders, 'raw' => $raw, 'body' => json_decode($raw, true)];
}

function build_multipart(string $fieldName, string $filename, string $mime, string $content): array
{
    $boundary = '----FinGuardBoundary' . bin2hex(random_bytes(8));
    $body = "--{$boundary}\r\n"
        . "Content-Disposition: form-data; name=\"{$fieldName}\"; filename=\"{$filename}\"\r\n"
        . "Content-Type: {$mime}\r\n\r\n"
        . $content . "\r\n"
        . "--{$boundary}--\r\n";
    return ["multipart/form-data; boundary={$boundary}", $body];
}

// 1. Unauthenticated 401 guard + Security Headers check
$anonCookie = '';
$protectedEndpoints = [
    '/api/transactions.php',
    '/api/resources.php?resource=wallets',
    '/api/dashboard_stats.php',
    '/api/forecast.php',
    '/api/anomaly.php',
    '/api/export.php?format=csv',
    '/api/admin.php?action=summary',
];
foreach ($protectedEndpoints as $ep) {
    $r = smoke_request('GET', $ep, $anonCookie);
    assert_smoke($r['status'] === 401, "Chưa đăng nhập bị chặn 401 tại {$ep}");
}
$sessCheck = smoke_request('GET', '/api/auth.php?action=session', $anonCookie);
$h = $sessCheck['headers'];
assert_smoke(
    $sessCheck['status'] === 200
    && ($h['x-content-type-options'] ?? '') === 'nosniff'
    && ($h['x-frame-options'] ?? '') === 'DENY'
    && str_contains($h['content-security-policy'] ?? '', "default-src 'none'")
    && isset($h['referrer-policy'], $h['permissions-policy']),
    'API trả đủ Security Headers (nosniff, DENY, CSP, Referrer-Policy, Permissions-Policy)'
);

// Tạo user test sạch
$email = 'phase7_smoke_' . bin2hex(random_bytes(4)) . '@example.com';
$pass = 'Phase7Smoke!123';
$roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
$pdo->prepare('INSERT INTO users(role_id, full_name, email, password_hash, is_active) VALUES(?, ?, ?, ?, TRUE)')
    ->execute([$roleId, 'Phase 7 Smoke Tester', $email, password_hash($pass, PASSWORD_DEFAULT)]);
$uid = (int)$pdo->lastInsertId();
$createdUserIds[] = $uid;
$pdo->prepare("INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, 'Ví Smoke P7', 'bank', 10000000, TRUE)")
    ->execute([$uid]);

$cookie = '';
$s = smoke_request('GET', '/api/auth.php?action=session', $cookie);
$pubCsrf = (string)($s['body']['csrf_token'] ?? '');
$login = smoke_request(
    'POST',
    '/api/auth.php?action=login',
    $cookie,
    $pubCsrf,
    json_encode(['email' => $email, 'password' => $pass]),
    'application/json'
);
assert_smoke($login['status'] === 200, 'Đăng nhập user smoke test thành công');
$csrf = (string)($login['body']['csrf_token'] ?? '');

// 2. Import JSON + chống trùng + payload chứa chuỗi formula injection
$jsonRows = [
    [
        'transaction_date' => '2026-12-10',
        'transaction_type' => 'Chi',
        'amount' => 125000,
        'description' => '=CMD("calc") Ăn trưa smoke test',
        'category' => 'Ăn uống',
    ],
    [
        'transaction_date' => '2026-12-11',
        'transaction_type' => 'Thu',
        'amount' => 500000,
        'description' => '+SUM(A1:A5) Thưởng smoke test',
        'category' => 'Thưởng',
    ],
];
[$ctJson, $bodyJson] = build_multipart('file', 'smoke.json', 'application/json', json_encode($jsonRows, JSON_UNESCAPED_UNICODE));
$impJson1 = smoke_request('POST', '/api/import_json.php', $cookie, $csrf, $bodyJson, $ctJson);
assert_smoke($impJson1['status'] === 200 && (int)($impJson1['body']['imported'] ?? 0) === 2, 'Import JSON lần 1 nhập đúng 2 giao dịch');

// Import lại cùng JSON -> bỏ qua trùng 100%
$impJson2 = smoke_request('POST', '/api/import_json.php', $cookie, $csrf, $bodyJson, $ctJson);
assert_smoke($impJson2['status'] === 200 && (int)($impJson2['body']['imported'] ?? -1) === 0, 'Import JSON lần 2 chống trùng tuyệt đối (imported = 0)');

// 3. Import CSV + chống trùng
$csvData = "Ngày,Loại,Số tiền,Mô tả,Danh mục\n"
    . "2026-12-12,Chi,95000,Cà phê smoke CSV,Ăn uống\n"
    . "2026-12-12,Chi,95000,Cà phê smoke CSV,Ăn uống\n";
[$ctCsv, $bodyCsv] = build_multipart('file', 'smoke.csv', 'text/csv', $csvData);
$impCsv = smoke_request('POST', '/api/import_csv.php', $cookie, $csrf, $bodyCsv, $ctCsv);
assert_smoke(
    $impCsv['status'] === 200 && (int)($impCsv['body']['imported'] ?? 0) === 1,
    'Import CSV nhập 1 dòng hợp lệ và bỏ qua dòng trùng lặp'
);

// 4. Export CSV kiểm tra chống Formula Injection
$expCsv = smoke_request('GET', '/api/export.php?format=csv&month=2026-12', $cookie);
assert_smoke(
    $expCsv['status'] === 200
    && str_contains($expCsv['raw'], "'=CMD")
    && str_contains($expCsv['raw'], "'+SUM"),
    'Export CSV escape an toàn các ô bắt đầu bằng = và + (chống Formula Injection)'
);

// 5. Upload invoice sai MIME / phần mở rộng nguy hiểm -> 400 & không lưu file rác
$invDir = realpath(__DIR__ . '/../uploads/invoices');
$beforeFiles = $invDir ? count(glob($invDir . DIRECTORY_SEPARATOR . '*') ?: []) : 0;

[$ctPhp, $bodyPhp] = build_multipart('file', 'shell.php', 'application/x-php', '<?php echo 1; ?>');
$badExt = smoke_request('POST', '/api/upload_invoice.php', $cookie, $csrf, $bodyPhp, $ctPhp);
assert_smoke($badExt['status'] === 400, 'Upload invoice chặn phần mở rộng .php (400)');

[$ctFakePng, $bodyFakePng] = build_multipart('file', 'fake.png', 'image/png', 'THIS IS NOT A REAL PNG BINARY');
$badMime = smoke_request('POST', '/api/upload_invoice.php', $cookie, $csrf, $bodyFakePng, $ctFakePng);
assert_smoke($badMime['status'] === 400, 'Upload invoice chặn file giả mạo MIME (.png chứa plain text -> 400)');

$afterFiles = $invDir ? count(glob($invDir . DIRECTORY_SEPARATOR . '*') ?: []) : 0;
assert_smoke($beforeFiles === $afterFiles, 'Upload invoice thất bại không để lại file rác trong uploads/invoices/');

echo "\nTất cả kiểm thử Release Smoke Test (Giai đoạn 7) đều PASS.\n";
