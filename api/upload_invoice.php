<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.invoices');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_response(['error' => 'Chỉ hỗ trợ POST.'], 405);
}
if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
    json_response(['error' => 'Chưa tải lên hóa đơn hợp lệ.'], 400);
}

$upload = $_FILES['file'];
$extension = strtolower(pathinfo($upload['name'], PATHINFO_EXTENSION));
$allowed = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
if ($upload['size'] > 12 * 1024 * 1024 || !in_array($extension, $allowed, true)) {
    json_response(['error' => 'Chỉ nhận JPG, PNG, WEBP hoặc PDF tối đa 12 MB.'], 400);
}

function detect_invoice_mime(string $filePath): string
{
    if (class_exists('finfo')) {
        $detected = (new finfo(FILEINFO_MIME_TYPE))->file($filePath);
        if (is_string($detected) && $detected !== '') {
            return $detected;
        }
    }
    $header = @file_get_contents($filePath, false, null, 0, 16);
    if (!is_string($header) || $header === '') {
        return 'application/octet-stream';
    }
    if (str_starts_with($header, "\xFF\xD8\xFF")) {
        return 'image/jpeg';
    }
    if (str_starts_with($header, "\x89PNG\r\n\x1A\n")) {
        return 'image/png';
    }
    if (strlen($header) >= 12 && substr($header, 0, 4) === 'RIFF' && substr($header, 8, 4) === 'WEBP') {
        return 'image/webp';
    }
    if (str_starts_with($header, '%PDF-')) {
        return 'application/pdf';
    }
    return 'application/octet-stream';
}

$mime = detect_invoice_mime($upload['tmp_name']);
$allowedMime = [
    'jpg' => ['image/jpeg'],
    'jpeg' => ['image/jpeg'],
    'png' => ['image/png'],
    'webp' => ['image/webp'],
    'pdf' => ['application/pdf'],
];
if (!in_array($mime, $allowedMime[$extension], true)) {
    json_response(['error' => 'Định dạng nội dung file không khớp phần mở rộng.'], 400);
}

$uploadDir = __DIR__ . '/../uploads/invoices';
if (!is_dir($uploadDir) && !mkdir($uploadDir, 0750, true) && !is_dir($uploadDir)) {
    json_response(['error' => 'Không thể tạo thư mục lưu hóa đơn.'], 500);
}
$storedName = bin2hex(random_bytes(16)) . '.' . $extension;
$storedPath = $uploadDir . '/' . $storedName;
if (!move_uploaded_file($upload['tmp_name'], $storedPath)) {
    json_response(['error' => 'Không thể lưu hóa đơn tải lên.'], 500);
}

try {
    try {
        $invoice = run_python_script('ocr_reconcile.py', [$storedPath], null, 45);
    } catch (RuntimeException $exception) {
        if (is_file($storedPath)) {
            unlink($storedPath);
        }
        system_error_log($pdo, $userId, 'error', 'ocr', 'OCR hóa đơn thất bại.', ['extension' => $extension]);
        json_response(['error' => 'Không thể đọc hóa đơn. Kiểm tra Tesseract và thử ảnh/PDF khác.'], 422);
    }

    if (!isset($invoice['vendor_name'], $invoice['invoice_date'])) {
        if (is_file($storedPath)) {
            unlink($storedPath);
        }
        system_error_log($pdo, $userId, 'error', 'ocr', 'Dữ liệu OCR trả về thiếu trường bắt buộc.');
        json_response(['error' => 'Không thể trích xuất thông tin hóa đơn.'], 422);
    }

    if (!is_string($invoice['invoice_date']) || !is_valid_date($invoice['invoice_date'])) {
        $invoice['invoice_date'] = date('Y-m-d');
    }
    $amount = parse_money_amount($invoice['total_amount'] ?? 0, true);
    if ($amount === null) {
        if (is_file($storedPath)) {
            unlink($storedPath);
        }
        system_error_log($pdo, $userId, 'error', 'ocr', 'Số tiền hóa đơn vượt giới hạn cho phép.');
        json_response(['error' => 'Số tiền hóa đơn vượt giới hạn cho phép.'], 422);
    }

    $candidateStmt = $pdo->prepare(
        "SELECT t.transaction_id, t.transaction_date, t.amount, t.description, c.name AS category_name
         FROM transactions t
         LEFT JOIN categories c ON c.category_id = t.category_id
         WHERE t.user_id = ? AND t.transaction_type = 'Chi'
           AND t.reconcile_status <> 'Matched'
           AND NOT EXISTS (
             SELECT 1 FROM invoices i WHERE i.matched_tx_id = t.transaction_id
           )
           AND t.transaction_date BETWEEN DATE_SUB(?, INTERVAL 3 DAY)
                                       AND DATE_ADD(?, INTERVAL 3 DAY)
         ORDER BY ABS(t.amount - ?) ASC
         LIMIT 50"
    );
    $candidateStmt->execute([
        $userId,
        $invoice['invoice_date'],
        $invoice['invoice_date'],
        $amount,
    ]);
    $candidates = $candidateStmt->fetchAll();

    $best = null;
    $bestScore = 0.0;
    $vendor = mb_strtolower((string)$invoice['vendor_name']);
    foreach ($candidates as $candidate) {
        $candidateDate = new DateTimeImmutable($candidate['transaction_date']);
        $invoiceDate = new DateTimeImmutable($invoice['invoice_date']);
        $dayDifference = abs((int)$invoiceDate->diff($candidateDate)->format('%r%a'));
        $amountScore = $amount > 0
            ? max(0.0, 1.0 - abs((float)$candidate['amount'] - $amount) / max($amount, 1))
            : 0.0;
        $dateScore = max(0.0, 1.0 - $dayDifference / 4.0);
        $description = mb_strtolower((string)$candidate['description'] . ' ' . (string)$candidate['category_name']);
        similar_text($vendor, $description, $textPercent);
        $score = round(0.5 * $amountScore + 0.3 * $dateScore + 0.2 * ($textPercent / 100), 4);
        if ($score > $bestScore) {
            $bestScore = $score;
            $best = $candidate;
        }
    }

    $status = $bestScore >= 0.85 ? 'Matched' : ($bestScore >= 0.6 ? 'Pending' : 'Unmatched');
    $matchedId = $status === 'Unmatched' || !$best ? null : (int)$best['transaction_id'];
    $relativePath = 'uploads/invoices/' . $storedName;

    $pdo->beginTransaction();
    $insert = $pdo->prepare(
        'INSERT INTO invoices
           (user_id, matched_tx_id, vendor_name, invoice_date, total_amount,
            ocr_confidence, similarity_score, status, file_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insert->execute([
        $userId,
        $matchedId,
        mb_substr((string)$invoice['vendor_name'], 0, 190),
        $invoice['invoice_date'],
        $amount,
        min(1, max(0, (float)($invoice['ocr_confidence'] ?? 0))),
        $bestScore,
        $status,
        $relativePath,
    ]);
    $invoiceId = (int)$pdo->lastInsertId();
    if ($matchedId !== null) {
        $update = $pdo->prepare(
            'UPDATE transactions SET reconcile_status = ? WHERE transaction_id = ? AND user_id = ?'
        );
        $update->execute([$status, $matchedId, $userId]);
    }
    $pdo->commit();

    audit_log($pdo, $userId, 'upload_invoice', 'invoice', (string)$invoiceId, [
        'status' => $status,
        'matched_tx_id' => $matchedId,
        'similarity_score' => $bestScore,
    ]);

    json_response([
        'success' => true,
        'invoice_id' => $invoiceId,
        'invoice' => $invoice,
        'similarity_score' => $bestScore,
        'status' => $status,
        'matched_tx_id' => $matchedId,
    ], 201);
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if (is_file($storedPath)) {
        unlink($storedPath);
    }
    throw $exception;
}
