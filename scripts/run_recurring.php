<?php
declare(strict_types=1);

/**
 * CLI job ghi nhận tự động các khoản chi định kỳ đến hạn cho cron / Task Scheduler.
 *
 * Cách dùng:
 *   php scripts/run_recurring.php
 *   php scripts/run_recurring.php --dry-run
 *   php scripts/run_recurring.php --date=2026-12-25 --user-id=2
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/../api/recurring_service.php';

$dryRun = false;
$asOfDate = date('Y-m-d');
$onlyUserId = null;

foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--dry-run') {
        $dryRun = true;
    } elseif (str_starts_with($arg, '--date=')) {
        $asOfDate = trim(substr($arg, 7));
    } elseif (str_starts_with($arg, '--user-id=')) {
        $parsedId = filter_var(substr($arg, 10), FILTER_VALIDATE_INT);
        if (!$parsedId || $parsedId < 1) {
            fwrite(STDERR, "Giá trị --user-id không hợp lệ.\n");
            exit(2);
        }
        $onlyUserId = (int)$parsedId;
    } elseif ($arg === '--help' || $arg === '-h') {
        echo "Cách dùng: php scripts/run_recurring.php [--dry-run] [--date=YYYY-MM-DD] [--user-id=ID]\n";
        exit(0);
    } else {
        fwrite(STDERR, "Tham số không hỗ trợ: {$arg}\n");
        exit(2);
    }
}

$parsedDate = DateTimeImmutable::createFromFormat('!Y-m-d', $asOfDate);
if (!$parsedDate || $parsedDate->format('Y-m-d') !== $asOfDate) {
    fwrite(STDERR, "Tham số --date phải có định dạng YYYY-MM-DD hợp lệ.\n");
    exit(2);
}

try {
    if (!isset($pdo) || !($pdo instanceof PDO)) {
        throw new RuntimeException('Không thể khởi tạo kết nối CSDL.');
    }
    if ($onlyUserId !== null) {
        $userIds = [$onlyUserId];
    } else {
        $stmt = $pdo->prepare(
            'SELECT DISTINCT rr.user_id
             FROM recurring_rules rr
             JOIN users u ON u.user_id = rr.user_id
             WHERE u.is_active = TRUE AND rr.is_active = TRUE AND rr.next_run_date <= ?
             ORDER BY rr.user_id ASC'
        );
        $stmt->execute([$asOfDate]);
        $userIds = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    $totals = [
        'as_of_date' => $asOfDate,
        'dry_run' => $dryRun,
        'users_processed' => 0,
        'processed_rules' => 0,
        'created_count' => 0,
        'skipped_duplicates' => 0,
        'deactivated_rules' => 0,
        'details' => [],
    ];

    $auditStmt = $pdo->prepare(
        'INSERT INTO audit_logs(user_id, action, entity_type, entity_id, details, ip_address)
         VALUES(?, ?, ?, ?, ?, ?)'
    );

    foreach ($userIds as $uid) {
        $res = execute_recurring_rules($pdo, $uid, [
            'as_of_date' => $asOfDate,
            'dry_run' => $dryRun,
        ]);
        $totals['users_processed']++;
        $totals['processed_rules'] += $res['processed_rules'];
        $totals['created_count'] += $res['created_count'];
        $totals['skipped_duplicates'] += $res['skipped_duplicates'];
        $totals['deactivated_rules'] += $res['deactivated_rules'];
        $totals['details'][] = [
            'user_id' => $uid,
            'processed_rules' => $res['processed_rules'],
            'created_count' => $res['created_count'],
            'skipped_duplicates' => $res['skipped_duplicates'],
        ];

        if (!$dryRun && ($res['created_count'] > 0 || $res['processed_rules'] > 0)) {
            $auditStmt->execute([
                $uid,
                'execute_recurring_job',
                'recurring',
                null,
                json_encode([
                    'as_of_date' => $asOfDate,
                    'processed_rules' => $res['processed_rules'],
                    'created_count' => $res['created_count'],
                    'skipped_duplicates' => $res['skipped_duplicates'],
                ], JSON_UNESCAPED_UNICODE),
                'cli',
            ]);
        }
    }

    echo json_encode($totals, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $exception) {
    fwrite(STDERR, 'Lỗi chạy recurring job: ' . $exception->getMessage() . PHP_EOL);
    exit(1);
}
