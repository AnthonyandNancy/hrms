<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\Organization\Contracts\OrganizationFacts;
use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Contracts\EmploymentSnapshot;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\People\Models\Person;
use App\Shared\Time\AsOfQuery;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;

final class PeopleDirectoryService implements PeopleDirectory
{
    public function __construct(
        private readonly Clock $clock,
        private readonly OrganizationFacts $organization,
        private readonly EmploymentArchiveDirectory $archivePeriods,
    ) {}

    public function employmentIdByEmployeeNo(string $employeeNo): ?int
    {
        $id = Employment::query()->where('employee_no', $employeeNo)->value('id');

        return $id === null ? null : (int) $id;
    }

    public function employmentForUser(int $userId): ?int
    {
        $on = (new CompanyBusinessDate($this->clock, app(\App\Modules\Organization\Contracts\CompanyProfileReader::class)))->today()->value();

        $employmentId = EmploymentUserLink::query()
            ->where('user_id', $userId)
            ->identity()
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $on))
            ->orderByDesc('valid_from')
            ->value('employment_id');

        return $employmentId !== null ? (int) $employmentId : null;
    }

    /**
     * @return list<int>
     */
    public function managedEmploymentIds(int $employmentId, string $on): array
    {
        $date = BusinessDate::from($on)->value();

        $managerAssignmentIds = Assignment::query()
            ->where('employment_id', $employmentId)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        if ($managerAssignmentIds === []) {
            return [];
        }

        return Assignment::query()
            ->whereIn('manager_assignment_id', $managerAssignmentIds)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
            ->orderBy('employment_id')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * @return list<int>
     */
    public function employmentIdsAsOf(string $on): array
    {
        $date = BusinessDate::from($on)->value();

        return Employment::query()
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
            ->orderBy('id')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
    }

    public function employmentSnapshot(int $employmentId, string $on): ?EmploymentSnapshot
    {
        $date = BusinessDate::from($on)->value();

        $employment = Employment::query()
            ->whereKey($employmentId)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
            ->first();

        if ($employment === null) {
            return null;
        }

        $assignment = Assignment::query()
            ->where('employment_id', $employmentId)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->first();

        $managerEmploymentId = null;

        if ($assignment !== null && $assignment->manager_assignment_id !== null) {
            $managerEmploymentId = Assignment::query()
                ->whereKey((int) $assignment->manager_assignment_id)
                ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $date))
                ->value('employment_id');
        }

        $orgUnit = $assignment !== null
            ? $this->organization->orgUnit((int) $assignment->org_unit_id)
            : null;

        return new EmploymentSnapshot(
            employmentId: (int) $employment->id,
            personId: (int) $employment->person_id,
            orgUnitId: $orgUnit !== null ? $orgUnit->id : ($assignment !== null ? (int) $assignment->org_unit_id : null),
            positionId: $assignment?->position_id !== null ? (int) $assignment->position_id : null,
            managerEmploymentId: $managerEmploymentId !== null ? (int) $managerEmploymentId : null,
            status: (string) $employment->status,
            employeeNo: (string) $employment->employee_no,
            assignmentId: $assignment !== null ? (int) $assignment->id : null,
            managerAssignmentId: $assignment?->manager_assignment_id !== null ? (int) $assignment->manager_assignment_id : null,
            validFrom: (string) $employment->valid_from,
            employmentType: (string) $employment->employment_type,
            archived: $employment->archived_at !== null,
        );
    }

    public function employmentArchivedOn(int $employmentId, string $businessDate): bool
    {
        return $this->archivePeriods->isArchivedOn($employmentId, BusinessDate::from($businessDate)->value());
    }

    public function employmentExistsInTenant(int $employmentId): bool
    {
        return Employment::query()
            ->whereKey($employmentId)
            ->exists();
    }

    public function personForEmployment(int $employmentId): ?array
    {
        $employment = Employment::query()->whereKey($employmentId)->first();

        if ($employment === null) {
            return null;
        }

        $person = Person::query()->whereKey((int) $employment->person_id)->first();

        if ($person === null) {
            return null;
        }

        return [
            'person_id' => (int) $person->id,
            'legal_name' => (string) $person->legal_name,
            'email' => $person->email !== null ? (string) $person->email : null,
            'mobile' => $this->mobile($person),
        ];
    }

    private function mobile(Person $person): ?string
    {
        // Person's `encrypted` cast decrypts mobile_ciphertext on attribute
        // access. This is the same path PersonPrivacy::project() uses; the
        // database column itself never contains plaintext.
        $mobile = $person->getAttribute('mobile_ciphertext');

        return is_string($mobile) && $mobile !== '' ? $mobile : null;
    }
}
