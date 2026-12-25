<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Exceptions\LeaveBalanceException;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Services\LeaveBalanceService;
use App\Modules\Time\Services\LeaveLedgerService;
use Tests\Support\Time\TimeTestCase;

class LeaveLedgerBalanceTest extends TimeTestCase
{
    public function test_all_ledger_accounts_are_reflected_and_equation_holds_exactly(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);

        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening accrual');
        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Annual leave');
        $ledger->consume(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Approved leave');
        $ledger->expire(1, $type->id, 1200, '2026-11-23', 'EXPIRY', '2026', 'Year-end expiry');
        $ledger->adjust(1, $type->id, 480, '2026-11-23', 'ADJUSTMENT', 'adj-1', 'Approved adjustment');
        $ledger->reverse(
            1, $type->id, -480, '2026-11-23', 'ADJUSTMENT', 'adj-1',
            'Partially reverse an earlier grant', null, 'GRANT',
        );

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-11-23');

        $this->assertSame(4800, $balance['granted']);
        $this->assertSame(960, $balance['reserved']);
        $this->assertSame(960, $balance['consumed']);
        $this->assertSame(960, $balance['released']);
        $this->assertSame(1200, $balance['expired']);
        $this->assertSame(480, $balance['adjusted']);
        $this->assertSame(-480, $balance['reversed']);
        $this->assertSame(2640, $balance['balance']);
        $this->assertSame(0, $balance['unexplained_difference']);
        $this->assertSame('5.50', $balance['balance_days']);
    }

    public function test_reserve_reduces_available_and_release_restores(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Leave');
        $this->assertSame(3840, app(LeaveBalanceService::class)->available(1, $type->id, '2026-11-23'));

        $ledger->release(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Rejected');
        $this->assertSame(4800, app(LeaveBalanceService::class)->available(1, $type->id, '2026-11-23'));
    }

    public function test_no_negative_balance_unless_type_allows_it(): void
    {
        $type = $this->leaveType(['allow_negative' => false]);
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, $type->id, 480, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        $this->expectException(LeaveBalanceException::class);

        app(LeaveLedgerService::class)->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-2', 'Overbook');
    }

    public function test_negative_balance_is_permitted_when_type_allows_it(): void
    {
        $type = $this->leaveType(['allow_negative' => true]);
        $this->leaveAccount($type);

        app(LeaveLedgerService::class)->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-3', 'Overbook allowed');

        $this->assertSame(-960, app(LeaveBalanceService::class)->available(1, $type->id, '2026-11-23'));
    }

    public function test_day_display_uses_legal_entity_standard_day(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, $type->id, 240, '2026-01-01', 'ACCRUAL', '2026', 'Half day');

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-11-23');

        $this->assertSame('0.50', $balance['balance_days']);
        $this->assertSame(240, $balance['balance_minutes']);
    }

    public function test_duplicate_source_append_is_idempotent(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);

        $first = $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $second = $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, LeaveLedgerEntry::query()->count());
    }

    public function test_revoked_future_leave_clears_derived_pending_and_consumption_as_of_today_and_leave_date(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening accrual');
        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', '77', 'Future leave', caseId: 77);
        $ledger->consume(1, $type->id, 960, '2026-12-01', 'LEAVE_REQUEST', '77', 'Approved future leave', caseId: 77);
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 960,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REVOKE',
            sourceId: '77',
            reason: 'Revoked future leave',
            targetAccount: 'CONSUME',
            caseId: 77,
        );

        $balances = app(LeaveBalanceService::class);

        $today = $balances->forType(1, $type->id, '2026-11-23');
        $this->assertSame(4800, $today['granted']);
        $this->assertSame(960, $today['reserved']);
        $this->assertSame(0, $today['consumed']);
        $this->assertSame(0, $today['released']);
        $this->assertSame(960, $today['reversed']);
        $this->assertSame(0, $today['pending']);
        $this->assertSame(0, $today['effective_consumed']);
        $this->assertSame(4800, $today['balance']);
        $this->assertSame(4800, $today['available']);
        $this->assertSame(0, $today['unexplained_difference']);

        $leaveDate = $balances->forType(1, $type->id, '2026-12-01');
        $this->assertSame(4800, $leaveDate['granted']);
        $this->assertSame(960, $leaveDate['reserved']);
        $this->assertSame(960, $leaveDate['consumed']);
        $this->assertSame(960, $leaveDate['released']);
        $this->assertSame(960, $leaveDate['reversed']);
        $this->assertSame(0, $leaveDate['pending']);
        $this->assertSame(0, $leaveDate['effective_consumed']);
        $this->assertSame(4800, $leaveDate['balance']);
        $this->assertSame(4800, $leaveDate['available']);
        $this->assertSame(0, $leaveDate['unexplained_difference']);
    }

    public function test_non_consumption_reverse_does_not_settle_pending_or_reduce_effective_consumption(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening accrual');
        $ledger->reserve(1, $type->id, 480, '2026-11-23', 'LEAVE_REQUEST', 'legacy-hold', 'Hold');
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: -240,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REQUEST',
            sourceId: 'legacy-hold',
            reason: 'Non-consume grant reversal',
            targetAccount: 'GRANT',
        );
        $ledger->consume(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'legacy-consume', 'Consume');
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: -480,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REQUEST',
            sourceId: 'legacy-consume',
            reason: 'Non-consume grant reversal',
            targetAccount: 'GRANT',
        );

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-11-23');

        $this->assertSame(480, $balance['pending']);
        $this->assertSame(960, $balance['effective_consumed']);
        $this->assertSame(480, $balance['reserved']);
        $this->assertSame(960, $balance['consumed']);
        $this->assertSame(-720, $balance['reversed']);
        $this->assertSame(2640, $balance['balance']);
        $this->assertSame(0, $balance['unexplained_difference']);
    }

    public function test_same_day_consume_and_reverse_restores_net_consumption_and_balance(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', '88', 'Leave', caseId: 88);
        $ledger->consume(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', '88', 'Approved', caseId: 88);
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 960,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REVOKE',
            sourceId: '88',
            reason: 'Revoked',
            targetAccount: 'CONSUME',
            caseId: 88,
        );

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-11-23');

        $this->assertSame(0, $balance['pending']);
        $this->assertSame(0, $balance['effective_consumed']);
        $this->assertSame(4800, $balance['balance']);
        $this->assertSame(4800, $balance['available']);
        $this->assertSame(960, $balance['reserved']);
        $this->assertSame(960, $balance['consumed']);
        $this->assertSame(960, $balance['released']);
        $this->assertSame(960, $balance['reversed']);
        $this->assertSame(0, $balance['unexplained_difference']);
    }

    public function test_multiple_cases_derive_pending_and_effective_consumption_independently(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        // Case 201: approved and revoked in the future -> effective 0, not pending.
        $ledger->reserve(1, $type->id, 480, '2026-11-23', 'LEAVE_REQUEST', '201', 'Case 201', caseId: 201);
        $ledger->consume(1, $type->id, 480, '2026-12-01', 'LEAVE_REQUEST', '201', 'Approved 201', caseId: 201);
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 480,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REVOKE',
            sourceId: '201',
            reason: 'Revoked 201',
            targetAccount: 'CONSUME',
            caseId: 201,
        );

        // Case 202: still pending.
        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', '202', 'Case 202', caseId: 202);

        // Case 203: approved and still consumed.
        $ledger->reserve(1, $type->id, 240, '2026-11-23', 'LEAVE_REQUEST', '203', 'Case 203', caseId: 203);
        $ledger->consume(1, $type->id, 240, '2026-11-23', 'LEAVE_REQUEST', '203', 'Approved 203', caseId: 203);

        // Case 204: legacy consumed hold with no RELEASE row; per-key derivation
        // must not report it as pending just because cumulative released is lower.
        LeaveLedgerEntry::query()->create([
            'employment_id' => 1,
            'leave_type_id' => $type->id,
            'account' => 'RESERVE',
            'quantity_minutes' => -300,
            'business_date' => '2026-11-23',
            'effective_on' => '2026-11-23',
            'source_type' => 'LEAVE_REQUEST',
            'source_id' => '204',
            'case_id' => 204,
            'reason' => 'Legacy hold',
            'entry_hash' => hash('sha256', 'legacy-204-reserve'),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
        LeaveLedgerEntry::query()->create([
            'employment_id' => 1,
            'leave_type_id' => $type->id,
            'account' => 'CONSUME',
            'quantity_minutes' => -300,
            'business_date' => '2026-11-23',
            'effective_on' => '2026-11-23',
            'source_type' => 'LEAVE_REQUEST',
            'source_id' => '204',
            'case_id' => 204,
            'reason' => 'Legacy consume',
            'entry_hash' => hash('sha256', 'legacy-204-consume'),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-12-01');

        $this->assertSame(960, $balance['pending']);
        $this->assertSame(540, $balance['effective_consumed']);
        $this->assertSame(1980, $balance['reserved']);
        $this->assertSame(720, $balance['released']);
        $this->assertSame(1020, $balance['consumed']);
        $this->assertSame(480, $balance['reversed']);
        $this->assertSame(3000, $balance['balance']);
        $this->assertSame(0, $balance['unexplained_difference']);
    }
}
