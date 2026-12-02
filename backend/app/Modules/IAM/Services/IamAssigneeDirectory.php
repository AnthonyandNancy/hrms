<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Contracts\UserAudienceDirectory;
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
    public function userIdsWithRole(string $roleCode, string $businessDate): array
    {
        // Workflow persists its own business date, but IAM role membership is
        // always qualified by the deployed server UTC authorization date.
        return $this->users->userIdsWithRoles(
            [$roleCode],
            $this->clock->now()->utc()->toDateString(),
        );
    }

    /**
     * @return list<int>
     */
    public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
    {
        return $this->userIdsWithRole('HR_ADMIN', $businessDate);
    }
}
