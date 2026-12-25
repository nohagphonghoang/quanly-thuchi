<?php
declare(strict_types=1);

date_default_timezone_set(getenv('APP_TIMEZONE') ?: 'Asia/Ho_Chi_Minh');

require_once __DIR__ . '/../config/db.php';
require_once __DIR__ . '/session_policy.php';
require_once __DIR__ . '/security_policy.php';

$isRender = env_bool('RENDER', false);
$trustProxy = env_bool('TRUST_PROXY', $isRender);
$trustedProxies = env_csv_list('TRUSTED_PROXIES');
$allowedOrigins = env_csv_list('ALLOWED_ORIGINS');
$renderExternalUrl = trim((string)(getenv('RENDER_EXTERNAL_URL') ?: ''));
if ($renderExternalUrl !== '' && !in_array($renderExternalUrl, $allowedOrigins, true)) {
    $allowedOrigins[] = $renderExternalUrl;
}
$requireOriginHeader = env_bool('REQUIRE_ORIGIN_HEADER', false);
$forceHsts = env_bool('FORCE_HSTS', false);
$isHttps = request_is_https($_SERVER, $trustProxy, $trustedProxies);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
foreach (security_headers_for_api($isHttps, $forceHsts) as $headerName => $headerValue) {
    header($headerName . ': ' . $headerValue);
}

$sessionIdleTimeoutSeconds = session_timeout_seconds('SESSION_IDLE_TIMEOUT_SECONDS', 1800);
$sessionAbsoluteTimeoutSeconds = session_timeout_seconds('SESSION_ABSOLUTE_TIMEOUT_SECONDS', 28800);

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_set_cookie_params([
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
    session_start();
}

const ROLE_PERMISSIONS = [
    'admin' => [
        'admin.dashboard',
        'admin.users',
        'admin.categories',
        'admin.ml',
        'admin.logs',
        'account.profile',
        'account.password',
    ],
    'user' => [
        'finance.dashboard',
        'finance.transactions',
        'finance.resources',
        'finance.categories',
        'finance.transfer',
        'finance.forecast',
        'finance.simulation',
        'finance.anomaly',
        'finance.import_export',
        'finance.invoices',
        'account.profile',
        'account.password',
    ],
];

function json_response(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function csrf_token(bool $rotate = false): string
{
    if ($rotate || empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function verify_origin_policy(): void
{
    global $allowedOrigins, $trustProxy, $trustedProxies, $requireOriginHeader;
    $check = verify_origin_header(
        $_SERVER,
        $allowedOrigins,
        $trustProxy,
        $trustedProxies,
        $requireOriginHeader
    );
    if (!$check['ok']) {
        json_response(['error' => 'Nguồn yêu cầu (Origin/Referer) không được phép.'], 403);
    }
}

function verify_csrf_token(): void
{
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (!in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
        return;
    }
    verify_origin_policy();
    $expected = $_SESSION['csrf_token'] ?? '';
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($expected) || $expected === '' || !is_string($provided) || !hash_equals($expected, $provided)) {
        json_response(['error' => 'Phiên làm việc không hợp lệ hoặc thiếu mã bảo mật CSRF. Vui lòng tải lại trang.'], 403);
    }
}

function permissions_for_role(string $role): array
{
    return ROLE_PERMISSIONS[$role] ?? [];
}

function user_has_permission(array $user, string $permission): bool
{
    return in_array($permission, permissions_for_role((string)($user['role'] ?? '')), true);
}

function current_user(): ?array
{
    global $sessionIdleTimeoutSeconds, $sessionAbsoluteTimeoutSeconds;
    $timeoutReason = session_timeout_status(
        $_SESSION,
        time(),
        $sessionIdleTimeoutSeconds,
        $sessionAbsoluteTimeoutSeconds
    );
    if ($timeoutReason !== null) {
        invalidate_session();
        return null;
    }
    return isset($_SESSION['user']) && is_array($_SESSION['user'])
        ? $_SESSION['user']
        : null;
}

function clear_session_cookie(): void
{
    if (!ini_get('session.use_cookies')) {
        return;
    }
    $params = session_get_cookie_params();
    setcookie(
        session_name(),
        '',
        [
            'expires' => time() - 42000,
            'path' => $params['path'],
            'domain' => $params['domain'],
            'secure' => $params['secure'],
            'httponly' => $params['httponly'],
            'samesite' => $params['samesite'] ?? 'Lax',
        ]
    );
}

function invalidate_session(): void
{
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_destroy();
    }
    clear_session_cookie();
}

function require_authenticated_user(bool $checkCsrf = true): array
{
    global $pdo;
    $user = current_user();
    if (!$user || !isset($user['id'])) {
        json_response(['error' => 'Chưa đăng nhập.'], 401);
    }
    $stmt = $pdo->prepare(
        'SELECT u.user_id, u.full_name, u.email, u.password_hash, u.is_active, r.name AS role
         FROM users u
         JOIN roles r ON r.role_id = u.role_id
         WHERE u.user_id = ?'
    );
    $stmt->execute([(int)$user['id']]);
    $record = $stmt->fetch();
    if (!$record || !(bool)$record['is_active']) {
        invalidate_session();
        json_response(['error' => 'Tài khoản không còn hoạt động hoặc đã bị khóa.'], 401);
    }
    $expectedPwdFp = password_session_fingerprint((string)$record['password_hash']);
    if (isset($_SESSION['auth_pwd_fp']) && is_string($_SESSION['auth_pwd_fp'])) {
        if (!hash_equals($_SESSION['auth_pwd_fp'], $expectedPwdFp)) {
            invalidate_session();
            json_response(['error' => 'Phiên đăng nhập đã bị thu hồi do thông tin bảo mật thay đổi. Vui lòng đăng nhập lại.'], 401);
        }
    } else {
        $_SESSION['auth_pwd_fp'] = $expectedPwdFp;
    }
    $freshUser = [
        'id' => (int)$record['user_id'],
        'name' => $record['full_name'],
        'email' => $record['email'],
        'role' => $record['role'],
    ];
    $_SESSION['user'] = $freshUser;
    csrf_token();
    if ($checkCsrf) {
        verify_csrf_token();
    }
    session_touch($_SESSION, time());
    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET' && session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    return $freshUser;
}

function require_role(string $role): array
{
    global $pdo;
    $user = require_authenticated_user();
    if ($user['role'] !== $role) {
        audit_log($pdo, (int)$user['id'], 'access_denied', 'rbac', $role, [
            'user_role' => $user['role'],
            'uri' => $_SERVER['REQUEST_URI'] ?? '',
        ]);
        json_response(['error' => 'Không có quyền truy cập chức năng này.'], 403);
    }
    return $user;
}

function require_permission(string $permission): array
{
    global $pdo;
    $user = require_authenticated_user();
    if (!user_has_permission($user, $permission)) {
        audit_log($pdo, (int)$user['id'], 'access_denied', 'permission', $permission, [
            'user_role' => $user['role'],
            'uri' => $_SERVER['REQUEST_URI'] ?? '',
        ]);
        json_response(['error' => 'Vai trò của bạn không có quyền thực hiện chức năng này.'], 403);
    }
    return $user;
}

function client_ip(): string
{
    global $trustProxy, $trustedProxies;
    return resolve_client_ip($_SERVER, $trustProxy, $trustedProxies);
}

function audit_log(PDO $pdo, ?int $userId, string $action, string $entityType, ?string $entityId, array $details = []): void
{
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO audit_logs(user_id, action, entity_type, entity_id, details, ip_address)
             VALUES(?, ?, ?, ?, ?, ?)'
        );
        $ip = client_ip();
        $stmt->execute([
            $userId,
            mb_substr($action, 0, 80),
            mb_substr($entityType, 0, 50),
            $entityId !== null ? mb_substr($entityId, 0, 80) : null,
            json_encode($details, JSON_UNESCAPED_UNICODE),
            $ip !== '' ? $ip : null,
        ]);
    } catch (Throwable $exception) {
        error_log('audit_log failed: ' . $exception->getMessage());
    }
}

function system_error_log(PDO $pdo, ?int $userId, string $severity, string $source, string $message, array $context = []): void
{
    $allowedSeverity = ['info', 'warning', 'error', 'critical'];
    if (!in_array($severity, $allowedSeverity, true)) {
        $severity = 'error';
    }
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO system_error_logs(user_id, severity, source, message, context)
             VALUES(?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $userId,
            $severity,
            mb_substr($source, 0, 100),
            mb_substr($message, 0, 1000),
            json_encode($context, JSON_UNESCAPED_UNICODE),
        ]);
    } catch (Throwable $exception) {
        error_log('system_error_log failed: ' . $exception->getMessage());
    }
}

const MAX_MONEY_AMOUNT = 999999999999999.0;

function parse_money_amount(mixed $raw, bool $allowZero = false): ?float
{
    if (!is_int($raw) && !is_float($raw) && !is_string($raw)) {
        return null;
    }
    $value = filter_var($raw, FILTER_VALIDATE_FLOAT);
    if ($value === false || !is_finite((float)$value)) {
        return null;
    }
    $rounded = round((float)$value);
    if ($allowZero ? ($rounded < 0) : ($rounded <= 0)) {
        return null;
    }
    if ($rounded > MAX_MONEY_AMOUNT) {
        return null;
    }
    return $rounded;
}

function is_valid_date(string $value): bool
{
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    return $parsed !== false && $parsed->format('Y-m-d') === $value;
}

function is_valid_month(string $value): bool
{
    $parsed = DateTimeImmutable::createFromFormat('!Y-m', $value);
    return $parsed !== false && $parsed->format('Y-m') === $value;
}

function request_json(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }

    $data = json_decode($raw, true);
    if (!is_array($data)) {
        json_response(['error' => 'Nội dung JSON không hợp lệ.'], 400);
    }
    return $data;
}

function category_id_for(PDO $pdo, int $userId, ?string $name, string $type): ?int
{
    $name = trim((string)$name);
    if ($name === '') {
        return null;
    }

    $select = $pdo->prepare(
        'SELECT category_id
         FROM categories
         WHERE name = ? AND (user_id = ? OR user_id IS NULL)
         ORDER BY (user_id IS NULL) ASC, category_id ASC
         LIMIT 1'
    );
    $select->execute([$name, $userId]);
    $categoryId = $select->fetchColumn();
    if ($categoryId !== false) {
        return (int)$categoryId;
    }

    $insert = $pdo->prepare(
        'INSERT INTO categories (user_id, name, category_type, is_system) VALUES (?, ?, ?, FALSE)'
    );
    $insert->execute([$userId, $name, in_array($type, ['Thu', 'Chi'], true) ? $type : 'Chung']);
    return (int)$pdo->lastInsertId();
}

function run_python_script(string $scriptName, array $args = [], ?array $stdinPayload = null, int $timeoutSeconds = 30): array
{
    putenv('PYTHONIOENCODING=utf-8');
    putenv('PYTHONUTF8=1');
    $python = getenv('PYTHON_BIN') ?: (PHP_OS_FAMILY === 'Windows' ? 'python' : 'python3');
    $script = __DIR__ . '/../python/' . $scriptName;
    $command = array_merge([$python, $script], $args);
    $process = proc_open(
        $command,
        [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ],
        $pipes
    );
    if (!is_resource($process)) {
        throw new RuntimeException('Không thể khởi chạy mô-đun Python.');
    }

    if ($stdinPayload !== null) {
        $encoded = json_encode($stdinPayload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            fclose($pipes[0]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_terminate($process);
            proc_close($process);
            throw new RuntimeException('Không thể mã hóa dữ liệu đầu vào cho mô-đun Python.');
        }
        $inputOffset = 0;
        $inputLen = strlen($encoded);
        while ($inputOffset < $inputLen) {
            $written = @fwrite($pipes[0], substr($encoded, $inputOffset, 16384));
            if ($written === false || $written === 0) {
                break;
            }
            $inputOffset += $written;
        }
    }
    fclose($pipes[0]);

    stream_set_blocking($pipes[1], false);
    stream_set_blocking($pipes[2], false);
    $output = '';
    $errorOutput = '';
    $deadline = microtime(true) + max(5, $timeoutSeconds);
    $timedOut = false;

    while (true) {
        $chunkOut = fread($pipes[1], 8192);
        if ($chunkOut !== false && $chunkOut !== '') {
            $output .= $chunkOut;
        }
        $chunkErr = fread($pipes[2], 8192);
        if ($chunkErr !== false && $chunkErr !== '') {
            $errorOutput .= $chunkErr;
        }
        $status = proc_get_status($process);
        if (!$status['running']) {
            break;
        }
        if (microtime(true) > $deadline) {
            $timedOut = true;
            proc_terminate($process);
            break;
        }
        usleep(15000);
    }

    stream_set_blocking($pipes[1], true);
    stream_set_blocking($pipes[2], true);
    $restOut = stream_get_contents($pipes[1]);
    if ($restOut !== false) {
        $output .= $restOut;
    }
    $restErr = stream_get_contents($pipes[2]);
    if ($restErr !== false) {
        $errorOutput .= $restErr;
    }
    fclose($pipes[1]);
    fclose($pipes[2]);
    $exitCode = proc_close($process);

    if ($timedOut) {
        error_log($scriptName . ' timed out after ' . $timeoutSeconds . 's');
        throw new RuntimeException('Mô-đun xử lý quá thời gian cho phép.');
    }
    $result = json_decode($output, true);
    if ($exitCode !== 0 || !is_array($result)) {
        error_log($scriptName . ' failed: ' . trim($errorOutput));
        throw new RuntimeException('Mô-đun Python trả về dữ liệu không hợp lệ.');
    }
    return $result;
}

function run_python_json(string $scriptName, string $mode, array $payload): array
{
    return run_python_script($scriptName, [$mode], $payload);
}

function fetch_classification_history(PDO $pdo, int $userId, string $type): array
{
    $historyStmt = $pdo->prepare(
        'SELECT c.name AS category, t.description
         FROM transactions t
         JOIN categories c ON c.category_id = t.category_id
         WHERE t.user_id = ? AND t.transaction_type = ?
         ORDER BY t.transaction_id DESC
         LIMIT 400'
    );
    $historyStmt->execute([$userId, $type]);
    $txHistory = $historyStmt->fetchAll();

    $labelStmt = $pdo->prepare(
        "SELECT c.name AS category, l.description
         FROM training_labels l
         JOIN categories c ON c.category_id = l.category_id
         WHERE l.is_active = TRUE
           AND (l.user_id IS NULL OR l.user_id = ?)
           AND (c.category_type = ? OR c.category_type = 'Chung')
         ORDER BY l.label_id DESC
         LIMIT 300"
    );
    $labelStmt->execute([$userId, $type]);
    $labelHistory = $labelStmt->fetchAll();

    return array_merge($txHistory, $labelHistory);
}

function category_result_for(PDO $pdo, int $userId, ?string $name, string $type, string $description): array
{
    $providedName = trim((string)$name);
    if ($providedName !== '') {
        return [
            'category_id' => category_id_for($pdo, $userId, $providedName, $type),
            'confidence' => 1.0,
            'source' => 'User',
            'explanation' => 'Danh mục do người dùng chọn.',
        ];
    }

    $history = fetch_classification_history($pdo, $userId, $type);
    $prediction = run_python_json('finance_ml.py', 'classify', [
        'description' => $description,
        'history' => $history,
    ]);
    $categoryName = is_string($prediction['category'] ?? null)
        ? trim((string)$prediction['category'])
        : 'Khác';
    $confidence = is_numeric($prediction['confidence'] ?? null)
        ? min(1.0, max(0.0, (float)$prediction['confidence']))
        : 0.0;
    $explanation = is_string($prediction['explanation'] ?? null)
        ? trim((string)$prediction['explanation'])
        : 'Không có giải thích phân loại.';
    return [
        'category_id' => category_id_for($pdo, $userId, $categoryName ?: 'Khác', $type),
        'confidence' => $confidence,
        'source' => $confidence > 0 ? 'ML' : 'Default',
        'explanation' => mb_substr($explanation, 0, 255),
    ];
}

function category_batch_results_for(PDO $pdo, int $userId, string $type, array $descriptions): array
{
    if (!$descriptions) {
        return [];
    }
    $history = fetch_classification_history($pdo, $userId, $type);
    $batch = run_python_json('finance_ml.py', 'classify_batch', [
        'descriptions' => array_values($descriptions),
        'history' => $history,
    ]);
    $rawResults = is_array($batch['results'] ?? null) ? $batch['results'] : [];
    $resolved = [];
    foreach ($descriptions as $index => $description) {
        $prediction = is_array($rawResults[$index] ?? null) ? $rawResults[$index] : [];
        $categoryName = is_string($prediction['category'] ?? null)
            ? trim((string)$prediction['category'])
            : 'Khác';
        $confidence = is_numeric($prediction['confidence'] ?? null)
            ? min(1.0, max(0.0, (float)$prediction['confidence']))
            : 0.0;
        $explanation = is_string($prediction['explanation'] ?? null)
            ? trim((string)$prediction['explanation'])
            : 'Không có giải thích phân loại.';
        $resolved[$index] = [
            'category_id' => category_id_for($pdo, $userId, $categoryName ?: 'Khác', $type),
            'confidence' => $confidence,
            'source' => $confidence > 0 ? 'ML' : 'Default',
            'explanation' => mb_substr($explanation, 0, 255),
        ];
    }
    return $resolved;
}

set_exception_handler(static function (Throwable $exception): void {
    global $pdo;
    error_log((string)$exception);
    if (isset($pdo) && $pdo instanceof PDO) {
        $uid = isset($_SESSION['user']['id']) ? (int)$_SESSION['user']['id'] : null;
        system_error_log($pdo, $uid, 'error', 'server', $exception->getMessage(), [
            'uri' => $_SERVER['REQUEST_URI'] ?? '',
        ]);
    }
    json_response(['error' => 'Máy chủ không thể xử lý yêu cầu.'], 500);
});
