<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Time\Contracts\WorkflowCaseSnapshot;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\LeaveType;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Leave request application service.
 *
 * Submit reserves integer minutes, the Workflow case owns approval, and the
 * ledger owns balances. Self and on-behalf are separate entry points with
 * different controllers/capabilities; this service still receives the subject
 * explicitly so a client-supplied employment id can never be trusted by the
 * self controller.
 */
final class LeaveRequestService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly WorkflowCasePort $workflow,
        private readonly LeaveLedgerService $ledger,
        private readonly LeaveBalanceService $balances,
        private readonly LeaveAccountService $accounts,
        private readonly BusinessCalendar $calendar,
        private readonly LeavePolicyService $policies,
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly AuditRecorder $audit,
        private readonly CompanyBusinessDate $businessDates,
        private readonly TimePeriodConflictGuard $conflicts,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function preview(
        int $employmentId,
        string $leaveTypeCode,
        string $fromDate,
        string $toDate,
        bool $halfDay,
        ?string $reason = null,
    ): array {
        $this->assertDates($fromDate, $toDate, $halfDay);

        $type = $this->type($leaveTypeCode);
        $policy = $this->policy($type, $fromDate, true);
        $standardDay = $this->accounts->standardDayMinutes($employmentId, $fromDate);
        $workingDays = $this->workingDays($fromDate, $toDate);
        $requested = $this->requestedMinutes($employmentId, $type, $workingDays, $halfDay);
        $available = $this->balances->available($employmentId, (int) $type->id, $fromDate);
        $conflicts = [];

        if (! $type->allow_negative && $available < $requested) {
            $conflicts[] = [
                'code' => 'INSUFFICIENT_BALANCE',
                'severity' => 'BLOCKING',
                'message' => 'The requested leave exceeds the available balance.',
            ];
        }

        $ruleConflicts = $this->ruleConflicts(
            policy: $policy,
            leaveType: $type,
            employmentId: $employmentId,
            fromDate: $fromDate,
            toDate: $toDate,
            workingDays: $workingDays,
            halfDay: $halfDay,
            reason: $reason,
        );

        $conflicts = [...$conflicts, ...$ruleConflicts];
        $overlap = $this->overlap($employmentId, $fromDate, $toDate);

        if ($overlap !== null) {
            $conflicts[] = [
                'code' => 'LEAVE_REQUEST_OVERLAP',
                'severity' => 'BLOCKING',
                'message' => 'An overlapping leave request already exists.',
                'case_id' => (int) $overlap->case_id,
            ];
        }

        $conflicts = [...$conflicts, ...$this->conflicts->activeTravelConflicts($employmentId, $fromDate, $toDate)];

        $standardDayDivisor = max(1, $standardDay);
        $blocking = array_values(array_filter(
            $conflicts,
            static fn (array $conflict): bool => ($conflict['severity'] ?? '') === 'BLOCKING',
        ));

        return [
            'leave_type_id' => (int) $type->id,
            'leave_type_code' => (string) $type->code,
            'unit' => (string) $type->unit,
            'from_date' => $fromDate,
            'to_date' => $toDate,
            'half_day' => $halfDay,
            'working_days' => $workingDays,
            'requested_minutes' => $requested,
            'requested_days' => $type->unit === 'DAY'
                ? QuantityUnit::toDisplayDays($requested, $standardDayDivisor)
                : (float) ($requested / 60),
            'available_before_minutes' => $available,
            'available_before_days' => QuantityUnit::toDisplayDays($available, $standardDayDivisor),
            'available_after_minutes' => $available - $requested,
            'available_after_days' => QuantityUnit::toDisplayDays($available - $requested, $standardDayDivisor),
            'standard_day_minutes' => $standardDayDivisor,
            'policy_version_id' => (int) $policy->id,
            'policy_version' => (int) $policy->version,
            'conflicts' => $conflicts,
            'note' => $blocking === []
                ? 'Balance is reserved at submit and settled on approval.'
                : 'The request cannot be submitted until the highlighted issues are adjusted.',
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function request(
        int $employmentId,
        int $userId,
        string $leaveTypeCode,
        string $fromDate,
        string $toDate,
        bool $halfDay,
        string $reason,
        ?int $orgUnitId = null,
        ?string $attachmentReference = null,
    ): array {
        return $this->submit(
            employmentId: $employmentId,
            actorUserId: $userId,
            leaveTypeCode: $leaveTypeCode,
            fromDate: $fromDate,
            toDate: $toDate,
            halfDay: $halfDay,
            reason: $reason,
            onBehalf: false,
            orgUnitId: $orgUnitId,
            attachmentReference: $attachmentReference,
        );
    }

    /**
     * On-behalf is a distinct command. The caller (route capability + scope)
     * has already proven the actor may manage the explicit subject.
     *
     * @return array<string, mixed>
     */
    public function requestOnBehalf(
        int $employmentId,
        int $actorUserId,
        string $leaveTypeCode,
        string $fromDate,
        string $toDate,
        bool $halfDay,
        string $reason,
        ?int $orgUnitId = null,
        ?string $attachmentReference = null,
    ): array {
        if ($actorUserId <= 0) {
            throw new ValidationException(['actor' => ['A resolved actor is required.']]);
        }

        return $this->submit(
            employmentId: $employmentId,
            actorUserId: $actorUserId,
            leaveTypeCode: $leaveTypeCode,
            fromDate: $fromDate,
            toDate: $toDate,
            halfDay: $halfDay,
            reason: $reason,
            onBehalf: true,
            orgUnitId: $orgUnitId,
            attachmentReference: $attachmentReference,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function submit(
        int $employmentId,
        int $actorUserId,
        string $leaveTypeCode,
        string $fromDate,
        string $toDate,
        bool $halfDay,
        string $reason,
        bool $onBehalf,
        ?int $orgUnitId,
        ?string $attachmentReference,
    ): array {
        $this->assertDates($fromDate, $toDate, $halfDay);

        if (trim($reason) === '') {
            throw new ValidationException(['reason' => ['A leave request reason is required.']]);
        }

        $type = $this->type($leaveTypeCode);
        $policy = $this->policy($type, $fromDate, false);
        $this->assertPayrollTreatmentResolved($policy);
        $workingDays = $this->workingDays($fromDate, $toDate);
        $ruleConflicts = $this->ruleConflicts(
            policy: $policy,
            leaveType: $type,
            employmentId: $employmentId,
            fromDate: $fromDate,
            toDate: $toDate,
            workingDays: $workingDays,
            halfDay: $halfDay,
            reason: $reason,
            attachmentReference: $attachmentReference,
        );

        if ($ruleConflicts !== []) {
            throw new ValidationException(
                ['leave' => array_map(static fn (array $conflict): string => (string) $conflict['message'], $ruleConflicts)],
                'The leave request violates the effective leave policy.',
                ['reason' => (string) $ruleConflicts[0]['code'], 'conflicts' => $ruleConflicts],
            );
        }

        $minutes = $this->requestedMinutes($employmentId, $type, $workingDays, $halfDay);

        return DB::transaction(function () use (
            $employmentId,
            $actorUserId,
            $type,
            $policy,
            $fromDate,
            $toDate,
            $minutes,
            $halfDay,
            $reason,
            $onBehalf,
            $orgUnitId,
        ): array {
            $postedOn = $this->businessDates->today()->value();
            $openedOn = min($fromDate, $postedOn);

            $periods = array_values(array_unique([
                ...PayrollFreezeGuard::periodsForRange($fromDate, $toDate),
                substr($postedOn, 0, 7),
            ]));
            sort($periods, SORT_STRING);
            foreach ($periods as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }

            $travelConflicts = $this->conflicts->activeTravelConflicts($employmentId, $fromDate, $toDate, currentRead: true);
            if ($travelConflicts !== []) {
                throw new ConflictException($travelConflicts[0]['message'], ['reason' => $travelConflicts[0]['code']]);
            }

            // Serialize requests for one leave account before checking the
            // overlap window. The projection lock alone is insufficient when
            // the caller has not yet created a row.
            $this->accounts->ensureAccount($employmentId, (int) $type->id, $openedOn);
            $this->ledger->assertAccountLockable($employmentId, (int) $type->id);

            $overlap = $this->overlap($employmentId, $fromDate, $toDate, true);

            if ($overlap !== null) {
                throw new ConflictException(
                    'An overlapping leave request already exists.',
                    ['reason' => 'LEAVE_REQUEST_OVERLAP', 'case_id' => (int) $overlap->case_id],
                );
            }

            $caseId = $this->workflow->createCase(
                requesterUserId: $actorUserId,
                type: 'LEAVE_REQUEST',
                subjectType: 'employment',
                subjectId: $employmentId,
                payload: [
                    'title' => $onBehalf ? 'HR leave request' : 'Leave request',
                    'employment_id' => $employmentId,
                    'actor_user_id' => $actorUserId,
                    'subject_employment_id' => $employmentId,
                    'on_behalf' => $onBehalf,
                    'leave_type_id' => (int) $type->id,
                    'leave_type_code' => (string) $type->code,
                    'leave_policy_version_id' => (int) $policy->id,
                    'from_date' => $fromDate,
                    'to_date' => $toDate,
                    'half_day' => $halfDay,
                    'minutes' => $minutes,
                    'reason' => $reason,
                ],
                businessDate: $fromDate,
            );

            $this->ledger->reserve(
                employmentId: $employmentId,
                leaveTypeId: (int) $type->id,
                minutes: $minutes,
                businessDate: $postedOn,
                sourceType: 'LEAVE_REQUEST',
                sourceId: (string) $caseId,
                reason: $reason,
                caseId: $caseId,
                effectiveOn: $postedOn,
            );

            $projection = LeaveRequestProjection::query()->create([
                'employment_id' => $employmentId,
                'actor_user_id' => $actorUserId,
                'org_unit_id' => $orgUnitId,
                'leave_type_id' => (int) $type->id,
                'leave_policy_version_id' => (int) $policy->id,
                'case_id' => $caseId,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'minutes' => $minutes,
                'state' => 'SUBMITTED',
                'created_at' => $this->clock->now(),
                'updated_at' => $this->clock->now(),
            ]);

            $case = $this->workflow->case($caseId);
            $state = $case?->isApproved() === true ? 'APPROVED' : 'SUBMITTED';

            $this->audit->record(
                $actorUserId,
                $onBehalf ? 'time.leave.request.on_behalf_submitted' : 'time.leave.request.submitted',
                'leave_request',
                $caseId,
                after: [
                    'case_id' => $caseId,
                    'actor_user_id' => $actorUserId,
                    'subject_employment_id' => $employmentId,
                    'leave_type_id' => (int) $type->id,
                    'policy_version_id' => (int) $policy->id,
                    'minutes' => $minutes,
                    'state' => $state,
                ],
            );

            return [
                'case_id' => $caseId,
                'case_no' => $case->caseNo !== '' ? $case->caseNo : 'CASE-'.$caseId,
                'application_status' => $case->status ?? 'SUBMITTED',
                'effect_status' => $case->effectStatus ?? 'NONE',
                'leave_type_id' => (int) $type->id,
                'leave_type_code' => (string) $type->code,
                'policy_version_id' => (int) $policy->id,
                'requested_minutes' => $minutes,
                'actor_user_id' => $actorUserId,
                'subject_employment_id' => $employmentId,
                'projection_id' => (int) $projection->id,
                'replayed' => false,
            ];
        });
    }

    /**
     * Cancel/revoke state machine.
     *
     * SUBMITTED -> RELEASE + workflow withdraw (CANCELLED).
     * APPROVED/CONSUMED -> freeze guard, REVERSE consumption and reserved hold
     * (REVOKED). Replaying the same method on a terminal projection is a no-op.
     *
     * @return array{case_id: int, state: string, released_minutes: int, reversed_minutes: int, replayed: bool}
     */
    public function cancel(
        int $caseId,
        int $actorUserId,
        string $reason,
        ?bool $revoke = null,
        bool $managerOverride = false,
    ): array {
        return DB::transaction(function () use ($caseId, $actorUserId, $reason, $revoke, $managerOverride): array {
            /** @var LeaveRequestProjection|null $discovered */
            $discovered = LeaveRequestProjection::query()
                ->where('case_id', $caseId)
                ->first();

            if ($discovered === null) {
                throw new ConflictException('The leave request was not found.', ['reason' => 'LEAVE_REQUEST_NOT_FOUND']);
            }

            $case = $this->workflow->case($caseId);
            $this->assertCancellationSubject($discovered, $case);
            $this->workflow->lockCasesForCommand([$caseId], $managerOverride ? 'time.leave.admin' : null);
            $case = $this->workflow->case($caseId);
            $this->assertCancellationSubject($discovered, $case);
            $state = strtoupper((string) $discovered->state);
            if ($revoke === false && in_array($state, ['APPROVED', 'CONSUMED'], true)) {
                throw new ConflictException('An approved or consumed leave must be revoked.', [
                    'reason' => 'LEAVE_REVOCATION_REQUIRED',
                    'state' => $state,
                ]);
            }
            $shouldRevoke = in_array($state, ['APPROVED', 'CONSUMED', 'REVOKED'], true);

            if (in_array($state, ['CANCELLED', 'RELEASED', 'WITHDRAWN'], true) && ! $shouldRevoke) {
                return [
                    'case_id' => $caseId,
                    'state' => $state,
                    'released_minutes' => 0,
                    'reversed_minutes' => 0,
                    'replayed' => true,
                ];
            }

            if ($state === 'REVOKED' && $shouldRevoke) {
                return [
                    'case_id' => $caseId,
                    'state' => $state,
                    'released_minutes' => 0,
                    'reversed_minutes' => 0,
                    'replayed' => true,
                ];
            }

            if (! $managerOverride && $case !== null && $case->requesterUserId !== $actorUserId) {
                throw new NotFoundOrForbiddenException;
            }

            $businessDate = $this->businessDates->today()->value();
            // Measure before Workflow can settle the hold; Time row locks follow its effects.
            $ledgerBefore = LeaveLedgerEntry::query()
                ->where('case_id', $caseId)
                ->where('employment_id', $discovered->employment_id)
                ->where('leave_type_id', $discovered->leave_type_id)
                ->where('source_id', (string) $caseId)
                ->whereIn('source_type', ['LEAVE_REQUEST', 'LEAVE_REVOKE'])
                ->get();
            $releasedBefore = (int) $ledgerBefore->where('source_type', 'LEAVE_REQUEST')->where('account', 'RELEASE')->sum('quantity_minutes');
            $reversedBefore = (int) $ledgerBefore->where('source_type', 'LEAVE_REVOKE')->where('account', 'REVERSE')->sum('quantity_minutes');
            $effectReversed = 0;

            if ($shouldRevoke) {
                try {
                    $effectReversed = $this->approvedEffectReversal(
                        projection: $discovered,
                        reason: $reason !== '' ? $reason : 'Leave revoked',
                        caseStatus: $case !== null ? (string) $case->status : null,
                        authorizingCapability: $managerOverride ? 'time.leave.admin' : null,
                    );
                } catch (ConflictException $exception) {
                    $this->lockCancellationPeriods($discovered, $businessDate, true);
                    throw $exception;
                }
            }

            $withdrawing = $case !== null && in_array($case->status, ['SUBMITTED', 'IN_REVIEW', 'DRAFT'], true);
            if ($withdrawing) {
                try {
                    $this->workflow->requestCancel(
                        $caseId,
                        $actorUserId,
                        $reason,
                        $managerOverride ? 'time.leave.admin' : null,
                    );
                } catch (ConflictException $exception) {
                    $this->lockCancellationPeriods($discovered, $businessDate, $shouldRevoke);
                    throw $exception;
                }
            }

            $this->lockCancellationPeriods($discovered, $businessDate, $shouldRevoke);
            $projection = LeaveRequestProjection::query()->whereKey((int) $discovered->id)->lockForUpdate()->first();
            $this->assertCancellationUnchanged($discovered, $projection, $effectReversed > 0 ? 'REVOKED' : ($withdrawing ? 'WITHDRAWN' : null));
            $this->assertCancellationSubject($projection, $this->workflow->case($caseId));
            $entries = LeaveLedgerEntry::query()
                ->where('case_id', $caseId)
                ->where('employment_id', $projection->employment_id)
                ->where('leave_type_id', $projection->leave_type_id)
                ->where('source_id', (string) $caseId)
                ->whereIn('source_type', ['LEAVE_REQUEST', 'LEAVE_REVOKE'])
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            $requestEntries = $entries->where('source_type', 'LEAVE_REQUEST');
            $revokeEntries = $entries->where('source_type', 'LEAVE_REVOKE');
            $released = max(0, (int) $requestEntries->where('account', 'RELEASE')->sum('quantity_minutes') - $releasedBefore);
            $reversed = max(0, (int) $revokeEntries->where('account', 'REVERSE')->sum('quantity_minutes') - $reversedBefore);
            $reserve = $requestEntries->firstWhere('account', 'RESERVE');
            $outstanding = $reserve !== null
                && ! $requestEntries->contains('account', 'RELEASE')
                && ! $requestEntries->contains('account', 'CONSUME')
                && ! $revokeEntries->contains('account', 'REVERSE')
                    ? abs((int) $reserve->quantity_minutes)
                    : 0;

            if ($shouldRevoke && $reversed === 0) {
                $consumed = $this->consumedMinutes($projection, currentRead: true);

                if ($consumed > 0) {
                    $entry = $this->ledger->reverse(
                        employmentId: (int) $projection->employment_id,
                        leaveTypeId: (int) $projection->leave_type_id,
                        minutes: $consumed,
                        businessDate: $businessDate,
                        sourceType: 'LEAVE_REVOKE',
                        sourceId: (string) $caseId,
                        reason: $reason !== '' ? $reason : 'Leave revoked',
                        targetAccount: 'CONSUME',
                        caseId: $caseId,
                    );
                    $reversed += $entry->wasRecentlyCreated ? abs((int) $entry->quantity_minutes) : 0;
                }
            }

            if ($outstanding > 0) {
                $entry = $this->ledger->release(
                    employmentId: (int) $projection->employment_id,
                    leaveTypeId: (int) $projection->leave_type_id,
                    minutes: $outstanding,
                    businessDate: $businessDate,
                    sourceType: 'LEAVE_REQUEST',
                    sourceId: (string) $caseId,
                    reason: $reason !== '' ? $reason : ($shouldRevoke ? 'Leave revoked' : 'Leave request cancelled'),
                    caseId: $caseId,
                );
                $released += $entry->wasRecentlyCreated ? abs((int) $entry->quantity_minutes) : 0;
            }

            $newState = $shouldRevoke ? 'REVOKED' : 'CANCELLED';
            $projection->forceFill(['state' => $newState, 'updated_at' => $this->clock->now()])->save();

            $this->audit->record(
                $actorUserId,
                $shouldRevoke ? 'time.leave.request.revoked' : 'time.leave.request.cancelled',
                'leave_request',
                $caseId,
                before: ['state' => $state],
                after: [
                    'state' => $newState,
                    'actor_user_id' => $actorUserId,
                    'subject_employment_id' => (int) $projection->employment_id,
                    'released_minutes' => $released,
                    'reversed_minutes' => $reversed,
                ],
            );

            return [
                'case_id' => $caseId,
                'state' => $newState,
                'released_minutes' => $released,
                'reversed_minutes' => $reversed,
                'replayed' => false,
            ];
        });
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function forEmployment(int $employmentId, ?string $asOf = null, ?string $toDate = null): array
    {
        $asOf ??= $this->businessDates->today()->value();

        $query = LeaveRequestProjection::query()
            ->where('employment_id', $employmentId)
            ->orderByDesc('id');

        $query->where('from_date', '<=', $asOf)->where('to_date', '>=', $asOf);

        if ($toDate !== null && $toDate !== '') {
            $query->where('to_date', '>=', $toDate);
        }

        return $query->get()
            ->map(fn (LeaveRequestProjection $projection): array => $this->projectionRow($projection))
            ->all();
    }

    /**
     * Scoped management listing used by the HR ledger tab.
     *
     * @param  list<int>  $scopeEmploymentIds
     * @param  array<string, mixed>  $filters
     * @return array{items: list<array<string, mixed>>, total: int, page: int, page_size: int}
     */
    public function scopedRequests(array $scopeEmploymentIds, array $filters, int $page, int $pageSize, ?string $asOf = null): array
    {
        $query = LeaveRequestProjection::query();

        if ($asOf !== null && $asOf !== '') {
            $query->where('from_date', '<=', $asOf)->where('to_date', '>=', $asOf);
        }

        if ($scopeEmploymentIds !== []) {
            $query->whereIn('employment_id', $scopeEmploymentIds);
        }

        foreach ([
            'employment_id' => 'employment_id',
            'leave_type_id' => 'leave_type_id',
            'org_unit_id' => 'org_unit_id',
            'state' => 'state',
        ] as $filter => $column) {
            if (isset($filters[$filter]) && $filters[$filter] !== '') {
                $query->where($column, $filters[$filter]);
            }
        }

        if (isset($filters['from']) && (string) $filters['from'] !== '') {
            $query->where('to_date', '>=', (string) $filters['from']);
        }

        if (isset($filters['to']) && (string) $filters['to'] !== '') {
            $query->where('from_date', '<=', (string) $filters['to']);
        }

        $total = (clone $query)->count();
        $rows = $query->orderByDesc('id')->forPage($page, $pageSize)->get();

        return [
            'items' => $rows->map(fn (LeaveRequestProjection $projection): array => $this->projectionRow($projection))->all(),
            'total' => $total,
            'page' => $page,
            'page_size' => $pageSize,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function projectionRow(LeaveRequestProjection $projection): array
    {
        $case = $this->workflow->case((int) $projection->case_id);

        return [
            'id' => (int) $projection->id,
            'caseId' => (int) $projection->case_id,
            'caseNo' => $case !== null ? $case->caseNo : 'CASE-'.$projection->case_id,
            'title' => $case !== null ? $case->title : 'Leave request',
            'applicationStatus' => $case !== null ? $case->status : 'UNKNOWN',
            'effectStatus' => $case?->effectStatus,
            'currentNode' => $case?->currentNode,
            'dueAt' => $case?->dueAt,
            'employment_id' => (int) $projection->employment_id,
            'actor_user_id' => $projection->actor_user_id !== null ? (int) $projection->actor_user_id : null,
            'subject_employment_id' => (int) $projection->employment_id,
            'org_unit_id' => $projection->org_unit_id !== null ? (int) $projection->org_unit_id : null,
            'leaveTypeId' => (int) $projection->leave_type_id,
            'leave_policy_version_id' => $projection->leave_policy_version_id !== null
                ? (int) $projection->leave_policy_version_id
                : null,
            'fromDate' => $projection->from_date->format('Y-m-d'),
            'toDate' => $projection->to_date->format('Y-m-d'),
            'minutes' => (int) $projection->minutes,
            'state' => (string) $projection->state,
        ];
    }

    private function assertDates(string $fromDate, string $toDate, bool $halfDay): void
    {
        BusinessDate::parse($fromDate);
        BusinessDate::parse($toDate);

        if ($toDate < $fromDate) {
            throw new ValidationException(['to_date' => ['The end date must not precede the start date.']]);
        }

        if ($halfDay && $fromDate !== $toDate) {
            throw new ValidationException(['half_day' => ['A half-day request must start and end on the same date.']]);
        }
    }

    /**
     * @return list<array{code: string, severity: string, message: string}>
     */
    private function ruleConflicts(
        \App\Modules\Time\Models\LeavePolicyVersion $policy,
        LeaveType $leaveType,
        int $employmentId,
        string $fromDate,
        string $toDate,
        int $workingDays,
        bool $halfDay,
        ?string $reason,
        ?string $attachmentReference = null,
    ): array {
        $conflicts = [];
        $today = $this->businessDates->today()->value();
        $minNoticeDays = (int) $policy->min_notice_days;

        if ($minNoticeDays > 0) {
            $requiredFrom = CarbonImmutable::parse($today, 'UTC')->addDays($minNoticeDays)->format('Y-m-d');

            if ($fromDate < $requiredFrom) {
                $conflicts[] = [
                    'code' => 'LEAVE_MIN_NOTICE_VIOLATION',
                    'severity' => 'BLOCKING',
                    'message' => "This leave type requires at least {$minNoticeDays} day(s) of advance notice.",
                ];
            }
        }

        if ($policy->max_consecutive_days !== null && $workingDays > (int) $policy->max_consecutive_days) {
            $conflicts[] = [
                'code' => 'LEAVE_MAX_CONSECUTIVE_EXCEEDED',
                'severity' => 'BLOCKING',
                'message' => 'The request exceeds the maximum consecutive leave days for this type.',
            ];
        }

        if ($halfDay && ! (bool) $policy->allow_half_day) {
            $conflicts[] = [
                'code' => 'LEAVE_HALF_DAY_NOT_ALLOWED',
                'severity' => 'BLOCKING',
                'message' => 'Half-day leave is not allowed by the effective policy.',
            ];
        }

        $attachmentThreshold = $policy->requires_attachment_over_days;

        if ($attachmentThreshold !== null
            && $workingDays > (int) $attachmentThreshold
            && ($attachmentReference === null || trim($attachmentReference) === '')) {
            $conflicts[] = [
                'code' => 'LEAVE_ATTACHMENT_REQUIRED',
                'severity' => 'BLOCKING',
                'message' => 'An attachment is required for a request of this length.',
            ];
        }

        if ($reason !== null && trim($reason) !== '' && mb_strlen(trim($reason)) < 3) {
            $conflicts[] = [
                'code' => 'LEAVE_REASON_TOO_SHORT',
                'severity' => 'BLOCKING',
                'message' => 'A leave request reason must be at least 3 characters.',
            ];
        }

        return $conflicts;
    }

    private function overlap(int $employmentId, string $fromDate, string $toDate, bool $lock = false): ?LeaveRequestProjection
    {
        $query = LeaveRequestProjection::query()
            ->where('employment_id', $employmentId)
            ->whereIn('state', ['SUBMITTED', 'APPROVED', 'CONSUMED'])
            ->where('from_date', '<=', $toDate)
            ->where('to_date', '>=', $fromDate)
            ->orderBy('id');

        if ($lock) {
            $query->lockForUpdate();
        }

        return $query->first();
    }

    /**
     * Revocation originates in Time, while the original approval effect lives
     * in Workflow. When a reverse effect is declared on the case snapshot it is
     * executed now so the append-only REVERSE and the effect status stay one
     * fact. Legacy snapshots without that declaration fall back to the ledger
     * path below; the ledger source key still makes either path idempotent.
     *
     * @return int reversed minutes, or 0 when no reverse effect was executed
     */
    private function approvedEffectReversal(
        LeaveRequestProjection $projection,
        string $reason,
        ?string $caseStatus,
        ?string $authorizingCapability = null,
    ): int {
        if (! in_array(strtoupper((string) $caseStatus), ['APPROVED'], true)) {
            return 0;
        }

        $case = $this->workflow->case((int) $projection->case_id);

        if ($case === null || $case->effectStatus !== 'APPLIED') {
            return 0;
        }

        $consumed = $this->consumedMinutes($projection);

        if ($consumed === 0) {
            return 0;
        }

        $result = $this->workflow->reverseEffect(
            caseId: (int) $projection->case_id,
            reason: $reason,
            effectiveOn: $this->businessDates->today()->value(),
            authorizingCapability: $authorizingCapability,
        );

        if ((int) ($result['reversed'] ?? 0) < 1) {
            throw new ConflictException('The Workflow effect reversal did not complete.', [
                'reason' => 'EFFECT_REVERSAL_FAILED',
                'case_id' => (int) $projection->case_id,
                'effect_status' => (string) ($result['effect_status'] ?? 'UNKNOWN'),
            ]);
        }

        return $consumed;
    }

    private function lockCancellationPeriods(LeaveRequestProjection $projection, string $businessDate, bool $requireUnfrozen): void
    {
        $requestPeriods = PayrollFreezeGuard::periodsForRange($projection->from_date->format('Y-m-d'), $projection->to_date->format('Y-m-d'));
        $periods = array_values(array_unique([...$requestPeriods, substr($businessDate, 0, 7)]));
        sort($periods, SORT_STRING);
        foreach ($periods as $period) {
            $this->freezeGuard->lockAndAssertOpen($period);
        }
        if ($requireUnfrozen) {
            $this->freezeGuard->assertNotFrozen((int) $projection->employment_id, $requestPeriods);
        }
    }

    private function assertCancellationSubject(LeaveRequestProjection $projection, ?WorkflowCaseSnapshot $case): void
    {
        if ($case === null
            || $case->id !== (int) $projection->case_id
            || $case->type !== 'LEAVE_REQUEST'
            || $case->subjectType !== 'employment'
            || $case->subjectId !== (int) $projection->employment_id
            || (isset($case->payload['employment_id']) && (int) $case->payload['employment_id'] !== (int) $projection->employment_id)) {
            throw new ConflictException('The leave case does not match its owning request.', [
                'reason' => 'LEAVE_CASE_SUBJECT_MISMATCH', 'case_id' => (int) $projection->case_id,
            ]);
        }
    }

    /** @phpstan-assert LeaveRequestProjection $projection */
    private function assertCancellationUnchanged(LeaveRequestProjection $discovered, ?LeaveRequestProjection $projection, ?string $commandState): void
    {
        if ($projection === null
            || $projection->case_id !== $discovered->case_id
            || $projection->employment_id !== $discovered->employment_id
            || $projection->leave_type_id !== $discovered->leave_type_id
            || $projection->leave_policy_version_id !== $discovered->leave_policy_version_id
            || $projection->from_date->format('Y-m-d') !== $discovered->from_date->format('Y-m-d')
            || $projection->to_date->format('Y-m-d') !== $discovered->to_date->format('Y-m-d')
            || $projection->minutes !== $discovered->minutes
            || ($projection->state !== $discovered->state && $projection->state !== $commandState)) {
            throw new ConflictException('The leave request changed; retry the command.', [
                'reason' => 'LEAVE_REQUEST_CHANGED', 'case_id' => (int) $discovered->case_id,
            ]);
        }
    }

    private function consumedMinutes(LeaveRequestProjection $projection, bool $currentRead = false): int
    {
        $consumeQuery = LeaveLedgerEntry::query()
            ->where('case_id', $projection->case_id)
            ->where('account', 'CONSUME')
            ->orderBy('id');
        if ($currentRead) {
            $consumeQuery->lockForUpdate();
        }
        $consume = $consumeQuery->first();

        if ($consume === null) {
            return 0;
        }

        $reverseQuery = LeaveLedgerEntry::query()
            ->where('case_id', $projection->case_id)
            ->where('account', 'REVERSE')
            ->where('source_type', 'LEAVE_REVOKE')
            ->orderBy('id');
        if ($currentRead) {
            $reverseQuery->lockForUpdate();
        }
        $alreadyReversed = $reverseQuery->first();

        return $alreadyReversed !== null ? 0 : abs((int) $consume->quantity_minutes);
    }

    private function requestedMinutes(int $employmentId, LeaveType $type, int $workingDays, bool $halfDay): int
    {
        if ($type->unit === 'HOUR') {
            return $halfDay ? 30 : max(1, $workingDays * 60);
        }

        $standardDay = $this->accounts->standardDayMinutes($employmentId, $this->businessDates->today()->value());

        return ($halfDay ? 1 : max(1, $workingDays)) * $standardDay;
    }

    /**
     * Walk the company calendar day by day; weekends and holidays are not
     * silently counted as leave.
     */
    private function assertPayrollTreatmentResolved(\App\Modules\Time\Models\LeavePolicyVersion $policy): void
    {
        $treatment = is_string($policy->payroll_treatment) ? strtoupper(trim($policy->payroll_treatment)) : '';
        $legacy = (array) $policy->accrual_json;
        $treatment = $treatment !== '' ? $treatment : strtoupper((string) ($legacy['payroll_treatment'] ?? 'UNRESOLVED'));

        if ($treatment === 'UNRESOLVED' || $treatment === '') {
            throw new ConflictException('The leave policy payroll treatment must be configured before submission.', [
                'reason' => 'LEAVE_PAYROLL_TREATMENT_UNRESOLVED',
                'leave_type_id' => (int) $policy->leave_type_id,
                'policy_version_id' => (int) $policy->id,
            ]);
        }
    }

    private function workingDays(string $fromDate, string $toDate): int
    {
        $cursor = CarbonImmutable::parse($fromDate, 'UTC')->startOfDay();
        $end = CarbonImmutable::parse($toDate, 'UTC')->startOfDay();
        $days = 0;

        while ($cursor->lessThanOrEqualTo($end)) {
            if ($this->calendar->isWorkingDay($cursor->format('Y-m-d'))) {
                $days++;
            }

            $cursor = $cursor->addDay();
        }

        return max(1, $days);
    }

    private function policy(LeaveType $type, string $businessDate, bool $forPreview): \App\Modules\Time\Models\LeavePolicyVersion
    {
        if ((string) ($type->status ?? 'ACTIVE') !== 'ACTIVE') {
            throw new ConflictException('The leave type is inactive.', ['reason' => 'LEAVE_TYPE_INACTIVE']);
        }

        $policy = $this->policies->effectiveFor((int) $type->id, $businessDate);

        if ($policy === null) {
            if ($forPreview) {
                throw new ConflictException(
                    'No published leave policy is effective on the requested date.',
                    ['reason' => 'LEAVE_POLICY_UNPUBLISHED'],
                );
            }

            throw new ConflictException(
                'No published leave policy is effective on the requested date.',
                ['reason' => 'LEAVE_POLICY_UNPUBLISHED'],
            );
        }

        return $policy;
    }

    private function type(string $code): LeaveType
    {
        $type = LeaveType::query()
            ->where('code', strtoupper(trim($code)))
            ->first();

        if ($type === null) {
            throw new ValidationException(['leave_type' => ['The leave type does not exist in this tenant.']]);
        }

        return $type;
    }
}
