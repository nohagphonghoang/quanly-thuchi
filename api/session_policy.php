<?php
declare(strict_types=1);

function session_timeout_seconds(string $envName, int $default): int
{
    $raw = getenv($envName);
    if ($raw === false || trim($raw) === '') {
        return $default;
    }
    $value = filter_var($raw, FILTER_VALIDATE_INT);
    return $value !== false && $value > 0 ? (int)$value : $default;
}

function session_timestamp(mixed $raw): ?int
{
    if (is_int($raw)) {
        return $raw > 0 ? $raw : null;
    }
    if (!is_string($raw) || !preg_match('/^[1-9][0-9]*$/', $raw)) {
        return null;
    }
    $value = filter_var($raw, FILTER_VALIDATE_INT);
    return $value !== false && $value > 0 ? (int)$value : null;
}

function session_ensure_timestamps(array &$session, int $now): void
{
    $startedAt = session_timestamp($session['auth_started_at'] ?? null);
    $lastActivityAt = session_timestamp($session['auth_last_activity_at'] ?? null);
    if ($startedAt === null) {
        $session['auth_started_at'] = $now;
    }
    if ($lastActivityAt === null) {
        $session['auth_last_activity_at'] = $now;
    }
}

function session_mark_authenticated(array &$session, int $now): void
{
    $session['auth_started_at'] = $now;
    $session['auth_last_activity_at'] = $now;
}

function session_touch(array &$session, int $now): void
{
    session_ensure_timestamps($session, $now);
    $session['auth_last_activity_at'] = $now;
}

function session_timeout_status(
    array &$session,
    int $now,
    int $idleTimeoutSeconds,
    int $absoluteTimeoutSeconds
): ?string {
    if (!isset($session['user']) || !is_array($session['user'])) {
        return null;
    }

    session_ensure_timestamps($session, $now);
    $startedAt = (int)$session['auth_started_at'];
    $lastActivityAt = (int)$session['auth_last_activity_at'];

    if ($now - $lastActivityAt >= $idleTimeoutSeconds) {
        return 'idle';
    }
    if ($now - $startedAt >= $absoluteTimeoutSeconds) {
        return 'absolute';
    }
    return null;
}
