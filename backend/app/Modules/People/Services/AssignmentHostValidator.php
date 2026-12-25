<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\Organization\Contracts\OrganizationFacts;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\DateRange;

/**
 * Host invariant shared by both People assignment writers: the direct
 * assignment API and the transaction-participating writer used by Lifecycle.
 * The messages for the two date checks are the historical API wording.
 */
final class AssignmentHostValidator
{
    public function __construct(private readonly OrganizationFacts $organization) {}

    public function assertAssignmentHosts(int $orgUnitId, ?int $positionId, DateRange $range): void
    {
        $this->assertHostValid($orgUnitId, $range);

        if ($positionId === null) {
            return;
        }

        $position = $this->organization->position($positionId);

        if ($position === null || $position->orgUnitId !== $orgUnitId) {
            throw new ValidationException(
                ['position_id' => ['The position does not belong to the assignment organization unit.']],
                'The given data was invalid.',
                ['reason' => 'POSITION_ORG_MISMATCH', 'position_id' => $positionId],
            );
        }

        $start = $range->validFrom()->value();

        if ($position->status !== 'ACTIVE'
            || $position->validFrom > $start
            || $position->validTo <= $start) {
            throw new ValidationException(
                ['position_id' => ['The position is not active on the assignment start date.']],
                'The given data was invalid.',
                ['reason' => 'POSITION_NOT_ACTIVE', 'position_id' => $positionId],
            );
        }
    }

    public function assertHostValid(int $orgUnitId, DateRange $range, string $field = 'org_unit_id'): void
    {
        $orgUnit = $this->organization->orgUnit($orgUnitId);

        if ($orgUnit === null) {
            throw new ValidationException([$field => ['The organization unit does not exist.']]);
        }

        if ((string) $orgUnit->status !== 'ACTIVE') {
            throw new ValidationException(
                [$field => ['The organization unit is not active.']],
                'The given data was invalid.',
                ['reason' => 'ORG_UNIT_NOT_ACTIVE', 'org_unit_id' => $orgUnitId],
            );
        }

        $hostRange = new DateRange($orgUnit->validFrom, $orgUnit->validTo);

        if (! $hostRange->contains($range->validFrom())) {
            throw new ValidationException([$field => ['The organization unit is not active on the assignment start date.']]);
        }

        if (! $hostRange->contains($range->validTo()->addDays(-1))) {
            throw new ValidationException([$field => ['The organization unit must remain active for the assignment validity window.']]);
        }
    }
}
