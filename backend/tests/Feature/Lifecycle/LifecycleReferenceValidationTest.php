<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Domain\LifecycleValidator;
use App\Modules\Organization\Contracts\OrganizationFacts;
use App\Modules\Organization\Contracts\OrgUnitInfo;
use App\Modules\Organization\Contracts\PositionInfo;
use App\Modules\People\Contracts\EmploymentAssignmentSnapshot;
use App\Modules\People\Contracts\EmploymentLifecycleDirectory;
use App\Modules\People\Contracts\EmploymentLifecycleSnapshot;
use App\Modules\People\Contracts\EmploymentTermsSnapshot;
use App\Shared\Exceptions\ValidationException;
use Tests\TestCase;

final class LifecycleReferenceValidationTest extends TestCase
{
    public function test_transfer_rejects_a_position_owned_by_another_department(): void
    {
        $validator = new LifecycleValidator(
            $this->employmentDirectory(),
            $this->organizationFacts()
        );

        $this->expectException(ValidationException::class);

        $validator->assertAssignmentChange([
            'employment_id' => 7,
            'org_unit_id' => 10,
            'position_id' => 23,
            'effective_date' => '2026-12-01',
        ]);
    }

    public function test_transfer_rejects_a_missing_or_inactive_department(): void
    {
        $validator = new LifecycleValidator(
            $this->employmentDirectory(),
            $this->organizationFacts()
        );

        $this->expectException(ValidationException::class);

        $validator->assertAssignmentChange([
            'employment_id' => 7,
            'org_unit_id' => 404,
            'position_id' => null,
            'effective_date' => '2026-12-01',
        ]);
    }

    public function test_transfer_rejects_a_position_that_is_not_active_on_the_effective_date(): void
    {
        $validator = new LifecycleValidator(
            $this->employmentDirectory(),
            $this->organizationFacts(disabledPosition: true)
        );

        $this->expectException(ValidationException::class);

        $validator->assertAssignmentChange([
            'employment_id' => 7,
            'org_unit_id' => 10,
            'position_id' => 22,
            'effective_date' => '2026-12-01',
        ]);
    }

    public function test_transfer_accepts_an_in_scope_employee_department_and_matching_position(): void
    {
        $validator = new LifecycleValidator(
            $this->employmentDirectory(),
            $this->organizationFacts()
        );

        $validator->assertAssignmentChange([
            'employment_id' => 7,
            'org_unit_id' => 10,
            'position_id' => 21,
            'effective_date' => '2026-12-01',
        ]);

        $this->expectNotToPerformAssertions();
    }

    private function employmentDirectory(): EmploymentLifecycleDirectory
    {
        return new class implements EmploymentLifecycleDirectory
        {
            public function employment(int $employmentId, ?string $knownAt = null): ?EmploymentLifecycleSnapshot
            {
                return $employmentId === 7
                    ? new EmploymentLifecycleSnapshot(
                        id: 7,
                        personId: 1,
                        employeeNo: 'E0007',
                        employmentType: 'FULL_TIME',
                        status: 'ACTIVE',
                        validFrom: '2026-01-01',
                        validTo: '9999-12-31',
                        hireDate: '2026-01-01',
                        terminationDate: null,
                        seniorityStartDate: '2026-01-01',
                    )
                    : null;
            }

            public function hasOverlappingEmployment(int $personId, string $validFrom, string $validTo): bool
            {
                return false;
            }

            public function employeeNumberExists(string $employeeNo, ?int $exceptEmploymentId = null): bool
            {
                return false;
            }

            public function activeManagerAssignment(int $managerAssignmentId, string $on): bool
            {
                return false;
            }

            public function primaryAssignmentId(int $employmentId, string $on): ?int
            {
                return null;
            }

            public function isAssignmentActive(int $assignmentId, string $on): bool
            {
                return false;
            }

            public function employmentsForPerson(int $personId): array
            {
                return [];
            }

            public function termsVersions(int $employmentId): array
            {
                return [];
            }

            public function termsAsOf(int $employmentId, string $on): ?EmploymentTermsSnapshot
            {
                return null;
            }

            public function assignments(int $employmentId): array
            {
                return [];
            }

            public function assignmentAsOf(int $employmentId, string $on): ?EmploymentAssignmentSnapshot
            {
                return null;
            }

            public function linkedUserIds(int $employmentId, string $on): array
            {
                return [];
            }
        };
    }

    private function organizationFacts(bool $disabledPosition = false): OrganizationFacts
    {
        return new class($disabledPosition) implements OrganizationFacts
        {
            public function __construct(private readonly bool $disabledPosition) {}

            public function orgUnit(int $orgUnitId): ?OrgUnitInfo
            {
                if ($orgUnitId === 404) {
                    return null;
                }

                return new OrgUnitInfo(
                    id: $orgUnitId,
                    parentId: null,
                    code: $orgUnitId === 10 ? 'D10' : 'D11',
                    name: $orgUnitId === 10 ? '研发部' : '产品部',
                    type: 'DEPARTMENT',
                    status: 'ACTIVE',
                    validFrom: '2026-01-01',
                    validTo: '9999-12-31',
                );
            }

            public function position(int $positionId): ?PositionInfo
            {
                return match ($positionId) {
                    21 => new PositionInfo(
                        id: 21,
                        orgUnitId: 10,
                        code: 'P21',
                        title: '工程师',
                        grade: 'P2',
                        status: 'ACTIVE',
                        validFrom: '2026-01-01',
                        validTo: '9999-12-31',
                    ),
                    22 => new PositionInfo(
                        id: 22,
                        orgUnitId: 10,
                        code: 'P22',
                        title: '停用岗位',
                        grade: 'P2',
                        status: $this->disabledPosition ? 'DISABLED' : 'ACTIVE',
                        validFrom: '2026-01-01',
                        validTo: '9999-12-31',
                    ),
                    23 => new PositionInfo(
                        id: 23,
                        orgUnitId: 11,
                        code: 'P23',
                        title: '产品岗位',
                        grade: 'P2',
                        status: 'ACTIVE',
                        validFrom: '2026-01-01',
                        validTo: '9999-12-31',
                    ),
                    default => null,
                };
            }

            public function defaultTimezone(): string
            {
                return 'Asia/Shanghai';
            }
        };
    }
}
