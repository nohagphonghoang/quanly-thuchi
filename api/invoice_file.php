<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.invoices');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    header('Allow: GET');
    json_response(['error' => 'Chỉ hỗ trợ GET.'], 405);
}

$invoiceId = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
if (!$invoiceId || $invoiceId < 1) {
    json_response(['error' => 'Mã hóa đơn không hợp lệ.'], 400);
}

$stmt = $pdo->prepare('SELECT file_path, vendor_name FROM invoices WHERE invoice_id = ? AND user_id = ?');
$stmt->execute([$invoiceId, $userId]);
$row = $stmt->fetch();
if (!$row) {
    json_response(['error' => 'Không tìm thấy hóa đơn.'], 404);
}

$baseDir = realpath(__DIR__ . '/../uploads/invoices');
$storedName = basename((string)$row['file_path']);
if ($baseDir === false || $storedName === '' || $storedName === '.' || $storedName === '..') {
    json_response(['error' => 'Tệp hóa đơn không tồn tại.'], 404);
}
$targetPath = realpath($baseDir . DIRECTORY_SEPARATOR . $storedName);
if ($targetPath === false || !str_starts_with($targetPath, $baseDir . DIRECTORY_SEPARATOR) || !is_file($targetPath)) {
    json_response(['error' => 'Tệp hóa đơn gốc không còn trên máy chủ.'], 404);
}

$mime = (new finfo(FILEINFO_MIME_TYPE))->file($targetPath) ?: 'application/octet-stream';
$allowedServeMimes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
if (!in_array($mime, $allowedServeMimes, true)) {
    json_response(['error' => 'Định dạng tệp hóa đơn không được hỗ trợ xem trực tiếp.'], 415);
}

header('Content-Type: ' . $mime);
header('Content-Length: ' . (string)filesize($targetPath));
header('Content-Disposition: inline; filename="' . preg_replace('/[^a-zA-Z0-9._-]/', '_', $storedName) . '"');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'self'; script-src 'none'; frame-ancestors 'none'; base-uri 'none'");
header('Cache-Control: private, max-age=300');
readfile($targetPath);
exit;
