<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Authorization\AssignedCaseAuthority;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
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
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly Authorizer $authorizer,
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

    /** @return list<int> */
    public function managerUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate, int $caseId, int $requesterUserId, bool $assignedApproval = false): array
    {
        if ($subjectType !== 'employment') {
            return [];
        }

        $date = $this->clock->now()->utc()->toDateString();
        $dynamicIds = $assignedApproval ? $this->assignedCases->candidateIds($caseId, $date) : [];
        $eligible = [];

        foreach ($this->managers->managerUserIdsForEmployment($subjectId, $businessDate) as $userId) {
            if ($userId === $requesterUserId || ! $this->subjects->isEnabled($userId)) {
                continue;
            }
            $version = $this->subjects->currentAuthVersion($userId);
            if ($version <= 0) {
                continue;
            }
            $principal = new AuthenticatedPrincipal($userId, null, $version, false, false);
            if (in_array($userId, $dynamicIds, true)
                || $this->authorizer->allows($principal, 'workflow.case.decide', new AnchorRef(AnchorType::CASE, $caseId), $date)) {
                $eligible[] = $userId;
            }
        }

        return array_values(array_unique($eligible));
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
        $roleMembers = $this->users->userIdsWithRoles([$roleCode], $date);

        if ($assignedApprovalCaseId !== null && $this->roleDeclaresAssignedCase($roleCode)) {
            return array_values(array_intersect(
                $this->assignedCases->candidateIds($assignedApprovalCaseId, $date, 'workflow.case.decide'),
                $roleMembers,
            ));
        }

        return $roleMembers;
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
