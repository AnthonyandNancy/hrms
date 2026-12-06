<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\AssignedCaseAuthority;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Shared\Authorization\Contracts\EmploymentManagerDirectory;
use App\Shared\Time\Clock;

/**
 * Workflow assignee resolution backed by IAM role membership. The Workflow
 * module depends only on its own contract; IAM supplies the implementation.
 */
final class IamAssigneeDirectory implements AssigneeDirectory
{
    public function __construct(
        private readonly EmploymentManagerDirectory $managers,
        private readonly UserAudienceDirectory $users,
        private readonly Clock $clock,
        private readonly AssignedCaseAuthority $assignedCases,
    ) {}

    public function managerUserIdForSubject(string $subjectType, int $subjectId, string $businessDate): ?int
    {
        // Only employment subjects have an approval line. Any other subject
        // type stays unresolved so the case fails closed instead of guessing.
        if ($subjectType !== 'employment' || $subjectId <= 0) {
            return null;
        }

        return $this->managers->managerUserIdForEmployment($subjectId, $businessDate);
    }

    /**
     * @return list<int>
     */
    public function orgHeadUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate): array
    {
        return [];
    }

    /**
     * @return list<int>
     */
    public function userIdsWithRole(string $roleCode, string $businessDate, ?int $assignedApprovalCaseId = null): array
    {
        // IAM membership follows the UTC authorization day.
        $date = $this->clock->now()->utc()->toDateString();
        if ($assignedApprovalCaseId !== null && $this->roleDeclaresAssignedCase($roleCode)) {
            return $this->assignedCases->candidateIds($assignedApprovalCaseId, $date, 'workflow.case.decide');
        }

        return $this->users->userIdsWithRoles([$roleCode], $date);
    }

    /**
     * @return list<int>
     */
    public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
    {
        return $this->userIdsWithRole('HR_ADMIN', $businessDate);
    }

    /**
     * A role participates in assigned-case candidacy when it declares the
     * dynamic CASE anchor, regardless of which role code it is.
     */
    private function roleDeclaresAssignedCase(string $roleCode): bool
    {
        return RoleCapability::query()
            ->where('role_code', $roleCode)
            ->where('anchor_type', 'CASE')
            ->where('anchor_mode', 'DYNAMIC')
            ->where('anchor_key', AssignedCaseAuthority::ANCHOR_KEY)
            ->whereNull('anchor_id')
            ->exists();
    }
}
