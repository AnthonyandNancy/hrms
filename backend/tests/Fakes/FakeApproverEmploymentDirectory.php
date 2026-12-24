<?php

declare(strict_types=1);

namespace Tests\Fakes;

use App\Modules\People\Contracts\ApproverEmploymentDirectory;

/**
 * Approver evidence mirrors the identity links in unit tests; the production
 * difference (WORKFLOW_APPROVER links) is covered by the feature suite.
 */
final class FakeApproverEmploymentDirectory implements ApproverEmploymentDirectory
{
    public function __construct(private readonly FakePersonEmploymentDirectory $employments) {}

    public function employmentIdsForApprover(int $userId, string $businessDate): array
    {
        return $this->employments->employmentByUser[$userId] ?? [];
    }
}
