<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.simulation');
$userId = (int)$user['id'];

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_response(['error' => 'Chỉ hỗ trợ POST.'], 405);
}

$input = request_json();
$categoryName = is_string($input['category'] ?? null) ? trim((string)$input['category']) : '';
$reducePercent = is_numeric($input['reduce_percent'] ?? null) ? (float)$input['reduce_percent'] : -1;
$scope = is_string($input['scope'] ?? null) ? $input['scope'] : 'next_month';
$month = is_string($input['month'] ?? null) && trim((string)$input['month']) !== ''
    ? trim((string)$input['month'])
    : date('Y-m');

if ($categoryName === '' || $reducePercent < 0 || $reducePercent > 100 ||
    !in_array($scope, ['this_month', 'next_month'], true) || !is_valid_month($month)) {
    json_response(['error' => 'Danh mục, kỳ hoặc tỷ lệ giảm không hợp lệ.'], 400);
}

$selected = DateTimeImmutable::createFromFormat('!Y-m', $month);
$monthStart = $selected->format('Y-m-01');
$nextStart = $selected->modify('+1 month')->format('Y-m-01');

$categoryStmt = $pdo->prepare(
    'SELECT category_id FROM categories
     WHERE name = ? AND (user_id = ? OR user_id IS NULL)
     ORDER BY (user_id IS NULL) ASC
     LIMIT 1'
);
$categoryStmt->execute([$categoryName, $userId]);
$categoryId = $categoryStmt->fetchColumn();
if ($categoryId === false) {
    json_response(['error' => 'Không tìm thấy danh mục.'], 404);
}

$forecastStmt = $pdo->prepare(
    'SELECT COALESCE(SUM(predicted_amount), 0)
     FROM expense_forecasts
     WHERE user_id = ? AND forecast_month = ? AND forecast_scope = ? AND category_id = ?'
);
$forecastStmt->execute([$userId, $month, $scope, (int)$categoryId]);
$categoryForecast = (float)$forecastStmt->fetchColumn();

$totalForecastStmt = $pdo->prepare(
    'SELECT COALESCE(SUM(predicted_amount), 0)
     FROM expense_forecasts
     WHERE user_id = ? AND forecast_month = ? AND forecast_scope = ?'
);
$totalForecastStmt->execute([$userId, $month, $scope]);
$totalForecast = (float)$totalForecastStmt->fetchColumn();

$incomeStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(amount), 0) FROM transactions
     WHERE user_id = ? AND transaction_type = 'Thu'
       AND transaction_date >= ? AND transaction_date < ?"
);
$incomeStmt->execute([$userId, $monthStart, $nextStart]);
$income = (float)$incomeStmt->fetchColumn();

$spentStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(amount), 0) FROM transactions
     WHERE user_id = ? AND transaction_type = 'Chi'
       AND transaction_date >= ? AND transaction_date < ?"
);
$spentStmt->execute([$userId, $monthStart, $nextStart]);
$alreadySpent = (float)$spentStmt->fetchColumn();

$reduction = $categoryForecast * $reducePercent / 100.0;
$originalEstimated = $scope === 'this_month' ? ($alreadySpent + $totalForecast) : $totalForecast;
$adjusted = max(0.0, $originalEstimated - $reduction);

$note = '';
if ($totalForecast <= 0) {
    $note = 'Chưa có dữ liệu dự báo cho kỳ này. Hãy tải mục Dự báo trước khi chạy mô phỏng.';
} elseif ($categoryForecast <= 0) {
    $note = "Danh mục {$categoryName} hiện không có khoản dự báo trong phạm vi " . ($scope === 'this_month' ? 'còn lại tháng này' : 'tháng tới') . '.';
}

json_response([
    'category' => $categoryName,
    'month' => $month,
    'scope' => $scope,
    'reduce_percent' => $reducePercent,
    'original_estimated_total' => round($originalEstimated),
    'category_forecast' => round($categoryForecast),
    'reduction' => round($reduction),
    'adjusted_estimated_total' => round($adjusted),
    'estimated_balance' => round($income - $adjusted),
    'note' => $note,
]);
