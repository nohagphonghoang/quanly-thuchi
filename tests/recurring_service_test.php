<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/recurring_service.php';

function assert_same_val(mixed $expected, mixed $actual, string $label): void
{
    if ($expected !== $actual) {
        fwrite(STDERR, "[FAIL] {$label}: expected " . var_export($expected, true) . ', got ' . var_export($actual, true) . PHP_EOL);
        exit(1);
    }
    echo "[PASS] {$label}" . PHP_EOL;
}

// 1. Weekly
assert_same_val('2026-01-08', advance_recurring_date('2026-01-01', 'weekly'), 'weekly +7 ngày');
assert_same_val('2026-03-04', advance_recurring_date('2026-02-25', 'weekly'), 'weekly qua tháng');

// 2. Monthly (xử lý cuối tháng an toàn, không tràn sang tháng sau)
assert_same_val('2026-02-28', advance_recurring_date('2026-01-31', 'monthly'), 'monthly 31/01 năm thường -> 28/02');
assert_same_val('2024-02-29', advance_recurring_date('2024-01-31', 'monthly'), 'monthly 31/01 năm nhuận -> 29/02');
assert_same_val('2026-04-30', advance_recurring_date('2026-03-31', 'monthly'), 'monthly 31/03 -> 30/04');
assert_same_val('2027-01-15', advance_recurring_date('2026-12-15', 'monthly'), 'monthly qua năm mới');

// 3. Quarterly & Yearly
assert_same_val('2026-06-30', advance_recurring_date('2026-03-31', 'quarterly'), 'quarterly 31/03 -> 30/06');
assert_same_val('2025-02-28', advance_recurring_date('2024-02-29', 'yearly'), 'yearly 29/02 năm nhuận -> 28/02 năm thường');

// 4. Fingerprint tất định, 64 ký tự hex, khác nhau theo (user, rule, date)
$fp1 = recurring_occurrence_fingerprint(10, 5, '2026-12-01');
$fp2 = recurring_occurrence_fingerprint(10, 5, '2026-12-01');
$fp3 = recurring_occurrence_fingerprint(10, 5, '2027-01-01');
$fp4 = recurring_occurrence_fingerprint(11, 5, '2026-12-01');
assert_same_val(64, strlen($fp1), 'fingerprint dài đúng 64 ký tự');
assert_same_val($fp1, $fp2, 'fingerprint tất định cho cùng kỳ');
assert_same_val(true, $fp1 !== $fp3, 'fingerprint khác nhau khi khác ngày kỳ');
assert_same_val(true, $fp1 !== $fp4, 'fingerprint khác nhau khi khác user');

echo "Tất cả unit tests recurring_service đều PASS.\n";
