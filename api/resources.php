<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/recurring_service.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$resource = $_GET['resource'] ?? '';
if (!is_string($resource) || !in_array($resource, ['wallets', 'categories', 'tags', 'recurring', 'budgets', 'goals'], true)) {
    json_response(['error' => 'Tài nguyên không hợp lệ.'], 400);
}

$user = require_permission($resource === 'categories' ? 'finance.categories' : 'finance.resources');
$userId = (int)$user['id'];

function owned_id(PDO $pdo, int $userId, string $table, string $idColumn, int $id): bool
{
    $stmt = $pdo->prepare("SELECT 1 FROM {$table} WHERE {$idColumn} = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    return (bool)$stmt->fetchColumn();
}

function category_allowed(PDO $pdo, int $userId, int $categoryId): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM categories WHERE category_id = ? AND (user_id = ? OR user_id IS NULL)');
    $stmt->execute([$categoryId, $userId]);
    return (bool)$stmt->fetchColumn();
}

if ($method === 'GET') {
    if ($resource === 'wallets') {
        $stmt = $pdo->prepare(
            "SELECT w.wallet_id, w.name, w.wallet_type, w.opening_balance, w.is_active,
                    w.opening_balance
                    + COALESCE(SUM(CASE WHEN t.wallet_id = w.wallet_id AND t.transaction_type = 'Thu' THEN t.amount ELSE 0 END), 0)
                    - COALESCE(SUM(CASE WHEN t.wallet_id = w.wallet_id AND t.transaction_type IN ('Chi','Transfer') THEN t.amount ELSE 0 END), 0)
                    + COALESCE(SUM(CASE WHEN t.counter_wallet_id = w.wallet_id AND t.transaction_type = 'Transfer' THEN t.amount ELSE 0 END), 0)
                    AS current_balance
             FROM wallets w
             LEFT JOIN transactions t
               ON t.user_id = w.user_id AND (t.wallet_id = w.wallet_id OR t.counter_wallet_id = w.wallet_id)
             WHERE w.user_id = ?
             GROUP BY w.wallet_id, w.name, w.wallet_type, w.opening_balance, w.is_active
             ORDER BY w.wallet_id"
        );
        $stmt->execute([$userId]);
        json_response(['wallets' => $stmt->fetchAll()]);
    }

    if ($resource === 'categories') {
        $stmt = $pdo->prepare(
            'SELECT category_id, name, category_type, is_system, (user_id IS NOT NULL) AS is_custom
             FROM categories
             WHERE user_id IS NULL OR user_id = ?
             ORDER BY is_system DESC, category_type, name'
        );
        $stmt->execute([$userId]);
        json_response(['categories' => $stmt->fetchAll()]);
    }

    if ($resource === 'recurring') {
        $stmt = $pdo->prepare(
            'SELECT rr.rule_id, rr.category_id, rr.name, rr.amount, rr.frequency, rr.next_run_date, rr.end_date, rr.is_active,
                    c.name AS category_name,
                    (rr.is_active = TRUE AND rr.next_run_date <= CURDATE() AND (rr.end_date IS NULL OR rr.next_run_date <= rr.end_date)) AS is_due
             FROM recurring_rules rr
             LEFT JOIN categories c ON c.category_id = rr.category_id
             WHERE rr.user_id = ?
             ORDER BY rr.is_active DESC, rr.next_run_date'
        );
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll();
        $dueCount = 0;
        foreach ($rows as $row) {
            if (!empty($row['is_due'])) {
                $dueCount++;
            }
        }
        json_response(['recurring' => $rows, 'due_count' => $dueCount]);
    }

    $sql = match ($resource) {
        'tags' => 'SELECT tag_id, name FROM tags WHERE user_id = ? ORDER BY name',
        'budgets' => 'SELECT b.budget_id, b.category_id, b.month_year, b.limit_amount, c.name AS category_name
                      FROM budgets b
                      JOIN categories c ON c.category_id = b.category_id
                      WHERE b.user_id = ?
                      ORDER BY b.month_year DESC, c.name',
        'goals' => 'SELECT goal_id, name, target_amount, saved_amount, target_date, status
                    FROM saving_goals
                    WHERE user_id = ?
                    ORDER BY FIELD(status, \'active\', \'paused\', \'completed\'), target_date',
    };
    $stmt = $pdo->prepare($sql);
    $stmt->execute([$userId]);
    json_response([$resource => $stmt->fetchAll()]);
}

if ($method === 'POST') {
    $input = request_json();
    $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT);
    $isUpdate = $id !== false && $id > 0;
    $savedId = $isUpdate ? (int)$id : 0;

    try {
        if ($resource === 'wallets') {
            $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
            $type = $input['wallet_type'] ?? 'other';
            $opening = parse_money_amount($input['opening_balance'] ?? null, true);
            $isActive = array_key_exists('is_active', $input) ? (bool)$input['is_active'] : true;
            if ($name === '' || mb_strlen($name) > 100 || !in_array($type, ['cash', 'bank', 'ewallet', 'other'], true) ||
                $opening === null) {
                json_response(['error' => 'Ví/tài khoản không hợp lệ.'], 400);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'wallets', 'wallet_id', $id)) {
                    json_response(['error' => 'Không tìm thấy ví.'], 404);
                }
                $stmt = $pdo->prepare('UPDATE wallets SET name = ?, wallet_type = ?, opening_balance = ?, is_active = ? WHERE wallet_id = ? AND user_id = ?');
                $stmt->execute([$name, $type, $opening, $isActive ? 1 : 0, $id, $userId]);
            } else {
                $stmt = $pdo->prepare('INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, ?, ?, ?, TRUE)');
                $stmt->execute([$userId, $name, $type, $opening]);
                $savedId = (int)$pdo->lastInsertId();
            }
        } elseif ($resource === 'categories') {
            $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
            $type = $input['category_type'] ?? 'Chi';
            if ($name === '' || mb_strlen($name) > 100 || !in_array($type, ['Thu', 'Chi', 'Chung'], true)) {
                json_response(['error' => 'Tên hoặc loại danh mục không hợp lệ.'], 400);
            }
            $dupStmt = $pdo->prepare(
                'SELECT category_id FROM categories
                 WHERE name = ? AND (user_id = ? OR user_id IS NULL) AND (? IS NULL OR category_id <> ?)
                 LIMIT 1'
            );
            $dupStmt->execute([$name, $userId, $isUpdate ? $id : null, $isUpdate ? $id : 0]);
            if ($dupStmt->fetchColumn()) {
                json_response(['error' => 'Tên danh mục đã tồn tại trong danh mục chuẩn hoặc danh mục của bạn.'], 409);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'categories', 'category_id', $id)) {
                    json_response(['error' => 'Chỉ có thể sửa danh mục cá nhân do bạn tạo.'], 403);
                }
                $stmt = $pdo->prepare('UPDATE categories SET name = ?, category_type = ? WHERE category_id = ? AND user_id = ?');
                $stmt->execute([$name, $type, $id, $userId]);
            } else {
                $stmt = $pdo->prepare('INSERT INTO categories(user_id, name, category_type, is_system) VALUES(?, ?, ?, FALSE)');
                $stmt->execute([$userId, $name, $type]);
                $savedId = (int)$pdo->lastInsertId();
            }
        } elseif ($resource === 'tags') {
            $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
            if ($name === '' || mb_strlen($name) > 80) {
                json_response(['error' => 'Tên tag không hợp lệ.'], 400);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'tags', 'tag_id', $id)) {
                    json_response(['error' => 'Không tìm thấy tag.'], 404);
                }
                $stmt = $pdo->prepare('UPDATE tags SET name = ? WHERE tag_id = ? AND user_id = ?');
                $stmt->execute([$name, $id, $userId]);
            } else {
                $stmt = $pdo->prepare('INSERT INTO tags(user_id, name) VALUES(?, ?)');
                $stmt->execute([$userId, $name]);
                $savedId = (int)$pdo->lastInsertId();
            }
        } elseif ($resource === 'recurring') {
            $postAction = is_string($input['action'] ?? null) ? trim((string)$input['action']) : '';
            if ($postAction === 'execute') {
                $rawRuleId = $input['rule_id'] ?? null;
                $targetRuleId = null;
                if ($rawRuleId !== null && $rawRuleId !== '') {
                    $parsedRuleId = filter_var($rawRuleId, FILTER_VALIDATE_INT);
                    if (!$parsedRuleId || $parsedRuleId < 1) {
                        json_response(['error' => 'Mã khoản định kỳ không hợp lệ.'], 400);
                    }
                    $targetRuleId = (int)$parsedRuleId;
                }

                $rawWalletId = $input['wallet_id'] ?? null;
                $targetWalletId = null;
                if ($rawWalletId !== null && $rawWalletId !== '') {
                    $parsedWalletId = filter_var($rawWalletId, FILTER_VALIDATE_INT);
                    if (!$parsedWalletId || $parsedWalletId < 1) {
                        json_response(['error' => 'Mã ví không hợp lệ.'], 400);
                    }
                    $targetWalletId = (int)$parsedWalletId;
                }

                $asOfDate = is_string($input['as_of_date'] ?? null) ? trim((string)$input['as_of_date']) : '';
                if ($asOfDate !== '' && !is_valid_date($asOfDate)) {
                    json_response(['error' => 'Ngày đối chiếu phải có định dạng YYYY-MM-DD hợp lệ.'], 400);
                }

                try {
                    $execResult = execute_recurring_rules($pdo, $userId, [
                        'rule_id' => $targetRuleId,
                        'as_of_date' => $asOfDate !== '' ? $asOfDate : date('Y-m-d'),
                        'wallet_id' => $targetWalletId,
                    ]);
                } catch (RuntimeException $runtimeError) {
                    $code = $runtimeError->getCode();
                    $httpCode = in_array($code, [400, 403, 404, 409], true) ? $code : 400;
                    json_response(['error' => $runtimeError->getMessage()], $httpCode);
                }

                audit_log($pdo, $userId, 'execute_recurring', 'recurring', $targetRuleId ? (string)$targetRuleId : null, [
                    'processed_rules' => $execResult['processed_rules'],
                    'created_count' => $execResult['created_count'],
                    'skipped_duplicates' => $execResult['skipped_duplicates'],
                    'as_of_date' => $execResult['as_of_date'],
                ]);

                $message = $execResult['created_count'] > 0
                    ? "Đã ghi nhận {$execResult['created_count']} giao dịch định kỳ."
                    : ($execResult['skipped_duplicates'] > 0
                        ? 'Kỳ định kỳ này đã được ghi nhận trước đó; lịch kỳ tiếp theo đã được đồng bộ.'
                        : 'Không có khoản định kỳ nào đến hạn cần ghi nhận.');

                json_response(array_merge(['success' => true, 'message' => $message], $execResult));
            }

            $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
            $amount = parse_money_amount($input['amount'] ?? null, false);
            $frequency = $input['frequency'] ?? '';
            $next = is_string($input['next_run_date'] ?? null) ? trim((string)$input['next_run_date']) : '';
            $endDate = is_string($input['end_date'] ?? null) ? trim((string)$input['end_date']) : '';
            $isActive = isset($input['is_active']) ? (bool)$input['is_active'] : true;
            $categoryId = filter_var($input['category_id'] ?? null, FILTER_VALIDATE_INT);
            if ($name === '' || mb_strlen($name) > 120 || $amount === null ||
                !in_array($frequency, ['weekly', 'monthly', 'quarterly', 'yearly'], true) ||
                !is_valid_date($next) || ($endDate !== '' && (!is_valid_date($endDate) || $endDate < $next))) {
                json_response(['error' => 'Khoản định kỳ không hợp lệ.'], 400);
            }
            if ($categoryId && !category_allowed($pdo, $userId, $categoryId)) {
                json_response(['error' => 'Danh mục không thuộc tài khoản.'], 403);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'recurring_rules', 'rule_id', $id)) {
                    json_response(['error' => 'Không tìm thấy khoản định kỳ.'], 404);
                }
                $stmt = $pdo->prepare(
                    'UPDATE recurring_rules
                     SET name = ?, amount = ?, frequency = ?, next_run_date = ?, end_date = ?, is_active = ?, category_id = ?
                     WHERE rule_id = ? AND user_id = ?'
                );
                $stmt->execute([$name, $amount, $frequency, $next, $endDate !== '' ? $endDate : null, $isActive ? 1 : 0, $categoryId ?: null, $id, $userId]);
            } else {
                $stmt = $pdo->prepare(
                    'INSERT INTO recurring_rules(user_id, category_id, name, amount, frequency, next_run_date, end_date, is_active)
                     VALUES(?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $stmt->execute([$userId, $categoryId ?: null, $name, $amount, $frequency, $next, $endDate !== '' ? $endDate : null, $isActive ? 1 : 0]);
                $savedId = (int)$pdo->lastInsertId();
            }
        } elseif ($resource === 'budgets') {
            $categoryId = filter_var($input['category_id'] ?? null, FILTER_VALIDATE_INT);
            $month = is_string($input['month_year'] ?? null) ? trim((string)$input['month_year']) : '';
            $limit = parse_money_amount($input['limit_amount'] ?? null, true);
            if (!$categoryId || !is_valid_month($month) || $limit === null) {
                json_response(['error' => 'Ngân sách không hợp lệ.'], 400);
            }
            if (!category_allowed($pdo, $userId, $categoryId)) {
                json_response(['error' => 'Danh mục không thuộc tài khoản.'], 403);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'budgets', 'budget_id', $id)) {
                    json_response(['error' => 'Không tìm thấy ngân sách.'], 404);
                }
                $stmt = $pdo->prepare('UPDATE budgets SET category_id = ?, month_year = ?, limit_amount = ? WHERE budget_id = ? AND user_id = ?');
                $stmt->execute([$categoryId, $month, $limit, $id, $userId]);
            } else {
                $stmt = $pdo->prepare('INSERT INTO budgets(user_id, category_id, month_year, limit_amount) VALUES(?, ?, ?, ?)');
                $stmt->execute([$userId, $categoryId, $month, $limit]);
                $savedId = (int)$pdo->lastInsertId();
            }
        } else {
            $name = is_string($input['name'] ?? null) ? trim((string)$input['name']) : '';
            $target = parse_money_amount($input['target_amount'] ?? null, false);
            $saved = parse_money_amount($input['saved_amount'] ?? 0, true);
            $date = is_string($input['target_date'] ?? null) ? trim((string)$input['target_date']) : '';
            $status = $input['status'] ?? 'active';
            if ($name === '' || mb_strlen($name) > 120 || $target === null || $saved === null ||
                !in_array($status, ['active', 'completed', 'paused'], true) ||
                ($date !== '' && !is_valid_date($date))) {
                json_response(['error' => 'Mục tiêu tiết kiệm không hợp lệ.'], 400);
            }
            if ($isUpdate) {
                if (!owned_id($pdo, $userId, 'saving_goals', 'goal_id', $id)) {
                    json_response(['error' => 'Không tìm thấy mục tiêu.'], 404);
                }
                $stmt = $pdo->prepare('UPDATE saving_goals SET name = ?, target_amount = ?, saved_amount = ?, target_date = ?, status = ? WHERE goal_id = ? AND user_id = ?');
                $stmt->execute([$name, $target, $saved, $date !== '' ? $date : null, $status, $id, $userId]);
            } else {
                $stmt = $pdo->prepare('INSERT INTO saving_goals(user_id, name, target_amount, saved_amount, target_date, status) VALUES(?, ?, ?, ?, ?, ?)');
                $stmt->execute([$userId, $name, $target, $saved, $date !== '' ? $date : null, $status]);
                $savedId = (int)$pdo->lastInsertId();
            }
        }
    } catch (PDOException $exception) {
        if ((int)($exception->errorInfo[1] ?? 0) === 1062) {
            json_response(['error' => 'Dữ liệu đã tồn tại (trùng tên hoặc trùng ngân sách trong tháng).'], 409);
        }
        throw $exception;
    }

    audit_log($pdo, $userId, $isUpdate ? 'update_resource' : 'create_resource', $resource, (string)$savedId);
    json_response(['success' => true, 'id' => $savedId], $isUpdate ? 200 : 201);
}

if ($method === 'DELETE') {
    $input = request_json();
    $id = filter_var($input['id'] ?? $_GET['id'] ?? null, FILTER_VALIDATE_INT);
    if (!$id || $id < 1) {
        json_response(['error' => 'ID không hợp lệ.'], 400);
    }
    $map = [
        'wallets' => ['wallets', 'wallet_id'],
        'categories' => ['categories', 'category_id'],
        'tags' => ['tags', 'tag_id'],
        'recurring' => ['recurring_rules', 'rule_id'],
        'budgets' => ['budgets', 'budget_id'],
        'goals' => ['saving_goals', 'goal_id'],
    ];
    [$table, $column] = $map[$resource];

    if ($resource === 'categories') {
        $pdo->beginTransaction();
        try {
            $categoryStmt = $pdo->prepare(
                'SELECT category_id FROM categories
                 WHERE category_id = ? AND user_id = ?
                 FOR UPDATE'
            );
            $categoryStmt->execute([$id, $userId]);
            if (!$categoryStmt->fetchColumn()) {
                $pdo->rollBack();
                json_response(['error' => 'Chỉ có thể xóa danh mục cá nhân do bạn tạo.'], 404);
            }

            $budgetStmt = $pdo->prepare(
                'SELECT COUNT(*) FROM budgets WHERE user_id = ? AND category_id = ?'
            );
            $budgetStmt->execute([$userId, $id]);
            $budgetCount = (int)$budgetStmt->fetchColumn();
            if ($budgetCount > 0) {
                $pdo->rollBack();
                json_response([
                    'error' => "Không thể xóa danh mục đang được dùng bởi {$budgetCount} ngân sách. Hãy xóa hoặc đổi ngân sách trước.",
                ], 409);
            }

            $deleteStmt = $pdo->prepare(
                'DELETE FROM categories WHERE category_id = ? AND user_id = ?'
            );
            $deleteStmt->execute([$id, $userId]);
            $pdo->commit();
        } catch (PDOException $exception) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $exception;
        }
        audit_log($pdo, $userId, 'delete_resource', $resource, (string)$id);
        json_response(['success' => true]);
    }

    if (!owned_id($pdo, $userId, $table, $column, $id)) {
        json_response(['error' => $resource === 'categories' ? 'Chỉ có thể xóa danh mục cá nhân do bạn tạo.' : 'Không tìm thấy tài nguyên.'], 404);
    }
    if ($resource === 'wallets') {
        $txCheck = $pdo->prepare(
            'SELECT COUNT(*) FROM transactions WHERE user_id = ? AND (wallet_id = ? OR counter_wallet_id = ?)'
        );
        $txCheck->execute([$userId, $id, $id]);
        if ((int)$txCheck->fetchColumn() > 0) {
            $pdo->prepare('UPDATE wallets SET is_active = FALSE WHERE wallet_id = ? AND user_id = ?')->execute([$id, $userId]);
            audit_log($pdo, $userId, 'archive_wallet', 'wallets', (string)$id);
            json_response([
                'success' => true,
                'archived' => true,
                'message' => 'Ví đã có giao dịch nên được chuyển sang trạng thái lưu trữ để bảo toàn lịch sử và số dư.',
            ]);
        }
    }
    $stmt = $pdo->prepare("DELETE FROM {$table} WHERE {$column} = ? AND user_id = ?");
    $stmt->execute([$id, $userId]);
    audit_log($pdo, $userId, 'delete_resource', $resource, (string)$id);
    json_response(['success' => true]);
}

header('Allow: GET, POST, DELETE');
json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
