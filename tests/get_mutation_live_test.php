<?php
declare(strict_types=1);

const BASE_URL = 'http://127.0.0.1:8091';

function fail(string $message): never
{
    throw new RuntimeException($message);
}

function assert_status(array $response, int $expected, string $label): void
{
    if ($response['status'] !== $expected) {
        fail("{$label}: expected {$expected}, got {$response['status']}: {$response['body']}");
    }
}

function assert_true(bool $condition, string $message): void
{
    if (!$condition) {
        fail($message);
    }
}

function http_request(
    string $method,
    string $path,
    string $cookie = '',
    ?string $csrfToken = null,
    ?array $json = null
): array {
    $headers = [];
    if ($cookie !== '') {
        $headers[] = 'Cookie: ' . $cookie;
    }
    if ($csrfToken !== null) {
        $headers[] = 'X-CSRF-Token: ' . $csrfToken;
    }
    $body = null;
    if ($json !== null) {
        $body = json_encode($json, JSON_UNESCAPED_UNICODE);
        if ($body === false) {
            fail('Không mã hóa được JSON test.');
        }
        $headers[] = 'Content-Type: application/json';
        $headers[] = 'Content-Length: ' . strlen($body);
    }

    $context = stream_context_create([
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'ignore_errors' => true,
            'follow_location' => 0,
            'timeout' => 15,
        ],
    ]);
    $result = @file_get_contents(BASE_URL . $path, false, $context);
    $responseHeaders = $http_response_header ?? [];
    $status = 0;
    if (isset($responseHeaders[0]) && preg_match('/\s([0-9]{3})\s/', $responseHeaders[0], $match)) {
        $status = (int)$match[1];
    }
    $cookieValue = $cookie;
    foreach ($responseHeaders as $header) {
        if (preg_match('/^Set-Cookie:\s*PHPSESSID=([^;]+)/i', $header, $match)) {
            $cookieValue = 'PHPSESSID=' . $match[1];
        }
    }
    return [
        'status' => $status,
        'body' => $result === false ? '' : $result,
        'cookie' => $cookieValue,
    ];
}

function json_body(array $response): array
{
    $decoded = json_decode($response['body'], true);
    if (!is_array($decoded)) {
        fail('Không parse được JSON: ' . $response['body']);
    }
    return $decoded;
}

require_once __DIR__ . '/../config/db.php';

$email = 'phase3_get_' . substr(bin2hex(random_bytes(6)), 0, 10) . '@demo.vn';
$password = 'Phase3Get123!';
$userId = 0;

try {
    $roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
    $insertUser = $pdo->prepare(
        'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertUser->execute([$roleId, 'Phase 3 GET Mutation Test', $email, password_hash($password, PASSWORD_DEFAULT)]);
    $userId = (int)$pdo->lastInsertId();

    $insertWallet = $pdo->prepare(
        'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertWallet->execute([$userId, 'GET mutation test', 'cash', 0]);
    $walletId = (int)$pdo->lastInsertId();

    $categoryId = (int)$pdo->query(
        "SELECT category_id FROM categories WHERE user_id IS NULL AND name = 'Ăn uống' LIMIT 1"
    )->fetchColumn();
    assert_true($categoryId > 0, 'Không tìm thấy category Ăn uống.');

    $month = date('Y-m');
    $monthStart = date('Y-m-01');
    $insertTx = $pdo->prepare(
        'INSERT INTO transactions
           (user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description, category_source)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $amounts = [100, 100, 100, 100, 10000];
    foreach ($amounts as $index => $amount) {
        $insertTx->execute([
            $userId,
            $walletId,
            $categoryId,
            'Chi',
            date('Y-m-d', strtotime($monthStart . ' +' . ($index + 1) . ' days')),
            $amount,
            'phase3_get_anomaly_' . $index,
            'User',
        ]);
    }

    $insertRecurring = $pdo->prepare(
        'INSERT INTO recurring_rules
           (user_id, category_id, name, amount, frequency, next_run_date, is_active)
         VALUES(?, ?, ?, ?, ?, ?, TRUE)'
    );
    $insertRecurring->execute([
        $userId,
        $categoryId,
        'Phase 3 GET mutation recurring',
        500,
        'monthly',
        date('Y-m-d', strtotime('+1 month', strtotime($monthStart))),
    ]);

    $sessionRes = http_request('GET', '/api/auth.php?action=session');
    assert_status($sessionRes, 200, 'Public session GET mutation test');
    $pubCsrf = (string)(json_body($sessionRes)['csrf_token'] ?? '');
    $login = http_request('POST', '/api/auth.php?action=login', $sessionRes['cookie'], $pubCsrf, [
        'email' => $email,
        'password' => $password,
    ]);
    assert_status($login, 200, 'Login GET mutation test');
    $loginPayload = json_body($login);
    $cookie = $login['cookie'] !== '' ? $login['cookie'] : $sessionRes['cookie'];
    $csrfToken = (string)($loginPayload['csrf_token'] ?? '');
    assert_true($cookie !== '' && $csrfToken !== '', 'Login không trả cookie/CSRF.');

    $alertCountStmt = $pdo->prepare('SELECT COUNT(*) FROM anomaly_alerts WHERE user_id = ?');
    $alertCountStmt->execute([$userId]);
    $alertCountBefore = (int)$alertCountStmt->fetchColumn();
    assert_true($alertCountBefore === 0, 'Test user đã có anomaly alert.');

    $dashboardGet = http_request(
        'GET',
        '/api/dashboard_stats.php?month=' . urlencode($month),
        $cookie
    );
    assert_status($dashboardGet, 200, 'GET dashboard_stats');
    $alertCountStmt->execute([$userId]);
    assert_true((int)$alertCountStmt->fetchColumn() === $alertCountBefore, 'GET dashboard_stats đã ghi anomaly alerts.');

    $forecastCountStmt = $pdo->prepare(
        'SELECT COUNT(*) FROM expense_forecasts WHERE user_id = ? AND forecast_month = ?'
    );
    $forecastCountStmt->execute([$userId, $month]);
    $forecastCountBefore = (int)$forecastCountStmt->fetchColumn();
    assert_true($forecastCountBefore === 0, 'Test user đã có forecast cache.');

    $forecastGet = http_request(
        'GET',
        '/api/forecast.php?month=' . urlencode($month),
        $cookie
    );
    assert_status($forecastGet, 200, 'GET forecast');
    $forecastCountStmt->execute([$userId, $month]);
    assert_true((int)$forecastCountStmt->fetchColumn() === $forecastCountBefore, 'GET forecast đã ghi cache.');

    $dashboardPost = http_request(
        'POST',
        '/api/dashboard_stats.php?action=refresh&month=' . urlencode($month),
        $cookie,
        $csrfToken,
        []
    );
    assert_status($dashboardPost, 200, 'POST dashboard refresh');
    $alertCountStmt->execute([$userId]);
    assert_true((int)$alertCountStmt->fetchColumn() > 0, 'POST dashboard refresh chưa ghi anomaly alert.');

    $forecastPost = http_request(
        'POST',
        '/api/forecast.php?action=refresh&month=' . urlencode($month),
        $cookie,
        $csrfToken,
        []
    );
    assert_status($forecastPost, 200, 'POST forecast refresh');
    $forecastCountStmt->execute([$userId, $month]);
    assert_true((int)$forecastCountStmt->fetchColumn() > 0, 'POST forecast refresh chưa ghi cache.');

    echo "get_mutation_live_test: OK\n";
} finally {
    if ($userId > 0) {
        $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$userId]);
    }
}
