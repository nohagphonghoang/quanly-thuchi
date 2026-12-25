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

$email = 'phase3_category_' . substr(bin2hex(random_bytes(6)), 0, 10) . '@demo.vn';
$password = 'Phase3Category123!';
$userId = 0;
$categoryId = 0;
$budgetId = 0;

try {
    $roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
    $insertUser = $pdo->prepare(
        'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertUser->execute([$roleId, 'Phase 3 Category Test', $email, password_hash($password, PASSWORD_DEFAULT)]);
    $userId = (int)$pdo->lastInsertId();

    $sessionRes = http_request('GET', '/api/auth.php?action=session');
    assert_status($sessionRes, 200, 'Public session category test');
    $pubCsrf = (string)(json_body($sessionRes)['csrf_token'] ?? '');
    $login = http_request('POST', '/api/auth.php?action=login', $sessionRes['cookie'], $pubCsrf, [
        'email' => $email,
        'password' => $password,
    ]);
    assert_status($login, 200, 'Login category test');
    $loginPayload = json_body($login);
    $cookie = $login['cookie'] !== '' ? $login['cookie'] : $sessionRes['cookie'];
    $csrfToken = (string)($loginPayload['csrf_token'] ?? '');
    assert_true($cookie !== '' && $csrfToken !== '', 'Login không trả cookie/CSRF.');

    $createCategory = http_request(
        'POST',
        '/api/resources.php?resource=categories',
        $cookie,
        $csrfToken,
        [
            'name' => 'phase3_category_' . substr(bin2hex(random_bytes(6)), 0, 10),
            'category_type' => 'Chi',
        ]
    );
    assert_status($createCategory, 201, 'Create category');
    $categoryId = (int)(json_body($createCategory)['id'] ?? 0);
    assert_true($categoryId > 0, 'Không nhận được category_id.');

    $createBudget = http_request(
        'POST',
        '/api/resources.php?resource=budgets',
        $cookie,
        $csrfToken,
        [
            'category_id' => $categoryId,
            'month_year' => '2099-12',
            'limit_amount' => 100000,
        ]
    );
    assert_status($createBudget, 201, 'Create budget');
    $budgetId = (int)(json_body($createBudget)['id'] ?? 0);
    assert_true($budgetId > 0, 'Không nhận được budget_id.');

    $deleteCategory = http_request(
        'DELETE',
        '/api/resources.php?resource=categories',
        $cookie,
        $csrfToken,
        ['id' => $categoryId]
    );
    assert_status($deleteCategory, 409, 'Delete category đang có budget');

    $budgetCheck = $pdo->prepare(
        'SELECT COUNT(*) FROM budgets WHERE budget_id = ? AND user_id = ? AND category_id = ?'
    );
    $budgetCheck->execute([$budgetId, $userId, $categoryId]);
    assert_true((int)$budgetCheck->fetchColumn() === 1, 'Budget bị xóa khi category delete bị từ chối.');

    $deleteBudget = http_request(
        'DELETE',
        '/api/resources.php?resource=budgets',
        $cookie,
        $csrfToken,
        ['id' => $budgetId]
    );
    assert_status($deleteBudget, 200, 'Delete budget');
    $budgetId = 0;

    $deleteCategoryAgain = http_request(
        'DELETE',
        '/api/resources.php?resource=categories',
        $cookie,
        $csrfToken,
        ['id' => $categoryId]
    );
    assert_status($deleteCategoryAgain, 200, 'Delete category sau khi xóa budget');
    $categoryId = 0;

    echo "category_delete_live_test: OK\n";
} finally {
    if ($budgetId > 0) {
        $pdo->prepare('DELETE FROM budgets WHERE budget_id = ? AND user_id = ?')->execute([$budgetId, $userId]);
    }
    if ($categoryId > 0) {
        $pdo->prepare('DELETE FROM categories WHERE category_id = ? AND user_id = ?')->execute([$categoryId, $userId]);
    }
    if ($userId > 0) {
        $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$userId]);
    }
}
