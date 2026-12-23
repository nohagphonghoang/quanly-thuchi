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
$amount = is_numeric($input['amount'] ?? null) ? round((float)$input['amount']) : 0;
$description = is_string($input['description'] ?? null) ? trim((string)$input['description']) : 'Chuyển tiền nội bộ';
$date = is_string($input['transaction_date'] ?? null) && trim((string)$input['transaction_date']) !== ''
    ? trim((string)$input['transaction_date'])
    : date('Y-m-d');

if (!$from || !$to || $from === $to || $amount <= 0 || $description === '' || mb_strlen($description) > 255 || !is_valid_date($date)) {
    json_response(['error' => 'Thông tin chuyển tiền không hợp lệ.'], 400);
}

$walletStmt = $pdo->prepare('SELECT wallet_id FROM wallets WHERE user_id = ? AND is_active = TRUE AND wallet_id IN (?, ?)');
$walletStmt->execute([$userId, $from, $to]);
if (count($walletStmt->fetchAll()) !== 2) {
    json_response(['error' => 'Ví nguồn hoặc ví đích không tồn tại hoặc không thuộc tài khoản.'], 403);
}

$pdo->beginTransaction();
$stmt = $pdo->prepare(
    "INSERT INTO transactions(user_id, wallet_id, counter_wallet_id, transaction_type, transaction_date, amount, description)
     VALUES(?, ?, ?, 'Transfer', ?, ?, ?)"
);
$stmt->execute([$userId, $from, $to, $date, $amount, $description]);
$transactionId = (int)$pdo->lastInsertId();
$pdo->commit();

audit_log($pdo, $userId, 'transfer', 'transaction', (string)$transactionId, [
    'from' => $from,
    'to' => $to,
    'amount' => $amount,
    'date' => $date,
]);
json_response(['success' => true, 'transaction_id' => $transactionId], 201);
