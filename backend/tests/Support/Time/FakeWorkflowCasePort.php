<?php

declare(strict_types=1);

namespace Tests\Support\Time;

use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Time\Contracts\WorkflowCaseSnapshot;
use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Time\Services\TravelService;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Shared\Exceptions\ConflictException;
use App\Shared\RequestContext;
use Illuminate\Support\Facades\DB;

final class FakeWorkflowCasePort implements WorkflowCasePort
{
    /** @var array<int, WorkflowCaseSnapshot> */
    private array $cases = [];

    private int $nextId = 1001;

    /** @var list<int> */
    private array $pendingDecisionIds = [];

    private bool $pendingDecisionIdsConfigured = false;

    /** @var list<array{case_id: int, reason: string, effective_on: string}> */
    public array $reversals = [];

    /** @param list<int> $caseIds */
    public function setPendingDecisionCaseIds(array $caseIds): void
    {
        $this->pendingDecisionIdsConfigured = true;
        $this->pendingDecisionIds = array_values(array_unique($caseIds));
        sort($this->pendingDecisionIds, SORT_NUMERIC);
    }

    public function pendingDecisionCaseIds(array $caseTypes): array
    {
        return array_values(array_filter(
            $this->pendingDecisionIds,
            function (int $caseId) use ($caseTypes): bool {
                $case = $this->cases[$caseId] ?? null;

                return $case !== null
                    && in_array($case->type, $caseTypes, true)
                    && in_array($case->status, ['SUBMITTED', 'IN_REVIEW'], true);
            },
        ));
    }

    public function approvalContext(int $caseId, ?string $overrideDomainCapability = null): array
    {
        $case = $this->cases[$caseId] ?? null;

        return [
            'can_decide' => $case !== null
                && in_array($case->status, ['SUBMITTED', 'IN_REVIEW'], true)
                && (! $this->pendingDecisionIdsConfigured || in_array($caseId, $this->pendingDecisionIds, true)),
            'can_admin_override' => false,
            'requires_reason' => false,
        ];
    }

    public function decideMany(
        array $caseIds,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): void {
        $caseIds = array_values(array_unique($caseIds));
        sort($caseIds, SORT_NUMERIC);
        $this->lockCasesForCommand($caseIds);
        $before = $this->cases;

        try {
            DB::transaction(function () use ($caseIds, $action, $comment, $reason, $overrideDomainCapability): void {
                foreach ($caseIds as $caseId) {
                    $this->decide($caseId, $action, $comment, $reason, $overrideDomainCapability);
                }
            });
        } catch (\Throwable $exception) {
            $this->cases = $before;
            throw $exception;
        }
    }

    public function lockCasesForCommand(array $caseIds, ?string $authorizingCapability = null): void
    {
        $caseIds = array_values(array_unique($caseIds));
        sort($caseIds, SORT_NUMERIC);

        foreach ($caseIds as $caseId) {
            if (! isset($this->cases[$caseId])) {
                throw new ConflictException('The workflow case was not found.', ['reason' => 'CASE_NOT_FOUND']);
            }
        }
    }

    public function createCase(
        int $requesterUserId,
        string $type,
        string $subjectType,
        ?int $subjectId,
        array $payload,
        string $businessDate,
    ): int {
        $id = $this->nextId++;
        $this->cases[$id] = new WorkflowCaseSnapshot(
            id: $id,
            requesterUserId: $requesterUserId,
            type: $type,
            subjectType: $subjectType,
            subjectId: $subjectId,
            status: 'SUBMITTED',
            effectStatus: 'NONE',
            payload: $payload,
            businessDate: $businessDate,
            caseNo: 'CASE-'.$id,
            title: (string) ($payload['title'] ?? $type),
            currentNode: 'APPROVAL',
            dueAt: null,
        );

        return $id;
    }

    public function case(int $caseId): ?WorkflowCaseSnapshot
    {
        return $this->cases[$caseId] ?? null;
    }

    private function decideCase(int $caseId, string $decision, string $comment = ''): void
    {
        $case = $this->cases[$caseId] ?? null;

        if ($case === null) {
            return;
        }

        $this->cases[$caseId] = new WorkflowCaseSnapshot(
            id: $case->id,
            requesterUserId: $case->requesterUserId,
            type: $case->type,
            subjectType: $case->subjectType,
            subjectId: $case->subjectId,
            status: $decision,
            effectStatus: 'SCHEDULED',
            payload: $comment === '' ? $case->payload : [...$case->payload, 'last_decision_comment' => $comment],
            businessDate: $case->businessDate,
            caseNo: $case->caseNo,
            title: $case->title,
            currentNode: $case->currentNode,
            dueAt: $case->dueAt,
        );
    }

    public function decide(
        int $caseId,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): void {
        $status = match (strtoupper($action)) {
            'APPROVE' => 'APPROVED',
            'REJECT' => 'REJECTED',
            'RETURN' => 'RETURNED',
            default => strtoupper($action),
        };
        $this->decideCase($caseId, $status, $comment);

        $case = $this->cases[$caseId] ?? null;

        if ($case === null || ! in_array($status, ['APPROVED', 'REJECTED'], true)) {
            return;
        }

        match ($case->type) {
            'TRAVEL_REQUEST' => app(TravelService::class)->applyDecidedCase($caseId, RequestContext::userId()),
            'OVERTIME_REQUEST' => app(OvertimeRequestService::class)->applyDecidedCase($caseId, RequestContext::userId(), $comment),
            default => null,
        };
    }

    public function requestCancel(
        int $caseId,
        int $actorUserId,
        string $reason,
        ?string $authorizingCapability = null,
    ): void {
        $this->decideCase($caseId, 'CANCELLED');
    }

    public function requestCancelMany(array $caseIds, int $actorUserId, string $reason, ?string $authorizingCapability = null): void
    {
        $caseIds = array_values(array_unique($caseIds));
        sort($caseIds, SORT_NUMERIC);
        $this->lockCasesForCommand($caseIds, $authorizingCapability);
        foreach ($caseIds as $caseId) {
            if (! in_array($this->cases[$caseId]->status, ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'WITHDRAWN', 'CANCELLED'], true)) {
                throw new ConflictException('The case can no longer be withdrawn.', ['reason' => 'CASE_NOT_WITHDRAWABLE']);
            }
        }
        foreach ($caseIds as $caseId) {
            $this->requestCancel($caseId, $actorUserId, $reason, $authorizingCapability);
        }
    }

    public function prepareTravelWithdrawalOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): array
    {
        throw new \LogicException('Persisted travel outcomes must be tested through the real Workflow owner.');
    }

    public function withdrawTravelDependentsForOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): void
    {
        throw new \LogicException('Persisted travel outcomes must be tested through the real Workflow owner.');
    }

    /**
     * @return array{case_id: int, effect_status: string, reversed: int}
     */
    public function reverseEffect(
        int $caseId,
        string $reason,
        string $effectiveOn,
        ?string $authorizingCapability = null,
    ): array {
        $this->reversals[] = ['case_id' => $caseId, 'reason' => $reason, 'effective_on' => $effectiveOn];
        $this->decideCase($caseId, 'REVERSED');

        return ['case_id' => $caseId, 'effect_status' => 'REVERSED', 'reversed' => 1];
    }

    /** Test helper: approve the case so an effect may apply. */
    public function approve(int $caseId): void
    {
        $this->decideCase($caseId, 'APPROVED');
    }
}
