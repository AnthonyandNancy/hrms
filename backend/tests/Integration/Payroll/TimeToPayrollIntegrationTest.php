<?php

declare(strict_types=1);

namespace Tests\Integration\Payroll;

use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeavePolicyVersion;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\PayrollInputDirectoryService;
use Tests\Support\PayrollTestCase;

/**
 * Time -> Payroll integration through the Time\Contracts\PayrollInputDirectory
 * contract. Minutes are integer and the payroll calculation never reads Time
 * models directly.
 */
final class TimeToPayrollIntegrationTest extends PayrollTestCase
{
    public function test_unpaid_leave_reduces_gross_and_paid_leave_does_not(): void
    {
        $base = $this->seedPayrollBase(1_000_000);

        $annual = $this->leaveType('ANNUAL', 'Annual leave');
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($annual, 'PAID');
        $this->policy($unpaid, 'UNPAID');

        // 480 scheduled minutes; 240 worked, 240 annual paid, zero unpaid.
        $this->attendance($base['employment_id'], '2026-01-05', 480, 240, 0);
        $this->leaveEntry($base['employment_id'], $annual->id, '2026-01-05', -240);
        $this->closeTimeFact((int) $base['employment_id'], '2026-01', [[
            'business_date' => '2026-01-05',
            'scheduled_minutes' => 480,
            'worked_minutes' => 240,
            'paid_leave_minutes' => 240,
        ]]);

        $paidOnlyGross = $this->calculateGross($base, '2026-01');
        $this->assertSame(1_000_000, $paidOnlyGross);

        // The next month is a full day of unpaid leave.
        $this->attendance($base['employment_id'], '2026-02-05', 480, 0, 0);
        $this->leaveEntry($base['employment_id'], $unpaid->id, '2026-02-05', -480);
        $this->closeTimeFact((int) $base['employment_id'], '2026-02', [[
            'business_date' => '2026-02-05',
            'scheduled_minutes' => 480,
            'worked_minutes' => 0,
            'unpaid_leave_minutes' => 480,
        ]]);

        $unpaidGross = $this->calculateGross($base, '2026-02');
        $this->assertLessThan($paidOnlyGross, $unpaidGross);
        $this->assertGreaterThan(0, $unpaidGross);
    }

    public function test_overtime_minutes_add_a_traceable_earning(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $this->attendance($base['employment_id'], '2026-03-05', 480, 480, 120);
        $this->closeTimeFact((int) $base['employment_id'], '2026-03', [[
            'business_date' => '2026-03-05',
            'scheduled_minutes' => 480,
            'worked_minutes' => 480,
            'overtime_pay_minutes' => 120,
        ]]);

        $overtimeGross = $this->calculateGross($base, '2026-03');
        $this->assertGreaterThan(1_000_000, $overtimeGross);
    }

    public function test_directory_reports_recorded_attendance_only_when_evidence_exists(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $directory = app(PayrollInputDirectoryService::class);

        $this->assertFalse($directory->hasRecordedAttendance((int) $base['employment_id'], '2026-05'));

        $this->attendance($base['employment_id'], '2026-05-05', 480, 480, 0);

        $this->assertTrue($directory->hasRecordedAttendance((int) $base['employment_id'], '2026-05'));
    }

    public function test_directory_ignores_fully_reversed_revoked_leave_but_counts_active_consumption(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $annual = $this->leaveType('ANNUAL', 'Annual leave');
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($annual, 'PAID');
        $this->policy($unpaid, 'UNPAID');
        $directory = app(PayrollInputDirectoryService::class);

        // A revoked leave has CONSUME -480 and REVERSE +480 in the period:
        // net consumption is zero and must not count as payroll time evidence.
        $revokedCaseId = 7001;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $annual->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $annual->id)->value('id'),
            'case_id' => $revokedCaseId,
            'from_date' => '2026-06-05',
            'to_date' => '2026-06-05',
            'minutes' => 480,
            'state' => 'REVOKED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $annual->id, 'CONSUME', -480, '2026-06-05', $revokedCaseId);
        $this->leaveLedgerCaseEntry($employmentId, (int) $annual->id, 'REVERSE', 480, '2026-06-05', $revokedCaseId);

        $this->assertFalse(
            $directory->hasRecordedAttendance($employmentId, '2026-06'),
            'A revoked leave whose ledger nets to zero is not payroll time evidence.',
        );

        // An active approved leave with net consumption still counts and
        // still requires a closed fact.
        $activeCaseId = 7002;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $unpaid->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $unpaid->id)->value('id'),
            'case_id' => $activeCaseId,
            'from_date' => '2026-07-06',
            'to_date' => '2026-07-06',
            'minutes' => 480,
            'state' => 'APPROVED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'CONSUME', -480, '2026-07-06', $activeCaseId);

        $this->assertTrue($directory->hasRecordedAttendance($employmentId, '2026-07'));
    }

    public function test_directory_treats_legacy_null_case_consume_as_evidence_unless_reversed(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($unpaid, 'UNPAID');
        $directory = app(PayrollInputDirectoryService::class);

        // Legacy/manual entries have case_id = null. A lone CONSUME remains
        // payroll evidence, matching existing integration fixtures.
        $sourceId = 'LEGACY-'.bin2hex(random_bytes(4));
        $this->leaveLedgerNullCaseEntry($employmentId, (int) $unpaid->id, 'CONSUME', -480, '2026-08-05', 'LEGACY', $sourceId);

        $this->assertTrue($directory->hasRecordedAttendance($employmentId, '2026-08'));

        // Reverse by source identity nets the legacy entry to zero.
        LeaveLedgerEntry::query()->create([
            'employment_id' => $employmentId,
            'leave_type_id' => (int) $unpaid->id,
            'account' => 'REVERSE',
            'quantity_minutes' => 480,
            'business_date' => '2026-08-05',
            'effective_on' => '2026-08-05',
            'source_type' => 'LEGACY',
            'source_id' => $sourceId,
            'case_id' => null,
            'reason' => 'Synthetic legacy reversal',
            'entry_hash' => hash('sha256', 'legacy-reverse|'.$sourceId),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);

        $this->assertFalse($directory->hasRecordedAttendance($employmentId, '2026-08'));
    }

    public function test_directory_treats_revoked_leave_as_no_evidence_even_when_reversal_is_in_a_later_period(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $annual = $this->leaveType('ANNUAL', 'Annual leave');
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($annual, 'PAID');
        $this->policy($unpaid, 'UNPAID');
        $directory = app(PayrollInputDirectoryService::class);

        // Original month carries only CONSUME; the REVERSE is effective in the
        // next month. The case projection is REVOKED, so no period may treat
        // this leave as payroll time evidence.
        $revokedCaseId = 7101;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $annual->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $annual->id)->value('id'),
            'case_id' => $revokedCaseId,
            'from_date' => '2026-09-07',
            'to_date' => '2026-09-07',
            'minutes' => 480,
            'state' => 'REVOKED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $annual->id, 'CONSUME', -480, '2026-09-07', $revokedCaseId);
        $this->leaveLedgerCaseEntry($employmentId, (int) $annual->id, 'REVERSE', 480, '2026-10-05', $revokedCaseId);

        $this->assertFalse(
            $directory->hasRecordedAttendance($employmentId, '2026-09'),
            'The original month of a cross-month revoked leave must not count as payroll evidence.',
        );
        $this->assertFalse(
            $directory->hasRecordedAttendance($employmentId, '2026-10'),
            'The reversal month alone must not count as payroll evidence.',
        );

        // A still-approved leave with a later partial reversal keeps its
        // remaining consumption as evidence in the original month.
        $approvedCaseId = 7102;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $unpaid->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $unpaid->id)->value('id'),
            'case_id' => $approvedCaseId,
            'from_date' => '2026-11-02',
            'to_date' => '2026-11-02',
            'minutes' => 480,
            'state' => 'APPROVED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'CONSUME', -480, '2026-11-02', $approvedCaseId);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'REVERSE', 240, '2026-12-02', $approvedCaseId);

        $this->assertTrue($directory->hasRecordedAttendance($employmentId, '2026-11'));
        $this->assertFalse($directory->hasRecordedAttendance($employmentId, '2026-12'));
    }

    public function test_directory_counts_an_approved_leave_spanning_a_month_boundary_in_both_months(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $annual = $this->leaveType('ANNUAL', 'Annual leave');
        $this->policy($annual, 'PAID');
        $directory = app(PayrollInputDirectoryService::class);

        // LeaveApprovalService posts the whole CONSUME on the request start
        // date (the previous month), while the projection covers both months.
        $caseId = 7201;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $annual->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $annual->id)->value('id'),
            'case_id' => $caseId,
            'from_date' => '2026-05-30',
            'to_date' => '2026-06-02',
            'minutes' => 960,
            'state' => 'APPROVED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $annual->id, 'CONSUME', -960, '2026-05-30', $caseId);

        $this->assertTrue($directory->hasRecordedAttendance($employmentId, '2026-05'));
        $this->assertTrue(
            $directory->hasRecordedAttendance($employmentId, '2026-06'),
            'An approved leave spanning the month boundary is Time evidence for the later month too.',
        );
    }

    public function test_directory_does_not_count_an_approved_leave_whose_consumption_was_fully_reversed(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($unpaid, 'UNPAID');
        $directory = app(PayrollInputDirectoryService::class);

        $caseId = 7202;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $unpaid->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $unpaid->id)->value('id'),
            'case_id' => $caseId,
            'from_date' => '2026-07-06',
            'to_date' => '2026-07-06',
            'minutes' => 480,
            'state' => 'APPROVED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'CONSUME', -480, '2026-07-06', $caseId);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'REVERSE', 480, '2026-07-06', $caseId);

        $this->assertFalse(
            $directory->hasRecordedAttendance($employmentId, '2026-07'),
            'An approved leave whose consumption nets to zero is not payroll time evidence.',
        );
    }

    public function test_attendance_evidence_excludes_revoked_leave_with_residual_consumption(): void
    {
        $base = $this->seedPayrollBase(1_000_000);
        $employmentId = (int) $base['employment_id'];
        $unpaid = $this->leaveType('UNPAID', 'Unpaid leave');
        $this->policy($unpaid, 'UNPAID');
        $directory = app(PayrollInputDirectoryService::class);

        $caseId = 7203;
        LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => 10,
            'leave_type_id' => (int) $unpaid->id,
            'leave_policy_version_id' => (int) LeavePolicyVersion::query()
                ->where('leave_type_id', $unpaid->id)->value('id'),
            'case_id' => $caseId,
            'from_date' => '2026-08-06',
            'to_date' => '2026-08-06',
            'minutes' => 480,
            'state' => 'REVOKED',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
        $this->leaveLedgerCaseEntry($employmentId, (int) $unpaid->id, 'CONSUME', -480, '2026-08-06', $caseId);

        $this->assertFalse($directory->hasRecordedAttendance($employmentId, '2026-08'));
        $evidence = $directory->attendanceForPeriod($employmentId, '2026-08');
        $this->assertNotNull($evidence);
        $this->assertSame(0, $evidence->paidLeaveMinutes);
        $this->assertSame(0, $evidence->unpaidLeaveMinutes);
        $this->assertSame([], $evidence->leaveConsumption);
    }

    private function leaveLedgerCaseEntry(int $employmentId, int $leaveTypeId, string $account, int $minutes, string $effectiveOn, int $caseId): void
    {
        LeaveLedgerEntry::query()->create([
            'employment_id' => $employmentId,
            'leave_type_id' => $leaveTypeId,
            'account' => $account,
            'quantity_minutes' => $minutes,
            'business_date' => $effectiveOn,
            'effective_on' => $effectiveOn,
            'source_type' => $account === 'CONSUME' ? 'LEAVE_REQUEST' : 'LEAVE_REVOKE',
            'source_id' => (string) $caseId,
            'case_id' => $caseId,
            'reason' => 'Synthetic '.$account.' ledger entry',
            'entry_hash' => hash('sha256', $account.'|'.$caseId.'|'.$minutes),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
    }

    private function leaveLedgerNullCaseEntry(int $employmentId, int $leaveTypeId, string $account, int $minutes, string $effectiveOn, string $sourceType, string $sourceId): void
    {
        LeaveLedgerEntry::query()->create([
            'employment_id' => $employmentId,
            'leave_type_id' => $leaveTypeId,
            'account' => $account,
            'quantity_minutes' => $minutes,
            'business_date' => $effectiveOn,
            'effective_on' => $effectiveOn,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'case_id' => null,
            'reason' => 'Synthetic legacy '.$account.' ledger entry',
            'entry_hash' => hash('sha256', 'legacy|'.$sourceId.'|'.$account),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
    }

    private function policy(LeaveType $type, string $treatment): LeavePolicyVersion
    {
        return LeavePolicyVersion::query()->create([
            'leave_type_id' => (int) $type->id,
            'version' => 1,
            'status' => 'PUBLISHED',
            'effective_from' => '2026-01-01',
            'effective_to' => '9999-12-31',
            'applies_to_json' => ['scope' => 'COMPANY'],
            'accrual_json' => ['mode' => 'ANNUAL_FIXED', 'minutes_per_year' => 4800],
            'payroll_treatment' => $treatment,
            'paid_ratio_scaled' => null,
            'carryover_json' => null,
            'min_notice_days' => 0,
            'max_consecutive_days' => null,
            'requires_attachment_over_days' => null,
            'allow_half_day' => true,
            'legal_basis' => 'DEMO',
            'published_at' => $this->clock->now(),
            'published_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function leaveType(string $code, string $name): LeaveType
    {
        return LeaveType::query()->create([
            'code' => $code,
            'name' => $name,
            'is_statutory' => false,
            'is_annual' => $code === 'ANNUAL',
            'unit' => 'DAY',
            'annual_entitlement_days' => '0.00',
            'requires_attachment' => false,
            'allow_negative' => false,
            'expiry_rule_json' => null,
            'legal_basis' => 'DEMO',
            'version' => 1,
        ]);
    }

    private function attendance(int $employmentId, string $date, int $scheduled, int $worked, int $overtime): void
    {
        AttendanceDay::query()->create([
            'employment_id' => $employmentId,
            'business_date' => $date,
            'shift_template_id' => null,
            'scheduled_minutes' => $scheduled,
            'worked_minutes' => $worked,
            'overtime_minutes' => $overtime,
            'late_minutes' => 0,
            'early_leave_minutes' => 0,
            'absence_minutes' => max(0, $scheduled - $worked),
            'status' => 'CALCULATED',
            'rule_version' => 'DEMO',
            'source_hash' => hash('sha256', $date.'|'.$scheduled.'|'.$worked.'|'.$overtime),
            'calculated_at' => $this->clock->now(),
        ]);
    }

    private function leaveEntry(int $employmentId, int $leaveTypeId, string $effectiveOn, int $minutes): void
    {
        LeaveLedgerEntry::query()->create([
            'employment_id' => $employmentId,
            'leave_type_id' => $leaveTypeId,
            'account' => 'CONSUME',
            'quantity_minutes' => $minutes,
            'business_date' => $effectiveOn,
            'effective_on' => $effectiveOn,
            'source_type' => 'TEST',
            'source_id' => 'LEAVE-'.bin2hex(random_bytes(4)),
            'case_id' => null,
            'reason' => 'Synthetic integration leave entry',
            'entry_hash' => hash('sha256', $effectiveOn.'|'.$minutes.'|'.$leaveTypeId),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
    }

    /**
     * @param  array{scheme: \App\Modules\Payroll\Models\PayrollScheme, employment_id: int}  $base
     */
    private function calculateGross(array $base, string $period): int
    {
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => $period]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);

        return (int) $run->refresh()->gross_cents;
    }
}
