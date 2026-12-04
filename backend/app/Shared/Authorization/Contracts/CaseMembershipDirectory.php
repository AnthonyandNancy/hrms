<?php

declare(strict_types=1);

namespace App\Shared\Authorization\Contracts;

/**
 * Workflow case membership port. Case membership is data, not a capability
 * grant, but it narrows the CASE anchor to actual participants.
 */
interface CaseMembershipDirectory
{
    /** Whether a case business object exists, independent of user membership. */
    public function caseExists(int $caseId): bool;

    /** @return list<int> Cases at an eligible approval node with a current pending task. */
    public function assignedApprovalCaseIds(int $userId): array;

    /**
     * Whether the capability is intended for a case (e.g. read/decide) and the
     * user is a current member of that case.
     */
    public function isMember(int $userId, int $caseId, string $capabilityCode): bool;

    /**
     * Case IDs of which the user is a member and which are visible on the
     * business date.
     *
     * @return list<int>
     */
    public function caseIdsForUser(int $userId, string $businessDate): array;
}
