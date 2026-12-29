<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Contracts;

/**
 * Narrow decision port for modules whose approval is a Workflow Case. The
 * caller does not import Workflow models, state machines or services.
 */
interface CaseDecisionPort
{
    /**
     * @param  list<string>  $caseTypes
     * @return list<int>
     */
    public function pendingCaseIds(int $userId, array $caseTypes): array;

    /** @return array{can_decide: bool, can_admin_override: bool, requires_reason: bool} */
    public function approvalContext(int $userId, int $caseId, ?string $overrideDomainCapability = null): array;

    /**
     * @param  list<int>  $caseIds
     * @return array<int, array{case_id: int, case_status: string, effect_status: string}>
     */
    public function decideMany(
        int $userId,
        array $caseIds,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): array;

    /**
     * @return array{case_id: int, case_status: string, effect_status: string}
     */
    public function decide(
        int $userId,
        int $caseId,
        string $action,
        string $comment,
        string $businessDate,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): array;
}
