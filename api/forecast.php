<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$user = require_permission('finance.forecast');
$userId = (int)$user['id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
if (!in_array($method, ['GET', 'POST'], true) || ($method === 'POST' && $action !== 'refresh')) {
    header('Allow: GET, POST');
    json_response(['error' => 'Phương thức không được hỗ trợ.'], 405);
}

$month = $_GET['month'] ?? date('Y-m');
if (!is_string($month) || !is_valid_month($month)) {
    json_response(['error' => 'Tháng phải có định dạng YYYY-MM.'], 400);
}
$selected = DateTimeImmutable::createFromFormat('!Y-m', $month);

function add_months_clamped(DateTimeImmutable $anchor, int $monthsToAdd): DateTimeImmutable
{
    $anchorYear = (int)$anchor->format('Y');
    $anchorMonth = (int)$anchor->format('n');
    $anchorDay = (int)$anchor->format('j');

    $totalMonths = ($anchorYear * 12 + ($anchorMonth - 1)) + $monthsToAdd;
    $targetYear = intdiv($totalMonths, 12);
    $targetMonth = ($totalMonths % 12) + 1;
    if ($targetMonth <= 0) {
        $targetMonth += 12;
        $targetYear -= 1;
    }
    $daysInTargetMonth = (int)(new DateTimeImmutable(sprintf('%04d-%02d-01', $targetYear, $targetMonth)))->format('t');
    $targetDay = min($anchorDay, $daysInTargetMonth);
    return new DateTimeImmutable(sprintf('%04d-%02d-%02d', $targetYear, $targetMonth, $targetDay));
}

function occurrence_at_step(DateTimeImmutable $anchor, string $frequency, int $step): DateTimeImmutable
{
    if ($step <= 0) {
        return $anchor;
    }
    return match ($frequency) {
        'weekly' => $anchor->modify('+' . ($step * 7) . ' days'),
        'quarterly' => add_months_clamped($anchor, $step * 3),
        'yearly' => add_months_clamped($anchor, $step * 12),
        default => add_months_clamped($anchor, $step),
    };
}

function occurrences(array $rule, DateTimeImmutable $start, DateTimeImmutable $end): array
{
    if ($start > $end) {
        return [];
    }
    $anchor = new DateTimeImmutable($rule['next_run_date']);
    $frequency = (string)($rule['frequency'] ?? 'monthly');
    $endDate = !empty($rule['end_date']) ? new DateTimeImmutable($rule['end_date']) : null;
    if ($endDate && $anchor > $endDate) {
        return [];
    }

    $step = 0;
    if ($anchor < $start) {
        if ($frequency === 'weekly') {
            $daysDiff = (int)$anchor->diff($start)->days;
            $step = intdiv($daysDiff, 7);
        } elseif ($frequency === 'yearly') {
            $step = max(0, ((int)$start->format('Y') - (int)$anchor->format('Y')) - 1);
        } else {
            $monthsDiff = ((int)$start->format('Y') - (int)$anchor->format('Y')) * 12
                + ((int)$start->format('n') - (int)$anchor->format('n'));
            $step = $frequency === 'quarterly'
                ? max(0, intdiv($monthsDiff, 3) - 1)
                : max(0, $monthsDiff - 1);
        }
    }

    $next = occurrence_at_step($anchor, $frequency, $step);
    $guard = 0;
    while ($next < $start && $guard < 16) {
        $step++;
        $next = occurrence_at_step($anchor, $frequency, $step);
        if ($endDate && $next > $endDate) {
            return [];
        }
        $guard++;
    }

    $dates = [];
    $maxOccurrences = 64;
    while ($next <= $end && count($dates) < $maxOccurrences) {
        if ($endDate && $next > $endDate) {
            break;
        }
        if ($next >= $start) {
            $dates[] = $next;
        }
        $step++;
        $next = occurrence_at_step($anchor, $frequency, $step);
    }
    return $dates;
}

function stats(array $values): array
{
    $count = count($values);
    if ($count === 0) {
        return ['avg' => 0.0, 'sd' => 0.0, 'confidence' => 0.0];
    }
    $avg = array_sum($values) / $count;
    $variance = array_sum(array_map(static fn($value) => ($value - $avg) ** 2, $values)) / $count;
    return [
        'avg' => $avg,
        'sd' => sqrt($variance),
        'confidence' => min(0.9, 0.25 + $count * 0.09),
    ];
}

function detail_row(
    string $layer,
    string $name,
    ?int $categoryId,
    float $amount,
    float $min,
    float $max,
    float $confidence,
    string $basis,
    ?string $date = null,
    ?float $difference = null
): array {
    $pred = max(0.0, round($amount));
    $low = min($pred, max(0.0, round($min)));
    $high = max($pred, round($max));
    return [
        'layer' => $layer,
        'item_name' => $name,
        'category_id' => $categoryId,
        'amount' => $pred,
        'min_amount' => $low,
        'max_amount' => $high,
        'confidence' => round(min(1.0, max(0.0, $confidence)), 4),
        'basis' => $basis,
        'expected_date' => $date,
        'difference_vs_previous' => $difference === null ? null : round($difference),
    ];
}

$thisStart = $selected->format('Y-m-01');
$thisEnd = $selected->modify('+1 month -1 day')->format('Y-m-d');
$today = date('Y-m-d');
$todayYm = date('Y-m');
$nextMonth = $selected->modify('+1 month');
$nextStart = $nextMonth->format('Y-m-01');
$nextEnd = $nextMonth->modify('+1 month -1 day')->format('Y-m-d');

$daysInMonth = (int)$selected->format('t');
if ($month < $todayYm) {
    // Tháng quá khứ đã kết thúc: không còn chi dự kiến trong tháng này
    $remainingDays = 0;
    $currentStart = $selected->modify('+1 month')->format('Y-m-01');
} elseif ($month === $todayYm) {
    $elapsed = max(1, (int)date('d'));
    $remainingDays = max(0, $daysInMonth - $elapsed);
    $currentStart = (new DateTimeImmutable($today))->modify('+1 day')->format('Y-m-d');
} else {
    // Tháng tương lai: tính đủ cả tháng
    $remainingDays = $daysInMonth;
    $currentStart = $thisStart;
}

$rulesStmt = $pdo->prepare(
    'SELECT rr.rule_id, rr.name, rr.amount, rr.frequency, rr.next_run_date, rr.end_date,
            rr.category_id, c.name AS category_name
     FROM recurring_rules rr
     LEFT JOIN categories c ON c.category_id = rr.category_id
     WHERE rr.user_id = ? AND rr.is_active = TRUE'
);
$rulesStmt->execute([$userId]);
$rules = $rulesStmt->fetchAll();

$historyStmt = $pdo->prepare(
    "SELECT DATE_FORMAT(t.transaction_date, '%Y-%m') AS ym,
            c.category_id, c.name AS category_name,
            SUM(t.amount) AS amount
     FROM transactions t
     LEFT JOIN categories c ON c.category_id = t.category_id
     WHERE t.user_id = ? AND t.transaction_type = 'Chi'
       AND t.transaction_date >= ? AND t.transaction_date < ?
     GROUP BY ym, c.category_id, c.name
     ORDER BY ym"
);
$historyStmt->execute([
    $userId,
    $selected->modify('-11 months')->format('Y-m-01'),
    $selected->modify('+1 month')->format('Y-m-01'),
]);
$history = $historyStmt->fetchAll();
$monthlyByCategory = [];
$distinctPriorMonths = [];
foreach ($history as $row) {
    $categoryId = $row['category_id'] === null ? 0 : (int)$row['category_id'];
    $monthlyByCategory[$categoryId]['name'] = $row['category_name'] ?: 'Khác';
    $monthlyByCategory[$categoryId][$row['ym']] = (float)$row['amount'];
    if ($row['ym'] < $month) {
        $distinctPriorMonths[$row['ym']] = true;
    }
}
$dataMonths = count($distinctPriorMonths);

$spentStmt = $pdo->prepare(
    "SELECT c.category_id, c.name AS category_name, SUM(t.amount) AS amount
     FROM transactions t
     LEFT JOIN categories c ON c.category_id = t.category_id
     WHERE t.user_id = ? AND t.transaction_type = 'Chi'
       AND t.transaction_date >= ? AND t.transaction_date < ?
     GROUP BY c.category_id, c.name"
);
$spentStmt->execute([$userId, $thisStart, $selected->modify('+1 month')->format('Y-m-01')]);
$alreadySpent = 0.0;
$spentByCategory = [];
foreach ($spentStmt->fetchAll() as $row) {
    $catKey = $row['category_id'] === null ? 0 : (int)$row['category_id'];
    $spentByCategory[$catKey] = ($spentByCategory[$catKey] ?? 0.0) + (float)$row['amount'];
    $alreadySpent += (float)$row['amount'];
}

$fixedByCategoryFullThis = [];
$fixedByCategoryNext = [];
$fixedThis = [];
$fixedNext = [];
foreach ($rules as $rule) {
    $categoryId = $rule['category_id'] === null ? 0 : (int)$rule['category_id'];
    $fullThisDates = occurrences($rule, new DateTimeImmutable($thisStart), new DateTimeImmutable($thisEnd));
    foreach ($fullThisDates as $_) {
        $fixedByCategoryFullThis[$categoryId] = ($fixedByCategoryFullThis[$categoryId] ?? 0.0) + (float)$rule['amount'];
    }
    $thisDates = $remainingDays > 0
        ? occurrences($rule, new DateTimeImmutable($currentStart), new DateTimeImmutable($thisEnd))
        : [];
    $nextDates = occurrences($rule, new DateTimeImmutable($nextStart), new DateTimeImmutable($nextEnd));
    foreach ($thisDates as $date) {
        $fixedThis[] = detail_row(
            'fixed',
            $rule['name'],
            $categoryId,
            (float)$rule['amount'],
            (float)$rule['amount'] * 0.95,
            (float)$rule['amount'] * 1.05,
            0.95,
            'Lịch định kỳ còn lại trong tháng',
            $date->format('Y-m-d')
        );
    }
    foreach ($nextDates as $date) {
        $fixedNext[] = detail_row(
            'fixed',
            $rule['name'],
            $categoryId,
            (float)$rule['amount'],
            (float)$rule['amount'] * 0.95,
            (float)$rule['amount'] * 1.05,
            0.95,
            'Lịch định kỳ tháng tới',
            $date->format('Y-m-d')
        );
        $fixedByCategoryNext[$categoryId] = ($fixedByCategoryNext[$categoryId] ?? 0.0) + (float)$rule['amount'];
    }
}

$priorMonthsSorted = array_keys($distinctPriorMonths);
sort($priorMonthsSorted);
$recentWindowMonths = array_slice($priorMonthsSorted, -6);

$variableThis = [];
$variableNext = [];
$seasonalNext = [];

foreach ($monthlyByCategory as $categoryId => $values) {
    $name = $values['name'];
    unset($values['name']);
    // Đưa cả các tháng không phát sinh chi (0 đ) trong cửa sổ 6 tháng gần nhất vào để tránh thổi phồng danh mục ít chi
    $recentValues = [];
    foreach ($recentWindowMonths as $ym) {
        $recentValues[] = (float)($values[$ym] ?? 0.0);
    }
    $stat = stats($recentValues);
    $fixedThisForCategory = $fixedByCategoryFullThis[$categoryId] ?? 0.0;
    $fixedNextForCategory = $fixedByCategoryNext[$categoryId] ?? 0.0;

    $variableMonthlyAvg = max(0.0, $stat['avg'] - $fixedNextForCategory);
    if ($remainingDays > 0) {
        $variableThisAmount = max(0.0, $stat['avg'] - $fixedThisForCategory) * ($remainingDays / $daysInMonth);
        if ($variableThisAmount > 0) {
            $variableThis[] = detail_row(
                'variable',
                $name,
                $categoryId,
                $variableThisAmount,
                max(0.0, $variableThisAmount - $stat['sd'] * ($remainingDays / $daysInMonth)),
                $variableThisAmount + $stat['sd'] * ($remainingDays / $daysInMonth),
                $stat['confidence'],
                'Xu hướng 6 tháng và số ngày còn lại'
            );
        }
    }

    $previousMonthActual = (float)($values[$month] ?? 0.0);
    if ($variableMonthlyAvg > 0) {
        $difference = $variableMonthlyAvg - max(0.0, $previousMonthActual - $fixedThisForCategory);
        $variableNext[] = detail_row(
            'variable',
            $name,
            $categoryId,
            $variableMonthlyAvg,
            max(0.0, $variableMonthlyAvg - $stat['sd']),
            $variableMonthlyAvg + $stat['sd'],
            $stat['confidence'],
            'Trung bình biến đổi 6 tháng gần nhất',
            null,
            $difference
        );
    }

    $priorMonth = $nextMonth->modify('-1 year')->format('Y-m');
    if (isset($values[$priorMonth]) && count($recentWindowMonths) >= 6) {
        // Loại bỏ phần cố định trước khi tính chênh lệch mùa vụ để không bị cộng trùng
        $priorVariable = max(0.0, (float)$values[$priorMonth] - $fixedNextForCategory);
        $seasonalAmount = max(0.0, $priorVariable - $variableMonthlyAvg);
        if ($seasonalAmount > 0) {
            $seasonalNext[] = detail_row(
                'seasonal',
                $name,
                $categoryId,
                $seasonalAmount,
                $seasonalAmount * 0.8,
                $seasonalAmount * 1.2,
                0.45,
                'Chênh lệch cùng kỳ năm trước (đã trừ khoản định kỳ)'
            );
        }
    }
}

$remainingExpected = array_sum(array_column($fixedThis, 'amount')) + array_sum(array_column($variableThis, 'amount'));
$currentExpected = $alreadySpent + $remainingExpected;

$remainingByCategory = [];
foreach (array_merge($fixedThis, $variableThis) as $item) {
    $catKey = (int)($item['category_id'] ?? 0);
    $remainingByCategory[$catKey] = ($remainingByCategory[$catKey] ?? 0.0) + (float)$item['amount'];
}

$budgetRowsStmt = $pdo->prepare('SELECT category_id, limit_amount FROM budgets WHERE user_id = ? AND month_year = ?');
$budgetRowsStmt->execute([$userId, $month]);
$budgetRows = $budgetRowsStmt->fetchAll();
$budget = 0.0;
$budgetedExpected = 0.0;
$anyCategoryExceeded = false;
$anyCategoryNearLimit = false;
foreach ($budgetRows as $bRow) {
    $bCatId = (int)$bRow['category_id'];
    $bLimit = (float)$bRow['limit_amount'];
    $catExpected = ($spentByCategory[$bCatId] ?? 0.0) + ($remainingByCategory[$bCatId] ?? 0.0);
    $budget += $bLimit;
    $budgetedExpected += $catExpected;
    if ($bLimit > 0) {
        if ($catExpected > $bLimit) {
            $anyCategoryExceeded = true;
        } elseif ($catExpected >= $bLimit * 0.85) {
            $anyCategoryNearLimit = true;
        }
    } elseif ($catExpected > 0) {
        $anyCategoryExceeded = true;
    }
}

$incomeStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(amount), 0) FROM transactions
     WHERE user_id = ? AND transaction_type = 'Thu'
       AND transaction_date >= ? AND transaction_date < ?"
);
$incomeStmt->execute([$userId, $thisStart, $selected->modify('+1 month')->format('Y-m-01')]);
$income = (float)$incomeStmt->fetchColumn();

$limit = $budget > 0 ? $budget : $income;
if ($budgetRows) {
    if ($anyCategoryExceeded || ($budget > 0 && $budgetedExpected > $budget)) {
        $status = 'Vượt ngân sách';
    } elseif ($anyCategoryNearLimit || ($budget > 0 && $budgetedExpected >= $budget * 0.85)) {
        $status = 'Sắp vượt';
    } else {
        $status = 'An toàn';
    }
} elseif ($income <= 0) {
    $status = 'Chưa thiết lập hạn mức';
} elseif ($currentExpected > $income) {
    $status = 'Vượt thu nhập';
} elseif ($currentExpected >= $income * 0.85) {
    $status = 'Sắp vượt thu nhập';
} else {
    $status = 'An toàn';
}

$nextItems = array_merge($fixedNext, $variableNext, $seasonalNext);
$nextTotal = array_sum(array_column($nextItems, 'amount'));
$nextMin = array_sum(array_column($nextItems, 'min_amount'));
$nextMax = array_sum(array_column($nextItems, 'max_amount'));
$confidence = $nextItems ? array_sum(array_column($nextItems, 'confidence')) / count($nextItems) : 0.0;

$limitations = [];
if ($dataMonths < 3) {
    $limitations[] = "Mới có {$dataMonths} tháng lịch sử trước kỳ {$month}; độ tin cậy dự báo thấp (nên có tối thiểu 3–6 tháng).";
}
if ($dataMonths < 11) {
    $limitations[] = 'Chưa đủ 12 tháng dữ liệu để phân tích đầy đủ yếu tố mùa vụ cùng kỳ năm trước.';
}
if (!$rules) {
    $limitations[] = 'Chưa thiết lập khoản chi định kỳ nên lớp cố định chưa có dữ liệu.';
}

$modelStmt = $pdo->query(
    "SELECT model_id FROM ml_models WHERE model_type = 'forecast' AND status = 'active' ORDER BY trained_at DESC LIMIT 1"
);
$modelId = $modelStmt->fetchColumn();

$thisMonthItems = array_merge($fixedThis, $variableThis);
$buildSignature = static function (array $rows): string {
    $parts = array_map(
        static fn(array $r): string => implode('|', [
            $r['forecast_scope'],
            $r['layer'],
            (string)($r['category_id'] ?? ''),
            $r['item_name'],
            (string)(int)round((float)$r['predicted_amount']),
            (string)($r['expected_date'] ?? ''),
        ]),
        $rows
    );
    sort($parts);
    return hash('sha256', implode("\n", $parts));
};

$newRowsForSig = [];
foreach ($thisMonthItems as $item) {
    $newRowsForSig[] = [
        'forecast_scope' => 'this_month',
        'layer' => $item['layer'],
        'category_id' => $item['category_id'] ?: null,
        'item_name' => $item['item_name'],
        'predicted_amount' => $item['amount'],
        'expected_date' => $item['expected_date'],
    ];
}
foreach ($nextItems as $item) {
    $newRowsForSig[] = [
        'forecast_scope' => 'next_month',
        'layer' => $item['layer'],
        'category_id' => $item['category_id'] ?: null,
        'item_name' => $item['item_name'],
        'predicted_amount' => $item['amount'],
        'expected_date' => $item['expected_date'],
    ];
}

$existingStmt = $pdo->prepare(
    'SELECT forecast_scope, layer, category_id, item_name, predicted_amount, expected_date
     FROM expense_forecasts
     WHERE user_id = ? AND forecast_month = ?'
);
$existingStmt->execute([$userId, $month]);
$existingRows = $existingStmt->fetchAll();

// Chỉ ghi lại bảng expense_forecasts khi dữ liệu dự báo thực sự thay đổi (giảm tải ghi & tránh deadlock đa tab)
if ($method === 'POST' && $buildSignature($existingRows) !== $buildSignature($newRowsForSig)) {
    try {
        $pdo->beginTransaction();
        $deleteForecast = $pdo->prepare('DELETE FROM expense_forecasts WHERE user_id = ? AND forecast_month = ?');
        $deleteForecast->execute([$userId, $month]);
        $insertForecast = $pdo->prepare(
            'INSERT INTO expense_forecasts(user_id, model_id, forecast_month, forecast_scope, layer, category_id, item_name, predicted_amount, min_amount, max_amount, confidence, basis, expected_date)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        foreach ($thisMonthItems as $item) {
            $insertForecast->execute([
                $userId,
                $modelId ?: null,
                $month,
                'this_month',
                $item['layer'],
                $item['category_id'] ?: null,
                $item['item_name'],
                $item['amount'],
                $item['min_amount'],
                $item['max_amount'],
                $item['confidence'],
                $item['basis'],
                $item['expected_date'],
            ]);
        }
        foreach ($nextItems as $item) {
            $insertForecast->execute([
                $userId,
                $modelId ?: null,
                $month,
                'next_month',
                $item['layer'],
                $item['category_id'] ?: null,
                $item['item_name'],
                $item['amount'],
                $item['min_amount'],
                $item['max_amount'],
                $item['confidence'],
                $item['basis'],
                $item['expected_date'],
            ]);
        }
        $pdo->commit();
    } catch (PDOException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('expense_forecasts cache write skipped: ' . $exception->getMessage());
    }
}

json_response([
    'this_month' => [
        'month' => $month,
        'already_spent' => round($alreadySpent),
        'remaining_expected' => round($remainingExpected),
        'estimated_total' => round($currentExpected),
        'budget_limit' => round($limit),
        'status' => $status,
        'fixed' => $fixedThis,
        'variable' => $variableThis,
        'seasonal' => [],
    ],
    'next_month' => [
        'month' => $nextMonth->format('Y-m'),
        'total' => round($nextTotal),
        'min_amount' => round($nextMin),
        'max_amount' => round($nextMax),
        'confidence' => round($confidence, 4),
        'items' => $nextItems,
    ],
    'data_months' => $dataMonths,
    'limitations' => $limitations,
    'method' => '3 lớp: Lịch định kỳ + xu hướng 6 tháng + chênh lệch mùa vụ cùng kỳ',
]);
