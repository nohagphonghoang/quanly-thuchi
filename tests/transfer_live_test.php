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
    string $cookie,
    string $csrfToken,
    array $json,
    string $outputFile,
    string $statusFile
): mixed {
    $bodyFile = tempnam(sys_get_temp_dir(), 'finguard_transfer_body_');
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
        'POST',
        '-b',
        $cookie,
        '-H',
        'Content-Type: application/json',
        '-H',
        'X-CSRF-Token: ' . $csrfToken,
        '--data-binary',
        '@' . $bodyFile,
        BASE_URL . '/api/transfer.php',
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

require_once __DIR__ . '/../config/db.php';

$email = 'phase3_transfer_' . substr(bin2hex(random_bytes(6)), 0, 10) . '@demo.vn';
$password = 'Phase3Test123!';
$userId = 0;
$sourceWalletId = 0;
$destinationWalletId = 0;
$cookie = '';
$csrfToken = '';
$tempFiles = [];

try {
    $roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
    assert_true($roleId > 0, 'Không tìm thấy role user.');

    $insertUser = $pdo->prepare(
        'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertUser->execute([$roleId, 'Phase 3 Transfer Test', $email, password_hash($password, PASSWORD_DEFAULT)]);
    $userId = (int)$pdo->lastInsertId();

    $insertWallet = $pdo->prepare(
        'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active)
         VALUES(?, ?, ?, ?, TRUE)'
    );
    $insertWallet->execute([$userId, 'Nguồn test', 'cash', 1000]);
    $sourceWalletId = (int)$pdo->lastInsertId();
    $insertWallet->execute([$userId, 'Đích test', 'bank', 0]);
    $destinationWalletId = (int)$pdo->lastInsertId();

    $sessionRes = http_request('GET', '/api/auth.php?action=session');
    assert_status($sessionRes, 200, 'Public session transfer test');
    $pubCsrf = (string)(json_body($sessionRes)['csrf_token'] ?? '');
    $login = http_request('POST', '/api/auth.php?action=login', $sessionRes['cookie'], $pubCsrf, [
        'email' => $email,
        'password' => $password,
    ]);
    assert_status($login, 200, 'Login transfer test');
    $loginPayload = json_body($login);
    $cookie = $login['cookie'] !== '' ? $login['cookie'] : $sessionRes['cookie'];
    $csrfToken = (string)($loginPayload['csrf_token'] ?? '');
    assert_true($cookie !== '' && $csrfToken !== '', 'Login không trả cookie/CSRF.');

    $insufficient = http_request('POST', '/api/transfer.php', $cookie, $csrfToken, [
        'from_wallet_id' => $sourceWalletId,
        'to_wallet_id' => $destinationWalletId,
        'amount' => 1001,
        'description' => 'Transfer insufficient test',
        'transaction_date' => date('Y-m-d'),
    ]);
    assert_status($insufficient, 400, 'Transfer vượt số dư');
    assert_true((int)(json_body($insufficient)['available_balance'] ?? -1) === 1000, 'available_balance sai.');

    $suffix = substr(bin2hex(random_bytes(6)), 0, 10);
    $output1 = tempnam(sys_get_temp_dir(), 'finguard_transfer_out1_');
    $output2 = tempnam(sys_get_temp_dir(), 'finguard_transfer_out2_');
    $status1 = tempnam(sys_get_temp_dir(), 'finguard_transfer_status1_');
    $status2 = tempnam(sys_get_temp_dir(), 'finguard_transfer_status2_');
    if ($output1 === false || $output2 === false || $status1 === false || $status2 === false) {
        fail('Không tạo được temp file.');
    }
    $tempFiles = [$output1, $output2, $status1, $status2];

    $request1 = start_curl_request($cookie, $csrfToken, [
        'from_wallet_id' => $sourceWalletId,
        'to_wallet_id' => $destinationWalletId,
        'amount' => 600,
        'description' => 'Concurrent transfer 1 ' . $suffix,
        'transaction_date' => date('Y-m-d'),
    ], $output1, $status1);
    $request2 = start_curl_request($cookie, $csrfToken, [
        'from_wallet_id' => $sourceWalletId,
        'to_wallet_id' => $destinationWalletId,
        'amount' => 600,
        'description' => 'Concurrent transfer 2 ' . $suffix,
        'transaction_date' => date('Y-m-d'),
    ], $output2, $status2);

    $response1 = finish_curl_request($request1, $status1, $output1);
    $response2 = finish_curl_request($request2, $status2, $output2);
    $statuses = [$response1['status'], $response2['status']];
    sort($statuses);
    assert_true(
        $statuses === [201, 400],
        'Concurrent transfer phải có đúng 1 success và 1 insufficient. '
        . 'Response 1=' . $response1['status'] . ' ' . $response1['body'] . '; '
        . 'Response 2=' . $response2['status'] . ' ' . $response2['body']
    );

    $balanceStmt = $pdo->prepare(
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
    $balanceStmt->execute([$sourceWalletId, $userId]);
    $sourceBalance = (float)$balanceStmt->fetchColumn();
    assert_true($sourceBalance === 400.0, 'Số dư nguồn sau concurrent transfer phải là 400.');

    echo "transfer_live_test: OK\n";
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
