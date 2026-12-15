<?php

declare(strict_types=1);

namespace App\Modules\People\Authorization;

use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\EmploymentUserLink;
use App\Shared\Authorization\Contracts\EmploymentManagerDirectory;
use App\Shared\Time\AsOfQuery;

/**
 * Production manager resolution for Workflow approval routing. People owns
 * assignments and employment/user links; Workflow only sees the user id.
 */
final class EloquentEmploymentManagerDirectory implements EmploymentManagerDirectory
{
    public function managerUserIdForEmployment(int $employmentId, string $businessDate): ?int
    {
        return $this->managerUserIdsForEmployment($employmentId, $businessDate)[0] ?? null;
    }

    public function managerUserIdsForEmployment(int $employmentId, string $businessDate): array
    {
        $managerAssignmentId = Assignment::query()
            ->where('employment_id', $employmentId)
            ->where('is_primary', true)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $businessDate))
            ->orderByDesc('valid_from')
            ->orderBy('id')
            ->value('manager_assignment_id');

        if ($managerAssignmentId === null) {
            return [];
        }

        $managerEmploymentId = Assignment::query()
            ->whereKey((int) $managerAssignmentId)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $businessDate))
            ->value('employment_id');

        if ($managerEmploymentId === null) {
            return [];
        }

        return EmploymentUserLink::query()
            ->where('employment_id', (int) $managerEmploymentId)
            ->whereIn('link_purpose', [
                EmploymentUserLink::PURPOSE_IDENTITY,
                EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
            ])
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $businessDate))
            ->orderBy('user_id')
            ->distinct()
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->values()
            ->all();
    }
}
