<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/bootstrap.php';

function expect_same(mixed $expected, mixed $actual, string $label): void
{
    if ($expected !== $actual) {
        fwrite(STDERR, "{$label}: expected " . var_export($expected, true) . ', got ' . var_export($actual, true) . PHP_EOL);
        exit(1);
    }
}

expect_same(999999999999999.0, parse_money_amount('999999999999999'), 'max money');
expect_same(null, parse_money_amount('1000000000000000'), 'over max money');
expect_same(0.0, parse_money_amount('0', true), 'allow zero');
expect_same(null, parse_money_amount('-1', true), 'negative money');
expect_same(null, parse_money_amount('INF'), 'non-finite money');

echo "money_limit_test: OK\n";
