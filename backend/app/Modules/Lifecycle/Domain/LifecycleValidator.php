<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Domain;

use App\Modules\Organization\Contracts\OrganizationFacts;
use App\Modules\People\Contracts\EmploymentLifecycleDirectory;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\BusinessDate;

/**
 * Deterministic pre-submit validation. It uses only contracts; the same rules
 * are re-checked by effect handlers (defense in depth under a stale approval).
 */
final class LifecycleValidator
{
    public function __construct(
        private readonly EmploymentLifecycleDirectory $employments,
        private readonly OrganizationFacts $organization,
    ) {}

    /**
     * Resolve the selected employment once, before Workflow and Lifecycle
     * freeze the intent. Legacy assignment references remain compatible.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function freezeOnboardingManager(array $payload): array
    {
        $on = (string) ($payload['assignment_valid_from'] ?? $payload['hire_date']);
        $legacyAssignmentId = isset($payload['manager_assignment_id']) ? (int) $payload['manager_assignment_id'] : null;

        if (! array_key_exists('manager_employment_id', $payload)) {
            $payload['manager_assignment_id'] = $legacyAssignmentId;

            return $payload;
        }

        $managerEmploymentId = $payload['manager_employment_id'] !== null ? (int) $payload['manager_employment_id'] : null;
        $assignmentId = $managerEmploymentId !== null
            ? $this->employments->primaryAssignmentId($managerEmploymentId, $on)
            : null;

        if ($managerEmploymentId !== null && $assignmentId === null) {
            throw (new ValidationException(['manager_employment_id' => ['The manager must have a primary assignment active on the assignment effective date.']]))
                ->withReason('MANAGER_NOT_ACTIVE');
        }

        if (array_key_exists('manager_assignment_id', $payload) && $legacyAssignmentId !== $assignmentId) {
            throw (new ValidationException(['manager_assignment_id' => ['The manager assignment conflicts with the selected manager employment.']]))
                ->withReason('MANAGER_REFERENCE_CONFLICT');
        }

        $payload['manager_employment_id'] = $managerEmploymentId;
        $payload['manager_assignment_id'] = $assignmentId;

        return $payload;
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public function assertOnboarding(array $payload): void
    {
        $org = $this->organization->orgUnit((int) $payload['org_unit_id']);

        if ($org === null) {
            throw new ValidationException(['org_unit_id' => ['The organization unit does not exist.']]);
        }

        if ($this->employments->employeeNumberExists((string) $payload['employee_no'])) {
            throw (new ValidationException(['employee_no' => ['Employee number already exists.']]))
                ->withReason('EMPLOYEE_NO_DUPLICATE');
        }

        $candidatePersonId = isset($payload['person_id']) ? (int) $payload['person_id'] : null;

        if ($candidatePersonId !== null && $this->employments->hasOverlappingEmployment(
            $candidatePersonId,
            (string) $payload['hire_date'],
            BusinessDate::OPEN_END,
        )) {
            throw (new ValidationException(['person_id' => ['The person already has an overlapping active employment.']]))
                ->withReason('OVERLAPPING_ACTIVE_EMPLOYMENT');
        }

        $this->assertOnboardingManagerAssignment($payload);

        $this->assertPosition($payload, (int) $payload['org_unit_id'], (string) $payload['hire_date']);
    }

    /**
     * Revalidate the exact frozen assignment without choosing a replacement.
     *
     * @param  array<string, mixed>  $payload
     */
    public function assertOnboardingManagerAssignment(array $payload): void
    {
        $assignmentId = isset($payload['manager_assignment_id']) ? (int) $payload['manager_assignment_id'] : null;
        $on = (string) ($payload['assignment_valid_from'] ?? $payload['hire_date']);

        $valid = $assignmentId === null || $this->employments->activeManagerAssignment($assignmentId, $on);

        if (isset($payload['manager_employment_id'])) {
            $valid = false;

            foreach ($this->employments->assignments((int) $payload['manager_employment_id']) as $assignment) {
                if ($assignment->id === $assignmentId
                    && $assignment->isPrimary
                    && $assignment->validFrom <= $on
                    && $assignment->validTo > $on) {
                    $valid = true;
                    break;
                }
            }
        }

        if (! $valid) {
            throw (new ValidationException(
                ['manager_assignment_id' => ['The frozen manager assignment must remain a valid manager assignment on the assignment effective date.']],
                'The frozen manager assignment must remain a valid manager assignment on the assignment effective date.',
            ))->withReason('MANAGER_NOT_ACTIVE');
        }
    }

    /**
     * A new assignment may reference only an active position that belongs to
     * the target department on the hire/effective date. Historical positions
     * stay readable, but they are not valid new-assignment targets.
     *
     * @param  array<string, mixed>  $payload
     */
    private function assertPosition(array $payload, int $orgUnitId, string $on): void
    {
        $positionId = isset($payload['position_id']) ? (int) $payload['position_id'] : null;

        if ($positionId === null) {
            return;
        }

        $position = $this->organization->position($positionId);

        if ($position === null || $position->orgUnitId !== $orgUnitId) {
            throw (new ValidationException(['position_id' => ['The position does not belong to the target organization unit.']]))
                ->withReason('POSITION_ORG_MISMATCH');
        }

        if ($position->status !== 'ACTIVE'
            || $position->validFrom > $on
            || $position->validTo <= $on) {
            throw (new ValidationException(['position_id' => ['The position is not active on the effective date.']]))
                ->withReason('POSITION_NOT_ACTIVE');
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public function assertEmployment(array $payload): void
    {
        if ($this->employments->employment((int) $payload['employment_id']) === null) {
            throw (new ValidationException(['employment_id' => ['The employment does not exist.']]))
                ->withReason('EMPLOYMENT_NOT_FOUND');
        }
    }

    /**
     * Validate real, effective-dated references for a transfer. The target
     * department must exist and be active, and a selected position must belong
     * to that department and be active on the effective date.
     *
     * @param  array<string, mixed>  $payload
     */
    public function assertAssignmentChange(array $payload): void
    {
        $this->assertEmployment($payload);
        $on = (string) ($payload['effective_date'] ?? $payload['effective_from'] ?? '');
        $orgUnitId = (int) ($payload['org_unit_id'] ?? 0);
        $org = $this->organization->orgUnit($orgUnitId);

        if ($org === null
            || $org->status !== 'ACTIVE'
            || $org->validFrom > $on
            || $org->validTo <= $on) {
            throw (new ValidationException(['org_unit_id' => ['The target organization unit is not active on the effective date.']]))
                ->withReason('ORG_UNIT_NOT_ACTIVE');
        }

        $this->assertPosition($payload, $orgUnitId, $on);
    }
}
