<?php
declare(strict_types=1);

$host = getenv('DB_HOST') ?: '127.0.0.1';
$port = getenv('DB_PORT') ?: '3307';
$db = getenv('DB_NAME') ?: 'quanly_thuchi';
$user = getenv('DB_USER') ?: 'root';
$pass = getenv('DB_PASS') ?: '';
$charset = 'utf8mb4';

$dsn = "mysql:host={$host};port={$port};dbname={$db};charset={$charset}";
$options = [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
];

$sslEnabled = in_array(strtolower((string)(getenv('DB_SSL') ?: '')), ['1', 'true', 'yes', 'on'], true);
if ($sslEnabled && defined('PDO::MYSQL_ATTR_SSL_CA')) {
    $caPath = getenv('DB_SSL_CA') ?: '';
    if ($caPath === '') {
        foreach (['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt'] as $candidate) {
            if (is_file($candidate)) {
                $caPath = $candidate;
                break;
            }
        }
    }
    if ($caPath !== '') {
        $options[PDO::MYSQL_ATTR_SSL_CA] = $caPath;
    }
    if (defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')) {
        $verify = getenv('DB_SSL_VERIFY');
        $options[PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] = ($verify === false || $verify === '')
            ? ($caPath !== '')
            : in_array(strtolower((string)$verify), ['1', 'true', 'yes', 'on'], true);
    }
}

try {
    $pdo = new PDO($dsn, $user, $pass, $options);
} catch (PDOException $exception) {
    error_log('Database connection failed: ' . $exception->getMessage());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Không thể kết nối cơ sở dữ liệu.']);
    exit;
}
