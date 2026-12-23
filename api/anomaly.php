<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.anomaly');
$userId = (int)$user['id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $stmt = $pdo->prepare(
        'SELECT a.alert_id, a.score, a.confidence, a.reason, a.feedback, a.created_at,
                t.transaction_id, t.description, t.amount, t.transaction_date, c.name AS category_name
         FROM anomaly_alerts a
         JOIN transactions t ON t.transaction_id = a.transaction_id
         LEFT JOIN categories c ON c.category_id = t.category_id
         WHERE a.user_id = ?
         ORDER BY FIELD(a.feedback, \'pending\', \'correct\', \'false_positive\'), a.created_at DESC
         LIMIT 100'
    );
    $stmt->execute([$userId]);
    $alerts = $stmt->fetchAll();

    $counts = ['pending' => 0, 'correct' => 0, 'false_positive' => 0];
    foreach ($alerts as $row) {
        if (isset($counts[$row['feedback']])) {
            $counts[$row['feedback']]++;
        }
    }
    json_response(['alerts' => $alerts, 'counts' => $counts]);
}

if ($method === 'POST') {
    $input = request_json();
    $alertId = filter_var($input['alert_id'] ?? null, FILTER_VALIDATE_INT);
    $feedback = $input['feedback'] ?? '';
    if (!$alertId || !in_array($feedback, ['correct', 'false_positive'], true)) {
        json_response(['error' => 'Phản hồi cảnh báo không hợp lệ.'], 400);
    }
    $stmt = $pdo->prepare(
        'UPDATE anomaly_alerts SET feedback = ? WHERE alert_id = ? AND user_id = ?'
    );
    $stmt->execute([$feedback, $alertId, $userId]);
    if ($stmt->rowCount() === 0) {
        $exists = $pdo->prepare('SELECT 1 FROM anomaly_alerts WHERE alert_id = ? AND user_id = ?');
        $exists->execute([$alertId, $userId]);
        if (!$exists->fetchColumn()) {
            json_response(['error' => 'Không tìm thấy cảnh báo.'], 404);
        }
    }
    audit_log($pdo, $userId, 'anomaly_feedback', 'anomaly_alert', (string)$alertId, ['feedback' => $feedback]);
    json_response(['success' => true]);
}

header('Allow: GET, POST');
json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
