<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Modules\Workflow\Contracts\AssigneeDirectory;

final class FakeAssigneeDirectory implements AssigneeDirectory
{
    /** @var array<string, int> */
    public array $managers = [];

    /** @var array<string, list<int>> */
    public array $orgHeads = [];

    /** @var array<string, list<int>> */
    public array $roleUsers = [];

    /** @var array<string, list<int>> */
    public array $reassignmentCandidates = [];

    /** @return list<int> */
    public function managerUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate, int $caseId, int $requesterUserId, bool $assignedApproval = false): array
    {
        $id = $this->managerUserIdForSubject($subjectType, $subjectId, $businessDate);

        return $id !== null && $id !== $requesterUserId ? [$id] : [];
    }

    public function managerUserIdForSubject(string $subjectType, int $subjectId, string $businessDate): ?int
    {
        return $this->managers["{$subjectType}:{$subjectId}:{$businessDate}"]
            ?? $this->managers["{$subjectType}:{$subjectId}"]
            ?? null;
    }

    /**
     * @return list<int>
     */
    public function orgHeadUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate): array
    {
        return $this->orgHeads["{$subjectType}:{$subjectId}"] ?? [];
    }

    /**
     * @return list<int>
     */
    public function userIdsWithRole(string $roleCode, string $businessDate, ?int $assignedApprovalCaseId = null): array
    {
        return $this->roleUsers[$roleCode] ?? [];
    }

    public function independentAdministratorIds(int $caseId, int $requesterUserId, string $businessDate): array
    {
        return [];
    }

    /**
     * @return list<int>
     */
    public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
    {
        return $this->reassignmentCandidates["{$caseId}:{$currentAssigneeId}"] ?? [];
    }
}
