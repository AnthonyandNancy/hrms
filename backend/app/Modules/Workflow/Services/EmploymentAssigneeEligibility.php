<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\People\Contracts\ApproverEmploymentDirectory;
use App\Modules\Time\Contracts\LeaveRequestReader;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\EmploymentRef;
use Closure;

final class EmploymentAssigneeEligibility implements AssigneeEligibility
{
    private const ABSENCE_STATES = ['APPROVED', 'CONSUMED'];

    /** @param Closure(): LeaveRequestReader $leave */
    public function __construct(
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly PersonEmploymentDirectory $employments,
        private readonly ApproverEmploymentDirectory $approverEmployments,
        private readonly Closure $leave,
    ) {}

    public function isEligible(int $userId, string $businessDate): bool
    {
        if ($this->subjects->currentAuthVersion($userId) === 0 || ! $this->subjects->isEnabled($userId)) {
            return false;
        }

        $employmentIds = $this->approverEmployments->employmentIdsForApprover($userId, $businessDate);

        // Management-only accounts have no employment evidence to disqualify them.
        if ($employmentIds === []) {
            return true;
        }

        $inService = [];
        $hasUnconfirmedTermination = false;

        foreach ($employmentIds as $employmentId) {
            $employment = $this->employments->findEmployment($employmentId);

            if ($employment === null) {
                $hasUnconfirmedTermination = true;

                continue;
            }

            $phase = $this->phaseOn($employment, $businessDate);

            if ($phase === 'IN_SERVICE') {
                $inService[] = $employmentId;
            } elseif ($phase === 'UPCOMING') {
                $hasUnconfirmedTermination = true;
            }
        }

        if ($inService === []) {
            return $hasUnconfirmedTermination;
        }

        foreach ($inService as $employmentId) {
            if (! $this->isOnApprovedLeave($employmentId, $businessDate)) {
                return true;
            }
        }

        return false;
    }

    private function phaseOn(EmploymentRef $employment, string $businessDate): string
    {
        $validFrom = (string) $employment->validFrom;
        $validTo = (string) $employment->validTo;

        if ($validFrom !== '' && $validFrom > $businessDate) {
            return 'UPCOMING';
        }

        // Empty end dates are open ended, not lexically earlier dates.
        if ($validTo !== '' && $validTo <= $businessDate) {
            return 'ENDED';
        }

        return 'IN_SERVICE';
    }

    private function isOnApprovedLeave(int $employmentId, string $businessDate): bool
    {
        foreach (($this->leave)()->forEmployment($employmentId, $businessDate) as $request) {
            if (! in_array((string) ($request['state'] ?? ''), self::ABSENCE_STATES, true)) {
                continue;
            }

            $from = (string) ($request['fromDate'] ?? '');
            $to = (string) ($request['toDate'] ?? '');

            if ($from !== '' && $to !== '' && $from <= $businessDate && $businessDate <= $to) {
                return true;
            }
        }

        return false;
    }
}
