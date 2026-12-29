<?php

declare(strict_types=1);

namespace App\Modules\Time\Contracts;

use App\Modules\Workflow\Contracts\DomainEffectCommand;

/**
 * Narrow Workflow port. Time requests are Cases; Time never stores an
 * approval status of its own and never imports Workflow models.
 */
interface WorkflowCasePort
{
    /**
     * @param  list<string>  $caseTypes
     * @return list<int>
     */
    public function pendingDecisionCaseIds(array $caseTypes): array;

    /** @return array{can_decide: bool, can_admin_override: bool, requires_reason: bool} */
    public function approvalContext(int $caseId, ?string $overrideDomainCapability = null): array;

    /** @param list<int> $caseIds */
    public function decideMany(
        array $caseIds,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): void;

    /** @param list<int> $caseIds */
    public function lockCasesForCommand(array $caseIds, ?string $authorizingCapability = null): void;

    /**
     * @param  array<string, mixed>  $payload
     */
    public function createCase(
        int $requesterUserId,
        string $type,
        string $subjectType,
        ?int $subjectId,
        array $payload,
        string $businessDate,
    ): int;

    /**
     * Record an approval decision through Workflow. The decision action is
     * APPROVE or REJECT; status is never written by the business module.
     */
    public function decide(
        int $caseId,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): void;

    public function case(int $caseId): ?WorkflowCaseSnapshot;

    public function requestCancel(
        int $caseId,
        int $actorUserId,
        string $reason,
        ?string $authorizingCapability = null,
    ): void;

    /** @param list<int> $caseIds */
    public function requestCancelMany(array $caseIds, int $actorUserId, string $reason, ?string $authorizingCapability = null): void;

    /**
     * @param  list<int>  $childCaseIds
     * @return array{actor_user_id: int|null, reason: string}
     */
    public function prepareTravelWithdrawalOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): array;

    /** @param list<int> $childCaseIds */
    public function withdrawTravelDependentsForOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): void;

    /**
     * Execute the declared reversal for an already applied case effect.
     * Workflow remains the owner of the effect row and status. The caller must
     * only commit its own projection when the returned reversal succeeded.
     *
     * @return array{case_id: int, effect_status: string, reversed: int}
     */
    public function reverseEffect(
        int $caseId,
        string $reason,
        string $effectiveOn,
        ?string $authorizingCapability = null,
    ): array;
}
