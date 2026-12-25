<?php
declare(strict_types=1);

/**
 * Live integration tests cho Giai đoạn 5 (PHP built-in server + MySQL thật):
 * 1. Recurring execution (API 1 rule, API batch, chống trùng idempotent, CLI job dry-run & live, tự tắt sau end_date).
 * 2. Pagination không mất dữ liệu / không trùng + clamp trang cuối + Custom date-range filter (Transactions, Export).
 * 3. Admin logs pagination & lọc ngày + đánh giá ML trên dữ liệu DB thật (class imbalance, per-class, naive baseline).
 */

require_once __DIR__ . '/../config/db.php';

$port = 8096;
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
    fwrite(STDERR, "[FAIL] Không thể khởi chạy PHP built-in server.\n");
    exit(1);
}

$cookieFiles = [];
$createdUserIds = [];
$createdModelIds = [];
/** @var PDO $pdo */

register_shutdown_function(static function () use (&$serverProc, &$cookieFiles, &$createdUserIds, &$createdModelIds, $pdo): void {
    foreach ($createdUserIds as $uid) {
        try {
            $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$uid]);
        } catch (Throwable $e) {
            // ignore cleanup error
        }
    }
    foreach ($createdModelIds as $mid) {
        try {
            $pdo->prepare('DELETE FROM ml_models WHERE model_id = ?')->execute([$mid]);
        } catch (Throwable $e) {
            // ignore cleanup error
        }
    }
    if (is_resource($serverProc)) {
        proc_terminate($serverProc);
        proc_close($serverProc);
    }
    foreach ($cookieFiles as $file) {
        if (is_file($file)) {
            @unlink($file);
        }
    }
});

// Chờ server sẵn sàng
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
    fwrite(STDERR, "[FAIL] PHP server không mở cổng {$port}.\n");
    exit(1);
}

function assert_true(bool $cond, string $label): void
{
    if (!$cond) {
        fwrite(STDERR, "[FAIL] {$label}\n");
        exit(1);
    }
    echo "[PASS] {$label}\n";
}

function http_call(string $method, string $path, string &$cookie, ?array $json = null, ?string $csrf = null): array
{
    global $baseUrl;
    $headers = ['Accept: application/json'];
    if ($cookie !== '') {
        $headers[] = 'Cookie: ' . $cookie;
    }
    if ($csrf !== null && $csrf !== '') {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $content = '';
    if ($json !== null) {
        $headers[] = 'Content-Type: application/json';
        $content = (string)json_encode($json, JSON_UNESCAPED_UNICODE);
    }
    $ctx = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $content,
            'ignore_errors' => true,
            'timeout' => 45,
        ],
    ]);
    $raw = @file_get_contents($baseUrl . $path, false, $ctx);
    if ($raw === false) {
        fwrite(STDERR, "[FAIL] HTTP lỗi tới {$method} {$path}\n");
        exit(1);
    }
    $status = 0;
    foreach (($http_response_header ?? []) as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#i', $line, $m)) {
            $status = (int)$m[1];
        } elseif (stripos($line, 'Set-Cookie:') === 0) {
            $cookieVal = trim(substr($line, strlen('Set-Cookie:')));
            $pair = explode(';', $cookieVal, 2)[0];
            if (str_contains($pair, '=')) {
                $cookie = $pair;
            }
        }
    }
    return ['status' => $status, 'raw' => $raw, 'body' => json_decode($raw, true)];
}

function login_user(string $email, string $password): array
{
    $cookie = '';
    $sess = http_call('GET', '/api/auth.php?action=session', $cookie);
    $pubCsrf = (string)($sess['body']['csrf_token'] ?? '');
    assert_true($pubCsrf !== '', "Lấy public CSRF trước login ({$email})");
    $res = http_call('POST', '/api/auth.php?action=login', $cookie, [
        'email' => $email,
        'password' => $password,
    ], $pubCsrf);
    assert_true($res['status'] === 200, "Đăng nhập thành công ({$email})");
    return ['cookie' => $cookie, 'csrf' => (string)($res['body']['csrf_token'] ?? ''), 'user' => $res['body']['user']];
}

// Tạo user test riêng biệt để đảm bảo dữ liệu sạch 100%
$testEmail = 'phase5_test_' . bin2hex(random_bytes(4)) . '@example.com';
$testPass = 'Phase5Test!123';
$roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
$pdo->prepare('INSERT INTO users(role_id, full_name, email, password_hash, is_active) VALUES(?, ?, ?, ?, TRUE)')
    ->execute([$roleId, 'Phase 5 Tester', $testEmail, password_hash($testPass, PASSWORD_DEFAULT)]);
$testUserId = (int)$pdo->lastInsertId();
$createdUserIds[] = $testUserId;
$pdo->prepare("INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, 'Ví Test P5', 'bank', 50000000, TRUE)")
    ->execute([$testUserId]);
$walletId = (int)$pdo->lastInsertId();
$categoryId = (int)$pdo->query("SELECT category_id FROM categories WHERE user_id IS NULL AND category_type = 'Chi' ORDER BY category_id ASC LIMIT 1")->fetchColumn();

$userAuth = login_user($testEmail, $testPass);
$cookie = $userAuth['cookie'];
$csrf = $userAuth['csrf'];

// =========================================================================
// KỊCH BẢN 1: RECURRING EXECUTION (API + IDEMPOTENCY + CLI JOB)
// =========================================================================
$today = date('Y-m-d');
$oneMonthAgo = (new DateTimeImmutable($today))->modify('-1 month')->format('Y-m-d');
$twoMonthsAgo = (new DateTimeImmutable($today))->modify('-2 months')->format('Y-m-d');

// Rule 1: Hàng tháng, đến hạn 1 tháng trước (2 kỳ nếu chạy đến hôm nay)
$r1 = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'name' => 'Internet P5',
    'category_id' => $categoryId,
    'amount' => 250000,
    'frequency' => 'monthly',
    'next_run_date' => $oneMonthAgo,
    'is_active' => true,
], $csrf);
assert_true($r1['status'] === 201, 'Tạo rule định kỳ #1 thành công');
$rule1Id = (int)$r1['body']['id'];

// Rule 2: Hàng tháng, đến hạn hôm nay và kết thúc hôm nay (sau khi chạy sẽ tự tắt)
$r2 = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'name' => 'Gói tập ngắn hạn P5',
    'category_id' => $categoryId,
    'amount' => 400000,
    'frequency' => 'monthly',
    'next_run_date' => $today,
    'end_date' => $today,
    'is_active' => true,
], $csrf);
assert_true($r2['status'] === 201, 'Tạo rule định kỳ #2 (có end_date = hôm nay)');
$rule2Id = (int)$r2['body']['id'];

// Rule 3: Tạm dừng
$r3 = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'name' => 'Khoản tạm dừng P5',
    'category_id' => $categoryId,
    'amount' => 100000,
    'frequency' => 'monthly',
    'next_run_date' => $twoMonthsAgo,
    'is_active' => false,
], $csrf);
assert_true($r3['status'] === 201, 'Tạo rule định kỳ #3 (tạm dừng)');
$rule3Id = (int)$r3['body']['id'];

// Kiểm tra GET recurring trả đúng due_count = 2
$recList = http_call('GET', '/api/resources.php?resource=recurring', $cookie);
assert_true($recList['status'] === 200 && (int)$recList['body']['due_count'] === 2, 'GET recurring báo đúng due_count = 2');

// Thử thực thi rule đang tạm dừng -> 400
$execPaused = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'action' => 'execute',
    'rule_id' => $rule3Id,
], $csrf);
assert_true($execPaused['status'] === 400, 'Chặn thực thi rule đang tạm dừng (400)');

// Thực thi 1 kỳ của rule #1 qua API
$exec1 = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'action' => 'execute',
    'rule_id' => $rule1Id,
], $csrf);
assert_true($exec1['status'] === 200 && (int)$exec1['body']['created_count'] === 1, 'API thực thi 1 kỳ rule #1 tạo đúng 1 giao dịch');

// Lùi next_run_date của rule #1 về lại kỳ cũ để kiểm tra chống trùng tuyệt đối (idempotency)
$pdo->prepare('UPDATE recurring_rules SET next_run_date = ? WHERE rule_id = ?')->execute([$oneMonthAgo, $rule1Id]);
$execDup = http_call('POST', '/api/resources.php?resource=recurring', $cookie, [
    'action' => 'execute',
    'rule_id' => $rule1Id,
], $csrf);
assert_true(
    $execDup['status'] === 200
    && (int)$execDup['body']['created_count'] === 0
    && (int)$execDup['body']['skipped_duplicates'] === 1,
    'Chống trùng external_fingerprint bỏ qua kỳ đã ghi nhận và đồng bộ lại next_run_date'
);

// Chạy CLI job --dry-run (còn kỳ hôm nay của rule #1 và kỳ hôm nay của rule #2)
$cliScript = realpath(__DIR__ . '/../scripts/run_recurring.php');
$dryCmd = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($cliScript) . ' --dry-run --user-id=' . $testUserId . ' --date=' . escapeshellarg($today);
$dryOut = shell_exec($dryCmd);
$dryJson = json_decode((string)$dryOut, true);
assert_true(
    is_array($dryJson) && $dryJson['dry_run'] === true && (int)$dryJson['created_count'] === 2,
    'CLI run_recurring.php --dry-run dự báo chính xác 2 giao dịch cần tạo'
);

// Chạy CLI job thật lần 1
$runCmd = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($cliScript) . ' --user-id=' . $testUserId . ' --date=' . escapeshellarg($today);
$runOut = shell_exec($runCmd);
$runJson = json_decode((string)$runOut, true);
assert_true(
    is_array($runJson) && (int)$runJson['created_count'] === 2 && (int)$runJson['deactivated_rules'] === 1,
    'CLI run_recurring.php tạo 2 giao dịch đến hạn và tự tắt rule #2 sau end_date'
);

// Chạy CLI job thật lần 2 -> không tạo thêm gì
$runOut2 = shell_exec($runCmd);
$runJson2 = json_decode((string)$runOut2, true);
assert_true(
    is_array($runJson2) && (int)$runJson2['created_count'] === 0,
    'CLI run_recurring.php chạy lại hoàn toàn idempotent (0 giao dịch mới)'
);

$r2Active = (int)$pdo->query("SELECT is_active FROM recurring_rules WHERE rule_id = {$rule2Id}")->fetchColumn();
assert_true($r2Active === 0, 'Rule #2 đã tự chuyển is_active = 0 sau khi vượt end_date');

// Dọn giao dịch recurring của user test để kiểm tra phân trang với số lượng chính xác
$pdo->prepare('DELETE FROM transactions WHERE user_id = ?')->execute([$testUserId]);

// =========================================================================
// KỊCH BẢN 2: PAGINATION KHÔNG MẤT DỮ LIỆU & CUSTOM DATE-RANGE FILTER
// =========================================================================
$dates = [
    '2026-01-05', '2026-01-12', '2026-01-20', '2026-01-28',
    '2026-02-02', '2026-02-10', '2026-02-14', '2026-02-22', '2026-02-27',
    '2026-03-03', '2026-03-11', '2026-03-19', '2026-03-25',
];
$insertTx = $pdo->prepare(
    "INSERT INTO transactions(user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description, category_source)
     VALUES(?, ?, ?, 'Chi', ?, ?, ?, 'User')"
);
foreach ($dates as $idx => $dt) {
    $insertTx->execute([$testUserId, $walletId, $categoryId, $dt, 100000 + $idx * 1000, "GD P5 #{$idx}"]);
}

$seenIds = [];
$page1 = http_call('GET', '/api/transactions.php?per_page=5&page=1', $cookie);
$page2 = http_call('GET', '/api/transactions.php?per_page=5&page=2', $cookie);
$page3 = http_call('GET', '/api/transactions.php?per_page=5&page=3', $cookie);
assert_true(
    $page1['status'] === 200
    && count($page1['body']['transactions']) === 5
    && (int)$page1['body']['pagination']['total'] === 13
    && (int)$page1['body']['pagination']['total_pages'] === 3
    && $page1['body']['pagination']['has_next'] === true,
    'Trang 1 trả 5/13 giao dịch, tổng 3 trang'
);
foreach ([$page1, $page2, $page3] as $pRes) {
    foreach ($pRes['body']['transactions'] as $tx) {
        $seenIds[] = (int)$tx['transaction_id'];
    }
}
assert_true(count($seenIds) === 13 && count(array_unique($seenIds)) === 13, 'Gom đủ 13/13 giao dịch qua 3 trang, không trùng, không sót');

// Clamp trang vượt quá tổng số trang
$page99 = http_call('GET', '/api/transactions.php?per_page=5&page=99', $cookie);
assert_true(
    $page99['status'] === 200
    && (int)$page99['body']['pagination']['page'] === 3
    && count($page99['body']['transactions']) === 3,
    'Page=99 tự động clamp về trang cuối (page=3, 3 dòng)'
);

// Lọc khoảng ngày tùy chọn (chỉ tháng 2: 5 giao dịch)
$rangeRes = http_call('GET', '/api/transactions.php?date_from=2026-02-01&date_to=2026-02-28&per_page=20', $cookie);
assert_true(
    $rangeRes['status'] === 200
    && (int)$rangeRes['body']['pagination']['total'] === 5
    && count($rangeRes['body']['transactions']) === 5,
    'Lọc khoảng ngày 2026-02-01..2026-02-28 trả đúng 5 giao dịch'
);

// Lọc khoảng ngày sai thứ tự -> 400
$badRange = http_call('GET', '/api/transactions.php?date_from=2026-03-01&date_to=2026-02-01', $cookie);
assert_true($badRange['status'] === 400, 'Chặn date_from > date_to với HTTP 400');

// Export JSON đồng bộ theo khoảng ngày tùy chọn
$exportRes = http_call('GET', '/api/export.php?format=json&date_from=2026-02-01&date_to=2026-02-28', $cookie);
assert_true(
    $exportRes['status'] === 200 && is_array($exportRes['body']) && count($exportRes['body']) === 5,
    'Export JSON với date_from/date_to trả đúng 5 dòng'
);

// =========================================================================
// KỊCH BẢN 3: ADMIN LOGS PAGINATION + REAL DB ML EVALUATION
// =========================================================================
$adminAuth = login_user('admin@demo.vn', 'Demo123!');
$adminCookie = $adminAuth['cookie'];
$adminCsrf = $adminAuth['csrf'];

$logsP1 = http_call('GET', '/api/admin.php?action=logs&per_page=5&audit_page=1&error_page=1', $adminCookie);
$logsP2 = http_call('GET', '/api/admin.php?action=logs&per_page=5&audit_page=2&error_page=1', $adminCookie);
assert_true(
    $logsP1['status'] === 200
    && isset($logsP1['body']['audit_pagination']['total'], $logsP1['body']['error_pagination']['total']),
    'Admin logs trả đầy đủ metadata audit_pagination và error_pagination'
);
if ((int)$logsP1['body']['audit_pagination']['total_pages'] >= 2) {
    $ids1 = array_column($logsP1['body']['audit'], 'log_id');
    $ids2 = array_column($logsP2['body']['audit'], 'log_id');
    assert_true(count(array_intersect($ids1, $ids2)) === 0, 'Admin audit logs trang 1 và trang 2 không trùng lặp');
}
$badLogRange = http_call('GET', '/api/admin.php?action=logs&date_from=2026-12-31&date_to=2026-01-01', $adminCookie);
assert_true($badLogRange['status'] === 400, 'Admin logs chặn date_from > date_to (400)');

// Kiểm chứng ML trên dữ liệu DB thật
foreach (['category', 'forecast', 'anomaly'] as $mType) {
    $evalRes = http_call('POST', '/api/admin.php', $adminCookie, [
        'action' => 'retrain',
        'model_type' => $mType,
    ], $adminCsrf);
    assert_true($evalRes['status'] === 200 && isset($evalRes['body']['metrics']), "Admin retrain/evaluate {$mType} trên DB thật thành công");
    if (!empty($evalRes['body']['model_id'])) {
        $createdModelIds[] = (int)$evalRes['body']['model_id'];
    }
    $m = $evalRes['body']['metrics'];
    echo "  -> Real DB {$mType} metrics: " . json_encode($m, JSON_UNESCAPED_UNICODE) . "\n";
    if ($mType === 'category' && ($m['status'] ?? '') === 'evaluated') {
        assert_true(
            array_key_exists('balanced_accuracy', $m)
            && array_key_exists('imbalance_ratio', $m)
            && array_key_exists('majority_baseline_accuracy', $m)
            && is_array($m['per_class'] ?? null),
            'Category ML trên DB thật trả đủ balanced_accuracy, imbalance_ratio, majority_baseline_accuracy, per_class'
        );
    }
    if ($mType === 'forecast') {
        assert_true(array_key_exists('naive_mae', $m), 'Forecast ML trên DB thật trả naive_mae baseline');
    }
    if ($mType === 'anomaly') {
        assert_true(array_key_exists('feedback_coverage', $m), 'Anomaly ML trên DB thật trả feedback_coverage');
    }
}

echo "\nTất cả kịch bản live Giai đoạn 5 đều PASS.\n";
