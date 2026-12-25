<?php

declare(strict_types=1);

namespace Tests\Unit\Time;

use App\Modules\Time\Exceptions\LeaveBalanceException;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Services\LeaveEquation;
use Tests\TestCase;

class LeaveEquationTest extends TestCase
{
    public function test_equation_accounts_for_every_ledger_account(): void
    {
        $entries = [
            $this->entry('GRANT', 4800),
            $this->entry('ADJUST', -480),
            $this->entry('RESERVE', -960),
            $this->entry('CONSUME', -1440),
            $this->entry('RELEASE', 960),
            $this->entry('EXPIRE', -1200),
            $this->entry('REVERSE', 480),
        ];

        $summary = LeaveEquation::summarize($entries);

        $this->assertSame(4800, $summary['granted']);
        $this->assertSame(960, $summary['reserved']);
        $this->assertSame(1440, $summary['consumed']);
        $this->assertSame(960, $summary['released']);
        $this->assertSame(1200, $summary['expired']);
        $this->assertSame(-480, $summary['adjusted']);
        $this->assertSame(480, $summary['reversed']);
        $this->assertSame(4800 - 960 - 1440 + 960 - 1200 - 480 + 480, $summary['balance']);
        $this->assertSame($summary['balance'], $summary['available']);
        $this->assertSame(0, $summary['unexplained_difference']);
    }

    public function test_available_excludes_reserve_and_balance_is_total(): void
    {
        $summary = LeaveEquation::summarize([
            $this->entry('GRANT', 4800),
            $this->entry('RESERVE', -960),
        ]);

        $this->assertSame(3840, $summary['balance']);
        $this->assertSame(3840, $summary['available']);
    }

    public function test_negative_quantity_is_rejected(): void
    {
        $this->expectException(LeaveBalanceException::class);

        LeaveEquation::assertDirection('RESERVE', 1);
    }

    public function test_balance_can_be_asserted_exact(): void
    {
        $summary = LeaveEquation::summarize([$this->entry('GRANT', 480)]);

        LeaveEquation::assertNonNegative($summary, allowNegative: false);
        $this->assertSame(0, $summary['unexplained_difference']);
    }

    public function test_negative_available_without_permission_is_rejected(): void
    {
        $this->expectException(LeaveBalanceException::class);

        LeaveEquation::assertNonNegative(
            LeaveEquation::summarize([$this->entry('GRANT', 480), $this->entry('CONSUME', -960)]),
            allowNegative: false,
        );
    }

    public function test_revoked_future_leave_clears_pending_and_effective_consumption_on_current_and_future_dates(): void
    {
        $grant = $this->entry('GRANT', 4800, null, 'ACCRUAL', '2026', '2026-01-01');
        $reserve = $this->entry('RESERVE', -960, 77, 'LEAVE_REQUEST', '77', '2026-11-23');
        $release = $this->entry('RELEASE', 960, 77, 'LEAVE_REQUEST', '77', '2026-12-01');
        $consume = $this->entry('CONSUME', -960, 77, 'LEAVE_REQUEST', '77', '2026-12-01');
        $reverse = $this->entry('REVERSE', 960, 77, 'LEAVE_REVOKE', '77', '2026-11-23');

        $current = LeaveEquation::summarize([$grant, $reserve, $reverse]);

        $this->assertArrayHasKey('effective_consumed', $current);
        $this->assertSame(4800, $current['granted']);
        $this->assertSame(960, $current['reserved']);
        $this->assertSame(0, $current['consumed']);
        $this->assertSame(0, $current['released']);
        $this->assertSame(960, $current['reversed']);
        $this->assertSame(0, $current['pending']);
        $this->assertSame(0, $current['effective_consumed']);
        $this->assertSame(4800, $current['balance']);
        $this->assertSame(4800, $current['available']);
        $this->assertSame(0, $current['unexplained_difference']);

        $future = LeaveEquation::summarize([$grant, $reserve, $release, $consume, $reverse]);

        $this->assertSame(4800, $future['granted']);
        $this->assertSame(960, $future['reserved']);
        $this->assertSame(960, $future['consumed']);
        $this->assertSame(960, $future['released']);
        $this->assertSame(960, $future['reversed']);
        $this->assertSame(0, $future['pending']);
        $this->assertSame(0, $future['effective_consumed']);
        $this->assertSame(4800, $future['balance']);
        $this->assertSame(4800, $future['available']);
        $this->assertSame(0, $future['unexplained_difference']);
    }

    public function test_non_consumption_reverse_does_not_affect_pending_or_effective_consumption(): void
    {
        $summary = LeaveEquation::summarize([
            $this->entry('GRANT', 4800, null, 'ACCRUAL', '2026', '2026-01-01'),
            // Outstanding hold sharing its key with a non-consume reversal.
            $this->entry('RESERVE', -480, 91, 'LEAVE_REQUEST', '91', '2026-11-23'),
            $this->entry('REVERSE', -240, 91, 'ADJUSTMENT', 'adj-91', '2026-11-23'),
            // Effective consumption sharing its key with a non-consume reversal.
            $this->entry('CONSUME', -960, 92, 'LEAVE_REQUEST', '92', '2026-11-23'),
            $this->entry('REVERSE', -480, 92, 'ADJUSTMENT', 'adj-92', '2026-11-23'),
        ]);

        $this->assertArrayHasKey('effective_consumed', $summary);
        $this->assertSame(480, $summary['pending']);
        $this->assertSame(960, $summary['effective_consumed']);
        $this->assertSame(480, $summary['reserved']);
        $this->assertSame(960, $summary['consumed']);
        $this->assertSame(-720, $summary['reversed']);
        $this->assertSame(2640, $summary['balance']);
        $this->assertSame(0, $summary['unexplained_difference']);
    }

    public function test_multiple_cases_of_same_type_derive_pending_and_effective_consumption_independently(): void
    {
        $summary = LeaveEquation::summarize([
            $this->entry('GRANT', 4800, null, 'ACCRUAL', '2026', '2026-01-01'),
            // Case 101: legacy consumed hold with no release row is not pending.
            $this->entry('RESERVE', -480, 101, 'LEAVE_REQUEST', '101', '2026-11-23'),
            $this->entry('CONSUME', -480, 101, 'LEAVE_REQUEST', '101', '2026-11-23'),
            // Case 102: still pending.
            $this->entry('RESERVE', -960, 102, 'LEAVE_REQUEST', '102', '2026-11-23'),
            // Case 103: cancelled hold.
            $this->entry('RESERVE', -240, 103, 'LEAVE_REQUEST', '103', '2026-11-23'),
            $this->entry('RELEASE', 240, 103, 'LEAVE_REQUEST', '103', '2026-11-23'),
            // Case 104: consumed then revoked.
            $this->entry('RESERVE', -720, 104, 'LEAVE_REQUEST', '104', '2026-11-23'),
            $this->entry('RELEASE', 720, 104, 'LEAVE_REQUEST', '104', '2026-12-01'),
            $this->entry('CONSUME', -720, 104, 'LEAVE_REQUEST', '104', '2026-12-01'),
            $this->entry('REVERSE', 720, 104, 'LEAVE_REVOKE', '104', '2026-11-23'),
        ]);

        $this->assertArrayHasKey('effective_consumed', $summary);
        $this->assertSame(960, $summary['pending']);
        $this->assertSame(480, $summary['effective_consumed']);
        $this->assertSame(480 + 960 + 240 + 720, $summary['reserved']);
        $this->assertSame(480 + 720, $summary['consumed']);
        $this->assertSame(240 + 720, $summary['released']);
        $this->assertSame(720, $summary['reversed']);
        $this->assertSame(2880, $summary['balance']);
        $this->assertSame(0, $summary['unexplained_difference']);
    }

    public function test_entries_without_case_id_group_by_source_type_and_source_id(): void
    {
        $summary = LeaveEquation::summarize([
            $this->entry('RESERVE', -480, null, 'LEAVE_REQUEST', 'legacy-1'),
            $this->entry('CONSUME', -480, null, 'LEAVE_REQUEST', 'legacy-1'),
            $this->entry('RESERVE', -240, null, 'LEAVE_REQUEST', 'legacy-2'),
            $this->entry('RESERVE', -120, null, 'OTHER', 'legacy-2'),
        ]);

        $this->assertArrayHasKey('effective_consumed', $summary);
        $this->assertSame(360, $summary['pending']);
        $this->assertSame(480, $summary['effective_consumed']);
    }

    public function test_same_day_consume_and_revoke_restores_net_consumption_and_balance(): void
    {
        $summary = LeaveEquation::summarize([
            $this->entry('GRANT', 4800, null, 'ACCRUAL', '2026', '2026-11-23'),
            $this->entry('RESERVE', -960, 120, 'LEAVE_REQUEST', '120', '2026-11-23'),
            $this->entry('RELEASE', 960, 120, 'LEAVE_REQUEST', '120', '2026-11-23'),
            $this->entry('CONSUME', -960, 120, 'LEAVE_REQUEST', '120', '2026-11-23'),
            $this->entry('REVERSE', 960, 120, 'LEAVE_REVOKE', '120', '2026-11-23'),
        ]);

        $this->assertArrayHasKey('effective_consumed', $summary);
        $this->assertSame(0, $summary['pending']);
        $this->assertSame(0, $summary['effective_consumed']);
        $this->assertSame(4800, $summary['balance']);
        $this->assertSame(4800, $summary['available']);
        $this->assertSame(960, $summary['reserved']);
        $this->assertSame(960, $summary['consumed']);
        $this->assertSame(960, $summary['released']);
        $this->assertSame(960, $summary['reversed']);
        $this->assertSame(0, $summary['unexplained_difference']);
    }

    private function entry(
        string $account,
        int $quantity,
        ?int $caseId = null,
        string $sourceType = 'TEST',
        string $sourceId = '1',
        string $effectiveOn = '2026-11-23',
    ): LeaveLedgerEntry {
        $entry = new LeaveLedgerEntry([
            'account' => $account,
            'quantity_minutes' => $quantity,
            'employment_id' => 1,
            'leave_type_id' => 1,
            'business_date' => $effectiveOn,
            'effective_on' => $effectiveOn,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'case_id' => $caseId,
            'reason' => 'test',
            'recorded_at' => $effectiveOn.' 09:00:00',
        ]);

        return $entry;
    }
}
