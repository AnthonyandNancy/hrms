<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Exceptions\LeaveBalanceException;
use App\Modules\Time\Models\LeaveLedgerEntry;

/**
 * Account direction:
 * GRANT +, RESERVE -, CONSUME -, RELEASE +, EXPIRE -, ADJUST +/-, REVERSE +/-.
 *
 * The reported balance is the sum of all signed ledger quantities. Available
 * is the amount that may still be reserved; it equals balance because RESERVE
 * is itself already a negative ledger quantity, and RELEASE/REVERSE add back.
 */
final class LeaveEquation
{
    /** @var list<string> */
    public const POSITIVE = ['GRANT', 'RELEASE'];

    /** @var list<string> */
    public const NEGATIVE = ['RESERVE', 'CONSUME', 'EXPIRE'];

    /** @var list<string> */
    public const CONTROLLED_SIGN = ['ADJUST', 'REVERSE'];

    /** @var list<string> */
    public const ALL = ['GRANT', 'RESERVE', 'CONSUME', 'RELEASE', 'EXPIRE', 'ADJUST', 'REVERSE'];

    /**
     * @param  iterable<LeaveLedgerEntry>  $entries
     * @return array{
     *   granted: int,
     *   reserved: int,
     *   pending: int,
     *   consumed: int,
     *   effective_consumed: int,
     *   released: int,
     *   expired: int,
     *   adjusted: int,
     *   reversed: int,
     *   balance: int,
     *   available: int,
     *   unexplained_difference: int
     * }
     */
    public static function summarize(iterable $entries): array
    {
        $summary = [
            'granted' => 0,
            'reserved' => 0,
            'pending' => 0,
            'consumed' => 0,
            'effective_consumed' => 0,
            'released' => 0,
            'expired' => 0,
            'adjusted' => 0,
            'reversed' => 0,
            'balance' => 0,
            'available' => 0,
            'unexplained_difference' => 0,
        ];

        /**
         * Per-request buckets keyed by case_id when present, otherwise by
         * source_type:source_id. Cumulative account totals stay global, while
         * pending and effective consumption are derived per request.
         *
         * @var array<string, array{
         *   has_reserve: bool,
         *   reserved: int,
         *   has_release: bool,
         *   has_consume: bool,
         *   has_revoke_reverse: bool,
         *   consume_net: int
         * }> $groups
         */
        $groups = [];

        foreach ($entries as $entry) {
            $quantity = (int) $entry->quantity_minutes;
            $account = (string) $entry->account;
            $sourceType = (string) $entry->source_type;
            $caseId = $entry->case_id;
            $key = $caseId !== null && (int) $caseId > 0
                ? 'case:'.(int) $caseId
                : $sourceType.':'.(string) $entry->source_id;

            $groups[$key] ??= [
                'has_reserve' => false,
                'reserved' => 0,
                'has_release' => false,
                'has_consume' => false,
                'has_revoke_reverse' => false,
                'consume_net' => 0,
            ];

            match ($account) {
                'GRANT' => $summary['granted'] += abs($quantity),
                'RESERVE' => $summary['reserved'] += abs($quantity),
                'CONSUME' => $summary['consumed'] += abs($quantity),
                'RELEASE' => $summary['released'] += abs($quantity),
                'EXPIRE' => $summary['expired'] += abs($quantity),
                'ADJUST' => $summary['adjusted'] += $quantity,
                'REVERSE' => $summary['reversed'] += $quantity,
                default => throw LeaveBalanceException::invalidState(
                    'Unknown leave ledger account.',
                    ['account' => $account],
                ),
            };

            $summary['balance'] += $quantity;

            if ($account === 'RESERVE') {
                $groups[$key]['has_reserve'] = true;
                $groups[$key]['reserved'] += $quantity;
            } elseif ($account === 'RELEASE') {
                $groups[$key]['has_release'] = true;
            } elseif ($account === 'CONSUME') {
                $groups[$key]['has_consume'] = true;
                $groups[$key]['consume_net'] += $quantity;
            } elseif ($account === 'REVERSE' && $sourceType === 'LEAVE_REVOKE') {
                $groups[$key]['has_revoke_reverse'] = true;
                $groups[$key]['consume_net'] += $quantity;
            }
        }

        foreach ($groups as $group) {
            if ($group['has_reserve']
                && ! $group['has_release']
                && ! $group['has_consume']
                && ! $group['has_revoke_reverse']) {
                $summary['pending'] += abs($group['reserved']);
            }

            $summary['effective_consumed'] += max(0, -$group['consume_net']);
        }

        // Opening is any pre-period GRANT and is included in granted; the
        // equation is checked by independently reconstructing closing from
        // each account's signed contribution.
        $reconstructed = $summary['granted']
            - $summary['reserved']
            - $summary['consumed']
            + $summary['released']
            - $summary['expired']
            + $summary['adjusted']
            + $summary['reversed'];

        $summary['available'] = $summary['balance'];
        $summary['unexplained_difference'] = $summary['balance'] - $reconstructed;

        return $summary;
    }

    public static function assertDirection(string $account, int $quantity): void
    {
        if (! in_array($account, self::ALL, true)) {
            throw LeaveBalanceException::invalidState('Unknown leave ledger account.', ['account' => $account]);
        }

        if (in_array($account, self::POSITIVE, true) && $quantity <= 0) {
            throw LeaveBalanceException::invalidQuantity($account, $quantity);
        }

        if (in_array($account, self::NEGATIVE, true) && $quantity >= 0) {
            throw LeaveBalanceException::invalidQuantity($account, $quantity);
        }

        if ($quantity === 0) {
            throw LeaveBalanceException::invalidQuantity($account, $quantity);
        }
    }

    /**
     * @param  array{balance: int, available: int}  $summary
     */
    public static function assertNonNegative(array $summary, bool $allowNegative): void
    {
        if (! $allowNegative && $summary['available'] < 0) {
            throw LeaveBalanceException::negativeNotAllowed($summary['available']);
        }
    }
}
