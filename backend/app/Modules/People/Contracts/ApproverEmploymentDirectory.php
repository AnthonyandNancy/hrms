<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

/**
 * Employment evidence for Workflow approval eligibility. Unlike the IAM
 * identity port, this read includes WORKFLOW_APPROVER links: routing may
 * appoint an approver from an employment that is not their own identity.
 */
interface ApproverEmploymentDirectory
{
    /**
     * @return list<int>
     */
    public function employmentIdsForApprover(int $userId, string $businessDate): array;
}
