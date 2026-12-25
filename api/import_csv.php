<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.import_export');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_response(['error' => 'Chỉ hỗ trợ POST.'], 405);
}

if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
    json_response(['error' => 'Chưa tải lên CSV hợp lệ.'], 400);
}

$upload = $_FILES['file'];
if ($upload['size'] > 10 * 1024 * 1024 ||
    strtolower(pathinfo($upload['name'], PATHINFO_EXTENSION)) !== 'csv') {
    json_response(['error' => 'Chỉ nhận file .csv có dung lượng tối đa 10 MB.'], 400);
}

$uploadDir = __DIR__ . '/../uploads/csv';
if (!is_dir($uploadDir) && !mkdir($uploadDir, 0750, true) && !is_dir($uploadDir)) {
    json_response(['error' => 'Không thể tạo thư mục tải CSV.'], 500);
}
$storedPath = $uploadDir . '/' . bin2hex(random_bytes(16)) . '.csv';
if (!move_uploaded_file($upload['tmp_name'], $storedPath)) {
    json_response(['error' => 'Không thể lưu file CSV tải lên.'], 500);
}

try {
    try {
        $cleaned = run_python_script('clean_csv.py', [$storedPath]);
    } catch (RuntimeException $exception) {
        system_error_log($pdo, $userId, 'error', 'import_csv', 'Không thể đọc hoặc làm sạch file CSV.', [
            'filename' => $upload['name'],
        ]);
        json_response(['error' => 'Không thể đọc hoặc làm sạch CSV. Hãy kiểm tra tiêu đề và dữ liệu file.'], 422);
    }

    if (!isset($cleaned['rows']) || !is_array($cleaned['rows'])) {
        system_error_log($pdo, $userId, 'error', 'import_csv', 'Kết quả làm sạch CSV không hợp lệ.');
        json_response(['error' => 'Không thể đọc hoặc làm sạch CSV.'], 422);
    }

    $warnings = is_array($cleaned['warnings'] ?? null) ? $cleaned['warnings'] : [];
    if ($warnings) {
        system_error_log($pdo, $userId, 'warning', 'import_csv', 'Một số dòng CSV bị bỏ qua khi nhập.', [
            'warning_count' => count($warnings),
            'sample' => array_slice($warnings, 0, 5),
        ]);
    }

    if (!$cleaned['rows']) {
        json_response([
            'error' => 'Không có dòng giao dịch hợp lệ trong file.',
            'warnings' => $warnings,
        ], 422);
    }

    // Phân loại hàng loạt theo từng loại giao dịch trong 1 lời gọi Python thay vì gọi theo từng dòng
    $uncategorizedByType = ['Thu' => [], 'Chi' => []];
    foreach ($cleaned['rows'] as $idx => $row) {
        if (trim((string)($row['category'] ?? '')) === '') {
            $uncategorizedByType[$row['type']][$idx] = (string)$row['description'];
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

    $pdo->beginTransaction();
    $walletStmt = $pdo->prepare('SELECT wallet_id FROM wallets WHERE user_id = ? AND is_active = TRUE ORDER BY wallet_id LIMIT 1');
    $walletStmt->execute([$userId]);
    $walletId = $walletStmt->fetchColumn();

    $insert = $pdo->prepare(
        'INSERT INTO transactions
           (user_id, category_id, wallet_id, transaction_type, transaction_date, amount, description,
            category_confidence, category_explanation, category_source, external_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE transaction_id = transaction_id'
    );

    $imported = 0;
    $skippedDuplicates = 0;
    foreach ($cleaned['rows'] as $idx => $row) {
        if (isset($batchPredictions[$idx])) {
            $categoryResult = $batchPredictions[$idx];
        } else {
            $categoryResult = category_result_for($pdo, $userId, $row['category'], $row['type'], $row['description']);
        }
        $normalizedAmount = sprintf('%.0f', round((float)$row['amount']));
        $fingerprint = hash('sha256', $row['date'] . '|' . $row['type'] . '|' . $normalizedAmount . '|' . mb_strtolower($row['description']));
        $insert->execute([
            $userId,
            $categoryResult['category_id'],
            $walletId === false ? null : (int)$walletId,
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
            $skippedDuplicates++;
        }
    }
    $pdo->commit();

    if ($skippedDuplicates > 0) {
        $warnings[] = "Đã bỏ qua {$skippedDuplicates} giao dịch đã tồn tại trước đó trong hệ thống.";
    }
    audit_log($pdo, $userId, 'import_csv', 'transaction', null, [
        'imported' => $imported,
        'skipped_duplicates' => $skippedDuplicates,
        'warnings' => count($warnings),
    ]);

    json_response([
        'success' => true,
        'imported' => $imported,
        'skipped' => $skippedDuplicates,
        'warnings' => $warnings,
    ]);
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    throw $exception;
} finally {
    if (is_file($storedPath)) {
        unlink($storedPath);
    }
}
