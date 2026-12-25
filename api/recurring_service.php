<?php
declare(strict_types=1);

/**
 * Nghiệp vụ ghi nhận giao dịch định kỳ có kiểm soát, chống trùng bằng external_fingerprint.
 */

function advance_recurring_date(string $dateStr, string $frequency): string
{
    $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $dateStr);
    if (!$dt || $dt->format('Y-m-d') !== $dateStr) {
        throw new InvalidArgumentException('Ngày định kỳ không hợp lệ.');
    }

    if ($frequency === 'weekly') {
        return $dt->modify('+7 days')->format('Y-m-d');
    }

    $monthsToAdd = match ($frequency) {
        'monthly' => 1,
        'quarterly' => 3,
        'yearly' => 12,
        default => throw new InvalidArgumentException('Chu kỳ định kỳ không hợp lệ.'),
    };

    $year = (int)$dt->format('Y');
    $month = (int)$dt->format('n');
    $day = (int)$dt->format('j');

    $totalMonths = ($year * 12 + ($month - 1)) + $monthsToAdd;
    $targetYear = intdiv($totalMonths, 12);
    $targetMonth = ($totalMonths % 12) + 1;
    $maxDay = cal_days_in_month(CAL_GREGORIAN, $targetMonth, $targetYear);
    $targetDay = min($day, $maxDay);

    return sprintf('%04d-%02d-%02d', $targetYear, $targetMonth, $targetDay);
}

function recurring_occurrence_fingerprint(int $userId, int $ruleId, string $occurrenceDate): string
{
    return hash('sha256', "recurring:{$userId}:{$ruleId}:{$occurrenceDate}");
}

function resolve_recurring_wallet_id(PDO $pdo, int $userId, ?int $requestedWalletId = null): ?int
{
    if ($requestedWalletId !== null) {
        $check = $pdo->prepare(
            'SELECT wallet_id FROM wallets WHERE wallet_id = ? AND user_id = ? AND is_active = TRUE'
        );
        $check->execute([$requestedWalletId, $userId]);
        if (!$check->fetchColumn()) {
            throw new RuntimeException('Ví không tồn tại hoặc không thuộc tài khoản của bạn.', 403);
        }
        return $requestedWalletId;
    }

    $defaultStmt = $pdo->prepare(
        'SELECT wallet_id FROM wallets WHERE user_id = ? AND is_active = TRUE ORDER BY wallet_id ASC LIMIT 1'
    );
    $defaultStmt->execute([$userId]);
    $defaultId = $defaultStmt->fetchColumn();
    return $defaultId === false ? null : (int)$defaultId;
}

/**
 * Thực thi 1 khoản định kỳ cụ thể (1 kỳ hiện tại) hoặc toàn bộ khoản đến hạn tính đến $asOfDate.
 *
 * @return array{
 *   processed_rules: int,
 *   created_count: int,
 *   skipped_duplicates: int,
 *   deactivated_rules: int,
 *   dry_run: bool,
 *   as_of_date: string,
 *   created_transactions: list<array<string, mixed>>
 * }
 */
function execute_recurring_rules(PDO $pdo, int $userId, array $options = []): array
{
    $ruleId = isset($options['rule_id']) && $options['rule_id'] !== null ? (int)$options['rule_id'] : null;
    $asOfDate = isset($options['as_of_date']) && is_string($options['as_of_date']) && $options['as_of_date'] !== ''
        ? trim($options['as_of_date'])
        : date('Y-m-d');
    $requestedWalletId = isset($options['wallet_id']) && $options['wallet_id'] !== null
        ? (int)$options['wallet_id']
        : null;
    $dryRun = !empty($options['dry_run']);
    $maxOccurrences = max(1, min(24, (int)($options['max_occurrences_per_rule'] ?? 12)));

    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $asOfDate)) {
        throw new RuntimeException('Ngày đối chiếu phải có định dạng YYYY-MM-DD.', 400);
    }
    $parsedAsOf = DateTimeImmutable::createFromFormat('!Y-m-d', $asOfDate);
    if (!$parsedAsOf || $parsedAsOf->format('Y-m-d') !== $asOfDate) {
        throw new RuntimeException('Ngày đối chiếu không hợp lệ.', 400);
    }

    $walletId = resolve_recurring_wallet_id($pdo, $userId, $requestedWalletId);
    $startedTx = false;
    if (!$dryRun && !$pdo->inTransaction()) {
        $pdo->beginTransaction();
        $startedTx = true;
    }

    try {
        if (!$dryRun && $walletId !== null) {
            $lockWallet = $pdo->prepare(
                'SELECT wallet_id FROM wallets WHERE user_id = ? AND wallet_id = ? FOR UPDATE'
            );
            $lockWallet->execute([$userId, $walletId]);
            if (!$lockWallet->fetchColumn()) {
                throw new RuntimeException('Ví không tồn tại hoặc không thuộc tài khoản của bạn.', 403);
            }
        }

        $lockSuffix = $dryRun ? '' : ' FOR UPDATE';
        if ($ruleId !== null) {
            $stmt = $pdo->prepare(
                "SELECT rule_id, category_id, name, amount, frequency, next_run_date, end_date, is_active
                 FROM recurring_rules
                 WHERE rule_id = ? AND user_id = ?{$lockSuffix}"
            );
            $stmt->execute([$ruleId, $userId]);
            $rule = $stmt->fetch();
            if (!$rule) {
                throw new RuntimeException('Không tìm thấy khoản định kỳ.', 404);
            }
            if (!(bool)$rule['is_active']) {
                throw new RuntimeException('Khoản định kỳ đang tạm dừng, hãy bật lại trước khi ghi nhận.', 400);
            }
            if ($rule['end_date'] !== null && (string)$rule['next_run_date'] > (string)$rule['end_date']) {
                if (!$dryRun) {
                    $pdo->prepare('UPDATE recurring_rules SET is_active = FALSE WHERE rule_id = ? AND user_id = ?')
                        ->execute([$ruleId, $userId]);
                    if ($startedTx) {
                        $pdo->commit();
                        $startedTx = false;
                    }
                }
                throw new RuntimeException('Khoản định kỳ đã quá ngày kết thúc và đã được tự động tạm dừng.', 400);
            }
            $rules = [$rule];
        } else {
            $stmt = $pdo->prepare(
                "SELECT rule_id, category_id, name, amount, frequency, next_run_date, end_date, is_active
                 FROM recurring_rules
                 WHERE user_id = ? AND is_active = TRUE AND next_run_date <= ?
                 ORDER BY next_run_date ASC, rule_id ASC{$lockSuffix}"
            );
            $stmt->execute([$userId, $asOfDate]);
            $rules = $stmt->fetchAll();
        }

        $insertTxStmt = $pdo->prepare(
            "INSERT IGNORE INTO transactions
               (user_id, wallet_id, category_id, transaction_type, transaction_date, amount, description,
                category_confidence, category_explanation, category_source, external_fingerprint)
             VALUES (?, ?, ?, 'Chi', ?, ?, ?, 1.0000, ?, ?, ?)"
        );
        $existsFpStmt = $pdo->prepare(
            'SELECT transaction_id FROM transactions WHERE user_id = ? AND external_fingerprint = ? LIMIT 1'
        );
        $updateRuleStmt = $pdo->prepare(
            'UPDATE recurring_rules SET next_run_date = ?, is_active = ? WHERE rule_id = ? AND user_id = ?'
        );

        $processedRules = 0;
        $createdCount = 0;
        $skippedDuplicates = 0;
        $deactivatedRules = 0;
        $createdTransactions = [];

        foreach ($rules as $rule) {
            $currentRuleId = (int)$rule['rule_id'];
            $cursorDate = (string)$rule['next_run_date'];
            $endDate = $rule['end_date'] !== null ? (string)$rule['end_date'] : null;
            $frequency = (string)$rule['frequency'];
            $amount = (string)$rule['amount'];
            $categoryId = $rule['category_id'] !== null ? (int)$rule['category_id'] : null;
            $description = mb_substr('[Định kỳ] ' . trim((string)$rule['name']), 0, 255);
            $explanation = 'Tự động ghi nhận từ khoản chi định kỳ #' . $currentRuleId;
            $source = $categoryId !== null ? 'User' : 'Default';

            $iterations = 0;
            $maxForThisRule = $ruleId !== null ? 1 : $maxOccurrences;
            $ruleTouched = false;

            while ($iterations < $maxForThisRule) {
                if ($endDate !== null && $cursorDate > $endDate) {
                    break;
                }
                if ($ruleId === null && $cursorDate > $asOfDate) {
                    break;
                }

                $fingerprint = recurring_occurrence_fingerprint($userId, $currentRuleId, $cursorDate);
                if ($dryRun) {
                    $existsFpStmt->execute([$userId, $fingerprint]);
                    if ($existsFpStmt->fetchColumn()) {
                        $skippedDuplicates++;
                    } else {
                        $createdCount++;
                        $createdTransactions[] = [
                            'transaction_id' => null,
                            'rule_id' => $currentRuleId,
                            'name' => $rule['name'],
                            'transaction_date' => $cursorDate,
                            'amount' => (int)$amount,
                            'wallet_id' => $walletId,
                        ];
                    }
                } else {
                    $insertTxStmt->execute([
                        $userId,
                        $walletId,
                        $categoryId,
                        $cursorDate,
                        $amount,
                        $description,
                        $explanation,
                        $source,
                        $fingerprint,
                    ]);
                    if ($insertTxStmt->rowCount() > 0) {
                        $txId = (int)$pdo->lastInsertId();
                        $createdCount++;
                        $createdTransactions[] = [
                            'transaction_id' => $txId,
                            'rule_id' => $currentRuleId,
                            'name' => $rule['name'],
                            'transaction_date' => $cursorDate,
                            'amount' => (int)$amount,
                            'wallet_id' => $walletId,
                        ];
                    } else {
                        $skippedDuplicates++;
                    }
                }

                $cursorDate = advance_recurring_date($cursorDate, $frequency);
                $iterations++;
                $ruleTouched = true;
            }

            $stillActive = !($endDate !== null && $cursorDate > $endDate);
            if (!$stillActive) {
                $deactivatedRules++;
            }

            if ($ruleTouched || !$stillActive) {
                $processedRules++;
                if (!$dryRun) {
                    $updateRuleStmt->execute([
                        $cursorDate,
                        $stillActive ? 1 : 0,
                        $currentRuleId,
                        $userId,
                    ]);
                }
            }
        }

        if ($startedTx) {
            $pdo->commit();
            $startedTx = false;
        }

        return [
            'processed_rules' => $processedRules,
            'created_count' => $createdCount,
            'skipped_duplicates' => $skippedDuplicates,
            'deactivated_rules' => $deactivatedRules,
            'dry_run' => $dryRun,
            'as_of_date' => $asOfDate,
            'created_transactions' => $createdTransactions,
        ];
    } catch (Throwable $exception) {
        if ($startedTx && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
}
