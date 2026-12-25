<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/session_policy.php';

function expect_same(mixed $expected, mixed $actual, string $label): void
{
    if ($expected !== $actual) {
        fwrite(STDERR, "{$label}: expected " . var_export($expected, true) . ', got ' . var_export($actual, true) . PHP_EOL);
        exit(1);
    }
}

$now = 1700000000;
$session = ['user' => ['id' => 1]];
session_mark_authenticated($session, $now);
expect_same($now, $session['auth_started_at'], 'authenticated start timestamp');
expect_same($now, $session['auth_last_activity_at'], 'authenticated activity timestamp');

session_touch($session, $now + 10);
expect_same($now, $session['auth_started_at'], 'touch preserves absolute start');
expect_same($now + 10, $session['auth_last_activity_at'], 'touch updates activity');

$idleSession = [
    'user' => ['id' => 1],
    'auth_started_at' => $now,
    'auth_last_activity_at' => $now,
];
expect_same('idle', session_timeout_status($idleSession, $now + 301, 300, 3600), 'idle timeout');

$absoluteSession = [
    'user' => ['id' => 1],
    'auth_started_at' => $now,
    'auth_last_activity_at' => $now + 3601,
];
expect_same('absolute', session_timeout_status($absoluteSession, $now + 3601, 300, 3600), 'absolute timeout');

$freshSession = [
    'user' => ['id' => 1],
    'auth_started_at' => $now,
    'auth_last_activity_at' => $now + 300,
];
expect_same(null, session_timeout_status($freshSession, $now + 301, 300, 3600), 'fresh session');

$legacySession = ['user' => ['id' => 1]];
expect_same(null, session_timeout_status($legacySession, $now, 300, 3600), 'legacy session initialization');
expect_same($now, $legacySession['auth_started_at'], 'legacy absolute timestamp');
expect_same($now, $legacySession['auth_last_activity_at'], 'legacy activity timestamp');

putenv('SESSION_IDLE_TIMEOUT_SECONDS=invalid');
expect_same(1800, session_timeout_seconds('SESSION_IDLE_TIMEOUT_SECONDS', 1800), 'invalid timeout fallback');
putenv('SESSION_IDLE_TIMEOUT_SECONDS=900');
expect_same(900, session_timeout_seconds('SESSION_IDLE_TIMEOUT_SECONDS', 1800), 'valid timeout');
putenv('SESSION_IDLE_TIMEOUT_SECONDS');

echo "session_timeout_test: OK\n";
