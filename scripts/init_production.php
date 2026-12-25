<?php
declare(strict_types=1);

/**
 * Khởi tạo dữ liệu nền sạch cho môi trường PRODUCTION (không có tài khoản/mật khẩu demo).
 *
 * Chỉ tạo:
 *  - Bảng roles ('admin', 'user')
 *  - 13 danh mục chuẩn hệ thống (categories với user_id IS NULL)
 *  - Tùy chọn 1 tài khoản admin ban đầu từ biến môi trường:
 *      INIT_ADMIN_EMAIL, INIT_ADMIN_PASSWORD (>= 12 ký tự, không dùng @demo.vn / Demo123!), INIT_ADMIN_NAME
 *
 * Cách dùng:
 *   php scripts/init_production.php
 *   php scripts/init_production.php --check-only
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Forbidden: CLI only.');
}

require_once __DIR__ . '/../config/db.php';

$checkOnly = in_array('--check-only', array_slice($argv, 1), true);

/** @var PDO $pdo */
$demoUsers = $pdo->query("SELECT user_id, email FROM users WHERE email LIKE '%@demo.vn'")->fetchAll();

if ($checkOnly) {
    $appEnv = strtolower(trim((string)(getenv('APP_ENV') ?: 'development')));
    $issues = [];
    if ($appEnv !== 'production') {
        $issues[] = "APP_ENV hiện là '{$appEnv}' (khuyến nghị đặt APP_ENV=production trên server thật).";
    }
    if ((string)(getenv('DB_PASS') ?: '') === '') {
        $issues[] = 'DB_PASS đang để trống.';
    }
    if ($demoUsers) {
        $issues[] = 'Phát hiện ' . count($demoUsers) . ' tài khoản @demo.vn trong CSDL: '
            . implode(', ', array_column($demoUsers, 'email'));
    }
    echo json_encode([
        'mode' => 'check_only',
        'ready_for_production' => empty($issues),
        'demo_account_count' => count($demoUsers),
        'issues' => $issues,
    ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(empty($issues) ? 0 : 1);
}

$pdo->beginTransaction();
try {
    $pdo->exec(
        "INSERT INTO roles(name, description)
         VALUES ('admin', 'Quản lý hệ thống'), ('user', 'Người dùng')
         ON DUPLICATE KEY UPDATE description = VALUES(description)"
    );
    $adminRoleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'admin'")->fetchColumn();

    $systemCategories = [
        ['Lương', 'Thu'], ['Thưởng', 'Thu'], ['Freelance', 'Thu'], ['Nhà ở', 'Chi'],
        ['Điện nước', 'Chi'], ['Internet', 'Chi'], ['Ăn uống', 'Chi'], ['Đi lại', 'Chi'],
        ['Mua sắm', 'Chi'], ['Giải trí', 'Chi'], ['Y tế', 'Chi'], ['Giáo dục', 'Chi'],
        ['Khác', 'Chung'],
    ];
    $insertCat = $pdo->prepare(
        'INSERT INTO categories(user_id, parent_id, name, category_type, is_system)
         VALUES(NULL, NULL, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE category_type = VALUES(category_type), is_system = TRUE'
    );
    foreach ($systemCategories as [$name, $type]) {
        $insertCat->execute([$name, $type]);
    }

    $adminCreated = false;
    $adminEmail = mb_strtolower(trim((string)(getenv('INIT_ADMIN_EMAIL') ?: '')));
    $adminPassword = (string)(getenv('INIT_ADMIN_PASSWORD') ?: '');
    $adminName = trim((string)(getenv('INIT_ADMIN_NAME') ?: 'System Administrator'));

    if ($adminEmail !== '' || $adminPassword !== '') {
        if (!filter_var($adminEmail, FILTER_VALIDATE_EMAIL) || str_ends_with($adminEmail, '@demo.vn')) {
            throw new RuntimeException('INIT_ADMIN_EMAIL không hợp lệ hoặc đang dùng miền @demo.vn.');
        }
        if (mb_strlen($adminPassword) < 12 || $adminPassword === 'Demo123!') {
            throw new RuntimeException('INIT_ADMIN_PASSWORD phải tối thiểu 12 ký tự và không được dùng mật khẩu demo.');
        }
        $exists = $pdo->prepare('SELECT user_id FROM users WHERE email = ?');
        $exists->execute([$adminEmail]);
        if (!$exists->fetchColumn()) {
            $pdo->prepare(
                'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
                 VALUES(?, ?, ?, ?, TRUE)'
            )->execute([$adminRoleId, $adminName, $adminEmail, password_hash($adminPassword, PASSWORD_DEFAULT)]);
            $adminCreated = true;
        }
    }

    $pdo->commit();
    echo json_encode([
        'status' => 'ok',
        'roles_ensured' => 2,
        'system_categories_ensured' => count($systemCategories),
        'admin_created' => $adminCreated,
        'demo_accounts_detected' => count($demoUsers),
    ], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, 'Khởi tạo production thất bại: ' . $exception->getMessage() . PHP_EOL);
    exit(1);
}
