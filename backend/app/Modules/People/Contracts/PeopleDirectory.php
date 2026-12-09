<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

/**
 * Frozen read contract consumed by IAM anchor resolvers and other modules.
 * Callers depend only on IDs, snapshots and as-of semantics.
 */
interface PeopleDirectory
{
    public function employmentForUser(int $userId): ?int;

    public function employmentIdByEmployeeNo(string $employeeNo): ?int;

    /**
     * @return list<int>
     */
    public function managedEmploymentIds(int $employmentId, string $on): array;

    /**
     * @return list<int>
     */
    public function employmentIdsAsOf(string $on): array;

    public function employmentSnapshot(int $employmentId, string $on): ?EmploymentSnapshot;

    /** True when an archived interval covers that company business date. */
    public function employmentArchivedOn(int $employmentId, string $businessDate): bool;

    public function employmentExistsInTenant(int $employmentId): bool;

    /**
     * Person profile values used by the employee import update preview and
     * commit seam. Identity numbers are deliberately excluded; mobile is
     * decrypted from the owning People model's encrypted cast.
     *
     * @return array{person_id:int, legal_name:string, email:?string, mobile:?string}|null
     */
    public function personForEmployment(int $employmentId): ?array;
}
