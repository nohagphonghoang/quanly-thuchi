<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.transactions');
$userId = (int)$user['id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

function resolve_user_wallet(PDO $pdo, int $userId, mixed $rawWalletId, ?int $allowExistingWalletId = null): ?int
{
    if ($rawWalletId === null || $rawWalletId === '') {
        $defaultStmt = $pdo->prepare(
            'SELECT wallet_id FROM wallets WHERE user_id = ? AND is_active = TRUE ORDER BY wallet_id ASC LIMIT 1'
        );
        $defaultStmt->execute([$userId]);
        $defaultId = $defaultStmt->fetchColumn();
        return $defaultId === false ? null : (int)$defaultId;
    }
    $walletId = filter_var($rawWalletId, FILTER_VALIDATE_INT);
    if (!$walletId || $walletId < 1) {
        json_response(['error' => 'Mã ví không hợp lệ.'], 400);
    }
    if ($allowExistingWalletId !== null && (int)$walletId === $allowExistingWalletId) {
        $check = $pdo->prepare('SELECT wallet_id FROM wallets WHERE wallet_id = ? AND user_id = ?');
    } else {
        $check = $pdo->prepare('SELECT wallet_id FROM wallets WHERE wallet_id = ? AND user_id = ? AND is_active = TRUE');
    }
    $check->execute([$walletId, $userId]);
    if (!$check->fetchColumn()) {
        json_response(['error' => 'Ví không tồn tại hoặc không thuộc tài khoản của bạn.'], 403);
    }
    return (int)$walletId;
}

function resolve_user_tag_ids(PDO $pdo, int $userId, mixed $rawTagIds): array
{
    if (!is_array($rawTagIds) || !$rawTagIds) {
        return [];
    }
    $candidateIds = [];
    foreach ($rawTagIds as $raw) {
        $parsed = filter_var($raw, FILTER_VALIDATE_INT);
        if ($parsed !== false && $parsed > 0) {
            $candidateIds[(int)$parsed] = (int)$parsed;
        }
    }
    if (!$candidateIds) {
        return [];
    }
    $ids = array_values($candidateIds);
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $pdo->prepare("SELECT tag_id FROM tags WHERE user_id = ? AND tag_id IN ({$placeholders})");
    $stmt->execute(array_merge([$userId], $ids));
    return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
}

function sync_transaction_tags(PDO $pdo, int $transactionId, array $tagIds): void
{
    $pdo->prepare('DELETE FROM transaction_tags WHERE transaction_id = ?')->execute([$transactionId]);
    if (!$tagIds) {
        return;
    }
    $stmt = $pdo->prepare('INSERT IGNORE INTO transaction_tags(transaction_id, tag_id) VALUES(?, ?)');
    foreach ($tagIds as $tagId) {
        $stmt->execute([$transactionId, $tagId]);
    }
}

function lock_wallet_rows_for_update(PDO $pdo, int $userId, array $walletIds): void
{
    $ids = [];
    foreach ($walletIds as $walletId) {
        if (is_int($walletId) && $walletId > 0) {
            $ids[$walletId] = $walletId;
        }
    }
    if (!$ids) {
        return;
    }
    ksort($ids);
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $pdo->prepare(
        "SELECT wallet_id FROM wallets
         WHERE user_id = ? AND wallet_id IN ({$placeholders})
         ORDER BY wallet_id
         FOR UPDATE"
    );
    $stmt->execute(array_merge([$userId], array_values($ids)));
    if (count($stmt->fetchAll()) !== count($ids)) {
        json_response(['error' => 'Ví không tồn tại hoặc không thuộc tài khoản của bạn.'], 403);
    }
}

if ($method === 'GET') {
    $where = ['t.user_id = ?'];
    $params = [$userId];

    $dateFromValue = $_GET['date_from'] ?? '';
    $dateToValue = $_GET['date_to'] ?? '';
    if (!is_string($dateFromValue) || !is_string($dateToValue)) {
        json_response(['error' => 'Khoảng ngày lọc không hợp lệ.'], 400);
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

    $monthValue = $_GET['month'] ?? '';
    if (!is_string($monthValue)) {
        json_response(['error' => 'Tháng không hợp lệ.'], 400);
    }
    $month = trim($monthValue);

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
        $selectedMonth = DateTimeImmutable::createFromFormat('!Y-m', $month);
        $where[] = 't.transaction_date >= ? AND t.transaction_date < ?';
        $params[] = $selectedMonth->format('Y-m-01');
        $params[] = $selectedMonth->modify('+1 month')->format('Y-m-01');
    }

    $typeValue = $_GET['type'] ?? '';
    if (!is_string($typeValue)) {
        json_response(['error' => 'Loại giao dịch không hợp lệ.'], 400);
    }
    $type = $typeValue;
    if ($type !== '') {
        if (!in_array($type, ['Thu', 'Chi', 'Transfer'], true)) {
            json_response(['error' => 'Loại giao dịch không hợp lệ.'], 400);
        }
        $where[] = 't.transaction_type = ?';
        $params[] = $type;
    }

    $searchValue = $_GET['q'] ?? '';
    if (!is_string($searchValue)) {
        json_response(['error' => 'Từ khóa tìm kiếm không hợp lệ.'], 400);
    }
    $search = trim($searchValue);
    if ($search !== '') {
        $like = '%' . mb_substr($search, 0, 100) . '%';
        $where[] = '(t.description LIKE ? OR c.name LIKE ? OR w.name LIKE ?)';
        $params[] = $like;
        $params[] = $like;
        $params[] = $like;
    }

    $tagIdValue = $_GET['tag_id'] ?? '';
    $resolvedTagId = null;
    if ($tagIdValue !== '' && $tagIdValue !== null) {
        $tagId = filter_var($tagIdValue, FILTER_VALIDATE_INT);
        if (!$tagId || $tagId < 1) {
            json_response(['error' => 'Mã thẻ (tag) không hợp lệ.'], 400);
        }
        $resolvedTagId = (int)$tagId;
        $where[] = 'EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.transaction_id AND tt.tag_id = ?)';
        $params[] = $resolvedTagId;
    }

    $pageRaw = $_GET['page'] ?? 1;
    $page = filter_var($pageRaw, FILTER_VALIDATE_INT);
    if ($page === false || $page < 1) {
        json_response(['error' => 'Số trang không hợp lệ.'], 400);
    }
    $perPageRaw = $_GET['per_page'] ?? 50;
    $perPage = filter_var($perPageRaw, FILTER_VALIDATE_INT);
    if ($perPage === false || $perPage < 1) {
        json_response(['error' => 'Số dòng mỗi trang không hợp lệ.'], 400);
    }
    $perPage = max(1, min(200, (int)$perPage));

    $whereClause = implode(' AND ', $where);
    $countSql = 'SELECT COUNT(*)
                 FROM transactions t
                 LEFT JOIN categories c ON c.category_id = t.category_id
                 LEFT JOIN wallets w ON w.wallet_id = t.wallet_id
                 WHERE ' . $whereClause;
    $countStmt = $pdo->prepare($countSql);
    $countStmt->execute($params);
    $totalTransactions = (int)$countStmt->fetchColumn();
    $totalPages = max(1, (int)ceil($totalTransactions / $perPage));
    $page = min((int)$page, $totalPages);
    $offset = ($page - 1) * $perPage;

    $sql = 'SELECT t.transaction_id, t.transaction_date, t.transaction_type, t.amount,
                   t.description, t.reconcile_status, t.wallet_id, t.counter_wallet_id,
                   c.name AS category_name, w.name AS wallet_name, cw.name AS counter_wallet_name,
                   t.category_confidence, t.category_explanation, t.category_source
            FROM transactions t
            LEFT JOIN categories c ON c.category_id = t.category_id
            LEFT JOIN wallets w ON w.wallet_id = t.wallet_id
            LEFT JOIN wallets cw ON cw.wallet_id = t.counter_wallet_id
            WHERE ' . $whereClause . '
            ORDER BY t.transaction_date DESC, t.transaction_id DESC
            LIMIT ? OFFSET ?';
    $stmt = $pdo->prepare($sql);
    $paramIdx = 1;
    foreach ($params as $val) {
        $stmt->bindValue($paramIdx++, $val);
    }
    $stmt->bindValue($paramIdx++, $perPage, PDO::PARAM_INT);
    $stmt->bindValue($paramIdx++, $offset, PDO::PARAM_INT);
    $stmt->execute();
    $transactions = $stmt->fetchAll();

    if ($transactions) {
        $txIds = array_map(static fn(array $row): int => (int)$row['transaction_id'], $transactions);
        $placeholders = implode(',', array_fill(0, count($txIds), '?'));
        $tagStmt = $pdo->prepare(
            "SELECT tt.transaction_id, tg.tag_id, tg.name
             FROM transaction_tags tt
             JOIN tags tg ON tg.tag_id = tt.tag_id
             WHERE tg.user_id = ? AND tt.transaction_id IN ({$placeholders})
             ORDER BY tg.name"
        );
        $tagStmt->execute(array_merge([$userId], $txIds));
        $tagsByTx = [];
        foreach ($tagStmt->fetchAll() as $tagRow) {
            $tagsByTx[(int)$tagRow['transaction_id']][] = [
                'tag_id' => (int)$tagRow['tag_id'],
                'name' => $tagRow['name'],
            ];
        }
        foreach ($transactions as &$tx) {
            $tx['tags'] = $tagsByTx[(int)$tx['transaction_id']] ?? [];
        }
        unset($tx);
    }

    $invPageRaw = $_GET['invoice_page'] ?? 1;
    $invPage = filter_var($invPageRaw, FILTER_VALIDATE_INT);
    if ($invPage === false || $invPage < 1) {
        json_response(['error' => 'Số trang hóa đơn không hợp lệ.'], 400);
    }
    $invPerPageRaw = $_GET['invoice_per_page'] ?? 20;
    $invPerPage = filter_var($invPerPageRaw, FILTER_VALIDATE_INT);
    if ($invPerPage === false || $invPerPage < 1) {
        json_response(['error' => 'Số hóa đơn mỗi trang không hợp lệ.'], 400);
    }
    $invPerPage = max(1, min(100, (int)$invPerPage));

    $invCountStmt = $pdo->prepare('SELECT COUNT(*) FROM invoices WHERE user_id = ?');
    $invCountStmt->execute([$userId]);
    $totalInvoices = (int)$invCountStmt->fetchColumn();
    $invTotalPages = max(1, (int)ceil($totalInvoices / $invPerPage));
    $invPage = min((int)$invPage, $invTotalPages);
    $invOffset = ($invPage - 1) * $invPerPage;

    $invoiceStmt = $pdo->prepare(
        'SELECT i.invoice_id, i.matched_tx_id, i.vendor_name, i.invoice_date, i.total_amount,
                i.ocr_confidence, i.similarity_score, i.status, i.file_path,
                mt.transaction_date AS matched_tx_date,
                mt.amount AS matched_tx_amount,
                mt.description AS matched_tx_description
         FROM invoices i
         LEFT JOIN transactions mt ON mt.transaction_id = i.matched_tx_id AND mt.user_id = i.user_id
         WHERE i.user_id = ?
         ORDER BY i.invoice_id DESC
         LIMIT ? OFFSET ?'
    );
    $invoiceStmt->bindValue(1, $userId, PDO::PARAM_INT);
    $invoiceStmt->bindValue(2, $invPerPage, PDO::PARAM_INT);
    $invoiceStmt->bindValue(3, $invOffset, PDO::PARAM_INT);
    $invoiceStmt->execute();
    $invoiceBaseDir = realpath(__DIR__ . '/../uploads/invoices');
    $invoices = [];
    foreach ($invoiceStmt->fetchAll() as $invRow) {
        $storedName = basename((string)($invRow['file_path'] ?? ''));
        $hasFile = false;
        if ($invoiceBaseDir !== false && $storedName !== '' && $storedName !== '.' && $storedName !== '..') {
            $targetPath = realpath($invoiceBaseDir . DIRECTORY_SEPARATOR . $storedName);
            $hasFile = $targetPath !== false
                && str_starts_with($targetPath, $invoiceBaseDir . DIRECTORY_SEPARATOR)
                && is_file($targetPath);
        }
        unset($invRow['file_path']);
        $invRow['has_file'] = $hasFile;
        $invoices[] = $invRow;
    }

    $candidateStmt = $pdo->prepare(
        "SELECT t.transaction_id, t.transaction_date, t.amount, t.description,
                c.name AS category_name
         FROM transactions t
         LEFT JOIN categories c ON c.category_id = t.category_id
         WHERE t.user_id = ? AND t.transaction_type = 'Chi'
           AND t.reconcile_status <> 'Matched'
           AND NOT EXISTS (
             SELECT 1 FROM invoices i WHERE i.matched_tx_id = t.transaction_id
           )
         ORDER BY t.transaction_date DESC, t.transaction_id DESC
         LIMIT 200"
    );
    $candidateStmt->execute([$userId]);

    json_response([
        'transactions' => $transactions,
        'pagination' => [
            'page' => $page,
            'per_page' => $perPage,
            'total' => $totalTransactions,
            'total_pages' => $totalPages,
            'has_prev' => $page > 1,
            'has_next' => $page < $totalPages,
        ],
        'invoices' => $invoices,
        'invoice_pagination' => [
            'page' => $invPage,
            'per_page' => $invPerPage,
            'total' => $totalInvoices,
            'total_pages' => $invTotalPages,
            'has_prev' => $invPage > 1,
            'has_next' => $invPage < $invTotalPages,
        ],
        'filters' => [
            'month' => $month,
            'date_from' => $dateFrom,
            'date_to' => $dateTo,
            'type' => $type,
            'tag_id' => $resolvedTagId,
            'q' => $search,
        ],
        'reconcile_candidates' => $candidateStmt->fetchAll(),
    ]);
}

if ($method === 'POST') {
    $input = request_json();
    $action = $input['action'] ?? 'add';

    if ($action === 'reconcile') {
        $invoiceId = filter_var($input['invoice_id'] ?? null, FILTER_VALIDATE_INT);
        $rawTransactionId = $input['transaction_id'] ?? null;
        $transactionId = $rawTransactionId === null || $rawTransactionId === ''
            ? null
            : filter_var($rawTransactionId, FILTER_VALIDATE_INT);
        if (!$invoiceId || $transactionId === false || ($transactionId !== null && $transactionId < 1)) {
            json_response(['error' => 'Mã hóa đơn hoặc giao dịch không hợp lệ.'], 400);
        }

        $pdo->beginTransaction();
        $invoiceStmt = $pdo->prepare(
            'SELECT matched_tx_id FROM invoices WHERE invoice_id = ? AND user_id = ? FOR UPDATE'
        );
        $invoiceStmt->execute([$invoiceId, $userId]);
        $invoice = $invoiceStmt->fetch();
        if (!$invoice) {
            $pdo->rollBack();
            json_response(['error' => 'Không tìm thấy hóa đơn.'], 404);
        }

        if ($transactionId !== null) {
            $transactionStmt = $pdo->prepare(
                "SELECT transaction_id FROM transactions
                 WHERE transaction_id = ? AND user_id = ? AND transaction_type = 'Chi'
                   AND NOT EXISTS (
                     SELECT 1 FROM invoices i
                     WHERE i.matched_tx_id = transactions.transaction_id
                       AND i.invoice_id <> ?
                   )
                 FOR UPDATE"
            );
            $transactionStmt->execute([$transactionId, $userId, $invoiceId]);
            if (!$transactionStmt->fetch()) {
                $pdo->rollBack();
                json_response(['error' => 'Chỉ có thể đối soát với giao dịch chi chưa khớp của tài khoản này.'], 400);
            }
        }

        $previousId = $invoice['matched_tx_id'] === null ? null : (int)$invoice['matched_tx_id'];
        if ($previousId !== null && $previousId !== $transactionId) {
            $releaseStmt = $pdo->prepare(
                "UPDATE transactions SET reconcile_status = 'Unmatched'
                 WHERE transaction_id = ? AND user_id = ?
                   AND NOT EXISTS (
                     SELECT 1 FROM invoices i
                     WHERE i.matched_tx_id = ?
                       AND i.invoice_id <> ?
                   )"
            );
            $releaseStmt->execute([$previousId, $userId, $previousId, $invoiceId]);
        }

        $status = $transactionId === null ? 'Unmatched' : 'Matched';
        $updateInvoice = $pdo->prepare(
            'UPDATE invoices SET matched_tx_id = ?, status = ? WHERE invoice_id = ? AND user_id = ?'
        );
        $updateInvoice->execute([$transactionId, $status, $invoiceId, $userId]);
        if ($transactionId !== null) {
            $updateTransaction = $pdo->prepare(
                "UPDATE transactions SET reconcile_status = 'Matched'
                 WHERE transaction_id = ? AND user_id = ?"
            );
            $updateTransaction->execute([$transactionId, $userId]);
        }
        $pdo->commit();
        audit_log($pdo, $userId, 'reconcile', 'invoice', (string)$invoiceId, [
            'transaction_id' => $transactionId,
            'status' => $status,
        ]);
        json_response(['success' => true, 'status' => $status]);
    }

    if ($action === 'update') {
        $transactionId = filter_var($input['transaction_id'] ?? null, FILTER_VALIDATE_INT);
        if (!$transactionId || $transactionId < 1) {
            json_response(['error' => 'Mã giao dịch không hợp lệ.'], 400);
        }
        $date = is_string($input['transaction_date'] ?? null) ? trim((string)$input['transaction_date']) : '';
        $type = $input['transaction_type'] ?? '';
        $amount = parse_money_amount($input['amount'] ?? null, false);
        $description = is_string($input['description'] ?? null) ? trim((string)$input['description']) : '';
        $category = is_string($input['category'] ?? null) ? trim((string)$input['category']) : '';
        if (!is_valid_date($date) || !in_array($type, ['Thu', 'Chi'], true) || $amount === null ||
            $description === '' || mb_strlen($description) > 255 || mb_strlen($category) > 100) {
            json_response(['error' => 'Dữ liệu giao dịch cập nhật không hợp lệ.'], 400);
        }

        $existingStmt = $pdo->prepare(
            'SELECT transaction_type, wallet_id FROM transactions WHERE transaction_id = ? AND user_id = ?'
        );
        $existingStmt->execute([$transactionId, $userId]);
        $existing = $existingStmt->fetch();
        if (!$existing) {
            json_response(['error' => 'Không tìm thấy giao dịch.'], 404);
        }
        if ($existing['transaction_type'] === 'Transfer') {
            json_response(['error' => 'Không thể chuyển đổi giao dịch chuyển tiền nội bộ thành Thu/Chi. Hãy xóa và tạo lại nếu cần.'], 400);
        }

        $existingWalletId = $existing['wallet_id'] === null ? null : (int)$existing['wallet_id'];
        $walletId = array_key_exists('wallet_id', $input)
            ? resolve_user_wallet($pdo, $userId, $input['wallet_id'], $existingWalletId)
            : $existingWalletId;

        $categoryResult = category_result_for($pdo, $userId, $category, $type, $description);

        $pdo->beginTransaction();
        if ($existing['transaction_type'] === 'Chi' && $type === 'Thu') {
            $pdo->prepare(
                "UPDATE invoices SET matched_tx_id = NULL, status = 'Unmatched'
                 WHERE matched_tx_id = ? AND user_id = ?"
            )->execute([$transactionId, $userId]);
            $pdo->prepare(
                "UPDATE transactions SET reconcile_status = 'Unmatched' WHERE transaction_id = ? AND user_id = ?"
            )->execute([$transactionId, $userId]);
            $pdo->prepare(
                'DELETE FROM anomaly_alerts WHERE transaction_id = ? AND user_id = ?'
            )->execute([$transactionId, $userId]);
        } else {
            $pdo->prepare(
                "DELETE FROM anomaly_alerts WHERE transaction_id = ? AND user_id = ? AND feedback = 'pending'"
            )->execute([$transactionId, $userId]);
        }
        $stmt = $pdo->prepare(
            'UPDATE transactions
             SET wallet_id = ?, category_id = ?, transaction_type = ?, transaction_date = ?, amount = ?, description = ?,
                 category_confidence = ?, category_explanation = ?, category_source = ?
             WHERE transaction_id = ? AND user_id = ?'
        );
        $stmt->execute([
            $walletId,
            $categoryResult['category_id'],
            $type,
            $date,
            $amount,
            $description,
            $categoryResult['confidence'],
            $categoryResult['explanation'],
            $categoryResult['source'],
            $transactionId,
            $userId,
        ]);
        if (array_key_exists('tag_ids', $input)) {
            $tagIds = resolve_user_tag_ids($pdo, $userId, $input['tag_ids']);
            sync_transaction_tags($pdo, (int)$transactionId, $tagIds);
        }
        $pdo->commit();

        audit_log($pdo, $userId, 'update', 'transaction', (string)$transactionId, [
            'type' => $type,
            'amount' => $amount,
        ]);
        json_response(['success' => true]);
    }

    if ($action !== 'add') {
        json_response(['error' => 'Thao tác không được hỗ trợ.'], 400);
    }

    $dateValue = $input['transaction_date'] ?? '';
    $date = is_string($dateValue) ? trim($dateValue) : '';
    $amount = parse_money_amount($input['amount'] ?? null, false);
    $type = $input['transaction_type'] ?? '';
    $descriptionValue = $input['description'] ?? '';
    $categoryValue = $input['category'] ?? '';
    $description = is_string($descriptionValue) ? trim($descriptionValue) : '';
    $category = is_string($categoryValue) ? trim($categoryValue) : '';

    if (!is_valid_date($date)) {
        json_response(['error' => 'Ngày giao dịch phải có định dạng YYYY-MM-DD hợp lệ.'], 400);
    }
    if (!is_string($type) || !in_array($type, ['Thu', 'Chi'], true) || $amount === null) {
        json_response(['error' => 'Loại giao dịch hoặc số tiền không hợp lệ (1 – 999.999.999.999.999 đ).'], 400);
    }
    if (($descriptionValue !== null && !is_string($descriptionValue)) ||
        ($categoryValue !== null && !is_string($categoryValue)) ||
        $description === '' || mb_strlen($description) > 255 || mb_strlen($category) > 100) {
        json_response(['error' => 'Vui lòng nhập mô tả và danh mục hợp lệ.'], 400);
    }

    $walletId = resolve_user_wallet($pdo, $userId, $input['wallet_id'] ?? null);
    $categoryResult = category_result_for($pdo, $userId, $category, $type, $description);
    $tagIds = resolve_user_tag_ids($pdo, $userId, $input['tag_ids'] ?? []);

    $pdo->beginTransaction();
    try {
        lock_wallet_rows_for_update($pdo, $userId, [$walletId]);
        $stmt = $pdo->prepare(
            'INSERT INTO transactions
               (user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description,
                category_confidence, category_explanation, category_source)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $userId,
            $walletId,
            $categoryResult['category_id'],
            $type,
            $date,
            $amount,
            $description,
            $categoryResult['confidence'],
            $categoryResult['explanation'],
            $categoryResult['source'],
        ]);
        $transactionId = (int)$pdo->lastInsertId();
        if ($tagIds) {
            sync_transaction_tags($pdo, $transactionId, $tagIds);
        }
        $pdo->commit();
    } catch (PDOException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
    audit_log($pdo, $userId, 'create', 'transaction', (string)$transactionId, [
        'type' => $type,
        'amount' => $amount,
    ]);
    json_response(['success' => true, 'transaction_id' => $transactionId], 201);
}

if ($method === 'DELETE') {
    $input = request_json();
    $transactionId = filter_var($input['transaction_id'] ?? $_GET['id'] ?? null, FILTER_VALIDATE_INT);
    if (!$transactionId || $transactionId < 1) {
        json_response(['error' => 'Mã giao dịch không hợp lệ.'], 400);
    }

    $pdo->beginTransaction();
    try {
        $txStmt = $pdo->prepare(
            'SELECT transaction_type, wallet_id, counter_wallet_id
             FROM transactions
             WHERE transaction_id = ? AND user_id = ?
             FOR UPDATE'
        );
        $txStmt->execute([$transactionId, $userId]);
        $tx = $txStmt->fetch();
        if (!$tx) {
            $pdo->rollBack();
            json_response(['error' => 'Không tìm thấy giao dịch.'], 404);
        }

        $walletIds = [];
        if ($tx['wallet_id'] !== null) {
            $walletIds[] = (int)$tx['wallet_id'];
        }
        if ($tx['counter_wallet_id'] !== null) {
            $walletIds[] = (int)$tx['counter_wallet_id'];
        }
        lock_wallet_rows_for_update($pdo, $userId, $walletIds);

        $releaseInvoices = $pdo->prepare(
            "UPDATE invoices SET matched_tx_id = NULL, status = 'Unmatched'
             WHERE matched_tx_id = ? AND user_id = ?"
        );
        $releaseInvoices->execute([$transactionId, $userId]);
        $stmt = $pdo->prepare('DELETE FROM transactions WHERE transaction_id = ? AND user_id = ?');
        $stmt->execute([$transactionId, $userId]);
        if ($stmt->rowCount() === 0) {
            $pdo->rollBack();
            json_response(['error' => 'Không tìm thấy giao dịch.'], 404);
        }
        $pdo->commit();
    } catch (PDOException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
    audit_log($pdo, $userId, 'delete', 'transaction', (string)$transactionId);
    json_response(['success' => true]);
}

header('Allow: GET, POST, DELETE');
json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
