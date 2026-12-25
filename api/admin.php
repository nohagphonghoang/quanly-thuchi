<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';

if ($method === 'GET' && $action === 'summary') {
    require_permission('admin.dashboard');
    $summary = [];
    $summary['users'] = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
    $summary['active_users'] = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_active = TRUE')->fetchColumn();
    $summary['admin_users'] = (int)$pdo->query(
        "SELECT COUNT(*) FROM users u JOIN roles r ON r.role_id = u.role_id WHERE r.name = 'admin' AND u.is_active = TRUE"
    )->fetchColumn();
    $summary['transactions_30d'] = (int)$pdo->query(
        "SELECT COUNT(*) FROM transactions WHERE transaction_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)"
    )->fetchColumn();
    $summary['pending_anomalies'] = (int)$pdo->query(
        "SELECT COUNT(*) FROM anomaly_alerts WHERE feedback = 'pending'"
    )->fetchColumn();
    $summary['import_errors'] = (int)$pdo->query(
        "SELECT COUNT(*) FROM system_error_logs WHERE source IN ('import_csv','import_json','ocr') AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)"
    )->fetchColumn();
    $summary['system_labels'] = (int)$pdo->query(
        "SELECT COUNT(*) FROM training_labels WHERE (user_id IS NULL OR source = 'admin') AND is_active = TRUE"
    )->fetchColumn();
    $summary['models'] = $pdo->query(
        'SELECT model_id, model_type, version, status, parameters, metrics, trained_at
         FROM ml_models
         ORDER BY FIELD(status, \'active\', \'training\', \'inactive\', \'failed\'), created_at DESC
         LIMIT 20'
    )->fetchAll();
    // Chỉ tổng hợp ẩn danh theo danh mục chuẩn của hệ thống; không lộ tên danh mục cá nhân của user
    $summary['category_totals'] = $pdo->query(
        "SELECT CASE WHEN c.user_id IS NULL AND c.is_system = TRUE THEN c.name ELSE 'Danh mục cá nhân (ẩn danh)' END AS name,
                COUNT(t.transaction_id) AS tx_count,
                SUM(t.amount) AS total
         FROM transactions t
         LEFT JOIN categories c ON c.category_id = t.category_id
         WHERE t.transaction_type = 'Chi'
         GROUP BY CASE WHEN c.user_id IS NULL AND c.is_system = TRUE THEN c.name ELSE 'Danh mục cá nhân (ẩn danh)' END
         ORDER BY total DESC
         LIMIT 12"
    )->fetchAll();
    json_response(['summary' => $summary]);
}

if ($method === 'GET' && $action === 'users') {
    require_permission('admin.users');
    $stmt = $pdo->query(
        'SELECT u.user_id, u.full_name, u.email, u.is_active, u.last_login_at, u.created_at, r.name AS role
         FROM users u
         JOIN roles r ON r.role_id = u.role_id
         ORDER BY u.user_id'
    );
    json_response(['users' => $stmt->fetchAll()]);
}

if ($method === 'GET' && $action === 'logs') {
    require_permission('admin.logs');
    $perPageRaw = $_GET['per_page'] ?? $_GET['limit'] ?? 50;
    $perPage = filter_var($perPageRaw, FILTER_VALIDATE_INT);
    if ($perPage === false || $perPage < 1) {
        json_response(['error' => 'Số dòng mỗi trang không hợp lệ.'], 400);
    }
    $perPage = max(5, min(200, (int)$perPage));

    $auditPage = filter_var($_GET['audit_page'] ?? 1, FILTER_VALIDATE_INT);
    $errorPage = filter_var($_GET['error_page'] ?? 1, FILTER_VALIDATE_INT);
    if ($auditPage === false || $auditPage < 1 || $errorPage === false || $errorPage < 1) {
        json_response(['error' => 'Số trang nhật ký không hợp lệ.'], 400);
    }

    $severity = is_string($_GET['severity'] ?? null) ? trim((string)$_GET['severity']) : '';
    if ($severity !== '' && !in_array($severity, ['info', 'warning', 'error', 'critical'], true)) {
        json_response(['error' => 'Mức độ lỗi không hợp lệ.'], 400);
    }

    $dateFromValue = $_GET['date_from'] ?? '';
    $dateToValue = $_GET['date_to'] ?? '';
    if (!is_string($dateFromValue) || !is_string($dateToValue)) {
        json_response(['error' => 'Khoảng ngày lọc nhật ký không hợp lệ.'], 400);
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

    $auditWhere = [];
    $auditParams = [];
    if ($dateFrom !== '') {
        $auditWhere[] = 'a.created_at >= ?';
        $auditParams[] = $dateFrom . ' 00:00:00';
    }
    if ($dateTo !== '') {
        $auditWhere[] = 'a.created_at <= ?';
        $auditParams[] = $dateTo . ' 23:59:59';
    }
    $auditWhereSql = $auditWhere ? ('WHERE ' . implode(' AND ', $auditWhere)) : '';

    $auditCountStmt = $pdo->prepare("SELECT COUNT(*) FROM audit_logs a {$auditWhereSql}");
    $auditCountStmt->execute($auditParams);
    $auditTotal = (int)$auditCountStmt->fetchColumn();
    $auditTotalPages = max(1, (int)ceil($auditTotal / $perPage));
    $auditPage = min((int)$auditPage, $auditTotalPages);
    $auditOffset = ($auditPage - 1) * $perPage;

    $auditStmt = $pdo->prepare(
        "SELECT a.log_id, a.user_id, u.email, a.action, a.entity_type, a.entity_id, a.details, a.ip_address, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.user_id = a.user_id
         {$auditWhereSql}
         ORDER BY a.created_at DESC, a.log_id DESC
         LIMIT ? OFFSET ?"
    );
    $idx = 1;
    foreach ($auditParams as $val) {
        $auditStmt->bindValue($idx++, $val);
    }
    $auditStmt->bindValue($idx++, $perPage, PDO::PARAM_INT);
    $auditStmt->bindValue($idx++, $auditOffset, PDO::PARAM_INT);
    $auditStmt->execute();
    $audit = $auditStmt->fetchAll();

    $errorWhere = [];
    $errorParams = [];
    if ($severity !== '') {
        $errorWhere[] = 'severity = ?';
        $errorParams[] = $severity;
    }
    if ($dateFrom !== '') {
        $errorWhere[] = 'created_at >= ?';
        $errorParams[] = $dateFrom . ' 00:00:00';
    }
    if ($dateTo !== '') {
        $errorWhere[] = 'created_at <= ?';
        $errorParams[] = $dateTo . ' 23:59:59';
    }
    $errorWhereSql = $errorWhere ? ('WHERE ' . implode(' AND ', $errorWhere)) : '';

    $errorCountStmt = $pdo->prepare("SELECT COUNT(*) FROM system_error_logs {$errorWhereSql}");
    $errorCountStmt->execute($errorParams);
    $errorTotal = (int)$errorCountStmt->fetchColumn();
    $errorTotalPages = max(1, (int)ceil($errorTotal / $perPage));
    $errorPage = min((int)$errorPage, $errorTotalPages);
    $errorOffset = ($errorPage - 1) * $perPage;

    $errorStmt = $pdo->prepare(
        "SELECT error_id, user_id, severity, source, message, context, created_at
         FROM system_error_logs
         {$errorWhereSql}
         ORDER BY created_at DESC, error_id DESC
         LIMIT ? OFFSET ?"
    );
    $eIdx = 1;
    foreach ($errorParams as $val) {
        $errorStmt->bindValue($eIdx++, $val);
    }
    $errorStmt->bindValue($eIdx++, $perPage, PDO::PARAM_INT);
    $errorStmt->bindValue($eIdx++, $errorOffset, PDO::PARAM_INT);
    $errorStmt->execute();
    $errors = $errorStmt->fetchAll();

    json_response([
        'audit' => $audit,
        'audit_pagination' => [
            'page' => $auditPage,
            'per_page' => $perPage,
            'total' => $auditTotal,
            'total_pages' => $auditTotalPages,
            'has_prev' => $auditPage > 1,
            'has_next' => $auditPage < $auditTotalPages,
        ],
        'errors' => $errors,
        'error_pagination' => [
            'page' => $errorPage,
            'per_page' => $perPage,
            'total' => $errorTotal,
            'total_pages' => $errorTotalPages,
            'has_prev' => $errorPage > 1,
            'has_next' => $errorPage < $errorTotalPages,
        ],
    ]);
}

if ($method === 'GET' && $action === 'categories') {
    require_permission('admin.categories');
    $categories = $pdo->query(
        'SELECT category_id, name, category_type, is_system
         FROM categories
         WHERE user_id IS NULL AND is_system = TRUE
         ORDER BY category_type, name'
    )->fetchAll();
    json_response(['categories' => $categories]);
}

if ($method === 'GET' && $action === 'labels') {
    require_permission('admin.ml');
    // Chỉ hiển thị nhãn chuẩn hệ thống/admin để bảo vệ quyền riêng tư mô tả giao dịch cá nhân
    $labels = $pdo->query(
        "SELECT l.label_id, l.description, l.source, l.is_active, l.created_at,
                c.category_id, c.name AS category_name
         FROM training_labels l
         JOIN categories c ON c.category_id = l.category_id
         WHERE l.user_id IS NULL OR l.source = 'admin'
         ORDER BY l.created_at DESC, l.label_id DESC
         LIMIT 500"
    )->fetchAll();
    json_response(['labels' => $labels]);
}

if ($method === 'POST') {
    $input = request_json();
    $postAction = is_string($input['action'] ?? null) ? $input['action'] : '';

    if ($postAction === 'update_user') {
        $user = require_permission('admin.users');
        $userId = filter_var($input['user_id'] ?? null, FILTER_VALIDATE_INT);
        $role = $input['role'] ?? '';
        $active = $input['is_active'] ?? null;
        if (!$userId || !in_array($role, ['admin', 'user'], true) || !is_bool($active)) {
            json_response(['error' => 'Dữ liệu người dùng không hợp lệ.'], 400);
        }
        if ($userId === (int)$user['id'] && ($role !== 'admin' || !$active)) {
            json_response(['error' => 'Không thể khóa hoặc hạ quyền tài khoản đang đăng nhập.'], 400);
        }
        $targetStmt = $pdo->prepare(
            'SELECT u.user_id, u.is_active, r.name AS role
             FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = ?'
        );
        $targetStmt->execute([$userId]);
        $target = $targetStmt->fetch();
        if (!$target) {
            json_response(['error' => 'Không tìm thấy tài khoản.'], 404);
        }
        if ($target['role'] === 'admin' && (bool)$target['is_active'] && ($role !== 'admin' || !$active)) {
            $activeAdminCount = (int)$pdo->query(
                "SELECT COUNT(*) FROM users u JOIN roles r ON r.role_id = u.role_id WHERE r.name = 'admin' AND u.is_active = TRUE"
            )->fetchColumn();
            if ($activeAdminCount <= 1) {
                json_response(['error' => 'Không thể khóa hoặc hạ quyền quản trị viên hoạt động cuối cùng.'], 400);
            }
        }
        $roleStmt = $pdo->prepare('SELECT role_id FROM roles WHERE name = ?');
        $roleStmt->execute([$role]);
        $roleId = (int)$roleStmt->fetchColumn();
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('UPDATE users SET role_id = ?, is_active = ? WHERE user_id = ?');
        $stmt->execute([$roleId, $active ? 1 : 0, $userId]);
        if ($role === 'user') {
            $walletCountStmt = $pdo->prepare('SELECT COUNT(*) FROM wallets WHERE user_id = ?');
            $walletCountStmt->execute([$userId]);
            if ((int)$walletCountStmt->fetchColumn() === 0) {
                $walletStmt = $pdo->prepare(
                    'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, ?, ?, 0, TRUE)'
                );
                $walletStmt->execute([$userId, 'Tiền mặt', 'cash']);
                $walletStmt->execute([$userId, 'Ngân hàng', 'bank']);
            }
        }
        $pdo->commit();
        audit_log($pdo, (int)$user['id'], 'update_user', 'user', (string)$userId, [
            'role' => $role,
            'is_active' => $active,
        ]);
        json_response(['success' => true]);
    }

    if ($postAction === 'create_user') {
        $user = require_permission('admin.users');
        $name = is_string($input['full_name'] ?? null) ? trim((string)$input['full_name']) : '';
        $email = is_string($input['email'] ?? null) ? mb_strtolower(trim((string)$input['email'])) : '';
        $password = is_string($input['password'] ?? null) ? (string)$input['password'] : '';
        $role = $input['role'] ?? 'user';
        if (mb_strlen($name) < 2 || mb_strlen($name) > 120 ||
            !filter_var($email, FILTER_VALIDATE_EMAIL) ||
            mb_strlen($password) < 8 || mb_strlen($password) > 128 ||
            !in_array($role, ['admin', 'user'], true)) {
            json_response(['error' => 'Dữ liệu tài khoản không hợp lệ (mật khẩu tối thiểu 8 ký tự).'], 400);
        }
        $roleStmt = $pdo->prepare('SELECT role_id FROM roles WHERE name = ?');
        $roleStmt->execute([$role]);
        $roleId = (int)$roleStmt->fetchColumn();

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO users(role_id, full_name, email, password_hash, is_active) VALUES(?, ?, ?, ?, TRUE)'
            );
            $stmt->execute([$roleId, $name, $email, password_hash($password, PASSWORD_DEFAULT)]);
            $newId = (int)$pdo->lastInsertId();
            if ($role === 'user') {
                $walletStmt = $pdo->prepare(
                    'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, ?, ?, 0, TRUE)'
                );
                $walletStmt->execute([$newId, 'Tiền mặt', 'cash']);
                $walletStmt->execute([$newId, 'Ngân hàng', 'bank']);
            }
            $pdo->commit();
        } catch (PDOException $exception) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ((int)($exception->errorInfo[1] ?? 0) === 1062) {
                json_response(['error' => 'Email đã tồn tại.'], 409);
            }
            throw $exception;
        }
        audit_log($pdo, (int)$user['id'], 'create_user', 'user', (string)$newId, ['role' => $role]);
        json_response(['success' => true, 'user_id' => $newId], 201);
    }

    if ($postAction === 'delete_user') {
        $user = require_permission('admin.users');
        $targetId = filter_var($input['user_id'] ?? null, FILTER_VALIDATE_INT);
        if (!$targetId || $targetId === (int)$user['id']) {
            json_response(['error' => 'Không thể xóa tài khoản đang đăng nhập.'], 400);
        }
        $targetStmt = $pdo->prepare(
            'SELECT u.user_id, u.is_active, r.name AS role
             FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.user_id = ?'
        );
        $targetStmt->execute([$targetId]);
        $target = $targetStmt->fetch();
        if (!$target) {
            json_response(['error' => 'Không tìm thấy tài khoản.'], 404);
        }
        if ($target['role'] === 'admin' && (bool)$target['is_active']) {
            $activeAdminCount = (int)$pdo->query(
                "SELECT COUNT(*) FROM users u JOIN roles r ON r.role_id = u.role_id WHERE r.name = 'admin' AND u.is_active = TRUE"
            )->fetchColumn();
            if ($activeAdminCount <= 1) {
                json_response(['error' => 'Không thể xóa quản trị viên hoạt động cuối cùng.'], 400);
            }
        }
        $stmt = $pdo->prepare('DELETE FROM users WHERE user_id = ?');
        $stmt->execute([$targetId]);
        audit_log($pdo, (int)$user['id'], 'delete_user', 'user', (string)$targetId);
        json_response(['success' => true]);
    }

    if ($postAction === 'category') {
        $user = require_permission('admin.categories');
        $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
        $type = $input['category_type'] ?? '';
        $categoryId = filter_var($input['category_id'] ?? null, FILTER_VALIDATE_INT);
        if ($name === '' || mb_strlen($name) > 100 || !in_array($type, ['Thu', 'Chi', 'Chung'], true)) {
            json_response(['error' => 'Danh mục không hợp lệ.'], 400);
        }

        $dupStmt = $pdo->prepare(
            'SELECT category_id FROM categories WHERE user_id IS NULL AND name = ? AND (? IS NULL OR category_id <> ?) LIMIT 1'
        );
        $dupStmt->execute([$name, $categoryId ?: null, $categoryId ?: 0]);
        if ($dupStmt->fetchColumn()) {
            json_response(['error' => 'Tên danh mục chuẩn đã tồn tại.'], 409);
        }

        if ($categoryId) {
            $stmt = $pdo->prepare(
                'UPDATE categories SET name = ?, category_type = ? WHERE category_id = ? AND user_id IS NULL'
            );
            $stmt->execute([$name, $type, $categoryId]);
            if ($stmt->rowCount() === 0) {
                $exists = $pdo->prepare('SELECT 1 FROM categories WHERE category_id = ? AND user_id IS NULL');
                $exists->execute([$categoryId]);
                if (!$exists->fetchColumn()) {
                    json_response(['error' => 'Không tìm thấy danh mục chuẩn.'], 404);
                }
            }
            $savedId = $categoryId;
        } else {
            $stmt = $pdo->prepare(
                'INSERT INTO categories(user_id, name, category_type, is_system) VALUES(NULL, ?, ?, TRUE)'
            );
            $stmt->execute([$name, $type]);
            $savedId = (int)$pdo->lastInsertId();
        }
        audit_log($pdo, (int)$user['id'], 'save_system_category', 'category', (string)$savedId, [
            'name' => $name,
            'category_type' => $type,
        ]);
        json_response(['success' => true, 'category_id' => $savedId]);
    }

    if ($postAction === 'delete_category') {
        $user = require_permission('admin.categories');
        $categoryId = filter_var($input['category_id'] ?? null, FILTER_VALIDATE_INT);
        if (!$categoryId) {
            json_response(['error' => 'Mã danh mục không hợp lệ.'], 400);
        }
        $existsStmt = $pdo->prepare('SELECT 1 FROM categories WHERE category_id = ? AND user_id IS NULL');
        $existsStmt->execute([$categoryId]);
        if (!$existsStmt->fetchColumn()) {
            json_response(['error' => 'Không tìm thấy danh mục chuẩn.'], 404);
        }
        $txUseStmt = $pdo->prepare('SELECT COUNT(*) FROM transactions WHERE category_id = ?');
        $txUseStmt->execute([$categoryId]);
        $txUseCount = (int)$txUseStmt->fetchColumn();
        $budgetUseStmt = $pdo->prepare('SELECT COUNT(*) FROM budgets WHERE category_id = ?');
        $budgetUseStmt->execute([$categoryId]);
        $budgetUseCount = (int)$budgetUseStmt->fetchColumn();
        if ($txUseCount > 0 || $budgetUseCount > 0) {
            json_response([
                'error' => "Không thể xóa danh mục chuẩn đang được sử dụng ({$txUseCount} giao dịch, {$budgetUseCount} ngân sách). Hãy đổi tên nếu cần điều chỉnh.",
            ], 409);
        }
        $stmt = $pdo->prepare('DELETE FROM categories WHERE category_id = ? AND user_id IS NULL');
        $stmt->execute([$categoryId]);
        audit_log($pdo, (int)$user['id'], 'delete_category', 'category', (string)$categoryId);
        json_response(['success' => true]);
    }

    if ($postAction === 'label') {
        $user = require_permission('admin.ml');
        $description = is_string($input['description'] ?? null) ? trim((string)$input['description']) : '';
        $categoryId = filter_var($input['category_id'] ?? null, FILTER_VALIDATE_INT);
        if ($description === '' || mb_strlen($description) > 255 || !$categoryId) {
            json_response(['error' => 'Nhãn huấn luyện không hợp lệ.'], 400);
        }
        $categoryCheck = $pdo->prepare('SELECT 1 FROM categories WHERE category_id = ? AND user_id IS NULL');
        $categoryCheck->execute([$categoryId]);
        if (!$categoryCheck->fetchColumn()) {
            json_response(['error' => 'Danh mục nhãn phải là danh mục chuẩn.'], 400);
        }
        $stmt = $pdo->prepare(
            "INSERT INTO training_labels(user_id, description, category_id, source, is_active)
             VALUES(NULL, ?, ?, 'admin', TRUE)"
        );
        $stmt->execute([$description, $categoryId]);
        $labelId = (int)$pdo->lastInsertId();
        audit_log($pdo, (int)$user['id'], 'create_label', 'training_label', (string)$labelId);
        json_response(['success' => true, 'label_id' => $labelId], 201);
    }

    if ($postAction === 'delete_label') {
        $user = require_permission('admin.ml');
        $labelId = filter_var($input['label_id'] ?? null, FILTER_VALIDATE_INT);
        if (!$labelId) {
            json_response(['error' => 'Mã nhãn huấn luyện không hợp lệ.'], 400);
        }
        $stmt = $pdo->prepare("DELETE FROM training_labels WHERE label_id = ? AND (user_id IS NULL OR source = 'admin')");
        $stmt->execute([$labelId]);
        if ($stmt->rowCount() === 0) {
            json_response(['error' => 'Không tìm thấy nhãn huấn luyện chuẩn.'], 404);
        }
        audit_log($pdo, (int)$user['id'], 'delete_label', 'training_label', (string)$labelId);
        json_response(['success' => true]);
    }

    if ($postAction === 'retrain') {
        $user = require_permission('admin.ml');
        $modelType = $input['model_type'] ?? '';
        if (!in_array($modelType, ['category', 'forecast', 'anomaly'], true)) {
            json_response(['error' => 'Loại mô hình không hợp lệ.'], 400);
        }

        // Thu thập dữ liệu ẩn danh thực tế để đánh giá mô hình bằng Python ML (không hardcode metrics)
        if ($modelType === 'category') {
            $labelRows = $pdo->query(
                "SELECT l.description, c.name AS category
                 FROM training_labels l
                 JOIN categories c ON c.category_id = l.category_id
                 WHERE l.is_active = TRUE AND c.user_id IS NULL
                 LIMIT 1000"
            )->fetchAll();
            $txRows = $pdo->query(
                "SELECT t.description, c.name AS category
                 FROM transactions t
                 JOIN categories c ON c.category_id = t.category_id
                 WHERE t.category_source = 'User' AND c.user_id IS NULL
                 ORDER BY t.transaction_id DESC
                 LIMIT 1000"
            )->fetchAll();
            $metrics = run_python_json('finance_ml.py', 'evaluate', [
                'model_type' => 'category',
                'samples' => array_merge($labelRows, $txRows),
            ]);
            $params = ['algorithm' => 'multinomial_naive_bayes', 'confidence_threshold' => 0.35];
        } elseif ($modelType === 'forecast') {
            $rows = $pdo->query(
                "SELECT user_id, DATE_FORMAT(transaction_date, '%Y-%m') AS ym, SUM(amount) AS total
                 FROM transactions
                 WHERE transaction_type = 'Chi'
                   AND transaction_date < DATE_FORMAT(CURDATE(), '%Y-%m-01')
                 GROUP BY user_id, ym
                 ORDER BY user_id, ym"
            )->fetchAll();
            $byUser = [];
            foreach ($rows as $row) {
                $byUser[$row['user_id']][] = (float)$row['total'];
            }
            $metrics = run_python_json('finance_ml.py', 'evaluate', [
                'model_type' => 'forecast',
                'series' => array_values($byUser),
            ]);
            $params = ['algorithm' => 'linear_regression_ols', 'window_months' => 6];
        } else {
            $counts = ['correct' => 0, 'false_positive' => 0, 'pending' => 0];
            $fbRows = $pdo->query(
                'SELECT feedback, COUNT(*) AS cnt FROM anomaly_alerts GROUP BY feedback'
            )->fetchAll();
            foreach ($fbRows as $row) {
                $counts[$row['feedback']] = (int)$row['cnt'];
            }
            $metrics = run_python_json('finance_ml.py', 'evaluate', [
                'model_type' => 'anomaly',
                'feedback_counts' => $counts,
            ]);
            $params = ['algorithm' => 'modified_zscore_mad', 'score_threshold' => 3.5];
        }

        $isEvaluated = ($metrics['status'] ?? '') === 'evaluated';
        $modelStatus = $isEvaluated ? 'active' : 'inactive';
        $version = '2.' . date('YmdHis') . '-' . substr(bin2hex(random_bytes(2)), 0, 4);

        $pdo->beginTransaction();
        if ($isEvaluated) {
            $pdo->prepare("UPDATE ml_models SET status = 'inactive' WHERE model_type = ?")->execute([$modelType]);
        }
        $stmt = $pdo->prepare(
            'INSERT INTO ml_models(model_type, version, parameters, metrics, status, trained_at)
             VALUES(?, ?, ?, ?, ?, NOW())'
        );
        $stmt->execute([
            $modelType,
            $version,
            json_encode($params, JSON_UNESCAPED_UNICODE),
            json_encode($metrics, JSON_UNESCAPED_UNICODE),
            $modelStatus,
        ]);
        $modelId = (int)$pdo->lastInsertId();
        $pdo->commit();

        audit_log($pdo, (int)$user['id'], 'retrain', 'ml_model', (string)$modelId, [
            'model_type' => $modelType,
            'version' => $version,
            'status' => $metrics['status'] ?? 'evaluated',
        ]);
        json_response(['success' => true, 'model_id' => $modelId, 'version' => $version, 'metrics' => $metrics]);
    }

    if ($postAction === 'clean') {
        require_permission('admin.dashboard');
        json_response([
            'error' => 'Chức năng xóa giao dịch trùng toàn hệ thống đã bị vô hiệu hóa để bảo vệ dữ liệu tài chính cá nhân của người dùng. Trùng lặp đã được chặn ngay khi nhập CSV/JSON bằng external_fingerprint.',
        ], 410);
    }

    json_response(['error' => 'Thao tác quản trị không được hỗ trợ.'], 400);
}

header('Allow: GET, POST');
json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
