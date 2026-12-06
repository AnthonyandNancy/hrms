<?php

declare(strict_types=1);

namespace Tests\Fakes;

use App\Shared\Authorization\Contracts\CaseMembershipDirectory;

final class FakeCaseMembershipDirectory implements CaseMembershipDirectory
{
    /** @var array<int, list<int>> */
    public array $casesByUser = [];

    /** @var array<int, list<string>> map case => capability codes */
    public array $memberships = [];

    /** @var array<int, true> */
    public array $knownCaseIds = [];

    /** @var array<int, list<int>> */
    public array $assignedApprovalCaseIdsByUser = [];

    public function assignedApprovalCaseIds(int $userId): array
    {
        return $this->assignedApprovalCaseIdsByUser[$userId] ?? [];
    }

    public function caseExists(int $caseId): bool
    {
        return isset($this->knownCaseIds[$caseId]);
    }

    public function isMember(int $userId, int $caseId, string $capabilityCode): bool
    {
        return in_array($capabilityCode, $this->memberships[$caseId] ?? [], true)
            && in_array($caseId, $this->casesByUser[$userId] ?? [], true);
    }

    public function caseIdsForUser(int $userId, string $businessDate): array
    {
        return $this->casesByUser[$userId] ?? [];
    }
}
