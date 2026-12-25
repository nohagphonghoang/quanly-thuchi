<?php
declare(strict_types=1);

/**
 * Script khôi phục (restore) MySQL FinGuard từ bản backup .sql.gz có xác minh SHA-256 & log.
 *
 * Cách dùng:
 *   php scripts/restore_db.php --file=backups/finguard_quanly_thuchi_20261225_220000.sql.gz --confirm
 *   php scripts/restore_db.php --file=backups/xxx.sql.gz --target-db=quanly_thuchi_drill --create-db --verify-counts --confirm
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

date_default_timezone_set(getenv('APP_TIMEZONE') ?: 'Asia/Ho_Chi_Minh');
require_once __DIR__ . '/backup_lib.php';

$file = '';
$targetDb = null;
$createDb = false;
$confirm = false;
$skipChecksum = false;
$verifyCounts = false;
$logDir = backup_default_dir();

foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--file=')) {
        $file = trim(substr($arg, 7));
    } elseif (str_starts_with($arg, '--target-db=')) {
        $targetDb = trim(substr($arg, 12));
    } elseif (str_starts_with($arg, '--log-dir=')) {
        $logDir = rtrim(trim(substr($arg, 10)), "/\\");
    } elseif ($arg === '--create-db') {
        $createDb = true;
    } elseif ($arg === '--confirm') {
        $confirm = true;
    } elseif ($arg === '--skip-checksum') {
        $skipChecksum = true;
    } elseif ($arg === '--verify-counts') {
        $verifyCounts = true;
    } elseif ($arg === '--help' || $arg === '-h') {
        echo "Cách dùng:\n";
        echo "  php scripts/restore_db.php --file=PATH_TO_SQL_GZ [--target-db=NAME] [--create-db] [--verify-counts] [--skip-checksum] --confirm\n";
        exit(0);
    } else {
        fwrite(STDERR, "Tham số không hỗ trợ: {$arg}\n");
        exit(2);
    }
}

$logFile = $logDir . DIRECTORY_SEPARATOR . 'restore.log';

if ($file === '') {
    fwrite(STDERR, "Thiếu tham số bắt buộc --file=PATH_TO_SQL_GZ\n");
    exit(2);
}
if (!$confirm) {
    fwrite(STDERR, "Từ chối chạy restore vì thiếu cờ an toàn --confirm (tránh ghi đè nhầm CSDL).\n");
    exit(2);
}

function restore_via_mysql_cli(string $binary, array $cfg, string $targetDb, string $gzPath): void
{
    $cmd = [
        $binary,
        '--host=' . $cfg['host'],
        '--port=' . $cfg['port'],
        '--user=' . $cfg['user'],
        '--default-character-set=' . $cfg['charset'],
        $targetDb,
    ];

    $env = $_ENV;
    foreach (getenv() ?: [] as $k => $v) {
        $env[$k] = $v;
    }
    if ($cfg['pass'] !== '') {
        $env['MYSQL_PWD'] = $cfg['pass'];
    }

    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];

    $proc = proc_open($cmd, $descriptors, $pipes, null, $env);
    if (!is_resource($proc)) {
        throw new RuntimeException('Không thể khởi chạy mysql client.');
    }

    $gz = gzopen($gzPath, 'rb');
    if ($gz === false) {
        fclose($pipes[0]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($proc);
        throw new RuntimeException("Không thể mở file backup để giải nén: {$gzPath}");
    }

    try {
        while (!gzeof($gz)) {
            $chunk = gzread($gz, 65536);
            if ($chunk === false) {
                break;
            }
            if ($chunk !== '') {
                $written = fwrite($pipes[0], $chunk);
                if ($written === false) {
                    break;
                }
            }
        }
    } finally {
        gzclose($gz);
        fclose($pipes[0]);
    }

    $stdout = stream_get_contents($pipes[1]) ?: '';
    $stderr = stream_get_contents($pipes[2]) ?: '';
    fclose($pipes[1]);
    fclose($pipes[2]);

    $exitCode = proc_close($proc);
    if ($exitCode !== 0) {
        throw new RuntimeException('mysql restore thất bại (exit ' . $exitCode . '): ' . trim($stderr . ' ' . $stdout));
    }
}

try {
    $cfg = backup_db_config();
    $dbName = $targetDb !== null && $targetDb !== '' ? $targetDb : $cfg['name'];
    backup_validate_db_name($dbName);

    $verification = backup_verify_archive($file);
    if (!$skipChecksum && !$verification['checksum_verified']) {
        throw new RuntimeException('Không tìm thấy file .sha256 đi kèm để xác minh toàn vẹn (dùng --skip-checksum nếu cố tình bỏ qua).');
    }

    $mysqlBin = backup_find_mysql_binary('mysql');
    if ($mysqlBin === null) {
        throw new RuntimeException('Không tìm thấy mysql CLI để chạy restore (hãy cài mysql-client hoặc đặt MYSQL_BIN).');
    }

    if ($createDb) {
        $adminPdo = backup_create_pdo($cfg, '');
        $safeDb = str_replace('`', '``', $dbName);
        $adminPdo->exec("CREATE DATABASE IF NOT EXISTS `{$safeDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    }

    $startedAt = microtime(true);
    restore_via_mysql_cli($mysqlBin, $cfg, $dbName, $file);
    $durationSec = round(microtime(true) - $startedAt, 3);

    $restoredPdo = backup_create_pdo($cfg, $dbName);
    $restoredCounts = backup_collect_table_counts($restoredPdo, $dbName);
    $mismatches = [];

    if ($verifyCounts && is_array($verification['meta']['tables'] ?? null)) {
        $expectedTables = $verification['meta']['tables'];
        $allTableNames = array_unique(array_merge(array_keys($expectedTables), array_keys($restoredCounts)));
        sort($allTableNames);
        foreach ($allTableNames as $tbl) {
            $exp = $expectedTables[$tbl] ?? null;
            $act = $restoredCounts[$tbl] ?? null;
            if ($exp !== $act) {
                $mismatches[$tbl] = ['expected' => $exp, 'actual' => $act];
            }
        }
        if ($mismatches) {
            throw new RuntimeException('Số dòng sau restore không khớp metadata: ' . json_encode($mismatches, JSON_UNESCAPED_UNICODE));
        }
    }

    backup_write_log($logFile, 'info', 'restore_completed', [
        'target_db' => $dbName,
        'file' => basename($file),
        'sha256' => $verification['sha256'],
        'table_count' => count($restoredCounts),
        'total_rows' => array_sum($restoredCounts),
        'counts_verified' => $verifyCounts,
        'duration_seconds' => $durationSec,
    ]);

    echo json_encode([
        'status' => 'ok',
        'target_db' => $dbName,
        'file' => $file,
        'duration_seconds' => $durationSec,
        'table_count' => count($restoredCounts),
        'total_rows' => array_sum($restoredCounts),
        'counts_verified' => $verifyCounts,
        'tables' => $restoredCounts,
    ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $exception) {
    backup_write_log($logFile, 'error', 'restore_failed', [
        'target_db' => $targetDb ?? ($cfg['name'] ?? ''),
        'file' => basename($file),
        'error' => $exception->getMessage(),
    ]);
    fwrite(STDERR, 'Restore thất bại: ' . $exception->getMessage() . PHP_EOL);
    exit(1);
}
