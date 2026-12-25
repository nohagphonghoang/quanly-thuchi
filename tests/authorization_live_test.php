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

function assert_status_one_of(array $response, array $expected, string $label): void
{
    if (!in_array($response['status'], $expected, true)) {
        fail("{$label}: expected one of " . implode('/', $expected) . ", got {$response['status']}: {$response['body']}");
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

function login_user(string $email): array
{
    $sessionRes = http_request('GET', '/api/auth.php?action=session');
    assert_status($sessionRes, 200, 'Public session ' . $email);
    $sessionPayload = json_body($sessionRes);
    $pubCookie = $sessionRes['cookie'];
    $pubCsrf = (string)($sessionPayload['csrf_token'] ?? '');

    $response = http_request('POST', '/api/auth.php?action=login', $pubCookie, $pubCsrf, [
        'email' => $email,
        'password' => 'Demo123!',
    ]);
    assert_status($response, 200, 'Login ' . $email);
    $payload = json_body($response);
    assert_true(($payload['success'] ?? false) === true, 'Login ' . $email . ' không trả success.');
    return [
        'cookie' => $response['cookie'] !== '' ? $response['cookie'] : $pubCookie,
        'csrf' => (string)($payload['csrf_token'] ?? ''),
    ];
}

function create_resource(string $resource, string $cookie, string $csrf, array $payload): int
{
    $response = http_request(
        'POST',
        '/api/resources.php?resource=' . urlencode($resource),
        $cookie,
        $csrf,
        $payload
    );
    assert_status($response, 201, 'Create ' . $resource);
    return (int)(json_body($response)['id'] ?? 0);
}

function delete_resource(string $resource, int $id, string $cookie, string $csrf): void
{
    $response = http_request(
        'DELETE',
        '/api/resources.php?resource=' . urlencode($resource),
        $cookie,
        $csrf,
        ['id' => $id]
    );
    assert_status($response, 200, 'Delete ' . $resource . ' #' . $id);
}

function find_owned_transaction(array $payload): array
{
    foreach ($payload['transactions'] ?? [] as $transaction) {
        if (($transaction['transaction_type'] ?? '') !== 'Transfer') {
            return $transaction;
        }
    }
    fail('Không có transaction Thu/Chi để test.');
}

function find_transaction_by_id(array $payload, int $transactionId): array
{
    foreach ($payload['transactions'] ?? [] as $transaction) {
        if ((int)$transaction['transaction_id'] === $transactionId) {
            return $transaction;
        }
    }
    fail('Không tìm thấy transaction test vừa tạo.');
}

$created = [
    'categories' => [],
    'tags' => [],
    'recurring' => [],
    'budgets' => [],
    'goals' => [],
    'transactions' => [],
];
$csrfB = '';
$cookieB = '';
$cleanupErrors = [];

try {
    $sessionA = login_user('sinhvien@demo.vn');
    $sessionB = login_user('nhanvien@demo.vn');
    $sessionAdmin = login_user('admin@demo.vn');
    $cookieA = $sessionA['cookie'];
    $cookieB = $sessionB['cookie'];
    $csrfA = $sessionA['csrf'];
    $csrfB = $sessionB['csrf'];
    $cookieAdmin = $sessionAdmin['cookie'];

    $suffix = substr(bin2hex(random_bytes(6)), 0, 10);
    $walletsB = http_request('GET', '/api/resources.php?resource=wallets', $cookieB);
    assert_status($walletsB, 200, 'GET wallets User B');
    $walletB = json_body($walletsB)['wallets'][0] ?? null;
    assert_true(is_array($walletB), 'User B không có wallet để test.');
    $uniqueDescription = 'phase2_cross_' . $suffix;
    $createdTx = http_request('POST', '/api/transactions.php', $cookieB, $csrfB, [
        'transaction_date' => date('Y-m-d'),
        'transaction_type' => 'Chi',
        'wallet_id' => (int)$walletB['wallet_id'],
        'amount' => 12345,
        'description' => $uniqueDescription,
        'category' => 'Ăn uống',
        'tag_ids' => [],
    ]);
    assert_status($createdTx, 201, 'Create transaction User B');
    $createdTransactionId = (int)(json_body($createdTx)['transaction_id'] ?? 0);
    assert_true($createdTransactionId > 0, 'Không nhận được transaction_id test.');
    $created['transactions'][] = $createdTransactionId;

    $txAResponse = http_request('GET', '/api/transactions.php', $cookieA);
    $txBResponse = http_request('GET', '/api/transactions.php', $cookieB);
    assert_status($txAResponse, 200, 'GET transactions User A');
    assert_status($txBResponse, 200, 'GET transactions User B');
    $txA = json_body($txAResponse);
    $txB = json_body($txBResponse);
    $bTx = find_transaction_by_id($txB, $createdTransactionId);
    $aIds = array_map(static fn(array $row): int => (int)$row['transaction_id'], $txA['transactions'] ?? []);
    assert_true(!in_array((int)$bTx['transaction_id'], $aIds, true), 'User A nhận transaction của User B.');

    $crossTx = http_request('POST', '/api/transactions.php', $cookieA, $csrfA, [
        'action' => 'update',
        'transaction_id' => (int)$bTx['transaction_id'],
        'transaction_date' => (string)$bTx['transaction_date'],
        'transaction_type' => (string)$bTx['transaction_type'],
        'amount' => (int)$bTx['amount'],
        'description' => (string)$bTx['description'],
        'wallet_id' => $bTx['wallet_id'] !== null ? (int)$bTx['wallet_id'] : null,
        'category' => (string)($bTx['category_name'] ?? ''),
        'tag_ids' => [],
    ]);
    assert_status($crossTx, 404, 'User A sửa transaction User B');

    $exportA = http_request('GET', '/api/export.php?format=csv', $cookieA);
    assert_status($exportA, 200, 'Export User A');
    assert_true(!str_contains($exportA['body'], (string)$bTx['description']), 'Export User A chứa mô tả transaction User B.');

    $invoice = $txB['invoices'][0] ?? null;
    assert_true(is_array($invoice), 'User B không có invoice để test.');
    $invoiceCross = http_request('GET', '/api/invoice_file.php?id=' . (int)$invoice['invoice_id'], $cookieA);
    assert_status($invoiceCross, 404, 'User A xem invoice User B');

    $alertsB = http_request('GET', '/api/anomaly.php', $cookieB);
    assert_status($alertsB, 200, 'GET anomaly User B');
    $alert = json_body($alertsB)['alerts'][0] ?? null;
    assert_true(is_array($alert), 'User B không có anomaly alert để test.');
    $feedbackCross = http_request('POST', '/api/anomaly.php', $cookieA, $csrfA, [
        'alert_id' => (int)$alert['alert_id'],
        'feedback' => 'correct',
    ]);
    assert_status($feedbackCross, 404, 'User A feedback anomaly User B');

    $walletCross = http_request('POST', '/api/resources.php?resource=wallets', $cookieA, $csrfA, [
        'id' => (int)$walletB['wallet_id'],
        'name' => (string)$walletB['name'],
        'wallet_type' => (string)$walletB['wallet_type'],
        'opening_balance' => (int)$walletB['opening_balance'],
        'is_active' => true,
    ]);
    assert_status($walletCross, 404, 'User A sửa wallet User B');

    $categoryId = create_resource('categories', $cookieB, $csrfB, [
        'name' => 'phase2_category_' . $suffix,
        'category_type' => 'Chi',
    ]);
    $created['categories'][] = $categoryId;
    $categoryCross = http_request('POST', '/api/resources.php?resource=categories', $cookieA, $csrfA, [
        'id' => $categoryId,
        'name' => 'phase2_cross_' . $suffix,
        'category_type' => 'Chi',
    ]);
    assert_status_one_of($categoryCross, [403, 404], 'User A sửa category User B');

    $tagId = create_resource('tags', $cookieB, $csrfB, [
        'name' => 'phase2_tag_' . $suffix,
    ]);
    $created['tags'][] = $tagId;
    $tagCross = http_request('POST', '/api/resources.php?resource=tags', $cookieA, $csrfA, [
        'id' => $tagId,
        'name' => 'phase2_cross_tag_' . $suffix,
    ]);
    assert_status($tagCross, 404, 'User A sửa tag User B');

    $recurringId = create_resource('recurring', $cookieB, $csrfB, [
        'name' => 'phase2_recurring_' . $suffix,
        'amount' => 10000,
        'frequency' => 'monthly',
        'next_run_date' => date('Y-m-d'),
        'end_date' => '',
        'category_id' => null,
    ]);
    $created['recurring'][] = $recurringId;
    $recurringCross = http_request('POST', '/api/resources.php?resource=recurring', $cookieA, $csrfA, [
        'id' => $recurringId,
        'name' => 'phase2_cross_recurring_' . $suffix,
        'amount' => 20000,
        'frequency' => 'monthly',
        'next_run_date' => date('Y-m-d'),
        'end_date' => '',
        'category_id' => null,
        'is_active' => true,
    ]);
    assert_status($recurringCross, 404, 'User A sửa recurring User B');

    $categoriesB = http_request('GET', '/api/resources.php?resource=categories', $cookieB);
    assert_status($categoriesB, 200, 'GET categories User B');
    $systemCategory = null;
    foreach (json_body($categoriesB)['categories'] ?? [] as $category) {
        if ((int)$category['is_custom'] === 0 && $category['category_type'] === 'Chi') {
            $systemCategory = $category;
            break;
        }
    }
    assert_true(is_array($systemCategory), 'Không có category chuẩn Chi để test budget.');
    $budgetId = create_resource('budgets', $cookieB, $csrfB, [
        'category_id' => (int)$systemCategory['category_id'],
        'month_year' => '2099-12',
        'limit_amount' => 100000,
    ]);
    $created['budgets'][] = $budgetId;
    $budgetCross = http_request('POST', '/api/resources.php?resource=budgets', $cookieA, $csrfA, [
        'id' => $budgetId,
        'category_id' => (int)$systemCategory['category_id'],
        'month_year' => '2099-12',
        'limit_amount' => 200000,
    ]);
    assert_status($budgetCross, 404, 'User A sửa budget User B');

    $goalId = create_resource('goals', $cookieB, $csrfB, [
        'name' => 'phase2_goal_' . $suffix,
        'target_amount' => 100000,
        'saved_amount' => 0,
        'target_date' => '',
        'status' => 'active',
    ]);
    $created['goals'][] = $goalId;
    $goalCross = http_request('POST', '/api/resources.php?resource=goals', $cookieA, $csrfA, [
        'id' => $goalId,
        'name' => 'phase2_cross_goal_' . $suffix,
        'target_amount' => 200000,
        'saved_amount' => 0,
        'target_date' => '',
        'status' => 'active',
    ]);
    assert_status($goalCross, 404, 'User A sửa goal User B');

    $adminSummary = http_request('GET', '/api/admin.php?action=summary', $cookieAdmin);
    assert_status($adminSummary, 200, 'Admin GET summary');
    assert_true(!str_contains($adminSummary['body'], (string)$bTx['description']), 'Admin summary chứa mô tả transaction User B.');

    $userAdminDenied = http_request('GET', '/api/admin.php?action=summary', $cookieA);
    assert_status($userAdminDenied, 403, 'User thường gọi admin summary');

    echo "authorization_live_test: OK\n";
} finally {
    foreach (array_reverse($created['transactions']) as $id) {
        try {
            $response = http_request('DELETE', '/api/transactions.php', $cookieB, $csrfB, [
                'transaction_id' => $id,
            ]);
            assert_status($response, 200, 'Delete transaction test #' . $id);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'transaction #' . $id . ': ' . $exception->getMessage();
        }
    }
    foreach (array_reverse($created['goals']) as $id) {
        try {
            delete_resource('goals', $id, $cookieB, $csrfB);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'goal #' . $id . ': ' . $exception->getMessage();
        }
    }
    foreach (array_reverse($created['budgets']) as $id) {
        try {
            delete_resource('budgets', $id, $cookieB, $csrfB);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'budget #' . $id . ': ' . $exception->getMessage();
        }
    }
    foreach (array_reverse($created['recurring']) as $id) {
        try {
            delete_resource('recurring', $id, $cookieB, $csrfB);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'recurring #' . $id . ': ' . $exception->getMessage();
        }
    }
    foreach (array_reverse($created['tags']) as $id) {
        try {
            delete_resource('tags', $id, $cookieB, $csrfB);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'tag #' . $id . ': ' . $exception->getMessage();
        }
    }
    foreach (array_reverse($created['categories']) as $id) {
        try {
            delete_resource('categories', $id, $cookieB, $csrfB);
        } catch (Throwable $exception) {
            $cleanupErrors[] = 'category #' . $id . ': ' . $exception->getMessage();
        }
    }
    if ($cleanupErrors) {
        fail('Cleanup test failed: ' . implode('; ', $cleanupErrors));
    }
}
