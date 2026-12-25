<?php
declare(strict_types=1);

/**
 * Kiểm thử Giai đoạn 6 (live MySQL):
 * 1. Backup bằng mysqldump + gzip + SHA-256 + metadata + backup.log.
 * 2. Backup verification + phát hiện giả mạo file (checksum mismatch).
 * 3. Restore guard (chặn khi thiếu --confirm) + Restore drill trên DB tạm (đối chiếu 100% số dòng từng bảng).
 * 4. Backup fallback bằng PDO (kể cả generated column) + restore drill.
 * 5. Chính sách retention (giữ min_keep, xóa file quá hạn kèm .sha256 & .meta.json).
 * 6. Chặn database/seed.php khi APP_ENV=production & kiểm thử scripts/init_production.php trên DB tạm sạch.
 */

require_once __DIR__ . '/../scripts/backup_lib.php';

function assert_ok(bool $cond, string $label): void
{
    if (!$cond) {
        fwrite(STDERR, "[FAIL] {$label}\n");
        exit(1);
    }
    echo "[PASS] {$label}\n";
}

function run_php_cli(string $scriptPath, array $args = [], array $extraEnv = []): array
{
    $cmd = array_merge([PHP_BINARY, $scriptPath], $args);
    $env = $_ENV;
    foreach (getenv() ?: [] as $k => $v) {
        $env[$k] = $v;
    }
    foreach ($extraEnv as $k => $v) {
        $env[$k] = $v;
    }
    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];
    $proc = proc_open($cmd, $descriptors, $pipes, dirname(__DIR__), $env);
    if (!is_resource($proc)) {
        fwrite(STDERR, "[FAIL] Không thể chạy lệnh CLI: {$scriptPath}\n");
        exit(1);
    }
    fclose($pipes[0]);
    $stdout = stream_get_contents($pipes[1]) ?: '';
    $stderr = stream_get_contents($pipes[2]) ?: '';
    fclose($pipes[1]);
    fclose($pipes[2]);
    $code = proc_close($proc);
    return ['code' => $code, 'stdout' => $stdout, 'stderr' => $stderr];
}

$cfg = backup_db_config();
$adminPdo = backup_create_pdo($cfg, '');
$rand = bin2hex(random_bytes(4));
$tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'finguard_p6_' . $rand;
$drillDb1 = 'quanly_thuchi_drill_' . $rand;
$drillDb2 = 'quanly_thuchi_pdo_' . $rand;
$cleanProdDb = 'quanly_thuchi_prod_' . $rand;

register_shutdown_function(static function () use ($adminPdo, $drillDb1, $drillDb2, $cleanProdDb, $tmpDir): void {
    foreach ([$drillDb1, $drillDb2, $cleanProdDb] as $db) {
        try {
            $adminPdo->exec("DROP DATABASE IF EXISTS `{$db}`");
        } catch (Throwable $e) {
            // ignore cleanup error
        }
    }
    if (is_dir($tmpDir)) {
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($tmpDir, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $item) {
            if ($item->isDir()) {
                @rmdir($item->getPathname());
            } else {
                @unlink($item->getPathname());
            }
        }
        @rmdir($tmpDir);
    }
});

backup_ensure_dir($tmpDir);
$backupScript = realpath(__DIR__ . '/../scripts/backup_db.php');
$restoreScript = realpath(__DIR__ . '/../scripts/restore_db.php');
$seedScript = realpath(__DIR__ . '/../database/seed.php');
$initProdScript = realpath(__DIR__ . '/../scripts/init_production.php');

// 1. Backup thật bằng mysqldump (auto-detect)
$b1 = run_php_cli($backupScript, ["--dir={$tmpDir}", '--method=mysqldump']);
assert_ok($b1['code'] === 0, 'Backup mysqldump thành công (exit 0)');
$b1Json = json_decode($b1['stdout'], true);
assert_ok(
    is_array($b1Json)
    && ($b1Json['status'] ?? '') === 'ok'
    && ($b1Json['meta']['method'] ?? '') === 'mysqldump'
    && ($b1Json['verification']['checksum_verified'] ?? false) === true,
    'Backup mysqldump tạo đủ archive, SHA-256, metadata và tự verify PASS'
);
$archive1 = (string)$b1Json['file'];
assert_ok(is_file($archive1) && is_file($archive1 . '.sha256') && is_file($b1Json['meta_file']), 'Tồn tại đủ 3 tệp .sql.gz, .sha256, .meta.json');
assert_ok(is_file($tmpDir . DIRECTORY_SEPARATOR . 'backup.log'), 'Ghi nhận backup.log');

// 2. Verify độc lập & phát hiện giả mạo (tamper detection)
$v1 = run_php_cli($backupScript, ["--dir={$tmpDir}", "--verify={$archive1}"]);
assert_ok($v1['code'] === 0, 'Chạy --verify độc lập PASS');

$tamperedPath = $tmpDir . DIRECTORY_SEPARATOR . 'tampered.sql.gz';
copy($archive1, $tamperedPath);
copy($archive1 . '.sha256', $tamperedPath . '.sha256');
file_put_contents($tamperedPath, 'X', FILE_APPEND);
$vTamper = run_php_cli($backupScript, ["--dir={$tmpDir}", "--verify={$tamperedPath}"]);
assert_ok($vTamper['code'] !== 0 && str_contains($vTamper['stderr'], 'SHA-256'), 'Phát hiện và chặn file backup bị sửa đổi (SHA-256 mismatch)');
@unlink($tamperedPath);
@unlink($tamperedPath . '.sha256');

// 3. Restore guard (thiếu --confirm) + Restore drill trên DB tạm
$rNoConfirm = run_php_cli($restoreScript, ["--file={$archive1}", "--target-db={$drillDb1}", "--log-dir={$tmpDir}"]);
assert_ok($rNoConfirm['code'] === 2, 'Chặn restore khi thiếu cờ --confirm (exit 2)');

$r1 = run_php_cli($restoreScript, [
    "--file={$archive1}",
    "--target-db={$drillDb1}",
    "--log-dir={$tmpDir}",
    '--create-db',
    '--verify-counts',
    '--confirm',
]);
assert_ok($r1['code'] === 0, "Restore drill trên DB tạm ({$drillDb1}) thành công (exit 0)");
$r1Json = json_decode($r1['stdout'], true);
assert_ok(
    is_array($r1Json)
    && ($r1Json['counts_verified'] ?? false) === true
    && (int)($r1Json['total_rows'] ?? -1) === (int)($b1Json['meta']['total_rows'] ?? -2),
    'Đối chiếu 100% số dòng từng bảng sau restore khớp tuyệt đối với DB gốc (' . ($r1Json['total_rows'] ?? 0) . ' dòng / ' . ($r1Json['table_count'] ?? 0) . ' bảng)'
);
assert_ok(is_file($tmpDir . DIRECTORY_SEPARATOR . 'restore.log'), 'Ghi nhận restore.log');

// 4. Backup fallback bằng PDO + Restore drill DB tạm thứ 2
$b2 = run_php_cli($backupScript, ["--dir={$tmpDir}", '--method=pdo']);
assert_ok($b2['code'] === 0, 'Backup fallback phương thức PDO thành công (exit 0)');
$b2Json = json_decode($b2['stdout'], true);
$archive2 = (string)($b2Json['file'] ?? '');
$r2 = run_php_cli($restoreScript, [
    "--file={$archive2}",
    "--target-db={$drillDb2}",
    "--log-dir={$tmpDir}",
    '--create-db',
    '--verify-counts',
    '--confirm',
]);
assert_ok($r2['code'] === 0, "Restore drill từ bản backup PDO trên DB tạm ({$drillDb2}) thành công 100%");

// 5. Chính sách Retention (giữ min_keep, xóa file cũ quá hạn kèm .sha256 & .meta.json)
$retDir = $tmpDir . DIRECTORY_SEPARATOR . 'retention_test';
backup_ensure_dir($retDir);
$oldTime = time() - (30 * 86400);
$newTime = time() - (2 * 86400);
for ($i = 1; $i <= 5; $i++) {
    $f = $retDir . DIRECTORY_SEPARATOR . sprintf('finguard_test_2026010%d_020000.sql.gz', $i);
    file_put_contents($f, 'dummy');
    file_put_contents($f . '.sha256', 'dummy');
    file_put_contents(preg_replace('/\.sql\.gz$/', '.meta.json', $f), '{}');
    $mtime = $i <= 3 ? $oldTime + ($i * 60) : $newTime + ($i * 60);
    touch($f, $mtime);
}
$retRes = backup_apply_retention($retDir, 14, 3);
assert_ok(
    $retRes['kept_count'] === 3 && $retRes['deleted_count'] === 2,
    'Retention policy giữ đúng 3 bản (2 mới + 1 min_keep) và xóa 2 bản quá hạn 14 ngày'
);
$remainingSidecars = glob($retDir . DIRECTORY_SEPARATOR . '*.sha256') ?: [];
assert_ok(count($remainingSidecars) === 3, 'Retention xóa đồng bộ cả file sidecar .sha256 và .meta.json');

// 6. Production seed guard & init_production.php trên DB tạm sạch
$seedBlocked = run_php_cli($seedScript, [], ['APP_ENV' => 'production']);
assert_ok(
    $seedBlocked['code'] !== 0 && str_contains($seedBlocked['stderr'], 'APP_ENV=production'),
    'database/seed.php bị chặn cứng khi APP_ENV=production'
);

// Tạo DB tạm sạch chỉ nạp schema.sql (không có demo accounts)
$adminPdo->exec("CREATE DATABASE `{$cleanProdDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$mysqlBin = backup_find_mysql_binary('mysql');
assert_ok($mysqlBin !== null, 'Tìm thấy mysql CLI để nạp schema.sql vào DB production tạm');
$schemaSql = (string)file_get_contents(realpath(__DIR__ . '/../database/schema.sql'));
$schemaSql = preg_replace('/^\s*(CREATE\s+DATABASE|USE)\b.*?;\s*$/im', '', $schemaSql);
$cleanPdo = backup_create_pdo($cfg, $cleanProdDb);
$cleanPdo->exec($schemaSql);

$initRes = run_php_cli($initProdScript, [], [
    'APP_ENV' => 'production',
    'DB_NAME' => $cleanProdDb,
    'INIT_ADMIN_EMAIL' => 'ops@finguard.local',
    'INIT_ADMIN_PASSWORD' => 'StrongProdPass!2026',
    'INIT_ADMIN_NAME' => 'FinGuard Ops Admin',
]);
assert_ok($initRes['code'] === 0, 'scripts/init_production.php khởi tạo DB production sạch thành công');
$initJson = json_decode($initRes['stdout'], true);
assert_ok(
    ($initJson['roles_ensured'] ?? 0) === 2
    && ($initJson['system_categories_ensured'] ?? 0) === 13
    && ($initJson['admin_created'] ?? false) === true
    && ($initJson['demo_accounts_detected'] ?? -1) === 0,
    'DB production sạch có đủ 2 roles, 13 danh mục chuẩn, 1 admin production và 0 tài khoản @demo.vn'
);

$checkProd = run_php_cli($initProdScript, ['--check-only'], [
    'APP_ENV' => 'production',
    'DB_NAME' => $cleanProdDb,
    'DB_PASS' => $cfg['pass'] !== '' ? $cfg['pass'] : '',
]);
$checkJson = json_decode($checkProd['stdout'], true);
assert_ok(is_array($checkJson) && ($checkJson['demo_account_count'] ?? -1) === 0, 'init_production.php --check-only xác nhận 0 tài khoản demo');

echo "\nTất cả kịch bản Backup, Restore Drill, Retention & Production Guard (Giai đoạn 6) đều PASS.\n";
