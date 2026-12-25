<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.dashboard');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
if (!in_array($method, ['GET', 'POST'], true) || ($method === 'POST' && $action !== 'refresh')) {
    header('Allow: GET, POST');
    json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
}

$month = $_GET['month'] ?? date('Y-m');
if (!is_string($month) || !is_valid_month($month)) {
    json_response(['error' => 'Tháng phải có định dạng YYYY-MM.'], 400);
}
$selectedMonth = DateTimeImmutable::createFromFormat('!Y-m', $month);

$monthStart = $selectedMonth->format('Y-m-01');
$nextMonth = $selectedMonth->modify('+1 month')->format('Y-m-01');
$trendStart = $selectedMonth->modify('-5 months')->format('Y-m-01');
$trendEnd = $nextMonth;
$userId = (int)$user['id'];

$kpiStmt = $pdo->prepare(
    "SELECT transaction_type, COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE user_id = ? AND transaction_type IN ('Thu', 'Chi')
       AND transaction_date >= ? AND transaction_date < ?
     GROUP BY transaction_type"
);
$kpiStmt->execute([$userId, $monthStart, $nextMonth]);
$totals = ['Thu' => 0.0, 'Chi' => 0.0];
foreach ($kpiStmt->fetchAll() as $row) {
    $totals[$row['transaction_type']] = (float)$row['total'];
}
$netBalance = $totals['Thu'] - $totals['Chi'];
$savingsRate = $totals['Thu'] > 0 ? round($netBalance / $totals['Thu'] * 100, 1) : 0;

$walletBalanceStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(
        w.opening_balance
        + COALESCE((SELECT SUM(t1.amount) FROM transactions t1 WHERE t1.user_id = w.user_id AND t1.wallet_id = w.wallet_id AND t1.transaction_type = 'Thu'), 0)
        - COALESCE((SELECT SUM(t2.amount) FROM transactions t2 WHERE t2.user_id = w.user_id AND t2.wallet_id = w.wallet_id AND t2.transaction_type IN ('Chi','Transfer')), 0)
        + COALESCE((SELECT SUM(t3.amount) FROM transactions t3 WHERE t3.user_id = w.user_id AND t3.counter_wallet_id = w.wallet_id AND t3.transaction_type = 'Transfer'), 0)
     ), 0) AS total_wallet_balance
     FROM wallets w
     WHERE w.user_id = ? AND w.is_active = TRUE"
);
$walletBalanceStmt->execute([$userId]);
$totalWalletBalance = (float)$walletBalanceStmt->fetchColumn();

$trendStmt = $pdo->prepare(
    "SELECT DATE_FORMAT(transaction_date, '%Y-%m') AS ym,
            SUM(CASE WHEN transaction_type = 'Thu' THEN amount ELSE 0 END) AS thu,
            SUM(CASE WHEN transaction_type = 'Chi' THEN amount ELSE 0 END) AS chi
     FROM transactions
     WHERE user_id = ? AND transaction_type IN ('Thu', 'Chi')
       AND transaction_date >= ? AND transaction_date < ?
     GROUP BY DATE_FORMAT(transaction_date, '%Y-%m')
     ORDER BY ym"
);
$trendStmt->execute([$userId, $trendStart, $trendEnd]);
$trendByMonth = [];
foreach ($trendStmt->fetchAll() as $row) {
    $trendByMonth[$row['ym']] = [
        'thu' => (float)$row['thu'],
        'chi' => (float)$row['chi'],
    ];
}
$trend = [];
for ($offset = 0; $offset < 6; $offset++) {
    $ym = $selectedMonth->modify("-{$offset} months")->format('Y-m');
    $trend[] = [
        'ym' => $ym,
        'thu' => $trendByMonth[$ym]['thu'] ?? 0.0,
        'chi' => $trendByMonth[$ym]['chi'] ?? 0.0,
    ];
}
$trend = array_reverse($trend);

$categoryStmt = $pdo->prepare(
    "SELECT COALESCE(c.name, 'Chưa phân loại') AS name, SUM(t.amount) AS total
     FROM transactions t
     LEFT JOIN categories c ON c.category_id = t.category_id
     WHERE t.user_id = ? AND t.transaction_type = 'Chi'
       AND t.transaction_date >= ? AND t.transaction_date < ?
     GROUP BY COALESCE(c.name, 'Chưa phân loại')
     ORDER BY total DESC"
);
$categoryStmt->execute([$userId, $monthStart, $nextMonth]);
$categories = array_map(static function (array $row): array {
    return ['name' => $row['name'], 'total' => (float)$row['total']];
}, $categoryStmt->fetchAll());

$budgetStmt = $pdo->prepare(
    "SELECT c.name, b.limit_amount, COALESCE(SUM(t.amount), 0) AS actual_amount
     FROM budgets b
     JOIN categories c ON c.category_id = b.category_id
     LEFT JOIN transactions t
       ON t.category_id = b.category_id AND t.user_id = b.user_id
      AND t.transaction_type = 'Chi'
      AND t.transaction_date >= ? AND t.transaction_date < ?
     WHERE b.user_id = ? AND b.month_year = ?
     GROUP BY b.budget_id, c.name, b.limit_amount
     ORDER BY c.name"
);
$budgetStmt->execute([$monthStart, $nextMonth, $userId, $month]);
$budgets = array_map(static function (array $row): array {
    return [
        'name' => $row['name'],
        'limit_amount' => (float)$row['limit_amount'],
        'actual_amount' => (float)$row['actual_amount'],
    ];
}, $budgetStmt->fetchAll());

$dailyStmt = $pdo->prepare(
    "SELECT transaction_date AS day,
            SUM(CASE WHEN transaction_type = 'Thu' THEN amount ELSE 0 END) AS thu,
            SUM(CASE WHEN transaction_type = 'Chi' THEN amount ELSE 0 END) AS chi
     FROM transactions
     WHERE user_id = ? AND transaction_type IN ('Thu', 'Chi')
       AND transaction_date >= ? AND transaction_date < ?
     GROUP BY transaction_date
     ORDER BY transaction_date"
);
$dailyStmt->execute([$userId, $monthStart, $nextMonth]);
$daily = array_map(static function (array $row): array {
    return [
        'day' => $row['day'],
        'thu' => (float)$row['thu'],
        'chi' => (float)$row['chi'],
    ];
}, $dailyStmt->fetchAll());

// Dùng các tháng đã hoàn chỉnh (trước tháng hiện tại nếu đang xem tháng hiện tại/tương lai) cho hồi quy tuyến tính
$currentCalendarYm = date('Y-m');
$completedExpenses = [];
foreach ($trend as $point) {
    if ($point['ym'] < $currentCalendarYm && $point['chi'] > 0) {
        $completedExpenses[] = (float)$point['chi'];
    }
}
if (!$completedExpenses) {
    foreach ($trend as $point) {
        if ($point['chi'] > 0) {
            $completedExpenses[] = (float)$point['chi'];
        }
    }
}

// Truyền 6 tháng lịch sử làm baseline phát hiện bất thường, nhưng chỉ phát cảnh báo cho tháng đang chọn
$mlTransactionsStmt = $pdo->prepare(
    "SELECT t.transaction_id, t.transaction_date, t.amount, t.description, COALESCE(c.name, 'Khác') AS category
     FROM transactions t
     LEFT JOIN categories c ON c.category_id = t.category_id
     WHERE t.user_id = ? AND t.transaction_type = 'Chi'
       AND t.transaction_date >= ? AND t.transaction_date < ?
     ORDER BY t.transaction_date DESC, t.transaction_id DESC
     LIMIT 1000"
);
$mlTransactionsStmt->execute([$userId, $trendStart, $nextMonth]);
$ml = run_python_json('finance_ml.py', 'analyze', [
    'monthly_expenses' => $completedExpenses,
    'transactions' => $mlTransactionsStmt->fetchAll(),
    'target_month' => $month,
]);
if (!isset($ml['forecast'], $ml['anomalies']) ||
    !is_array($ml['forecast']) || !is_array($ml['anomalies'])) {
    throw new RuntimeException('Kết quả mô-đun ML không hợp lệ.');
}

$detectedTxIds = [];
if ($method === 'POST') {
    $modelStmt = $pdo->query(
        "SELECT model_id FROM ml_models WHERE model_type = 'anomaly' AND status = 'active' ORDER BY trained_at DESC LIMIT 1"
    );
    $anomalyModelId = $modelStmt->fetchColumn();
    $alertStmt = $pdo->prepare(
        'INSERT INTO anomaly_alerts(user_id, transaction_id, model_id, score, confidence, reason, feedback)
         VALUES(?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE score = VALUES(score), confidence = VALUES(confidence), reason = VALUES(reason)'
    );
    foreach ($ml['anomalies'] as $anomaly) {
        if (!is_array($anomaly) || !isset($anomaly['transaction_id'])) {
            continue;
        }
        $txId = (int)$anomaly['transaction_id'];
        if ($txId <= 0) {
            continue;
        }
        $detectedTxIds[] = $txId;
        $score = isset($anomaly['score']) && is_numeric($anomaly['score'])
            ? min(999.9999, max(0.0, (float)$anomaly['score']))
            : min(999.9999, max(0.0, (float)($anomaly['confidence'] ?? 0) * 5));
        $alertStmt->execute([
            $userId,
            $txId,
            $anomalyModelId ?: null,
            $score,
            min(1.0, max(0.0, (float)($anomaly['confidence'] ?? 0))),
            mb_substr((string)($anomaly['reason'] ?? 'Giao dịch bất thường'), 0, 255),
            'pending',
        ]);
    }

    // Dọn các cảnh báo 'pending' trong kỳ đang xem nếu giao dịch đã được sửa và không còn bất thường
    if ($detectedTxIds) {
        $placeholders = implode(',', array_fill(0, count($detectedTxIds), '?'));
        $cleanupStmt = $pdo->prepare(
            "DELETE a FROM anomaly_alerts a
             JOIN transactions t ON t.transaction_id = a.transaction_id
             WHERE a.user_id = ? AND a.feedback = 'pending'
               AND t.transaction_date >= ? AND t.transaction_date < ?
               AND a.transaction_id NOT IN ({$placeholders})"
        );
        $cleanupStmt->execute(array_merge([$userId, $monthStart, $nextMonth], $detectedTxIds));
    } else {
        $cleanupStmt = $pdo->prepare(
            "DELETE a FROM anomaly_alerts a
             JOIN transactions t ON t.transaction_id = a.transaction_id
             WHERE a.user_id = ? AND a.feedback = 'pending'
               AND t.transaction_date >= ? AND t.transaction_date < ?"
        );
        $cleanupStmt->execute([$userId, $monthStart, $nextMonth]);
    }
}

// Không hiển thị lại trên banner các cảnh báo người dùng đã đánh dấu 'false_positive'
$dismissedStmt = $pdo->prepare(
    "SELECT transaction_id FROM anomaly_alerts WHERE user_id = ? AND feedback = 'false_positive'"
);
$dismissedStmt->execute([$userId]);
$dismissedTxIds = array_flip(array_map('intval', $dismissedStmt->fetchAll(PDO::FETCH_COLUMN)));

$insights = [];
if ($categories && $totals['Chi'] > 0) {
    $top = $categories[0];
    $share = round($top['total'] / $totals['Chi'] * 100, 1);
    $insights[] = "Danh mục {$top['name']} chiếm tỷ trọng cao nhất ({$share}% tổng chi tháng {$month}).";
}
foreach ($budgets as $budget) {
    if ($budget['limit_amount'] <= 0) {
        if ($budget['actual_amount'] > 0) {
            $spentFormatted = number_format((float)$budget['actual_amount'], 0, ',', '.');
            $insights[] = "Cảnh báo đỏ: {$budget['name']} đã vượt ngân sách (hạn mức 0 đ, đã chi {$spentFormatted} đ).";
        }
        continue;
    }
    $usage = round($budget['actual_amount'] / $budget['limit_amount'] * 100, 1);
    if ($usage > 100) {
        $insights[] = "Cảnh báo đỏ: {$budget['name']} đã vượt ngân sách ({$usage}%).";
    } elseif ($usage >= 85) {
        $insights[] = "Cảnh báo vàng: {$budget['name']} đã sử dụng {$usage}% hạn mức.";
    }
}
$forecast = $ml['forecast'];
if (!empty($forecast['limitation'])) {
    $insights[] = 'Lưu ý dự báo xu hướng: ' . $forecast['limitation'];
}
foreach ($ml['anomalies'] as $anomaly) {
    if (!is_array($anomaly)) {
        continue;
    }
    $txId = isset($anomaly['transaction_id']) ? (int)$anomaly['transaction_id'] : 0;
    if ($txId > 0 && isset($dismissedTxIds[$txId])) {
        continue;
    }
    $confidence = is_numeric($anomaly['confidence'] ?? null)
        ? (float)$anomaly['confidence']
        : 0.0;
    $insights[] = sprintf(
        'Cảnh báo ML: %s - %s đ (%s, độ tin cậy %.1f%%).',
        (string)($anomaly['description'] ?? 'Giao dịch'),
        number_format((float)($anomaly['amount'] ?? 0), 0, ',', '.'),
        (string)($anomaly['reason'] ?? 'Chi tiêu bất thường'),
        $confidence * 100
    );
}

json_response([
    'kpi' => [
        'total_income' => $totals['Thu'],
        'total_expense' => $totals['Chi'],
        'net_balance' => $netBalance,
        'savings_rate' => $savingsRate,
        'total_wallet_balance' => $totalWalletBalance,
    ],
    'trend' => $trend,
    'categories' => $categories,
    'budgets' => $budgets,
    'daily' => $daily,
    'insights' => $insights,
    'ml' => $ml,
]);
