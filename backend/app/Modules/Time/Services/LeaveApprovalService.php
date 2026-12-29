<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeavePolicyVersion;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Support\Facades\DB;

/**
 * Applies Workflow decisions to Time-owned leave facts.
 *
 * Workflow remains the owner of the Decision and Effect. This service is the
 * only Time-side writer that turns a recorded leave approval or reversal into
 * append-only ledger rows. Its ledger source identity is the case id plus the
 * account, so concurrent replays collapse onto one CONSUME/REVERSE entry.
 */
final class LeaveApprovalService
{
    public function __construct(
        private readonly LeaveLedgerService $ledger,
        private readonly LeavePolicyService $policies,
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
        private readonly CompanyBusinessDate $businessDates,
        private readonly TimePeriodConflictGuard $conflicts,
    ) {}

    /**
     * @param  array<string, mixed>|null  $approvedPayload  Frozen Workflow case payload.
     * @return array{case_id: int, state: string, replayed: bool}
     */
    public function applyApprovedCase(
        int $caseId,
        ?int $actorUserId = null,
        ?array $approvedPayload = null,
    ): array {
        return DB::transaction(function () use ($caseId, $actorUserId, $approvedPayload): array {
            /** @var LeaveRequestProjection|null $projection */
            $projection = LeaveRequestProjection::query()
                ->where('case_id', $caseId)
                ->first();

            if ($projection === null) {
                throw new ConflictException('The leave request was not found.', ['reason' => 'LEAVE_REQUEST_NOT_FOUND']);
            }

            $state = strtoupper((string) $projection->state);

            if (in_array($state, ['APPROVED', 'CONSUMED', 'REVOKED'], true)) {
                return ['case_id' => $caseId, 'state' => $state, 'replayed' => true];
            }

            if (! in_array($state, ['SUBMITTED', 'RETURNED'], true)) {
                throw new ConflictException('The leave request is not awaiting approval.', [
                    'reason' => 'LEAVE_REQUEST_NOT_APPROVABLE',
                    'state' => $state,
                ]);
            }

            $payload = $approvedPayload ?? [];
            $minutes = (int) ($payload['minutes'] ?? $projection->minutes);
            $employmentId = (int) ($payload['employment_id'] ?? $projection->employment_id);
            $leaveTypeId = (int) ($payload['leave_type_id'] ?? $projection->leave_type_id);
            $fromDate = is_string($payload['from_date'] ?? null)
                ? (string) $payload['from_date']
                : $projection->from_date->format('Y-m-d');

            if ($minutes <= 0
                || $employmentId !== (int) $projection->employment_id
                || $leaveTypeId !== (int) $projection->leave_type_id
                || $fromDate !== $projection->from_date->format('Y-m-d')) {
                throw new ConflictException('The approved leave payload no longer matches the application.', [
                    'reason' => 'LEAVE_APPROVED_PAYLOAD_MISMATCH',
                    'case_id' => $caseId,
                ]);
            }

            $projection = $this->lockProjection($projection);
            $this->policyForProjection($projection, $fromDate, $minutes);
            $this->assertNoActiveTravel($projection);

            $this->ledger->consume(
                employmentId: $employmentId,
                leaveTypeId: $leaveTypeId,
                minutes: $minutes,
                businessDate: $fromDate,
                sourceType: 'LEAVE_REQUEST',
                sourceId: (string) $caseId,
                reason: 'Leave approved',
                caseId: $caseId,
            );

            $projection->forceFill([
                'state' => 'APPROVED',
                'updated_at' => $this->clock->now(),
            ])->save();

            $this->audit->record(
                $actorUserId,
                'time.leave.request.approved',
                'leave_request',
                $caseId,
                after: [
                    'state' => 'APPROVED',
                    'subject_employment_id' => $employmentId,
                    'minutes' => $minutes,
                    'policy_version_id' => $projection->leave_policy_version_id !== null
                        ? (int) $projection->leave_policy_version_id
                        : null,
                ],
            );

            return ['case_id' => $caseId, 'state' => 'APPROVED', 'replayed' => false];
        });
    }

    /**
     * Reverse the effective consumption and release any still-outstanding hold.
     * The ledger's (case, account) idempotency key makes replay safe even if a
     * caller retries outside Workflow.
     *
     * @return array{case_id: int, state: string, reversed_minutes: int, replayed: bool}
     */
    public function reverseApprovedCase(
        int $caseId,
        ?int $actorUserId = null,
        string $reason = 'Leave approval reversed',
    ): array {
        return DB::transaction(function () use ($caseId, $reason): array {
            /** @var LeaveRequestProjection|null $projection */
            $projection = LeaveRequestProjection::query()
                ->where('case_id', $caseId)
                ->first();

            if ($projection === null) {
                throw new ConflictException('The leave request was not found.', ['reason' => 'LEAVE_REQUEST_NOT_FOUND']);
            }

            $state = strtoupper((string) $projection->state);

            if ($state === 'REVOKED') {
                return ['case_id' => $caseId, 'state' => $state, 'reversed_minutes' => 0, 'replayed' => true];
            }

            if ($state === 'CANCELLED') {
                throw new ConflictException('A cancelled leave request has no effective consumption to reverse.', [
                    'reason' => 'LEAVE_REQUEST_NOT_EFFECTIVE',
                    'state' => $state,
                ]);
            }

            $projection = $this->lockProjection($projection, requireUnfrozen: true, includePostedMonth: true);

            $consume = LeaveLedgerEntry::query()
                ->where('case_id', $caseId)
                ->where('account', 'CONSUME')
                ->orderBy('id')
                ->lockForUpdate()
                ->first();

            $minutes = $consume !== null ? abs((int) $consume->quantity_minutes) : 0;

            if ($minutes > 0) {
                $this->ledger->reverse(
                    employmentId: (int) $projection->employment_id,
                    leaveTypeId: (int) $projection->leave_type_id,
                    minutes: $minutes,
                    businessDate: $this->businessDates->today()->value(),
                    sourceType: 'LEAVE_REVOKE',
                    sourceId: (string) $caseId,
                    reason: $reason,
                    targetAccount: 'CONSUME',
                    caseId: $caseId,
                );
            } else {
                $this->ledger->release(
                    employmentId: (int) $projection->employment_id,
                    leaveTypeId: (int) $projection->leave_type_id,
                    minutes: (int) $projection->minutes,
                    businessDate: $this->businessDates->today()->value(),
                    sourceType: 'LEAVE_REQUEST',
                    sourceId: (string) $caseId,
                    reason: $reason,
                    caseId: $caseId,
                );
            }

            $projection->forceFill([
                'state' => 'REVOKED',
                'updated_at' => $this->clock->now(),
            ])->save();

            return [
                'case_id' => $caseId,
                'state' => 'REVOKED',
                'reversed_minutes' => $minutes,
                'replayed' => false,
            ];
        });
    }

    /**
     * Release the submit-time reservation when Workflow rejects, returns or
     * withdraws a leave case. The projection state is the Time-owned outcome;
     * Workflow remains the owner of the application status.
     *
     * @return array{case_id:int,state:string,released_minutes:int,replayed:bool}
     */
    public function settlePendingCase(
        int $caseId,
        string $targetState,
        ?int $actorUserId = null,
        string $reason = 'Leave request closed',
    ): array {
        $targetState = strtoupper(trim($targetState));

        if (! in_array($targetState, ['REJECTED', 'WITHDRAWN', 'RETURNED'], true)) {
            throw new ConflictException('The pending leave settlement state is invalid.', [
                'reason' => 'LEAVE_SETTLEMENT_STATE_INVALID',
                'state' => $targetState,
            ]);
        }

        return DB::transaction(function () use ($caseId, $targetState, $actorUserId, $reason): array {
            /** @var LeaveRequestProjection|null $projection */
            $projection = LeaveRequestProjection::query()
                ->where('case_id', $caseId)
                ->first();

            if ($projection === null) {
                throw new ConflictException('The leave request was not found.', ['reason' => 'LEAVE_REQUEST_NOT_FOUND']);
            }

            $state = strtoupper((string) $projection->state);

            if ($state === $targetState) {
                return [
                    'case_id' => $caseId,
                    'state' => $state,
                    'released_minutes' => 0,
                    'replayed' => true,
                ];
            }

            if (! in_array($state, ['SUBMITTED', 'RETURNED'], true)) {
                throw new ConflictException('The leave request is no longer pending.', [
                    'reason' => 'LEAVE_REQUEST_NOT_PENDING',
                    'state' => $state,
                ]);
            }

            $projection = $this->lockProjection($projection, includePostedMonth: true);

            $reserve = LeaveLedgerEntry::query()
                ->where('case_id', $caseId)
                ->where('source_type', 'LEAVE_REQUEST')
                ->where('account', 'RESERVE')
                ->orderBy('id')
                ->lockForUpdate()
                ->first();
            $released = 0;

            if ($reserve !== null) {
                $existingRelease = LeaveLedgerEntry::query()
                    ->where('case_id', $caseId)
                    ->where('source_type', 'LEAVE_REQUEST')
                    ->where('account', 'RELEASE')
                    ->orderBy('id')
                    ->lockForUpdate()
                    ->first();

                if ($existingRelease === null) {
                    $released = abs((int) $reserve->quantity_minutes);
                    $this->ledger->release(
                        employmentId: (int) $projection->employment_id,
                        leaveTypeId: (int) $projection->leave_type_id,
                        minutes: $released,
                        businessDate: $this->businessDates->today()->value(),
                        sourceType: 'LEAVE_REQUEST',
                        sourceId: (string) $caseId,
                        reason: $reason,
                        caseId: $caseId,
                    );
                }
            }

            $projection->forceFill([
                'state' => $targetState,
                'updated_at' => $this->clock->now(),
            ])->save();

            $this->audit->record(
                $actorUserId,
                'time.leave.request.pending_settled',
                'leave_request',
                $caseId,
                before: ['state' => $state],
                after: ['state' => $targetState, 'released_minutes' => $released],
            );

            return [
                'case_id' => $caseId,
                'state' => $targetState,
                'released_minutes' => $released,
                'replayed' => false,
            ];
        });
    }

    private function lockProjection(LeaveRequestProjection $discovered, bool $requireUnfrozen = false, bool $includePostedMonth = false): LeaveRequestProjection
    {
        $requestPeriods = PayrollFreezeGuard::periodsForRange(
            $discovered->from_date->format('Y-m-d'),
            $discovered->to_date->format('Y-m-d'),
        );
        $periods = $requestPeriods;
        if ($includePostedMonth) {
            $periods[] = substr($this->businessDates->today()->value(), 0, 7);
        }
        $periods = array_values(array_unique($periods));
        sort($periods, SORT_STRING);
        foreach ($periods as $period) {
            $this->freezeGuard->lockAndAssertOpen($period);
        }
        if ($requireUnfrozen) {
            $this->freezeGuard->assertNotFrozen((int) $discovered->employment_id, $requestPeriods);
        }

        $projection = LeaveRequestProjection::query()->whereKey((int) $discovered->id)->lockForUpdate()->first();
        if ($projection === null
            || $projection->case_id !== $discovered->case_id
            || $projection->employment_id !== $discovered->employment_id
            || $projection->leave_type_id !== $discovered->leave_type_id
            || $projection->leave_policy_version_id !== $discovered->leave_policy_version_id
            || $projection->from_date->format('Y-m-d') !== $discovered->from_date->format('Y-m-d')
            || $projection->to_date->format('Y-m-d') !== $discovered->to_date->format('Y-m-d')
            || $projection->minutes !== $discovered->minutes
            || $projection->state !== $discovered->state) {
            throw new ConflictException('The leave request changed; retry the command.', [
                'reason' => 'LEAVE_REQUEST_CHANGED', 'case_id' => (int) $discovered->case_id,
            ]);
        }

        return $projection;
    }

    private function assertNoActiveTravel(LeaveRequestProjection $projection): void
    {
        $conflicts = $this->conflicts->activeTravelConflicts(
            (int) $projection->employment_id,
            $projection->from_date->format('Y-m-d'),
            $projection->to_date->format('Y-m-d'),
            currentRead: true,
        );
        if ($conflicts !== []) {
            throw new ConflictException($conflicts[0]['message'], ['reason' => $conflicts[0]['code']]);
        }
    }

    private function policyForProjection(LeaveRequestProjection $projection, string $fromDate, int $minutes): LeavePolicyVersion
    {
        $policy = $projection->leave_policy_version_id !== null
            ? LeavePolicyVersion::query()->whereKey((int) $projection->leave_policy_version_id)->lockForUpdate()->first()
            : $this->policies->effectiveFor((int) $projection->leave_type_id, $fromDate);

        if ($policy === null) {
            throw new ConflictException('The approved leave has no effective policy version.', [
                'reason' => 'LEAVE_POLICY_VERSION_MISSING',
                'case_id' => (int) $projection->case_id,
            ]);
        }

        if ((int) $policy->leave_type_id !== (int) $projection->leave_type_id) {
            throw new ConflictException('The leave policy does not belong to the requested leave type.', [
                'reason' => 'LEAVE_POLICY_TYPE_MISMATCH',
                'case_id' => (int) $projection->case_id,
            ]);
        }

        $treatment = is_string($policy->payroll_treatment) ? strtoupper(trim($policy->payroll_treatment)) : '';
        $legacy = (array) $policy->accrual_json;
        $treatment = $treatment !== '' ? $treatment : strtoupper((string) ($legacy['payroll_treatment'] ?? 'UNRESOLVED'));

        if (! in_array($treatment, ['PAID', 'PARTIAL', 'UNPAID'], true)) {
            throw new ConflictException('The leave policy payroll treatment is unresolved.', [
                'reason' => 'LEAVE_PAYROLL_TREATMENT_UNRESOLVED',
                'case_id' => (int) $projection->case_id,
                'policy_version_id' => (int) $policy->id,
            ]);
        }

        return $policy;
    }
}
