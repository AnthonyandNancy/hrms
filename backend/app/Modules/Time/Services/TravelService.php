<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Time\Contracts\WorkflowCaseSnapshot;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\TravelAttendanceLink;
use App\Modules\Time\Models\TravelExpense;
use App\Modules\Time\Models\TravelPolicy;
use App\Modules\Time\Models\TravelRequestChange;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Shared\Authorization\Contracts\SensitiveAccessAuditor;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\Clock;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Travel policy, approval and expense application service.
 *
 * The Workflow Case is the only approval evidence. TravelService writes the
 * trip status only after the Workflow decision has been recorded; an expense
 * additionally requires both the APPROVED status and an APPROVED case so a
 * manual status update can never unlock claims. Expenses are claims only and
 * never create a payroll or payment row.
 */
final class TravelService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly WorkflowCasePort $workflow,
        private readonly EmploymentDirectory $employments,
        private readonly AuditRecorder $audit,
        private readonly SensitiveAccessAuditor $sensitiveAuditor,
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly TimePeriodConflictGuard $conflicts,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function publishPolicy(array $input, int $actorUserId): array
    {
        $cityTier = strtoupper((string) $input['city_tier']);
        $effectiveFrom = (string) $input['effective_from'];
        $hotelCap = (int) $input['hotel_cap_cents'];
        $transportCap = (int) ($input['transport_cap_cents'] ?? 0);

        if ($hotelCap < 0 || $transportCap < 0) {
            throw new ValidationException(['hotel_cap_cents' => ['Travel caps must be non-negative integer cents.']]);
        }

        return DB::transaction(function () use ($cityTier, $effectiveFrom, $hotelCap, $transportCap, $actorUserId): array {
            $latest = TravelPolicy::query()
                ->where('city_tier', $cityTier)
                ->orderByDesc('version')
                ->lockForUpdate()
                ->first();

            if ($latest !== null && $effectiveFrom <= $latest->effective_from->format('Y-m-d')) {
                throw new ConflictException(
                    'A travel policy version must become effective after the latest version.',
                    [
                        'reason' => 'POLICY_EFFECTIVE_DATE_NOT_MONOTONIC',
                        'latest_version' => (int) $latest->version,
                        'latest_effective_from' => $latest->effective_from->format('Y-m-d'),
                    ],
                );
            }

            /** @var TravelPolicy $policy */
            $policy = TravelPolicy::query()->create([
                'city_tier' => $cityTier,
                'hotel_cap_cents' => $hotelCap,
                'transport_cap_cents' => $transportCap,
                'effective_from' => $effectiveFrom,
                'version' => $latest !== null ? (int) $latest->version + 1 : 1,
                'status' => 'PUBLISHED',
                'created_by' => $actorUserId,
                'created_at' => $this->clock->now(),
            ]);

            $this->audit->record(
                $actorUserId,
                'time.travel.policy.published',
                'travel_policy',
                (int) $policy->id,
                after: [
                    'city_tier' => $cityTier,
                    'version' => (int) $policy->version,
                    'effective_from' => $effectiveFrom,
                ],
            );

            return $this->policyPayload($policy);
        });
    }

    public function policyProjection(
        ?string $cityTier,
        ?string $asOf,
        int $page,
        int $pageSize,
    ): ProjectionResult {
        $query = TravelPolicy::query();

        if ($cityTier !== null && $cityTier !== '') {
            $query->where('city_tier', strtoupper($cityTier));
        }

        if ($asOf !== null) {
            $query->where('effective_from', '<=', $asOf);
        }

        $total = (clone $query)->count();
        $items = $query
            ->orderByDesc('effective_from')
            ->orderByDesc('version')
            ->forPage($page, $pageSize)
            ->get()
            ->map(fn (TravelPolicy $policy): array => $this->policyPayload($policy))
            ->all();

        return new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $asOf ?? $this->clock->now()->toDateString(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($items, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: [
                'resource' => 'travel_policies',
                'filters' => ['city_tier' => $cityTier],
            ],
        );
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function openRequest(int $employmentId, array $input, int $actorUserId): array
    {
        $fromDate = (string) $input['from_date'];
        $toDate = (string) $input['to_date'];

        return DB::transaction(function () use ($employmentId, $fromDate, $toDate, $input, $actorUserId): array {
            foreach (PayrollFreezeGuard::periodsForRange($fromDate, $toDate) as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }

            $this->assertTravelPeriodAvailable($employmentId, $fromDate, $toDate);

            $caseId = $this->workflow->createCase(
                requesterUserId: $actorUserId,
                type: 'TRAVEL_REQUEST',
                subjectType: 'employment',
                subjectId: $employmentId,
                payload: [
                    'title' => 'Travel request',
                    'employment_id' => $employmentId,
                    'from_date' => $fromDate,
                    'to_date' => $toDate,
                    'destination' => (string) $input['destination'],
                    'purpose' => (string) $input['purpose'],
                ],
                businessDate: $fromDate,
            );

            /** @var BusinessTripRecord $record */
            $record = BusinessTripRecord::query()->create([
                'employment_id' => $employmentId,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'destination' => (string) $input['destination'],
                'purpose' => (string) $input['purpose'],
                'status' => 'PENDING_APPROVAL',
                'case_id' => $caseId,
                'created_at' => $this->clock->now(),
            ]);

            $this->audit->record($actorUserId, 'time.travel.requested', 'business_trip', (int) $record->id, after: [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'case_id' => $caseId,
            ]);

            return $this->requestPayload($record, $this->workflow->case($caseId));
        });
    }

    /**
     * Record decisions only. Scope/state reads deliberately do not lock Time
     * owners: Workflow locks the case/effect before its handler locks the trip,
     * proposal and periods. Future or external effects leave those facts pending.
     *
     * @param  list<int>  $approvedEmploymentIds
     * @return array<string, mixed>
     */
    public function approve(
        int $travelId,
        string $decision,
        string $comment,
        int $actorUserId,
        array $approvedEmploymentIds = [],
        bool $companyWide = false,
        ?string $overrideReason = null,
        ?string $overrideDomainCapability = null,
    ): array {
        $action = strtoupper($decision);

        if (! in_array($action, ['APPROVE', 'REJECT'], true)) {
            throw new ValidationException(['decision' => ['The decision must be APPROVE or REJECT.']]);
        }

        if ($overrideDomainCapability !== null && $overrideDomainCapability !== 'time.travel.approve') {
            throw new NotFoundOrForbiddenException;
        }

        return DB::transaction(function () use (
            $travelId,
            $action,
            $comment,
            $approvedEmploymentIds,
            $companyWide,
            $overrideReason,
            $overrideDomainCapability,
        ): array {
            $trip = BusinessTripRecord::query()
                ->whereKey($travelId)
                ->first();

            if ($trip === null) {
                throw new NotFoundOrForbiddenException;
            }

            $employment = $this->employments->snapshot(
                (int) $trip->employment_id,
                $trip->from_date->format('Y-m-d'),
            );

            if ($employment === null) {
                throw new NotFoundOrForbiddenException;
            }

            if ($trip->case_id === null) {
                throw new ConflictException('The travel request has no workflow approval case.', [
                    'reason' => 'TRAVEL_CASE_MISSING',
                    'travel_id' => $travelId,
                ]);
            }

            if (! in_array((string) $trip->status, ['PENDING_APPROVAL', 'APPROVED'], true)) {
                throw new ConflictException('This travel request cannot be decided in its current state.', [
                    'reason' => 'TRAVEL_NOT_DECIDABLE',
                    'status' => (string) $trip->status,
                ]);
            }

            $discoveredChanges = TravelRequestChange::query()
                ->where('travel_id', (int) $trip->id)
                ->where('status', TravelRequestChange::STATUS_PENDING)
                ->orderBy('id')->get();
            $pendingChange = $discoveredChanges->first();
            if ($discoveredChanges->count() > 1) {
                throw new ConflictException('The travel proposal changed; retry the command.', ['reason' => 'TRAVEL_REQUEST_CHANGED']);
            }

            $applicationCaseId = (int) $trip->case_id;
            $changeCaseId = $pendingChange?->case_id !== null ? (int) $pendingChange->case_id : null;

            /*
             * An approved trip cannot be decided again. Its pending change has
             * its own Workflow case, which becomes the decision target. A still
             * pending trip keeps its original case as the primary approval and
             * the change case (when present) is decided in the same command so
             * no orphaned SUBMITTED task survives the trip decision.
             */
            $decideApplication = (string) $trip->status === 'PENDING_APPROVAL';
            $decisionCaseId = $decideApplication ? $applicationCaseId : $changeCaseId;

            if ($decisionCaseId === null) {
                throw new ConflictException('The travel request has no pending approval case.', [
                    'reason' => 'TRAVEL_CASE_ALREADY_DECIDED',
                    'travel_id' => $travelId,
                ]);
            }

            $decideChangeCase = $pendingChange !== null
                && $changeCaseId !== null
                && $changeCaseId !== $applicationCaseId;
            $decisionCaseIds = [$decisionCaseId];
            if ($decideChangeCase && $changeCaseId !== $decisionCaseId) {
                $decisionCaseIds[] = $changeCaseId;
            }
            if ($pendingChange !== null && (! $decideChangeCase
                || $changeCaseId <= $applicationCaseId
                || (int) $pendingChange->employment_id !== (int) $trip->employment_id)) {
                throw new ConflictException('The travel change case does not match its owning proposal.', [
                    'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => $travelId,
                ]);
            }

            $dependencyCaseIds = array_values(array_unique([$applicationCaseId, ...$decisionCaseIds]));
            $this->workflow->lockCasesForCommand($dependencyCaseIds, 'time.travel.approve');
            $discoveredTrip = $trip;
            $trip = BusinessTripRecord::query()->whereKey($travelId)->first();
            $this->assertTripUnchanged($discoveredTrip, $trip);
            $currentChanges = TravelRequestChange::query()->where('travel_id', $travelId)
                ->where('status', TravelRequestChange::STATUS_PENDING)->orderBy('id')->get();
            $currentChange = $currentChanges->first();
            if ($currentChanges->count() !== $discoveredChanges->count()
                || ($pendingChange !== null && ($currentChange === null
                    || $currentChange->id !== $pendingChange->id
                    || $currentChange->case_id !== $pendingChange->case_id
                    || $currentChange->employment_id !== $pendingChange->employment_id
                    || $currentChange->original_json !== $pendingChange->original_json
                    || $currentChange->proposed_json !== $pendingChange->proposed_json))) {
                throw new ConflictException('The travel proposal changed; retry the command.', [
                    'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => $travelId,
                ]);
            }
            $pendingChange = $currentChange;
            $this->assertTravelCaseSubject($trip, $this->workflow->case($applicationCaseId));

            $case = $this->workflow->case($decisionCaseId);

            if ($case === null) {
                throw new ConflictException('The travel approval case was not found.', [
                    'reason' => 'TRAVEL_CASE_MISSING',
                    'case_id' => $decisionCaseId,
                ]);
            }

            if (in_array($case->status, ['APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'], true)) {
                throw new ConflictException('The travel approval case has already been decided.', [
                    'reason' => 'TRAVEL_CASE_ALREADY_DECIDED',
                    'application_status' => $case->status,
                ]);
            }

            if ($decideChangeCase && $changeCaseId !== $decisionCaseId) {
                $changeCase = $this->workflow->case($changeCaseId);

                if ($changeCase === null) {
                    throw new ConflictException('The travel change case was not found.', [
                        'reason' => 'TRAVEL_CHANGE_CASE_MISSING',
                        'case_id' => $changeCaseId,
                    ]);
                }

                if (in_array($changeCase->status, ['APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'], true)) {
                    throw new ConflictException('The travel change case has already been decided.', [
                        'reason' => 'TRAVEL_CHANGE_CASE_ALREADY_DECIDED',
                        'application_status' => $changeCase->status,
                    ]);
                }
            }

            foreach ($decisionCaseIds as $candidateId) {
                $candidate = $this->workflow->case($candidateId);
                $this->assertTravelCaseSubject($trip, $candidate);
                if ($candidate === null) {
                    throw new \LogicException('The travel approval case was not found.');
                }
                if ($candidateId !== $applicationCaseId && ($pendingChange === null
                    || ($candidate->payload['change'] ?? false) !== true
                    || (int) ($candidate->payload['travel_id'] ?? 0) !== $travelId
                    || ($candidate->payload['original'] ?? null) !== $pendingChange->original_json
                    || ($candidate->payload['proposed'] ?? null) !== $pendingChange->proposed_json)) {
                    throw new ConflictException('The travel change case does not match its owning proposal.', [
                        'reason' => 'TRAVEL_REQUEST_CHANGED', 'case_id' => $candidateId,
                    ]);
                }
                if ($candidateId === $applicationCaseId && ($candidate->payload['change'] ?? false) === true) {
                    throw new ConflictException('The initial travel case cannot be a change case.', [
                        'reason' => 'TRAVEL_CASE_SUBJECT_MISMATCH', 'case_id' => $candidateId,
                    ]);
                }
                $context = $this->workflow->approvalContext($candidateId, $overrideDomainCapability);
                if (! $companyWide && ! in_array((int) $trip->employment_id, $approvedEmploymentIds, true)
                    && (! $context['can_decide'] || $context['requires_reason'])) {
                    throw new NotFoundOrForbiddenException;
                }
            }

            $workflowDecision = $action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
            $this->workflow->decideMany(
                $decisionCaseIds,
                $action,
                $comment,
                $overrideReason,
                $overrideDomainCapability,
            );

            $decided = $this->workflow->case($decisionCaseId);

            if ($decided === null || $decided->status !== $workflowDecision) {
                throw new ConflictException('The workflow decision was not recorded.', [
                    'reason' => 'TRAVEL_DECISION_NOT_RECORDED',
                ]);
            }

            if ($decideChangeCase && $changeCaseId !== $decisionCaseId) {
                $changeDecision = $this->workflow->case($changeCaseId);

                if ($changeDecision === null || $changeDecision->status !== $workflowDecision) {
                    throw new ConflictException('The travel change workflow decision was not recorded.', [
                        'reason' => 'TRAVEL_CHANGE_DECISION_NOT_RECORDED',
                    ]);
                }
            }

            return $this->requestPayload(
                $trip->refresh(),
                $decided,
                $pendingChange?->refresh(),
                $this->activeAttendanceLink($trip),
            );
        });
    }

    /**
     * Apply one recorded case outcome. Initial and change cases are resolved
     * by their own owner key, never by the trip's current pending change.
     * Replays return before writing a newer trip or calendar link.
     *
     * @return array<string, mixed>
     */
    public function applyDecidedCase(int $caseId, ?int $actorUserId, ?DomainEffectCommand $source = null): array
    {
        return DB::transaction(function () use ($caseId, $actorUserId, $source): array {
            $case = $this->workflow->case($caseId);

            if ($case === null || $case->type !== 'TRAVEL_REQUEST') {
                throw new ConflictException('The travel approval case was not found.', [
                    'reason' => 'TRAVEL_CASE_MISSING', 'case_id' => $caseId,
                ]);
            }

            if (in_array($case->status, ['WITHDRAWN', 'CANCELLED'], true)) {
                if ($source === null || $source->caseId !== $caseId) {
                    throw new ConflictException('A travel withdrawal requires its persisted Workflow outcome.', [
                        'reason' => 'TRAVEL_WITHDRAWAL_SOURCE_INVALID', 'case_id' => $caseId,
                    ]);
                }

                return $this->applyWithdrawalCase($case, $source, $actorUserId);
            }

            if (! in_array($case->status, ['APPROVED', 'REJECTED'], true)) {
                throw new ConflictException('The travel case has no supported terminal outcome.', [
                    'reason' => 'TRAVEL_CASE_NOT_DECIDED', 'case_id' => $caseId,
                ]);
            }

            $isChange = ($case->payload['change'] ?? false) === true;
            $tripQuery = BusinessTripRecord::query();
            $tripQuery = $isChange
                ? $tripQuery->whereKey((int) ($case->payload['travel_id'] ?? 0))
                : $tripQuery->where('case_id', $caseId);
            $discovered = $tripQuery->first();

            if ($discovered === null || $case->subjectType !== 'employment'
                || $case->subjectId !== (int) $discovered->employment_id
                || (int) ($case->payload['employment_id'] ?? 0) !== (int) $discovered->employment_id) {
                throw new ConflictException('The travel case does not match its owning trip.', [
                    'reason' => 'TRAVEL_CASE_SUBJECT_MISMATCH', 'case_id' => $caseId,
                ]);
            }

            $change = null;

            if ($isChange) {
                $change = TravelRequestChange::query()
                    ->where('case_id', $caseId)
                    ->where('travel_id', (int) $discovered->id)
                    ->where('employment_id', (int) $discovered->employment_id)
                    ->first();

                if ($change === null) {
                    throw new ConflictException('The travel change case has no owning proposal.', [
                        'reason' => 'TRAVEL_CHANGE_CASE_MISSING', 'case_id' => $caseId,
                    ]);
                }

                if ($case->isApproved() && $change->status === TravelRequestChange::STATUS_APPLIED && $case->effectStatus === 'APPLIED') {
                    return $this->requestPayload($discovered, $case, $change, $this->activeAttendanceLink($discovered));
                }
                if ($case->isApproved()) {
                    $initialCase = $discovered->case_id !== null ? $this->workflow->case((int) $discovered->case_id) : null;
                    if ($discovered->status !== 'APPROVED' || $initialCase === null || ! $initialCase->isApproved()) {
                        throw new ConflictException('The initial travel application must be approved before its change.', [
                            'reason' => 'TRAVEL_INITIAL_CASE_NOT_APPROVED', 'case_id' => $caseId,
                        ]);
                    }
                }
                if ($change->status !== TravelRequestChange::STATUS_PENDING) {
                    if ($case->status === 'REJECTED' && $change->status === TravelRequestChange::STATUS_REJECTED && $case->effectStatus === 'APPLIED') {
                        return $this->requestPayload($discovered, $case, $change, $this->activeAttendanceLink($discovered));
                    }
                    throw new ConflictException('The travel proposal cannot apply this case outcome.', [
                        'reason' => 'TRAVEL_CHANGE_NOT_APPLICABLE', 'case_id' => $caseId,
                    ]);
                }
            } elseif ($discovered->status !== 'PENDING_APPROVAL') {
                if ($case->effectStatus === 'APPLIED') {
                    return $this->requestPayload($discovered, $case, null, $this->activeAttendanceLink($discovered));
                }
                throw new ConflictException('The travel request cannot apply this case outcome.', [
                    'reason' => 'TRAVEL_NOT_APPLICABLE', 'case_id' => $caseId,
                ]);
            }

            $periods = PayrollFreezeGuard::periodsForRange(
                $discovered->from_date->format('Y-m-d'),
                $discovered->to_date->format('Y-m-d'),
            );
            if ($change !== null) {
                $periods = [...$periods, ...PayrollFreezeGuard::periodsForRange(
                    (string) $change->proposed_json['from_date'],
                    (string) $change->proposed_json['to_date'],
                )];
            }
            $periods = array_values(array_unique($periods));
            sort($periods, SORT_STRING);
            foreach ($periods as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }

            $trip = BusinessTripRecord::query()->whereKey((int) $discovered->id)->lockForUpdate()->first();
            $this->assertTripUnchanged($discovered, $trip);
            if ($change !== null) {
                $discoveredChange = $change;
                $change = TravelRequestChange::query()->whereKey((int) $change->id)->lockForUpdate()->first();
                if ($change === null
                    || $change->travel_id !== $discoveredChange->travel_id
                    || $change->employment_id !== $discoveredChange->employment_id
                    || $change->case_id !== $discoveredChange->case_id
                    || $change->status !== $discoveredChange->status
                    || $change->original_json !== $discoveredChange->original_json
                    || $change->proposed_json !== $discoveredChange->proposed_json) {
                    throw new ConflictException('The travel proposal changed; retry the command.', [
                        'reason' => 'TRAVEL_REQUEST_CHANGED', 'case_id' => $caseId,
                    ]);
                }
            }
            $this->assertTravelCaseSubject($trip, $case);

            $beforeStatus = (string) $trip->status;

            if ($change !== null) {
                if ($case->isApproved()) {
                    $initialCase = $trip->case_id !== null ? $this->workflow->case((int) $trip->case_id) : null;

                    if ($trip->status !== 'APPROVED' || $initialCase === null || ! $initialCase->isApproved()) {
                        throw new ConflictException('The initial travel application must be approved before its change.', [
                            'reason' => 'TRAVEL_INITIAL_CASE_NOT_APPROVED', 'case_id' => $caseId,
                        ]);
                    }

                    $this->applyPendingChange($trip, $change);
                    $this->upsertAttendanceLink($trip, $actorUserId, $caseId);
                    $this->audit->record(
                        $actorUserId,
                        'time.travel.change_applied',
                        'business_trip',
                        (int) $trip->id,
                        before: $change->original_json,
                        after: $change->proposed_json,
                        metadata: ['change_id' => (int) $change->id, 'case_id' => $caseId],
                    );
                } else {
                    $change->forceFill(['status' => TravelRequestChange::STATUS_REJECTED])->save();
                    $this->audit->record(
                        $actorUserId,
                        'time.travel.change_rejected',
                        'business_trip',
                        (int) $trip->id,
                        after: ['change_id' => (int) $change->id, 'case_id' => $caseId],
                    );
                }
            } else {
                if ($case->isApproved()) {
                    $this->assertTravelPeriodAvailable(
                        (int) $trip->employment_id,
                        $trip->from_date->format('Y-m-d'),
                        $trip->to_date->format('Y-m-d'),
                        (int) $trip->id,
                    );
                }
                $trip->forceFill(['status' => $case->status])->save();

                if ($case->isApproved()) {
                    $this->upsertAttendanceLink($trip, $actorUserId, $caseId);
                }
            }

            $this->audit->record(
                $actorUserId,
                'time.travel.decided',
                'business_trip',
                (int) $trip->id,
                before: ['status' => $beforeStatus],
                after: [
                    'status' => (string) $trip->status,
                    'application_status' => $case->status,
                    'case_id' => $caseId,
                    'change_applied' => $change !== null && $case->isApproved(),
                ],
            );

            return $this->requestPayload($trip->refresh(), $case, $change?->refresh(), $this->activeAttendanceLink($trip));
        });
    }

    /**
     * @param  array<string, mixed>  $input
     * @param  list<int>  $employmentIds
     * @return array<string, mixed>
     */
    public function recordExpense(
        array $input,
        int $actorUserId,
        array $employmentIds = [],
        bool $companyWide = false,
    ): array {
        $travelId = (int) $input['travel_id'];
        $amountCents = $input['amount_cents'];
        $category = strtoupper((string) $input['category']);

        if (! is_int($amountCents) || $amountCents < 0) {
            throw new ValidationException(['amount_cents' => ['The amount must be a non-negative integer in minor units.']]);
        }

        if (! in_array($category, TravelExpense::CATEGORIES, true)) {
            throw new ValidationException(['category' => ['The expense category is not supported.']]);
        }

        return DB::transaction(function () use ($travelId, $amountCents, $category, $input, $actorUserId, $employmentIds, $companyWide): array {
            $trip = BusinessTripRecord::query()
                ->whereKey($travelId)
                ->lockForUpdate()
                ->first();

            if ($trip === null) {
                throw new NotFoundOrForbiddenException;
            }

            if ((string) $trip->status !== 'APPROVED') {
                throw new ConflictException('Only an approved travel request can accrue expenses.', [
                    'reason' => 'TRIP_NOT_APPROVED',
                    'status' => (string) $trip->status,
                ]);
            }

            if ($trip->case_id === null) {
                throw new ConflictException('Travel expenses require an approved workflow case.', [
                    'reason' => 'TRIP_APPROVAL_EVIDENCE_MISSING',
                    'travel_id' => $travelId,
                ]);
            }

            $case = $this->workflow->case((int) $trip->case_id);

            if ($case === null || ! $case->isApproved()) {
                throw new ConflictException('Travel expenses require an approved workflow case.', [
                    'reason' => 'TRIP_APPROVAL_EVIDENCE_MISSING',
                    'case_id' => (int) $trip->case_id,
                    'application_status' => $case?->status,
                ]);
            }

            $employment = $this->employments->snapshot((int) $trip->employment_id, $trip->from_date->format('Y-m-d'));

            if ($employment === null) {
                throw new NotFoundOrForbiddenException;
            }

            $employmentScoped = $companyWide || in_array((int) $trip->employment_id, $employmentIds, true);

            if (! $employmentScoped) {
                throw new NotFoundOrForbiddenException;
            }

            /** @var TravelExpense $expense */
            $expense = TravelExpense::query()->create([
                'employment_id' => (int) $trip->employment_id,
                'travel_id' => $travelId,
                'category' => $category,
                'amount_cents' => $amountCents,
                'receipt_file_id' => isset($input['receipt_file_id']) ? (int) $input['receipt_file_id'] : null,
                'status' => TravelExpense::STATUS_CLAIMED,
                'note' => isset($input['note']) ? (string) $input['note'] : null,
                'created_by' => $actorUserId,
                'created_at' => $this->clock->now(),
            ]);

            $this->audit->record($actorUserId, 'time.travel.expense.claimed', 'travel_expense', (int) $expense->id, after: [
                'travel_id' => $travelId,
                'category' => $category,
                'amount_cents' => $amountCents,
                'payment_status' => 'CLAIM_ONLY',
            ]);

            $this->sensitiveAuditor->record(
                userId: $actorUserId,
                capabilityCode: 'time.travel.expense.manage',
                resourceType: 'travel_expense',
                resourceId: (int) $expense->id,
                fields: ['amount_cents'],
                context: ['profile' => 'P2_SENSITIVE', 'access' => 'WRITE'],
            );

            return $this->expensePayload($expense);
        });
    }

    /**
     * @param  list<int>|null  $employmentIds  null means company-wide
     */
    public function expenseProjection(
        ?array $employmentIds,
        ?int $travelId,
        int $page,
        int $pageSize,
    ): ProjectionResult {
        $query = TravelExpense::query();

        if ($employmentIds === []) {
            $query->whereRaw('1 = 0');
        } elseif ($employmentIds !== null) {
            $query->whereIn('employment_id', $employmentIds);
        }

        if ($travelId !== null) {
            $query->where('travel_id', $travelId);
        }

        $total = (clone $query)->count();
        $items = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->forPage($page, $pageSize)
            ->get()
            ->map(fn (TravelExpense $expense): array => $this->expensePayload($expense))
            ->all();

        return new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $this->clock->now()->toDateString(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($items, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: [
                'resource' => 'travel_expenses',
                'filters' => ['travel_id' => $travelId],
            ],
        );
    }

    /**
     * Single authorized travel request projection. The caller has already
     * resolved the employment scope; this method only composes the same
     * payload used by the ledger and includes the pending change/link facts.
     *
     * @return array<string, mixed>
     */
    public function requestDetail(BusinessTripRecord $record): array
    {
        $change = TravelRequestChange::query()
            ->where('travel_id', (int) $record->id)
            ->where('status', TravelRequestChange::STATUS_PENDING)
            ->first();

        return $this->requestPayload(
            $record,
            $record->case_id !== null ? $this->workflow->case((int) $record->case_id) : null,
            $change,
            $this->activeAttendanceLink($record),
        );
    }

    /**
     * @param  array{view?: string|null, status?: string|null, from?: string|null, to?: string|null, employment_id?: int|null, department_id?: int|null, employment_ids?: list<int>|null}  $filters
     * @param  list<int>  $managedEmploymentIds
     * @param  list<int>|null  $employmentScope
     */
    public function requestProjection(
        int $selfEmploymentId,
        array $managedEmploymentIds,
        ?array $employmentScope,
        array $filters,
        int $page,
        int $pageSize,
        string $asOf,
    ): ProjectionResult {
        $pendingCaseIds = ($filters['view'] ?? '') === 'my_approvals'
            ? $this->workflow->pendingDecisionCaseIds(['TRAVEL_REQUEST'])
            : [];
        $query = $this->requestQuery($selfEmploymentId, $managedEmploymentIds, $employmentScope, $filters, $pendingCaseIds);
        $total = (clone $query)->count();
        /** @var Collection<int, BusinessTripRecord> $records */
        $records = $query
            ->orderByDesc('from_date')
            ->orderByDesc('id')
            ->forPage($page, $pageSize)
            ->get();
        $travelIds = $records->modelKeys();
        $pendingChanges = $travelIds === []
            ? collect()
            : TravelRequestChange::query()
                ->whereIn('travel_id', $travelIds)
                ->where('status', TravelRequestChange::STATUS_PENDING)
                ->get()
                ->keyBy('travel_id');
        $attendanceLinks = $travelIds === []
            ? collect()
            : TravelAttendanceLink::query()
                ->whereIn('travel_id', $travelIds)
                ->get()
                ->keyBy('travel_id');
        $items = $records
            ->map(function (BusinessTripRecord $record) use ($pendingChanges, $attendanceLinks): array {
                $change = $pendingChanges->get((int) $record->id);
                $link = $attendanceLinks->get((int) $record->id);

                return $this->requestPayload(
                    $record,
                    $record->case_id !== null ? $this->workflow->case((int) $record->case_id) : null,
                    $change,
                    $link === null ? null : $this->attendanceLinkPayload($link),
                );
            })
            ->all();

        return new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $asOf,
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($items, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: [
                'resource' => 'business_trip_records',
                'filters' => [
                    'view' => $filters['view'] ?? null,
                    'status' => $filters['status'] ?? null,
                    'from' => $filters['from'] ?? null,
                    'to' => $filters['to'] ?? null,
                    'employment_id' => $filters['employment_id'] ?? null,
                    'department_id' => $filters['department_id'] ?? null,
                ],
            ],
        );
    }

    /**
     * @param  list<int>  $managedEmploymentIds
     * @return list<array<string, mixed>>
     */
    public function listRequests(int $employmentId, array $managedEmploymentIds = [], bool $approvalQueue = false): array
    {
        $query = BusinessTripRecord::query();

        if ($approvalQueue) {
            $query->whereIn('employment_id', $managedEmploymentIds)
                ->where('status', 'PENDING_APPROVAL');
        } else {
            $query->where('employment_id', $employmentId);
        }

        return $query
            ->orderByDesc('from_date')
            ->orderByDesc('id')
            ->get()
            ->map(fn (BusinessTripRecord $record): array => $this->requestPayload(
                $record,
                $record->case_id !== null ? $this->workflow->case((int) $record->case_id) : null,
            ))
            ->all();
    }

    /**
     * @param  array{view?: string|null, status?: string|null, from?: string|null, to?: string|null, employment_id?: int|null, department_id?: int|null, employment_ids?: list<int>|null}  $filters
     * @param  list<int>  $managedEmploymentIds
     * @param  list<int>|null  $employmentScope
     * @param  list<int>  $pendingCaseIds
     * @return Builder<BusinessTripRecord>
     */
    private function requestQuery(
        int $selfEmploymentId,
        array $managedEmploymentIds,
        ?array $employmentScope,
        array $filters,
        array $pendingCaseIds = [],
    ): Builder {
        $query = BusinessTripRecord::query();
        $view = strtolower((string) ($filters['view'] ?? 'my'));
        $companyWide = $employmentScope === null;

        if ($view === 'my') {
            $query->where('employment_id', $selfEmploymentId);
        } elseif ($view === 'my_approvals') {
            $query->whereIn('status', ['PENDING_APPROVAL', 'APPROVED']);
            $query->where(function (Builder $approvalQueue) use ($pendingCaseIds): void {
                $approvalQueue
                    ->where(function (Builder $initial) use ($pendingCaseIds): void {
                        $initial->where('status', 'PENDING_APPROVAL')->whereIn('case_id', $pendingCaseIds);
                    })
                    ->orWhereExists(function ($pendingChange) use ($pendingCaseIds): void {
                        $pendingChange
                            ->selectRaw('1')
                            ->from('travel_request_changes')
                            ->whereColumn('travel_request_changes.travel_id', 'business_trip_records.id')
                            ->where('travel_request_changes.status', TravelRequestChange::STATUS_PENDING)
                            ->whereIn('travel_request_changes.case_id', $pendingCaseIds);
                    });
            });
        } elseif ($view === 'team') {
            if (! $companyWide) {
                $query->whereIn('employment_id', $managedEmploymentIds);
            }
        }

        if ($employmentScope !== null && $view !== 'my_approvals') {
            $query->whereIn('employment_id', $employmentScope);
        }

        if (($filters['employment_id'] ?? null) !== null) {
            $query->where('employment_id', (int) $filters['employment_id']);
        }

        if (($filters['employment_ids'] ?? null) !== null) {
            $query->whereIn('employment_id', (array) $filters['employment_ids']);
        }

        if (($filters['status'] ?? null) !== null && $filters['status'] !== '') {
            $query->where('status', (string) $filters['status']);
        }

        if (($filters['from'] ?? null) !== null && $filters['from'] !== '') {
            $query->where('to_date', '>=', (string) $filters['from']);
        }

        if (($filters['to'] ?? null) !== null && $filters['to'] !== '') {
            $query->where('from_date', '<=', (string) $filters['to']);
        }

        if (($filters['department_id'] ?? null) !== null && ($filters['employment_ids'] ?? null) === null) {
            // Department membership lives in People. Time must not read the
            // People assignment table directly; the controller expands the
            // department through the Shared authorization directory and passes
            // the resulting employment IDs in `employment_ids`.
            $query->whereRaw('1 = 0');
        }

        return $query;
    }

    /**
     * @return array<string, mixed>
     */
    public function cancel(int $employmentId, int $id, string $reason, int $actorUserId): array
    {
        return DB::transaction(function () use ($employmentId, $id, $reason, $actorUserId): array {
            $discovered = BusinessTripRecord::query()
                ->where('employment_id', $employmentId)
                ->whereKey($id)
                ->first();

            if ($discovered === null) {
                throw new NotFoundOrForbiddenException;
            }
            if (in_array((string) $discovered->status, ['CANCELLED', 'COMPLETED'], true)) {
                throw new ConflictException('This travel request cannot be cancelled in its current state.', [
                    'reason' => 'TRAVEL_NOT_CANCELLABLE',
                    'status' => (string) $discovered->status,
                ]);
            }
            $discoveredChanges = $this->pendingTravelChanges($id);
            $dependencyCaseIds = $this->travelDependencyCaseIds($discovered, $discoveredChanges);
            $this->workflow->lockCasesForCommand($dependencyCaseIds, 'time.travel.request');
            foreach ($this->travelCancellationPeriods($discovered, $discoveredChanges) as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }
            $record = BusinessTripRecord::query()->whereKey($id)->lockForUpdate()->first();
            $this->assertTripUnchanged($discovered, $record);
            $pendingChanges = $this->pendingTravelChanges($id, currentRead: true);
            $this->assertTravelChangesUnchanged($discoveredChanges, $pendingChanges, $id);
            $this->travelDependencyCaseIds($record, $pendingChanges);
            $this->assertExpensesCancellable($id);
            $withdrawIds = [];
            foreach ($dependencyCaseIds as $caseId) {
                $case = $this->workflow->case($caseId);
                $this->assertTravelCaseSubject($record, $case);
                if ($case === null) {
                    throw new \LogicException('The travel dependency has no case.');
                }
                if ($caseId === (int) $record->case_id) {
                    if (($case->payload['change'] ?? false) === true) {
                        throw new ConflictException('The travel root cannot be a change case.', ['reason' => 'TRAVEL_CASE_SUBJECT_MISMATCH']);
                    }
                    if (in_array($case->status, ['DRAFT', 'SUBMITTED', 'IN_REVIEW'], true)) {
                        $withdrawIds[] = $caseId;
                    }
                } else {
                    $change = $pendingChanges->firstWhere('case_id', $caseId);
                    if ($change === null || ($case->payload['change'] ?? false) !== true
                        || (int) ($case->payload['travel_id'] ?? 0) !== $id
                        || ($case->payload['original'] ?? null) !== $change->original_json
                        || ($case->payload['proposed'] ?? null) !== $change->proposed_json) {
                        throw new ConflictException('The travel change case does not match its proposal.', ['reason' => 'TRAVEL_REQUEST_CHANGED']);
                    }
                    $withdrawIds[] = $caseId;
                }
            }
            if ($withdrawIds !== []) {
                $this->workflow->requestCancelMany($withdrawIds, $actorUserId, $reason, 'time.travel.request');
            }
            $record->refresh();
            if ($record->status !== 'CANCELLED') {
                $this->cancelLockedTravel($record, $pendingChanges, $reason, $actorUserId);
            }

            return $this->requestPayload(
                $record->refresh(),
                $record->case_id !== null ? $this->workflow->case((int) $record->case_id) : null,
            );
        });
    }

    /**
     * Request a business-trip change. The original trip is never mutated until
     * the linked Workflow case is approved and its application applies proposed_json.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function requestChange(int $employmentId, int $travelId, array $input, int $actorUserId): array
    {
        $fromDate = (string) $input['from_date'];
        $toDate = (string) $input['to_date'];
        $reason = trim((string) $input['reason']);

        if ($reason === '') {
            throw new ValidationException(['reason' => ['A change reason is required.']]);
        }

        return DB::transaction(function () use ($employmentId, $travelId, $input, $actorUserId, $fromDate, $toDate, $reason): array {
            $discovered = BusinessTripRecord::query()
                ->where('employment_id', $employmentId)
                ->whereKey($travelId)
                ->first();

            if ($discovered === null) {
                throw new NotFoundOrForbiddenException;
            }

            $rootCaseId = $discovered->case_id !== null ? (int) $discovered->case_id : null;
            if ($rootCaseId !== null) {
                $this->assertTravelCaseSubject($discovered, $this->workflow->case($rootCaseId));
                $this->workflow->lockCasesForCommand([$rootCaseId], 'time.travel.request');
                $this->assertTravelCaseSubject($discovered, $this->workflow->case($rootCaseId));
            }

            $periods = array_values(array_unique([
                ...PayrollFreezeGuard::periodsForRange($discovered->from_date->format('Y-m-d'), $discovered->to_date->format('Y-m-d')),
                ...PayrollFreezeGuard::periodsForRange($fromDate, $toDate),
            ]));
            sort($periods, SORT_STRING);
            foreach ($periods as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }

            $trip = BusinessTripRecord::query()->whereKey($travelId)->lockForUpdate()->first();
            $this->assertTripUnchanged($discovered, $trip);
            if ($rootCaseId !== null) {
                $this->assertTravelCaseSubject($trip, $this->workflow->case($rootCaseId));
            }

            if (! in_array((string) $trip->status, ['PENDING_APPROVAL', 'APPROVED'], true)) {
                throw new ConflictException('This travel request cannot be changed in its current state.', [
                    'reason' => 'TRAVEL_NOT_CHANGEABLE',
                    'status' => (string) $trip->status,
                ]);
            }

            $pending = TravelRequestChange::query()
                ->where('travel_id', $travelId)
                ->where('status', TravelRequestChange::STATUS_PENDING)
                ->orderBy('id')
                ->lockForUpdate()
                ->first();

            if ($pending !== null) {
                throw new ConflictException('A travel change is already pending approval.', [
                    'reason' => 'TRAVEL_CHANGE_ALREADY_PENDING',
                    'travel_id' => $travelId,
                ]);
            }

            $this->assertTravelPeriodAvailable($employmentId, $fromDate, $toDate, $travelId);

            $original = $this->tripSnapshot($trip);
            $proposed = [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'destination' => (string) $input['destination'],
                'purpose' => (string) $input['purpose'],
            ];

            $caseId = $this->workflow->createCase(
                requesterUserId: $actorUserId,
                type: 'TRAVEL_REQUEST',
                subjectType: 'employment',
                subjectId: $employmentId,
                payload: [
                    'title' => 'Travel request change',
                    'employment_id' => $employmentId,
                    'travel_id' => $travelId,
                    'change' => true,
                    'original' => $original,
                    'proposed' => $proposed,
                    'reason' => $reason,
                ],
                businessDate: $fromDate,
            );

            /** @var TravelRequestChange $change */
            $change = TravelRequestChange::query()->create([
                'travel_id' => $travelId,
                'employment_id' => $employmentId,
                'case_id' => $caseId,
                'original_json' => $original,
                'proposed_json' => $proposed,
                'reason' => $reason,
                'status' => TravelRequestChange::STATUS_PENDING,
                'recorded_at' => $this->clock->now(),
                'created_at' => $this->clock->now(),
                'updated_at' => $this->clock->now(),
            ]);

            $this->audit->record(
                $actorUserId,
                'time.travel.change_requested',
                'business_trip',
                $travelId,
                before: $original,
                after: $proposed,
                metadata: [
                    'change_id' => (int) $change->id,
                    'case_id' => $caseId,
                    'reason' => $reason,
                ],
            );

            return [
                'change_id' => (int) $change->id,
                'travel_id' => $travelId,
                'case_id' => $caseId,
                'change_status' => TravelRequestChange::STATUS_PENDING,
                'original' => $original,
                'proposed' => $proposed,
                'reason' => $reason,
            ];
        });
    }

    /**
     * Apply the approved proposal after applyDecidedCase has locked its old
     * and proposed months, trip and proposal inside the case/effect transaction.
     */
    public function applyPendingChange(BusinessTripRecord $trip, ?TravelRequestChange $change = null): ?TravelRequestChange
    {
        $change ??= TravelRequestChange::query()
            ->where('travel_id', (int) $trip->id)
            ->where('case_id', (int) $trip->case_id)
            ->where('status', TravelRequestChange::STATUS_PENDING)
            ->lockForUpdate()
            ->first();

        if ($change === null) {
            return null;
        }

        $proposed = (array) $change->proposed_json;
        $this->assertTravelPeriodAvailable(
            (int) $trip->employment_id,
            (string) $proposed['from_date'],
            (string) $proposed['to_date'],
            (int) $trip->id,
        );
        $this->applyChangeToTrip($trip, $change);
        $change->forceFill([
            'status' => TravelRequestChange::STATUS_APPLIED,
            'applied_at' => $this->clock->now(),
        ])->save();

        return $change->refresh();
    }

    /**
     * @return array<string, mixed>|null
     */
    public function activeAttendanceLink(BusinessTripRecord $trip): ?array
    {
        $link = TravelAttendanceLink::query()
            ->where('travel_id', (int) $trip->id)
            ->first();

        return $link === null ? null : $this->attendanceLinkPayload($link);
    }

    private function applyChangeToTrip(BusinessTripRecord $trip, TravelRequestChange $change): void
    {
        $proposed = $change->proposed_json;

        $trip->forceFill([
            'from_date' => (string) $proposed['from_date'],
            'to_date' => (string) $proposed['to_date'],
            'destination' => (string) $proposed['destination'],
            'purpose' => (string) $proposed['purpose'],
        ])->save();
    }

    /**
     * Create or refresh the calendar-only link for an APPROVED trip.
     *
     * @return array<string, mixed>
     */
    private function upsertAttendanceLink(BusinessTripRecord $trip, ?int $actorUserId, int $sourceCaseId): array
    {
        if ($trip->case_id === null) {
            throw new ConflictException('Travel attendance links require an approved workflow case.', [
                'reason' => 'TRIP_APPROVAL_EVIDENCE_MISSING',
                'travel_id' => (int) $trip->id,
            ]);
        }

        /** @var TravelAttendanceLink $link */
        $link = TravelAttendanceLink::query()
            ->where('travel_id', (int) $trip->id)
            ->first();

        if ($link === null) {
            /** @var TravelAttendanceLink $link */
            $link = TravelAttendanceLink::query()->create([
                'travel_id' => (int) $trip->id,
                'employment_id' => (int) $trip->employment_id,
                'from_date' => $trip->from_date->format('Y-m-d'),
                'to_date' => $trip->to_date->format('Y-m-d'),
                'source_case_id' => $sourceCaseId,
                'status' => TravelAttendanceLink::STATUS_ACTIVE,
                'created_at' => $this->clock->now(),
                'updated_at' => $this->clock->now(),
            ]);
        } else {
            $link->forceFill([
                'employment_id' => (int) $trip->employment_id,
                'from_date' => $trip->from_date->format('Y-m-d'),
                'to_date' => $trip->to_date->format('Y-m-d'),
                'source_case_id' => $sourceCaseId,
                'status' => TravelAttendanceLink::STATUS_ACTIVE,
                'retired_at' => null,
                'retire_reason' => null,
                'updated_at' => $this->clock->now(),
            ])->save();
        }

        $this->audit->record(
            $actorUserId,
            'time.travel.attendance_linked',
            'business_trip',
            (int) $trip->id,
            after: $this->attendanceLinkPayload($link),
        );

        return $this->attendanceLinkPayload($link);
    }

    /** @return array<string, mixed> */
    private function applyWithdrawalCase(WorkflowCaseSnapshot $case, DomainEffectCommand $source, ?int $actorUserId): array
    {
        $isChange = ($case->payload['change'] ?? false) === true;
        $discovered = $isChange
            ? BusinessTripRecord::query()->whereKey((int) ($case->payload['travel_id'] ?? 0))->first()
            : BusinessTripRecord::query()->where('case_id', $case->id)->first();
        if ($discovered === null || $case->subjectType !== 'employment'
            || $case->subjectId !== (int) $discovered->employment_id
            || (int) ($case->payload['employment_id'] ?? 0) !== (int) $discovered->employment_id) {
            throw new ConflictException('The travel outcome does not match its owning trip.', [
                'reason' => 'TRAVEL_CASE_SUBJECT_MISMATCH', 'case_id' => $case->id,
            ]);
        }
        if ($isChange) {
            if ($source->effectType !== 'time.travel.apply' || $source->aggregateType !== 'case'
                || $source->aggregateId !== (string) $case->id || $source->decisionId !== null
                || (int) ($source->payload['case_id'] ?? 0) !== $case->id
                || ($source->payload['case_payload'] ?? null) !== $case->payload) {
                throw new ConflictException('The travel change requires its exact Workflow outcome.', [
                    'reason' => 'TRAVEL_WITHDRAWAL_SOURCE_INVALID', 'case_id' => $case->id,
                ]);
            }
            $change = TravelRequestChange::query()->where('case_id', $case->id)
                ->where('travel_id', $discovered->id)->where('employment_id', $discovered->employment_id)->first();
            if ($change === null || ($case->payload['original'] ?? null) !== $change->original_json
                || ($case->payload['proposed'] ?? null) !== $change->proposed_json) {
                throw new ConflictException('The travel change outcome has no matching proposal.', [
                    'reason' => 'TRAVEL_CHANGE_CASE_MISSING', 'case_id' => $case->id,
                ]);
            }
            foreach ($this->travelCancellationPeriods($discovered, new Collection([$change])) as $period) {
                $this->freezeGuard->lockAndAssertOpen($period);
            }
            $current = TravelRequestChange::query()->whereKey($change->id)->lockForUpdate()->first();
            $this->assertTravelChangesUnchanged(new Collection([$change]), new Collection($current === null ? [] : [$current]), (int) $discovered->id);
            if ($current === null) {
                throw new \LogicException('The travel change was not found.');
            }
            if ($current->status === TravelRequestChange::STATUS_PENDING) {
                $current->forceFill(['status' => TravelRequestChange::STATUS_CANCELLED])->save();
                $this->audit->record($actorUserId, 'time.travel.change_cancelled', 'business_trip', (int) $discovered->id,
                    before: ['change_status' => TravelRequestChange::STATUS_PENDING],
                    after: ['change_status' => TravelRequestChange::STATUS_CANCELLED, 'change_id' => (int) $current->id, 'case_id' => $case->id],
                );
            } elseif ($current->status !== TravelRequestChange::STATUS_CANCELLED) {
                throw new ConflictException('The travel change cannot apply this withdrawal.', [
                    'reason' => 'TRAVEL_CHANGE_NOT_APPLICABLE', 'case_id' => $case->id,
                ]);
            }

            return $this->requestPayload($discovered, $case, $current, $this->activeAttendanceLink($discovered));
        }

        $discoveredChanges = $this->pendingTravelChanges((int) $discovered->id);
        $caseIds = $this->travelDependencyCaseIds($discovered, $discoveredChanges);
        $childCaseIds = array_values(array_filter($caseIds, static fn (int $caseId): bool => $caseId !== $case->id));
        $outcome = $this->workflow->prepareTravelWithdrawalOutcome($source, (int) $discovered->id, $childCaseIds);
        foreach ($this->travelCancellationPeriods($discovered, $discoveredChanges) as $period) {
            $this->freezeGuard->lockAndAssertOpen($period);
        }
        $trip = BusinessTripRecord::query()->whereKey($discovered->id)->lockForUpdate()->first();
        $this->assertTripUnchanged($discovered, $trip);
        $changes = $this->pendingTravelChanges((int) $trip->id, currentRead: true);
        $this->assertTravelChangesUnchanged($discoveredChanges, $changes, (int) $trip->id);
        $this->travelDependencyCaseIds($trip, $changes);
        if ($trip->status === 'COMPLETED') {
            throw new ConflictException('The completed travel request cannot apply this withdrawal.', [
                'reason' => 'TRAVEL_NOT_CANCELLABLE', 'travel_id' => (int) $trip->id,
            ]);
        }
        $this->assertExpensesCancellable((int) $trip->id);
        $this->workflow->withdrawTravelDependentsForOutcome($source, (int) $trip->id, $childCaseIds);
        $this->cancelLockedTravel($trip, $changes, $outcome['reason'], $outcome['actor_user_id']);

        return $this->requestPayload($trip->refresh(), $case, null, $this->activeAttendanceLink($trip));
    }

    /** @return Collection<int, TravelRequestChange> */
    private function pendingTravelChanges(int $travelId, bool $currentRead = false): Collection
    {
        $query = TravelRequestChange::query()->where('travel_id', $travelId)->where('status', TravelRequestChange::STATUS_PENDING)->orderBy('id');
        if ($currentRead) {
            $query->lockForUpdate();
        }

        return $query->get();
    }

    /**
     * @param  Collection<int, TravelRequestChange>  $changes
     * @return list<int>
     */
    private function travelDependencyCaseIds(BusinessTripRecord $trip, Collection $changes): array
    {
        $rootCaseId = $trip->case_id !== null ? (int) $trip->case_id : null;
        $caseIds = $rootCaseId !== null ? [$rootCaseId] : [];
        foreach ($changes as $change) {
            if ($rootCaseId === null || $change->case_id === null || (int) $change->case_id <= $rootCaseId
                || (int) $change->employment_id !== (int) $trip->employment_id || (int) $change->travel_id !== (int) $trip->id
                || in_array((int) $change->case_id, $caseIds, true)) {
                throw new ConflictException('The travel dependency does not match its owning trip.', [
                    'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => (int) $trip->id,
                ]);
            }
            $caseIds[] = (int) $change->case_id;
        }
        sort($caseIds, SORT_NUMERIC);

        return $caseIds;
    }

    /**
     * @param  Collection<int, TravelRequestChange>  $changes
     * @return list<string>
     */
    private function travelCancellationPeriods(BusinessTripRecord $trip, Collection $changes): array
    {
        $periods = PayrollFreezeGuard::periodsForRange($trip->from_date->format('Y-m-d'), $trip->to_date->format('Y-m-d'));
        foreach ($changes as $change) {
            foreach ([$change->original_json, $change->proposed_json] as $range) {
                if (! is_string($range['from_date'] ?? null) || ! is_string($range['to_date'] ?? null)) {
                    throw new ConflictException('The travel proposal range changed; retry the command.', [
                        'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => (int) $trip->id,
                    ]);
                }
                $periods = [...$periods, ...PayrollFreezeGuard::periodsForRange($range['from_date'], $range['to_date'])];
            }
        }
        $periods = array_values(array_unique($periods));
        sort($periods, SORT_STRING);

        return $periods;
    }

    /**
     * @param  Collection<int, TravelRequestChange>  $discovered
     * @param  Collection<int, TravelRequestChange>  $current
     */
    private function assertTravelChangesUnchanged(Collection $discovered, Collection $current, int $travelId): void
    {
        $facts = static fn (TravelRequestChange $change): array => [
            $change->id, $change->travel_id, $change->employment_id, $change->case_id, $change->status,
            $change->original_json, $change->proposed_json, $change->reason,
        ];
        if ($discovered->map($facts)->all() !== $current->map($facts)->all()) {
            throw new ConflictException('The travel dependencies changed; retry the command.', [
                'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => $travelId,
            ]);
        }
    }

    /** @param Collection<int, TravelRequestChange> $changes */
    private function cancelLockedTravel(BusinessTripRecord $trip, Collection $changes, string $reason, ?int $actorUserId): void
    {
        $beforeStatus = (string) $trip->status;
        $cancelledChangeIds = [];
        foreach ($changes as $change) {
            $change->refresh();
            if ($change->status === TravelRequestChange::STATUS_PENDING) {
                $change->forceFill(['status' => TravelRequestChange::STATUS_CANCELLED])->save();
            }
            if ($change->status === TravelRequestChange::STATUS_CANCELLED) {
                $cancelledChangeIds[] = (int) $change->id;
            }
        }
        if ($beforeStatus !== 'CANCELLED') {
            $trip->forceFill(['status' => 'CANCELLED', 'cancel_reason' => $reason, 'cancelled_at' => $this->clock->now()])->save();
        }
        $this->retireAttendanceLink((int) $trip->id, $reason, $actorUserId);
        if ($beforeStatus !== 'CANCELLED' || $cancelledChangeIds !== []) {
            $this->audit->record($actorUserId, 'time.travel.cancelled', 'business_trip', (int) $trip->id,
                before: ['status' => $beforeStatus],
                after: ['status' => 'CANCELLED', 'reason' => $reason, 'cancelled_change_ids' => $cancelledChangeIds],
            );
        }
    }

    private function retireAttendanceLink(int $travelId, string $reason, ?int $actorUserId): void
    {
        $link = TravelAttendanceLink::query()
            ->where('travel_id', $travelId)
            ->where('status', TravelAttendanceLink::STATUS_ACTIVE)
            ->lockForUpdate()
            ->first();

        if ($link === null) {
            return;
        }

        $link->forceFill([
            'status' => TravelAttendanceLink::STATUS_RETIRED,
            'retired_at' => $this->clock->now(),
            'retire_reason' => $reason,
        ])->save();

        $this->audit->record(
            $actorUserId,
            'time.travel.attendance_retired',
            'business_trip',
            $travelId,
            after: $this->attendanceLinkPayload($link),
        );
    }

    /**
     * Expenses are CLAIM_ONLY in this module. A settled payment does not exist
     * yet, so only an unexpected persisted status is treated as blocking.
     */
    private function assertExpensesCancellable(int $travelId): void
    {
        $settled = TravelExpense::query()
            ->where('travel_id', $travelId)
            ->whereNotIn('status', [TravelExpense::STATUS_CLAIMED])
            ->orderBy('id')->lockForUpdate()->first(['id']) !== null;

        if ($settled) {
            throw new ConflictException('A travel request with settled expenses cannot be cancelled.', [
                'reason' => 'TRAVEL_EXPENSE_SETTLED',
                'travel_id' => $travelId,
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function tripSnapshot(BusinessTripRecord $trip): array
    {
        return [
            'from_date' => $trip->from_date->format('Y-m-d'),
            'to_date' => $trip->to_date->format('Y-m-d'),
            'destination' => (string) $trip->destination,
            'purpose' => (string) $trip->purpose,
        ];
    }

    private function assertTravelPeriodAvailable(int $employmentId, string $fromDate, string $toDate, ?int $excludeTravelId = null): void
    {
        $conflicts = $this->conflicts->travelConflicts($employmentId, $fromDate, $toDate, $excludeTravelId, currentRead: true);
        if ($conflicts === []) {
            return;
        }

        $conflict = $conflicts[0];
        if ($conflict['code'] === 'TRAVEL_OVERLAP') {
            throw new ConflictException($conflict['message'], ['reason' => 'TRAVEL_OVERLAP']);
        }

        throw new ConflictException($conflict['message'], [
            'reason' => 'TRAVEL_TIME_CONFLICT',
            'conflict_type' => match ($conflict['code']) {
                'TRAVEL_LEAVE_CONFLICT' => 'LEAVE',
                'TRAVEL_OVERTIME_CONFLICT' => 'OVERTIME',
                'TRAVEL_ATTENDANCE_CONFLICT' => 'ATTENDANCE',
                default => throw new \LogicException('Unknown travel conflict code.'),
            },
        ]);
    }

    /** @phpstan-assert BusinessTripRecord $trip */
    private function assertTripUnchanged(BusinessTripRecord $discovered, ?BusinessTripRecord $trip): void
    {
        if ($trip === null
            || (int) $trip->employment_id !== (int) $discovered->employment_id
            || $trip->case_id !== $discovered->case_id
            || $trip->status !== $discovered->status
            || $this->tripSnapshot($trip) !== $this->tripSnapshot($discovered)) {
            throw new ConflictException('The travel request changed; retry the command.', [
                'reason' => 'TRAVEL_REQUEST_CHANGED', 'travel_id' => (int) $discovered->id,
            ]);
        }
    }

    private function assertTravelCaseSubject(BusinessTripRecord $trip, ?WorkflowCaseSnapshot $case): void
    {
        if ($case === null) {
            throw new ConflictException('The travel approval case was not found.', [
                'reason' => 'TRAVEL_CASE_MISSING', 'case_id' => $trip->case_id,
            ]);
        }
        if ($case->type !== 'TRAVEL_REQUEST'
            || $case->subjectType !== 'employment'
            || $case->subjectId !== (int) $trip->employment_id
            || (isset($case->payload['employment_id']) && (int) $case->payload['employment_id'] !== (int) $trip->employment_id)) {
            throw new ConflictException('The travel case does not match its owning trip.', [
                'reason' => 'TRAVEL_CASE_SUBJECT_MISMATCH', 'case_id' => $case->id,
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function attendanceLinkPayload(TravelAttendanceLink $link): array
    {
        return [
            'id' => (int) $link->id,
            'travel_id' => (int) $link->travel_id,
            'employment_id' => (int) $link->employment_id,
            'from_date' => $link->from_date->format('Y-m-d'),
            'to_date' => $link->to_date->format('Y-m-d'),
            'source_case_id' => (int) $link->source_case_id,
            'status' => (string) $link->status,
            'retired_at' => $link->retired_at?->toIso8601ZuluString(),
            'retire_reason' => $link->retire_reason,
        ];
    }

    /**
     * @param  array<string, mixed>|null  $attendanceLink
     * @return array<string, mixed>
     */
    public function requestPayload(
        BusinessTripRecord $record,
        ?WorkflowCaseSnapshot $case,
        ?TravelRequestChange $change = null,
        ?array $attendanceLink = null,
    ): array {
        return [
            'travel_id' => (int) $record->id,
            'employment_id' => (int) $record->employment_id,
            'from_date' => $record->from_date->format('Y-m-d'),
            'to_date' => $record->to_date->format('Y-m-d'),
            'destination' => $record->destination,
            'purpose' => $record->purpose,
            'status' => (string) $record->status,
            'case_id' => $record->case_id !== null ? (int) $record->case_id : null,
            'case_no' => $case?->caseNo,
            'application_status' => $case?->status,
            'change' => $change === null ? null : [
                'change_id' => (int) $change->id,
                'status' => (string) $change->status,
                'case_id' => $change->case_id !== null ? (int) $change->case_id : null,
                'reason' => (string) $change->reason,
            ],
            'attendance_link' => $attendanceLink,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function policyPayload(TravelPolicy $policy): array
    {
        return [
            'id' => (int) $policy->id,
            'city_tier' => (string) $policy->city_tier,
            'hotel_cap_cents' => (int) $policy->hotel_cap_cents,
            'transport_cap_cents' => (int) $policy->transport_cap_cents,
            'effective_from' => $policy->effective_from->format('Y-m-d'),
            'version' => (int) $policy->version,
            'status' => (string) $policy->status,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function expensePayload(TravelExpense $expense): array
    {
        return [
            'id' => (int) $expense->id,
            'travel_id' => (int) $expense->travel_id,
            'employment_id' => (int) $expense->employment_id,
            'category' => (string) $expense->category,
            'amount_cents' => (int) $expense->amount_cents,
            'currency' => 'CNY',
            'receipt_file_id' => $expense->receipt_file_id !== null ? (int) $expense->receipt_file_id : null,
            'status' => (string) $expense->status,
            'payment_status' => 'CLAIM_ONLY',
            'note' => $expense->note,
            'claimed_at' => $expense->created_at?->toIso8601ZuluString(),
        ];
    }
}
