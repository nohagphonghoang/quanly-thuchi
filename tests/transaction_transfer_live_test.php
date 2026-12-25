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

function start_curl_request(
    string $method,
    string $path,
    string $cookie,
    string $csrfToken,
    array $json,
    string $outputFile,
    string $statusFile
): array {
    $bodyFile = tempnam(sys_get_temp_dir(), 'finguard_tx_body_');
    if ($bodyFile === false) {
        fail('Không tạo được body file.');
    }
    $body = json_encode($json, JSON_UNESCAPED_UNICODE);
    if ($body === false || file_put_contents($bodyFile, $body) === false) {
        fail('Không ghi được body file.');
    }

    $command = [
        'curl.exe',
        '-s',
        '-o',
        $outputFile,
        '-w',
        '%{http_code}',
        '-X',
        $method,
        '-b',
        $cookie,
        '-H',
        'Content-Type: application/json',
        '-H',
        'X-CSRF-Token: ' . $csrfToken,
        '--data-binary',
        '@' . $bodyFile,
        BASE_URL . $path,
    ];
    $process = proc_open($command, [
        0 => ['pipe', 'r'],
        1 => ['file', $statusFile, 'w'],
        2 => ['pipe', 'w'],
    ], $pipes);
    if (!is_resource($process)) {
        fail('Không khởi tạo được curl process.');
    }
    fclose($pipes[0]);
    fclose($pipes[2]);
    return [
        'process' => $process,
        'body_file' => $bodyFile,
    ];
}

function finish_curl_request(array $request, string $statusFile, string $outputFile): array
{
    $status = proc_close($request['process']);
    if ($status !== 0) {
        fail('curl process thất bại với exit code ' . $status . '.');
    }
    $statusCode = (int)trim((string)file_get_contents($statusFile));
    $body = (string)file_get_contents($outputFile);
    unlink($request['body_file']);
    unlink($statusFile);
    unlink($outputFile);
    return ['status' => $statusCode, 'body' => $body];
}

function wallet_balance(PDO $pdo, int $userId, int $walletId): float
{
    $stmt = $pdo->prepare(
        "SELECT w.opening_balance
                + COALESCE((
                    SELECT SUM(t1.amount)
                    FROM transactions t1
                    WHERE t1.user_id = w.user_id
                      AND t1.wallet_id = w.wallet_id
                      AND t1.transaction_type = 'Thu'
                ), 0)
                - COALESCE((
                    SELECT SUM(t2.amount)
                    FROM transactions t2
                    WHERE t2.user_id = w.user_id
                      AND t2.wallet_id = w.wallet_id
                      AND t2.transaction_type IN ('Chi', 'Transfer')
                ), 0)
                + COALESCE((
                    SELECT SUM(t3.amount)
                    FROM transactions t3
                    WHERE t3.user_id = w.user_id
                      AND t3.counter_wallet_id = w.wallet_id
                      AND t3.transaction_type = 'Transfer'
                ), 0) AS current_balance
         FROM wallets w
         WHERE w.wallet_id = ? AND w.user_id = ?"
    );
    $stmt->execute([$walletId, $userId]);
    return (float)$stmt->fetchColumn();
}

require_once __DIR__ . '/../config/db.php';

$email = 'phase3_tx_' . substr(bin2hex(random_bytes(6)), 0, 10) . '@demo.vn';
$password = 'Phase3Tx123!';
$userId = 0;
$tempFiles = [];

try {
    $roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
    $insertUser = $pdo->prepare(
        'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertUser->execute([$roleId, 'Phase 3 Transaction Test', $email, password_hash($password, PASSWORD_DEFAULT)]);
    $userId = (int)$pdo->lastInsertId();

    $insertWallet = $pdo->prepare(
        'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertWallet->execute([$userId, 'Add concurrent source', 'cash', 1000]);
    $addSourceId = (int)$pdo->lastInsertId();
    $insertWallet->execute([$userId, 'Add concurrent destination', 'bank', 0]);
    $addDestinationId = (int)$pdo->lastInsertId();

    $insertWallet->execute([$userId, 'Delete concurrent source', 'cash', 1000]);
    $deleteSourceId = (int)$pdo->lastInsertId();
    $insertWallet->execute([$userId, 'Delete concurrent destination', 'bank', 0]);
    $deleteDestinationId = (int)$pdo->lastInsertId();

    $categoryId = (int)$pdo->query(
        "SELECT category_id FROM categories WHERE user_id IS NULL AND name = 'Ăn uống' LIMIT 1"
    )->fetchColumn();
    assert_true($categoryId > 0, 'Không tìm thấy category Ăn uống.');

    $insertIncome = $pdo->prepare(
        'INSERT INTO transactions
           (user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description, category_source)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insertIncome->execute([
        $userId,
        $deleteSourceId,
        $categoryId,
        'Thu',
        date('Y-m-d'),
        600,
        'Concurrent delete income',
        'User',
    ]);
    $deleteTxId = (int)$pdo->lastInsertId();

    $sessionRes = http_request('GET', '/api/auth.php?action=session');
    assert_status($sessionRes, 200, 'Public session transaction test');
    $pubCsrf = (string)(json_body($sessionRes)['csrf_token'] ?? '');
    $login = http_request('POST', '/api/auth.php?action=login', $sessionRes['cookie'], $pubCsrf, [
        'email' => $email,
        'password' => $password,
    ]);
    assert_status($login, 200, 'Login transaction test');
    $loginPayload = json_body($login);
    $cookie = $login['cookie'] !== '' ? $login['cookie'] : $sessionRes['cookie'];
    $csrfToken = (string)($loginPayload['csrf_token'] ?? '');
    assert_true($cookie !== '' && $csrfToken !== '', 'Login không trả cookie/CSRF.');

    $addOutput1 = tempnam(sys_get_temp_dir(), 'finguard_tx_out1_');
    $addOutput2 = tempnam(sys_get_temp_dir(), 'finguard_tx_out2_');
    $addStatus1 = tempnam(sys_get_temp_dir(), 'finguard_tx_status1_');
    $addStatus2 = tempnam(sys_get_temp_dir(), 'finguard_tx_status2_');
    if ($addOutput1 === false || $addOutput2 === false || $addStatus1 === false || $addStatus2 === false) {
        fail('Không tạo được temp file cho add scenario.');
    }
    $tempFiles = [$addOutput1, $addOutput2, $addStatus1, $addStatus2];

    $addTransfer = start_curl_request('POST', '/api/transfer.php', $cookie, $csrfToken, [
        'from_wallet_id' => $addSourceId,
        'to_wallet_id' => $addDestinationId,
        'amount' => 600,
        'description' => 'Concurrent add transfer',
        'transaction_date' => date('Y-m-d'),
    ], $addOutput1, $addStatus1);
    $addTransaction = start_curl_request('POST', '/api/transactions.php', $cookie, $csrfToken, [
        'transaction_date' => date('Y-m-d'),
        'transaction_type' => 'Thu',
        'wallet_id' => $addSourceId,
        'amount' => 600,
        'description' => 'Concurrent add income',
        'category' => 'Ăn uống',
        'tag_ids' => [],
    ], $addOutput2, $addStatus2);
    $addTransferResult = finish_curl_request($addTransfer, $addStatus1, $addOutput1);
    $addTransactionResult = finish_curl_request($addTransaction, $addStatus2, $addOutput2);
    assert_status($addTransferResult, 201, 'Concurrent add: transfer');
    assert_status($addTransactionResult, 201, 'Concurrent add: transaction');
    assert_true(wallet_balance($pdo, $userId, $addSourceId) === 1000.0, 'Concurrent add làm sai số dư.');

    $deleteOutput1 = tempnam(sys_get_temp_dir(), 'finguard_tx_out3_');
    $deleteOutput2 = tempnam(sys_get_temp_dir(), 'finguard_tx_out4_');
    $deleteStatus1 = tempnam(sys_get_temp_dir(), 'finguard_tx_status3_');
    $deleteStatus2 = tempnam(sys_get_temp_dir(), 'finguard_tx_status4_');
    if ($deleteOutput1 === false || $deleteOutput2 === false || $deleteStatus1 === false || $deleteStatus2 === false) {
        fail('Không tạo được temp file cho delete scenario.');
    }
    $tempFiles = array_merge($tempFiles, [$deleteOutput1, $deleteOutput2, $deleteStatus1, $deleteStatus2]);

    $deleteTransfer = start_curl_request('POST', '/api/transfer.php', $cookie, $csrfToken, [
        'from_wallet_id' => $deleteSourceId,
        'to_wallet_id' => $deleteDestinationId,
        'amount' => 600,
        'description' => 'Concurrent delete transfer',
        'transaction_date' => date('Y-m-d'),
    ], $deleteOutput1, $deleteStatus1);
    $deleteTransaction = start_curl_request('DELETE', '/api/transactions.php', $cookie, $csrfToken, [
        'transaction_id' => $deleteTxId,
    ], $deleteOutput2, $deleteStatus2);
    $deleteTransferResult = finish_curl_request($deleteTransfer, $deleteStatus1, $deleteOutput1);
    $deleteTransactionResult = finish_curl_request($deleteTransaction, $deleteStatus2, $deleteOutput2);
    assert_status($deleteTransferResult, 201, 'Concurrent delete: transfer');
    assert_status($deleteTransactionResult, 200, 'Concurrent delete: transaction');
    assert_true(wallet_balance($pdo, $userId, $deleteSourceId) === 400.0, 'Concurrent delete làm sai số dư.');

    echo "transaction_transfer_live_test: OK\n";
} finally {
    foreach ($tempFiles as $file) {
        if (is_file($file)) {
            unlink($file);
        }
    }
    if ($userId > 0) {
        $pdo->prepare('DELETE FROM users WHERE user_id = ?')->execute([$userId]);
    }
}
