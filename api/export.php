<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.import_export');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    header('Allow: GET');
    json_response(['error' => 'Chỉ hỗ trợ GET.'], 405);
}

$format = $_GET['format'] ?? 'csv';
if (!is_string($format) || !in_array($format, ['csv', 'json'], true)) {
    json_response(['error' => 'Định dạng xuất không hợp lệ.'], 400);
}

$where = ['t.user_id = ?'];
$params = [$userId];

$dateFromValue = $_GET['date_from'] ?? '';
$dateToValue = $_GET['date_to'] ?? '';
if (!is_string($dateFromValue) || !is_string($dateToValue)) {
    json_response(['error' => 'Khoảng ngày xuất không hợp lệ.'], 400);
}
$dateFrom = trim($dateFromValue);
$dateTo = trim($dateToValue);
if ($dateFrom !== '' && !is_valid_date($dateFrom)) {
    json_response(['error' => 'Ngày bắt đầu phải có định dạng YYYY-MM-DD hợp lệ.'], 400);
}
if ($dateTo !== '' && !is_valid_date($dateTo)) {
    json_response(['error' => 'Ngày kết thúc phải có định dạng YYYY-MM-DD hợp lệ.'], 400);
}
if ($dateFrom !== '' && $dateTo !== '' && $dateFrom > $dateTo) {
    json_response(['error' => 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.'], 400);
}

$month = is_string($_GET['month'] ?? null) ? trim((string)$_GET['month']) : '';
if ($dateFrom !== '' || $dateTo !== '') {
    if ($dateFrom !== '') {
        $where[] = 't.transaction_date >= ?';
        $params[] = $dateFrom;
    }
    if ($dateTo !== '') {
        $where[] = 't.transaction_date <= ?';
        $params[] = $dateTo;
    }
} elseif ($month !== '') {
    if (!is_valid_month($month)) {
        json_response(['error' => 'Tháng phải có định dạng YYYY-MM.'], 400);
    }
    $selected = DateTimeImmutable::createFromFormat('!Y-m', $month);
    $where[] = 't.transaction_date >= ? AND t.transaction_date < ?';
    $params[] = $selected->format('Y-m-01');
    $params[] = $selected->modify('+1 month')->format('Y-m-01');
}

$stmt = $pdo->prepare(
    'SELECT t.transaction_date, t.transaction_type, c.name AS category, t.amount, t.description, w.name AS wallet
     FROM transactions t
     LEFT JOIN categories c ON c.category_id = t.category_id
     LEFT JOIN wallets w ON w.wallet_id = t.wallet_id
     WHERE ' . implode(' AND ', $where) . '
     ORDER BY t.transaction_date DESC, t.transaction_id DESC'
);
$stmt->execute($params);
$rows = $stmt->fetchAll();

audit_log($pdo, $userId, 'export', 'transaction', null, [
    'format' => $format,
    'month' => ($dateFrom === '' && $dateTo === '') ? ($month ?: 'all') : 'custom',
    'date_from' => $dateFrom ?: null,
    'date_to' => $dateTo ?: null,
    'count' => count($rows),
]);

if ($dateFrom !== '' || $dateTo !== '') {
    $suffix = '-' . ($dateFrom ?: 'start') . '-to-' . ($dateTo ?: 'end');
} else {
    $suffix = $month ? '-' . $month : '';
}
if ($format === 'json') {
    header('Content-Type: application/json; charset=utf-8');
    header("Content-Disposition: attachment; filename=\"transactions{$suffix}.json\"");
    echo json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function csv_safe_cell(mixed $value): string
{
    $text = (string)($value ?? '');
    if ($text !== '' && in_array($text[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
        return "'" . $text;
    }
    return $text;
}

header('Content-Type: text/csv; charset=utf-8');
header("Content-Disposition: attachment; filename=\"transactions{$suffix}.csv\"");
echo "\xEF\xBB\xBF";
$output = fopen('php://output', 'w');
fputcsv($output, ['Ngày', 'Loại', 'Danh mục', 'Số tiền', 'Mô tả', 'Ví']);
foreach ($rows as $row) {
    fputcsv($output, [
        csv_safe_cell($row['transaction_date']),
        csv_safe_cell($row['transaction_type']),
        csv_safe_cell($row['category']),
        (string)$row['amount'],
        csv_safe_cell($row['description']),
        csv_safe_cell($row['wallet']),
    ]);
}
fclose($output);
