<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.transfer');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_response(['error' => 'Chỉ hỗ trợ POST.'], 405);
}

$input = request_json();
$from = filter_var($input['from_wallet_id'] ?? null, FILTER_VALIDATE_INT);
$to = filter_var($input['to_wallet_id'] ?? null, FILTER_VALIDATE_INT);
$amount = parse_money_amount($input['amount'] ?? null, false);
$description = is_string($input['description'] ?? null) ? trim((string)$input['description']) : 'Chuyển tiền nội bộ';
$date = is_string($input['transaction_date'] ?? null) && trim((string)$input['transaction_date']) !== ''
    ? trim((string)$input['transaction_date'])
    : date('Y-m-d');

if (!$from || !$to || $from === $to || $amount === null || $description === '' || mb_strlen($description) > 255 || !is_valid_date($date)) {
    json_response(['error' => 'Thông tin chuyển tiền không hợp lệ.'], 400);
}

$pdo->beginTransaction();
try {
    $walletStmt = $pdo->prepare(
        "SELECT w.wallet_id,
                w.opening_balance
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
         WHERE w.user_id = ? AND w.is_active = TRUE AND w.wallet_id IN (?, ?)
         ORDER BY w.wallet_id
         FOR UPDATE"
    );
    $walletStmt->execute([$userId, $from, $to]);
    $walletRows = $walletStmt->fetchAll();
    if (count($walletRows) !== 2) {
        $pdo->rollBack();
        json_response(['error' => 'Ví nguồn hoặc ví đích không tồn tại hoặc không thuộc tài khoản.'], 403);
    }

    $sourceBalance = 0.0;
    foreach ($walletRows as $walletRow) {
        if ((int)$walletRow['wallet_id'] === $from) {
            $sourceBalance = (float)$walletRow['current_balance'];
            break;
        }
    }
    if ($sourceBalance < $amount) {
        $pdo->rollBack();
        json_response([
            'error' => 'Ví nguồn không đủ số dư để thực hiện chuyển tiền.',
            'available_balance' => round($sourceBalance),
        ], 400);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO transactions(user_id, wallet_id, counter_wallet_id, transaction_type, transaction_date, amount, description)
         VALUES(?, ?, ?, 'Transfer', ?, ?, ?)"
    );
    $stmt->execute([$userId, $from, $to, $date, $amount, $description]);
    $transactionId = (int)$pdo->lastInsertId();
    $pdo->commit();
} catch (PDOException $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    throw $exception;
}

audit_log($pdo, $userId, 'transfer', 'transaction', (string)$transactionId, [
    'from' => $from,
    'to' => $to,
    'amount' => $amount,
    'date' => $date,
]);
json_response(['success' => true, 'transaction_id' => $transactionId], 201);
