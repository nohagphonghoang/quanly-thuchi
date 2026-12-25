<?php
declare(strict_types=1);

/**
 * Thư viện dùng chung cho backup, verify, retention và restore MySQL của FinGuard.
 * Chạy đa nền tảng (Windows / Linux / Docker), ưu tiên mysqldump/mysql CLI và có fallback PDO.
 */

function backup_db_config(): array
{
    return [
        'host' => getenv('DB_HOST') ?: '127.0.0.1',
        'port' => getenv('DB_PORT') ?: '3307',
        'name' => getenv('DB_NAME') ?: 'quanly_thuchi',
        'user' => getenv('DB_USER') ?: 'root',
        'pass' => getenv('DB_PASS') !== false ? (string)getenv('DB_PASS') : '',
        'charset' => 'utf8mb4',
    ];
}

function backup_create_pdo(array $cfg, ?string $dbName = null): PDO
{
    $targetDb = $dbName === null ? $cfg['name'] : $dbName;
    $dsn = $targetDb !== ''
        ? "mysql:host={$cfg['host']};port={$cfg['port']};dbname={$targetDb};charset={$cfg['charset']}"
        : "mysql:host={$cfg['host']};port={$cfg['port']};charset={$cfg['charset']}";

    return new PDO($dsn, $cfg['user'], $cfg['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function backup_validate_db_name(string $dbName): void
{
    if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $dbName)) {
        throw new InvalidArgumentException("Tên database không hợp lệ: {$dbName}");
    }
}

function backup_default_dir(): string
{
    $envDir = getenv('BACKUP_DIR');
    if (is_string($envDir) && trim($envDir) !== '') {
        return rtrim(trim($envDir), "/\\");
    }
    return dirname(__DIR__) . DIRECTORY_SEPARATOR . 'backups';
}

function backup_ensure_dir(string $dir): void
{
    if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
        throw new RuntimeException("Không thể tạo thư mục backup: {$dir}");
    }
}

function backup_write_log(string $logFile, string $level, string $event, array $context = []): void
{
    $dir = dirname($logFile);
    backup_ensure_dir($dir);
    $entry = [
        'timestamp' => date('c'),
        'level' => $level,
        'event' => $event,
        'context' => $context,
    ];
    file_put_contents(
        $logFile,
        json_encode($entry, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL,
        FILE_APPEND | LOCK_EX
    );
}

function backup_find_mysql_binary(string $binaryName): ?string
{
    $envKey = strtoupper($binaryName) . '_BIN';
    $fromEnv = getenv($envKey);
    if (is_string($fromEnv) && trim($fromEnv) !== '' && is_file(trim($fromEnv))) {
        return trim($fromEnv);
    }

    $ext = PHP_OS_FAMILY === 'Windows' ? '.exe' : '';
    $pathEnv = (string)(getenv('PATH') ?: '');
    foreach (explode(PATH_SEPARATOR, $pathEnv) as $dir) {
        $dir = trim($dir, " \t\n\r\0\x0B\"");
        if ($dir === '') {
            continue;
        }
        $candidate = rtrim($dir, "/\\") . DIRECTORY_SEPARATOR . $binaryName . $ext;
        if (is_file($candidate)) {
            return $candidate;
        }
    }

    if (PHP_OS_FAMILY === 'Windows') {
        $patterns = [
            'C:\\Program Files\\MySQL\\MySQL Server *\\bin\\' . $binaryName . '.exe',
            'C:\\Program Files\\MariaDB *\\bin\\' . $binaryName . '.exe',
            'C:\\xampp\\mysql\\bin\\' . $binaryName . '.exe',
            'C:\\laragon\\bin\\mysql\\*\\bin\\' . $binaryName . '.exe',
        ];
        foreach ($patterns as $pattern) {
            $matches = glob($pattern) ?: [];
            if ($matches) {
                rsort($matches);
                return $matches[0];
            }
        }
    } else {
        foreach (['/usr/bin/' . $binaryName, '/usr/local/bin/' . $binaryName] as $candidate) {
            if (is_file($candidate)) {
                return $candidate;
            }
        }
    }

    return null;
}

function backup_collect_table_counts(PDO $pdo, string $dbName): array
{
    $stmt = $pdo->prepare(
        "SELECT TABLE_NAME
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
         ORDER BY TABLE_NAME ASC"
    );
    $stmt->execute([$dbName]);
    $tables = $stmt->fetchAll(PDO::FETCH_COLUMN);

    $counts = [];
    foreach ($tables as $table) {
        $safeTable = str_replace('`', '``', (string)$table);
        $counts[(string)$table] = (int)$pdo->query("SELECT COUNT(*) FROM `{$safeTable}`")->fetchColumn();
    }
    return $counts;
}

function backup_dump_via_mysqldump(string $binary, array $cfg, string $dbName, string $gzPath): void
{
    $cmd = [
        $binary,
        '--host=' . $cfg['host'],
        '--port=' . $cfg['port'],
        '--user=' . $cfg['user'],
        '--default-character-set=' . $cfg['charset'],
        '--single-transaction',
        '--quick',
        '--routines',
        '--triggers',
        '--hex-blob',
        '--set-gtid-purged=OFF',
        $dbName,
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
        throw new RuntimeException('Không thể khởi chạy mysqldump.');
    }

    fclose($pipes[0]);
    $gz = gzopen($gzPath, 'wb6');
    if ($gz === false) {
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($proc);
        throw new RuntimeException("Không thể mở file ghi nén: {$gzPath}");
    }

    try {
        while (!feof($pipes[1])) {
            $chunk = fread($pipes[1], 65536);
            if ($chunk === false) {
                break;
            }
            if ($chunk !== '') {
                gzwrite($gz, $chunk);
            }
        }
        $stderr = stream_get_contents($pipes[2]) ?: '';
    } finally {
        fclose($pipes[1]);
        fclose($pipes[2]);
        gzclose($gz);
    }

    $exitCode = proc_close($proc);
    if ($exitCode !== 0) {
        @unlink($gzPath);
        throw new RuntimeException('mysqldump thất bại (exit ' . $exitCode . '): ' . trim($stderr));
    }
}

function backup_dump_via_pdo(PDO $pdo, string $dbName, string $gzPath): void
{
    $gz = gzopen($gzPath, 'wb6');
    if ($gz === false) {
        throw new RuntimeException("Không thể mở file ghi nén: {$gzPath}");
    }

    try {
        gzwrite($gz, "-- FinGuard PDO Backup\n");
        gzwrite($gz, '-- Database: ' . $dbName . "\n");
        gzwrite($gz, '-- Generated at: ' . date('c') . "\n\n");
        gzwrite($gz, "SET NAMES utf8mb4;\n");
        gzwrite($gz, "SET FOREIGN_KEY_CHECKS = 0;\n");
        gzwrite($gz, "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n");

        $tablesStmt = $pdo->prepare(
            "SELECT TABLE_NAME
             FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
             ORDER BY TABLE_NAME ASC"
        );
        $tablesStmt->execute([$dbName]);
        $tables = $tablesStmt->fetchAll(PDO::FETCH_COLUMN);

        foreach ($tables as $tableName) {
            $table = (string)$tableName;
            $safeTable = str_replace('`', '``', $table);
            $createRow = $pdo->query("SHOW CREATE TABLE `{$safeTable}`")->fetch();
            $createSql = $createRow['Create Table'] ?? '';

            gzwrite($gz, "DROP TABLE IF EXISTS `{$safeTable}`;\n");
            gzwrite($gz, $createSql . ";\n\n");

            // Loại bỏ các cột GENERATED (VIRTUAL/STORED) như categories.scope_user_id khi xuất INSERT
            $colStmt = $pdo->prepare(
                "SELECT COLUMN_NAME
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
                   AND (EXTRA NOT LIKE '%GENERATED%')
                 ORDER BY ORDINAL_POSITION ASC"
            );
            $colStmt->execute([$dbName, $table]);
            $columns = $colStmt->fetchAll(PDO::FETCH_COLUMN);
            if (!$columns) {
                continue;
            }

            $quotedCols = implode(', ', array_map(
                static fn(string $c): string => '`' . str_replace('`', '``', $c) . '`',
                $columns
            ));

            $dataStmt = $pdo->query("SELECT {$quotedCols} FROM `{$safeTable}`");
            $batch = [];
            while ($row = $dataStmt->fetch(PDO::FETCH_NUM)) {
                $values = array_map(
                    static fn($val): string => $val === null ? 'NULL' : $pdo->quote((string)$val),
                    $row
                );
                $batch[] = '(' . implode(', ', $values) . ')';
                if (count($batch) >= 100) {
                    gzwrite($gz, "INSERT INTO `{$safeTable}` ({$quotedCols}) VALUES\n" . implode(",\n", $batch) . ";\n");
                    $batch = [];
                }
            }
            if ($batch) {
                gzwrite($gz, "INSERT INTO `{$safeTable}` ({$quotedCols}) VALUES\n" . implode(",\n", $batch) . ";\n");
            }
            gzwrite($gz, "\n");
        }

        gzwrite($gz, "SET FOREIGN_KEY_CHECKS = 1;\n");
    } catch (Throwable $e) {
        gzclose($gz);
        @unlink($gzPath);
        throw $e;
    }

    gzclose($gz);
}

function backup_verify_archive(string $gzPath): array
{
    if (!is_file($gzPath)) {
        throw new RuntimeException("Không tìm thấy file backup: {$gzPath}");
    }

    $actualSha = hash_file('sha256', $gzPath);
    if ($actualSha === false) {
        throw new RuntimeException("Không thể tính SHA-256 cho file: {$gzPath}");
    }

    $shaFile = $gzPath . '.sha256';
    $expectedSha = null;
    if (is_file($shaFile)) {
        $shaLine = trim((string)file_get_contents($shaFile));
        $parts = preg_split('/\s+/', $shaLine);
        $expectedSha = strtolower((string)($parts[0] ?? ''));
        if ($expectedSha === '' || !hash_equals($expectedSha, strtolower($actualSha))) {
            throw new RuntimeException("Checksum SHA-256 không khớp cho {$gzPath}!");
        }
    }

    // Kiểm tra giải nén gzip và sự hiện diện của các bảng cốt lõi
    $gz = gzopen($gzPath, 'rb');
    if ($gz === false) {
        throw new RuntimeException("File gzip không hợp lệ: {$gzPath}");
    }

    $uncompressedBytes = 0;
    $requiredTables = ['users', 'roles', 'categories', 'wallets', 'transactions', 'recurring_rules', 'invoices', 'budgets', 'saving_goals'];
    $foundTables = [];
    $tail = '';
    while (!gzeof($gz)) {
        $chunk = gzread($gz, 65536);
        if ($chunk === false) {
            gzclose($gz);
            throw new RuntimeException("Lỗi đọc stream gzip (file có thể bị hỏng): {$gzPath}");
        }
        $uncompressedBytes += strlen($chunk);
        $window = $tail . $chunk;
        foreach ($requiredTables as $tbl) {
            if (!isset($foundTables[$tbl]) && stripos($window, "CREATE TABLE `{$tbl}`") !== false) {
                $foundTables[$tbl] = true;
            }
        }
        $tail = substr($window, -128);
    }
    gzclose($gz);

    $missingTables = array_values(array_diff($requiredTables, array_keys($foundTables)));
    if ($uncompressedBytes === 0 || !empty($missingTables)) {
        throw new RuntimeException(
            'Nội dung backup không đầy đủ; thiếu bảng cốt lõi: ' . implode(', ', $missingTables)
        );
    }

    $metaPath = preg_replace('/\.sql\.gz$/', '.meta.json', $gzPath);
    $meta = is_string($metaPath) && is_file($metaPath)
        ? json_decode((string)file_get_contents($metaPath), true)
        : null;

    return [
        'file' => $gzPath,
        'size_bytes' => filesize($gzPath),
        'uncompressed_bytes' => $uncompressedBytes,
        'sha256' => $actualSha,
        'checksum_verified' => $expectedSha !== null,
        'core_tables_verified' => count($foundTables),
        'meta' => is_array($meta) ? $meta : null,
    ];
}

function backup_apply_retention(string $backupDir, int $retentionDays, int $minKeep): array
{
    $files = glob(rtrim($backupDir, "/\\") . DIRECTORY_SEPARATOR . 'finguard_*.sql.gz') ?: [];
    usort($files, static fn(string $a, string $b): int => filemtime($b) <=> filemtime($a));

    $cutoff = time() - ($retentionDays * 86400);
    $kept = [];
    $deleted = [];

    foreach ($files as $index => $file) {
        $mtime = filemtime($file) ?: time();
        if ($index < $minKeep || $mtime >= $cutoff) {
            $kept[] = basename($file);
            continue;
        }
        @unlink($file);
        @unlink($file . '.sha256');
        $metaPath = preg_replace('/\.sql\.gz$/', '.meta.json', $file);
        if (is_string($metaPath) && is_file($metaPath)) {
            @unlink($metaPath);
        }
        $deleted[] = basename($file);
    }

    return [
        'retention_days' => $retentionDays,
        'min_keep' => $minKeep,
        'kept_count' => count($kept),
        'deleted_count' => count($deleted),
        'deleted_files' => $deleted,
    ];
}
