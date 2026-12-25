<?php
declare(strict_types=1);

/**
 * Script sao lưu MySQL FinGuard có nén gzip, checksum SHA-256, metadata, retention và logging.
 *
 * Cách dùng:
 *   php scripts/backup_db.php
 *   php scripts/backup_db.php --dir=backups --retention-days=14 --min-keep=5
 *   php scripts/backup_db.php --verify=backups/finguard_20261225_220000.sql.gz
 *   php scripts/backup_db.php --method=pdo
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

date_default_timezone_set(getenv('APP_TIMEZONE') ?: 'Asia/Ho_Chi_Minh');
require_once __DIR__ . '/backup_lib.php';

$backupDir = backup_default_dir();
$retentionDays = max(1, (int)(getenv('BACKUP_RETENTION_DAYS') ?: 14));
$minKeep = max(1, (int)(getenv('BACKUP_RETENTION_MIN_KEEP') ?: 5));
$verifyTarget = null;
$methodOpt = 'auto'; // auto | mysqldump | pdo
$dbOverride = null;

foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--dir=')) {
        $backupDir = rtrim(trim(substr($arg, 6)), "/\\");
    } elseif (str_starts_with($arg, '--retention-days=')) {
        $retentionDays = max(1, (int)substr($arg, 17));
    } elseif (str_starts_with($arg, '--min-keep=')) {
        $minKeep = max(1, (int)substr($arg, 11));
    } elseif (str_starts_with($arg, '--verify=')) {
        $verifyTarget = trim(substr($arg, 9));
    } elseif (str_starts_with($arg, '--method=')) {
        $methodOpt = strtolower(trim(substr($arg, 9)));
    } elseif (str_starts_with($arg, '--db=')) {
        $dbOverride = trim(substr($arg, 5));
    } elseif ($arg === '--help' || $arg === '-h') {
        echo "Cách dùng:\n";
        echo "  php scripts/backup_db.php [--dir=PATH] [--db=NAME] [--retention-days=14] [--min-keep=5] [--method=auto|mysqldump|pdo]\n";
        echo "  php scripts/backup_db.php --verify=PATH_TO_SQL_GZ\n";
        exit(0);
    } else {
        fwrite(STDERR, "Tham số không hỗ trợ: {$arg}\n");
        exit(2);
    }
}

$logFile = $backupDir . DIRECTORY_SEPARATOR . 'backup.log';

try {
    if ($verifyTarget !== null) {
        $verified = backup_verify_archive($verifyTarget);
        backup_write_log($logFile, 'info', 'backup_verified', [
            'file' => basename($verifyTarget),
            'sha256' => $verified['sha256'],
            'size_bytes' => $verified['size_bytes'],
            'checksum_verified' => $verified['checksum_verified'],
        ]);
        echo json_encode(['status' => 'verified', 'verification' => $verified], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
        exit(0);
    }

    if (!in_array($methodOpt, ['auto', 'mysqldump', 'pdo'], true)) {
        throw new InvalidArgumentException("Phương thức --method không hợp lệ: {$methodOpt}");
    }

    $cfg = backup_db_config();
    $dbName = $dbOverride !== null && $dbOverride !== '' ? $dbOverride : $cfg['name'];
    backup_validate_db_name($dbName);
    backup_ensure_dir($backupDir);

    $pdo = backup_create_pdo($cfg, $dbName);
    $tableCounts = backup_collect_table_counts($pdo, $dbName);

    $timestamp = date('Ymd_His');
    $baseName = "finguard_{$dbName}_{$timestamp}";
    $gzPath = $backupDir . DIRECTORY_SEPARATOR . $baseName . '.sql.gz';
    $shaPath = $gzPath . '.sha256';
    $metaPath = $backupDir . DIRECTORY_SEPARATOR . $baseName . '.meta.json';

    $mysqldumpBin = $methodOpt === 'pdo' ? null : backup_find_mysql_binary('mysqldump');
    if ($methodOpt === 'mysqldump' && $mysqldumpBin === null) {
        throw new RuntimeException('Không tìm thấy mysqldump trên hệ thống.');
    }

    $usedMethod = 'pdo';
    $startedAt = microtime(true);
    if ($mysqldumpBin !== null) {
        backup_dump_via_mysqldump($mysqldumpBin, $cfg, $dbName, $gzPath);
        $usedMethod = 'mysqldump';
    } else {
        backup_dump_via_pdo($pdo, $dbName, $gzPath);
    }
    $durationSec = round(microtime(true) - $startedAt, 3);

    $sha256 = hash_file('sha256', $gzPath);
    if ($sha256 === false) {
        throw new RuntimeException('Không thể tạo checksum SHA-256 cho bản backup.');
    }
    file_put_contents($shaPath, "{$sha256}  " . basename($gzPath) . PHP_EOL);

    $meta = [
        'database' => $dbName,
        'host' => $cfg['host'],
        'port' => $cfg['port'],
        'created_at' => date('c'),
        'method' => $usedMethod,
        'duration_seconds' => $durationSec,
        'archive_file' => basename($gzPath),
        'size_bytes' => filesize($gzPath),
        'sha256' => $sha256,
        'table_count' => count($tableCounts),
        'total_rows' => array_sum($tableCounts),
        'tables' => $tableCounts,
    ];
    file_put_contents($metaPath, json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL);

    // Tự động verify ngay sau khi tạo backup
    $verification = backup_verify_archive($gzPath);
    $retention = backup_apply_retention($backupDir, $retentionDays, $minKeep);

    backup_write_log($logFile, 'info', 'backup_created', [
        'database' => $dbName,
        'file' => basename($gzPath),
        'method' => $usedMethod,
        'size_bytes' => $meta['size_bytes'],
        'total_rows' => $meta['total_rows'],
        'sha256' => $sha256,
        'duration_seconds' => $durationSec,
        'retention_deleted' => $retention['deleted_count'],
    ]);

    echo json_encode([
        'status' => 'ok',
        'file' => $gzPath,
        'sha256_file' => $shaPath,
        'meta_file' => $metaPath,
        'meta' => $meta,
        'verification' => [
            'checksum_verified' => $verification['checksum_verified'],
            'uncompressed_bytes' => $verification['uncompressed_bytes'],
            'core_tables_verified' => $verification['core_tables_verified'],
        ],
        'retention' => $retention,
    ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $exception) {
    backup_write_log($logFile, 'error', 'backup_failed', [
        'error' => $exception->getMessage(),
    ]);
    fwrite(STDERR, 'Backup thất bại: ' . $exception->getMessage() . PHP_EOL);
    exit(1);
}
