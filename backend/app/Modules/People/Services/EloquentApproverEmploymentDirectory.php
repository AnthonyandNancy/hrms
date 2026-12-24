<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\ApproverEmploymentDirectory;
use App\Modules\People\Models\EmploymentUserLink;
use App\Shared\Time\AsOfQuery;

/**
 * Approval eligibility reads identity and WORKFLOW_APPROVER links. It never
 * changes what the IAM identity directory returns, so an approver link cannot
 * grant a business self-service subject.
 */
final class EloquentApproverEmploymentDirectory implements ApproverEmploymentDirectory
{
    public function employmentIdsForApprover(int $userId, string $businessDate): array
    {
        return EmploymentUserLink::query()
            ->where('user_id', $userId)
            ->whereIn('link_purpose', [
                EmploymentUserLink::PURPOSE_IDENTITY,
                EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
            ])
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $businessDate))
            ->orderBy('employment_id')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
    }
}
