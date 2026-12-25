<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.import_export');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_response(['error' => 'Chỉ hỗ trợ POST.'], 405);
}
if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK || $_FILES['file']['size'] > 10 * 1024 * 1024) {
    json_response(['error' => 'File JSON không hợp lệ hoặc vượt 10 MB.'], 400);
}
$ext = strtolower(pathinfo($_FILES['file']['name'], PATHINFO_EXTENSION));
if ($ext !== 'json') {
    json_response(['error' => 'Chỉ nhận file .json.'], 400);
}

$raw = file_get_contents($_FILES['file']['tmp_name']);
$rows = json_decode((string)$raw, true);
if (!is_array($rows)) {
    system_error_log($pdo, $userId, 'error', 'import_json', 'Nội dung JSON không hợp lệ.');
    json_response(['error' => 'JSON không hợp lệ.'], 422);
}

$validRows = [];
$skipped = 0;
$skippedTransfers = 0;
foreach ($rows as $row) {
    if (!is_array($row)) {
        $skipped++;
        continue;
    }
    $date = is_string($row['transaction_date'] ?? null) ? trim((string)$row['transaction_date']) : '';
    $type = $row['transaction_type'] ?? '';
    if ($type === 'Transfer') {
        $skipped++;
        $skippedTransfers++;
        continue;
    }
    $amount = parse_money_amount($row['amount'] ?? null, false);
    $description = is_string($row['description'] ?? null) ? trim((string)$row['description']) : '';
    $category = is_string($row['category'] ?? null) ? trim((string)$row['category']) : '';
    if (!is_valid_date($date) || !in_array($type, ['Thu', 'Chi'], true) ||
        $amount === null || $description === '' || mb_strlen($description) > 255 || mb_strlen($category) > 100) {
        $skipped++;
        continue;
    }
    $validRows[] = [
        'date' => $date,
        'type' => $type,
        'amount' => $amount,
        'description' => $description,
        'category' => $category,
    ];
}

$uncategorizedByType = ['Thu' => [], 'Chi' => []];
foreach ($validRows as $idx => $row) {
    if ($row['category'] === '') {
        $uncategorizedByType[$row['type']][$idx] = $row['description'];
    }
}
$batchPredictions = [];
foreach (['Thu', 'Chi'] as $txType) {
    if (!$uncategorizedByType[$txType]) {
        continue;
    }
    $keys = array_keys($uncategorizedByType[$txType]);
    $descs = array_values($uncategorizedByType[$txType]);
    $predicted = category_batch_results_for($pdo, $userId, $txType, $descs);
    foreach ($keys as $pos => $rowIndex) {
        $batchPredictions[$rowIndex] = $predicted[$pos];
    }
}

$walletStmt = $pdo->prepare('SELECT wallet_id FROM wallets WHERE user_id = ? AND is_active = TRUE ORDER BY wallet_id LIMIT 1');
$walletStmt->execute([$userId]);
$walletId = $walletStmt->fetchColumn();

$insert = $pdo->prepare(
    'INSERT INTO transactions(user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description,
     category_confidence, category_explanation, category_source, external_fingerprint)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE transaction_id = transaction_id'
);

$imported = 0;
$pdo->beginTransaction();
try {
    foreach ($validRows as $idx => $row) {
        $categoryResult = $batchPredictions[$idx]
            ?? category_result_for($pdo, $userId, $row['category'], $row['type'], $row['description']);
        $normalizedAmount = sprintf('%.0f', round((float)$row['amount']));
        $fingerprint = hash('sha256', $row['date'] . '|' . $row['type'] . '|' . $normalizedAmount . '|' . mb_strtolower($row['description']));
        $insert->execute([
            $userId,
            $walletId ?: null,
            $categoryResult['category_id'],
            $row['type'],
            $row['date'],
            $row['amount'],
            $row['description'],
            $categoryResult['confidence'],
            $categoryResult['explanation'],
            $categoryResult['source'],
            $fingerprint,
        ]);
        if ($insert->rowCount() === 1) {
            $imported++;
        } else {
            $skipped++;
        }
    }
    $pdo->commit();
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    throw $exception;
}

$warnings = [];
if ($skippedTransfers > 0) {
    $warnings[] = "Đã bỏ qua {$skippedTransfers} giao dịch chuyển ví (Transfer) không nhập lại tự động.";
}
$invalidOrDupSkipped = $skipped - $skippedTransfers;
if ($invalidOrDupSkipped > 0) {
    system_error_log($pdo, $userId, 'warning', 'import_json', "Bỏ qua {$invalidOrDupSkipped} dòng không hợp lệ hoặc trùng khi nhập JSON.");
}
audit_log($pdo, $userId, 'import_json', 'transaction', null, ['imported' => $imported, 'skipped' => $skipped]);
json_response(['success' => true, 'imported' => $imported, 'skipped' => $skipped, 'warnings' => $warnings]);
