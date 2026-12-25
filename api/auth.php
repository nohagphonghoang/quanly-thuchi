<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';

if ($method === 'GET' && $action === 'session') {
    $sessionUser = current_user();
    if (!$sessionUser || !isset($sessionUser['id'])) {
        if (session_status() !== PHP_SESSION_ACTIVE) {
            session_start();
        }
        json_response([
            'authenticated' => false,
            'user' => null,
            'csrf_token' => csrf_token(),
        ], 200);
    }
    $user = require_authenticated_user(false);
    json_response([
        'authenticated' => true,
        'user' => $user,
        'permissions' => permissions_for_role($user['role']),
        'csrf_token' => csrf_token(),
    ]);
}

if ($method === 'GET' && $action === 'me') {
    $user = require_authenticated_user(false);
    json_response([
        'user' => $user,
        'permissions' => permissions_for_role($user['role']),
        'csrf_token' => csrf_token(),
    ]);
}

if ($method === 'POST' && $action === 'logout') {
    verify_origin_policy();
    $user = current_user();
    if ($user) {
        verify_csrf_token();
        audit_log($pdo, (int)$user['id'], 'logout', 'user', (string)$user['id']);
    }
    invalidate_session();
    json_response(['success' => true]);
}

if ($method === 'POST' && $action === 'login') {
    verify_csrf_token();
    $input = request_json();
    $email = is_string($input['email'] ?? null) ? mb_strtolower(trim((string)$input['email'])) : '';
    $password = is_string($input['password'] ?? null) ? (string)$input['password'] : '';
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
        json_response(['error' => 'Email hoặc mật khẩu không hợp lệ.'], 400);
    }

    $ip = client_ip();
    $emailLimit = env_positive_int('LOGIN_RATE_LIMIT_EMAIL', 10);
    $ipLimit = env_positive_int('LOGIN_RATE_LIMIT_IP', 50);
    $emailAttemptStmt = $pdo->prepare(
        "SELECT COUNT(*)
         FROM audit_logs
         WHERE action = 'login_failed'
           AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
           AND entity_id = ?"
    );
    $emailAttemptStmt->execute([$email]);
    $ipFailedCount = 0;
    if ($ip !== '') {
        $ipAttemptStmt = $pdo->prepare(
            "SELECT COUNT(*)
             FROM audit_logs
             WHERE action = 'login_failed'
               AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
               AND ip_address = ?"
        );
        $ipAttemptStmt->execute([$ip]);
        $ipFailedCount = (int)$ipAttemptStmt->fetchColumn();
    }
    // Ngưỡng riêng theo email (10 lần/15 phút) và theo IP (50 lần/15 phút) để tránh khóa nhầm khi dùng chung NAT/Reverse Proxy
    if ((int)$emailAttemptStmt->fetchColumn() >= $emailLimit || $ipFailedCount >= $ipLimit) {
        json_response(['error' => 'Bạn đã thử đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.'], 429);
    }

    $stmt = $pdo->prepare(
        'SELECT u.user_id, u.full_name, u.email, u.password_hash, u.is_active, r.name AS role
         FROM users u
         JOIN roles r ON r.role_id = u.role_id
         WHERE u.email = ?'
    );
    $stmt->execute([$email]);
    $user = $stmt->fetch();
    if (!$user || !(bool)$user['is_active'] || !password_verify($password, $user['password_hash'])) {
        audit_log($pdo, $user ? (int)$user['user_id'] : null, 'login_failed', 'user', $email, [
            'reason' => !$user ? 'not_found' : (!(bool)$user['is_active'] ? 'inactive' : 'invalid_password'),
        ]);
        json_response(['error' => 'Thông tin đăng nhập không chính xác hoặc tài khoản đã bị khóa.'], 401);
    }

    session_regenerate_id(true);
    $_SESSION['user'] = [
        'id' => (int)$user['user_id'],
        'name' => $user['full_name'],
        'email' => $user['email'],
        'role' => $user['role'],
    ];
    $_SESSION['auth_pwd_fp'] = password_session_fingerprint((string)$user['password_hash']);
    session_mark_authenticated($_SESSION, time());
    $token = csrf_token(true);
    $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE user_id = ?')->execute([$user['user_id']]);
    audit_log($pdo, (int)$user['user_id'], 'login', 'user', (string)$user['user_id']);
    json_response([
        'success' => true,
        'user' => $_SESSION['user'],
        'permissions' => permissions_for_role($user['role']),
        'csrf_token' => $token,
    ]);
}

if ($method === 'POST' && $action === 'register') {
    verify_csrf_token();
    $ip = client_ip();
    $registerIpLimit = env_positive_int('REGISTER_RATE_LIMIT_IP', 10);
    if ($ip !== '') {
        $regLimitStmt = $pdo->prepare(
            "SELECT COUNT(*)
             FROM audit_logs
             WHERE action = 'register'
               AND created_at >= DATE_SUB(NOW(), INTERVAL 60 MINUTE)
               AND ip_address = ?"
        );
        $regLimitStmt->execute([$ip]);
        if ((int)$regLimitStmt->fetchColumn() >= $registerIpLimit) {
            json_response(['error' => 'Bạn đã tạo quá nhiều tài khoản trong thời gian ngắn. Vui lòng thử lại sau.'], 429);
        }
    }

    $input = request_json();
    $name = is_string($input['full_name'] ?? null) ? trim((string)$input['full_name']) : '';
    $email = is_string($input['email'] ?? null) ? mb_strtolower(trim((string)$input['email'])) : '';
    $password = is_string($input['password'] ?? null) ? (string)$input['password'] : '';
    if (mb_strlen($name) < 2 || mb_strlen($name) > 120 ||
        !filter_var($email, FILTER_VALIDATE_EMAIL) ||
        mb_strlen($password) < 8 || mb_strlen($password) > 128) {
        json_response(['error' => 'Họ tên (2–120 ký tự), email hợp lệ và mật khẩu tối thiểu 8 ký tự là bắt buộc.'], 400);
    }
    $roleId = (int)$pdo->query("SELECT role_id FROM roles WHERE name = 'user'")->fetchColumn();
    if (!$roleId) {
        json_response(['error' => 'Hệ thống chưa khởi tạo vai trò người dùng.'], 500);
    }

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO users(role_id, full_name, email, password_hash, is_active)
             VALUES(?, ?, ?, ?, TRUE)'
        );
        $stmt->execute([$roleId, $name, $email, password_hash($password, PASSWORD_DEFAULT)]);
        $userId = (int)$pdo->lastInsertId();
        $walletStmt = $pdo->prepare(
            'INSERT INTO wallets(user_id, name, wallet_type, opening_balance, is_active) VALUES(?, ?, ?, ?, TRUE)'
        );
        $walletStmt->execute([$userId, 'Tiền mặt', 'cash', 0]);
        $walletStmt->execute([$userId, 'Ngân hàng', 'bank', 0]);
        $pdo->commit();
    } catch (PDOException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if ((int)($exception->errorInfo[1] ?? 0) === 1062) {
            json_response(['error' => 'Email đã được sử dụng.'], 409);
        }
        throw $exception;
    }
    audit_log($pdo, $userId, 'register', 'user', (string)$userId);
    json_response(['success' => true, 'csrf_token' => csrf_token(true)], 201);
}

if ($method === 'POST' && $action === 'update_profile') {
    $user = require_permission('account.profile');
    $input = request_json();
    $name = is_string($input['full_name'] ?? null) ? trim((string)$input['full_name']) : '';
    if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
        json_response(['error' => 'Họ tên phải từ 2 đến 120 ký tự.'], 400);
    }
    $stmt = $pdo->prepare('UPDATE users SET full_name = ? WHERE user_id = ?');
    $stmt->execute([$name, (int)$user['id']]);
    $_SESSION['user']['name'] = $name;
    audit_log($pdo, (int)$user['id'], 'update_profile', 'user', (string)$user['id']);
    json_response(['success' => true, 'user' => $_SESSION['user']]);
}

if ($method === 'POST' && $action === 'change_password') {
    $user = require_permission('account.password');
    $input = request_json();
    $currentPassword = is_string($input['current_password'] ?? null) ? (string)$input['current_password'] : '';
    $newPassword = is_string($input['new_password'] ?? null) ? (string)$input['new_password'] : '';
    if ($currentPassword === '' || mb_strlen($newPassword) < 8 || mb_strlen($newPassword) > 128) {
        json_response(['error' => 'Mật khẩu mới phải có từ 8 đến 128 ký tự.'], 400);
    }
    if ($currentPassword === $newPassword) {
        json_response(['error' => 'Mật khẩu mới không được trùng mật khẩu hiện tại.'], 400);
    }
    $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE user_id = ?');
    $stmt->execute([(int)$user['id']]);
    $hash = (string)$stmt->fetchColumn();
    if (!password_verify($currentPassword, $hash)) {
        audit_log($pdo, (int)$user['id'], 'change_password_failed', 'user', (string)$user['id']);
        json_response(['error' => 'Mật khẩu hiện tại không chính xác.'], 400);
    }
    $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
    $pdo->prepare('UPDATE users SET password_hash = ? WHERE user_id = ?')
        ->execute([$newHash, (int)$user['id']]);
    $_SESSION['auth_pwd_fp'] = password_session_fingerprint($newHash);
    session_regenerate_id(true);
    $token = csrf_token(true);
    audit_log($pdo, (int)$user['id'], 'change_password', 'user', (string)$user['id']);
    json_response(['success' => true, 'csrf_token' => $token]);
}

header('Allow: GET, POST');
json_response(['error' => 'Thao tác xác thực không được hỗ trợ.'], 405);
