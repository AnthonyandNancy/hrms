<?php

declare(strict_types=1);

namespace App\Modules\People\Commands;

use App\Modules\IAM\Contracts\DemoUserDirectory;
use App\Modules\Organization\Contracts\DemoOrganizationSeeder;
use App\Modules\Organization\Contracts\OrganizationFacts;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentTerms;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\People\Models\Person;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

final class SeedPeopleDemoCommand extends Command
{
    protected $signature = 'people:seed-demo';

    protected $description = 'Idempotently seed the DEMO company organization and synthetic people';

    public function handle(Clock $clock, DemoOrganizationSeeder $organizationSeeder, OrganizationFacts $organization): int
    {
        DB::transaction(function () use ($clock, $organizationSeeder, $organization): void {
            $seeded = $organizationSeeder->seedDemo();
            $platform = $organization->orgUnit($seeded['org_unit_ids']['platform']);
            $sales = $organization->orgUnit($seeded['org_unit_ids']['sales']);

            if ($platform === null || $sales === null) {
                throw new \RuntimeException('Demo organization units were not seeded.');
            }

            $managerPerson = $this->person('DEMO-MANAGER', '张伟');
            $manager = $this->employment($managerPerson, 'DEMO-0001', $clock);
            $managerAssignment = $this->assignment($manager, $platform->id, null, 'PRIMARY', true, $clock);
            $this->terms($manager, $clock, baseSalaryMinor: 1_800_000);

            $employeePerson = $this->person('DEMO-EMPLOYEE', '李娜');
            $employee = $this->employment($employeePerson, 'DEMO-0002', $clock);
            $this->assignment($employee, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);
            $this->terms($employee, $clock, baseSalaryMinor: 900_000);

            $secondmentPerson = $this->person('DEMO-SECOND', '王强');
            $secondment = $this->employment($secondmentPerson, 'DEMO-0003', $clock);
            $this->assignment($secondment, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);
            $this->assignment($secondment, $sales->id, null, 'SECONDMENT', false, $clock, '2026-02-01', '2026-03-01');
            $this->terms($secondment, $clock, baseSalaryMinor: 1_100_000);

            $transferPerson = $this->person('DEMO-TRANSFER', '赵敏');
            // Dedicated operator employments. They report to the same manager
            // so each approval line resolves to exactly one account.
            $hrPerson = $this->person('DEMO-HR', '陈静');
            $hr = $this->employment($hrPerson, 'DEMO-0005', $clock);
            $this->assignment($hr, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);
            $this->terms($hr, $clock, baseSalaryMinor: 1_300_000);

            $adminPerson = $this->person('DEMO-ADMIN', '刘洋');
            $admin = $this->employment($adminPerson, 'DEMO-0006', $clock);
            $this->assignment($admin, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);
            $this->terms($admin, $clock, baseSalaryMinor: 1_500_000);

            $transferEmployment = $this->employment($transferPerson, 'DEMO-0004', $clock);
            $this->assignment($transferEmployment, $platform->id, null, 'PRIMARY', true, $clock, '2026-01-01', '2026-12-01');
            $this->assignment($transferEmployment, $sales->id, null, 'PRIMARY', true, $clock, '2026-12-01', '9999-12-31');
            $this->terms($transferEmployment, $clock, baseSalaryMinor: 1_200_000);

            // Every management login gets its own employment. Binding several
            // accounts to one employment makes the manager approval line
            // ambiguous, and the workflow deliberately refuses to pick one by
            // id (see V27RoleAssigneeTest), which blocked leave submission
            // entirely. Demo users are created by iam:seed-demo.
            $this->linkDemoUser($manager, 'demo.manager', $clock);
            $this->linkDemoUser($employee, 'demo.employee', $clock);
            $this->linkDemoUser($hr, 'demo.hr', $clock);
            $this->linkDemoUser($admin, 'demo.admin', $clock);

            $this->info('Demo people seeded with concurrency, secondment and future transfer.');
        });

        return self::SUCCESS;
    }

    private function linkDemoUser(Employment $employment, string $username, Clock $clock): void
    {
        $userId = (int) (app(DemoUserDirectory::class)
            ->userIdForUsername($username) ?? 0);

        if ($userId === 0) {
            return;
        }

        // One login per employment keeps the manager approval line unique.
        // Earlier demo runs bound several accounts to the manager employment,
        // which made every leave submission fail closed as ambiguous; retire
        // those rows instead of deleting them so history stays auditable.
        EmploymentUserLink::query()
            ->where('employment_id', (int) $employment->id)
            ->where('user_id', '!=', $userId)
            ->where('valid_to', '9999-12-31')
            ->where('source_type', 'DEMO_SEED')
            ->update(['valid_to' => '2026-01-02', 'updated_at' => $clock->now()]);

        EmploymentUserLink::query()->updateOrCreate(
            [
                'user_id' => $userId,
                'employment_id' => (int) $employment->id,
                'valid_from' => '2026-01-01',
                'link_purpose' => EmploymentUserLink::PURPOSE_IDENTITY,
            ],
            [
                'valid_to' => '9999-12-31',
                'recorded_at' => $clock->now(),
                'source_type' => 'DEMO_SEED',
                'link_purpose' => EmploymentUserLink::PURPOSE_IDENTITY,
            ],
        );
    }

    private function person(string $key, string $name): Person
    {
        $idNumber = 'SYNTHETIC-'.$key;

        return Person::query()->firstOrCreate(
            ['legal_name' => $name],
            [
                'preferred_name' => null,
                'id_type' => 'DEMO',
                'id_number_ciphertext' => $idNumber,
                'id_number_hash' => hash_hmac('sha256', 'DEMO|'.$idNumber, (string) config('hrms.pii_hmac_key')),
                'birth_date' => '1990-01-01',
                'gender' => 'UNDISCLOSED',
                'nationality' => 'CN',
                'mobile_ciphertext' => '+8613800000000',
                'email' => strtolower($key).'@example.test',
            ],
        );
    }

    private function employment(Person $person, string $employeeNo, Clock $clock): Employment
    {
        return Employment::query()->firstOrCreate(
            ['employee_no' => $employeeNo],
            [
                'person_id' => (int) $person->id,
                'employment_type' => 'FULL_TIME',
                'status' => 'ACTIVE',
                'valid_from' => '2026-01-01',
                'valid_to' => '9999-12-31',
                'hire_date' => '2026-01-01',
                'termination_date' => null,
                'seniority_start_date' => '2026-01-01',
                'recorded_at' => $clock->now(),
                'source_type' => 'DEMO_SEED',
            ],
        );
    }

    private function assignment(
        Employment $employment,
        int $orgUnitId,
        ?int $managerAssignmentId,
        string $type,
        bool $primary,
        Clock $clock,
        string $from = '2026-01-01',
        string $to = '9999-12-31',
    ): Assignment {
        $existing = Assignment::query()
            ->where('employment_id', $employment->id)
            ->where('org_unit_id', $orgUnitId)
            ->where('valid_from', $from)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        return Assignment::query()->create([
            'employment_id' => (int) $employment->id,
            'org_unit_id' => $orgUnitId,
            'position_id' => null,
            'manager_assignment_id' => $managerAssignmentId,
            'assignment_type' => $type,
            'is_primary' => $primary,
            'valid_from' => $from,
            'valid_to' => $to,
            'recorded_at' => $clock->now(),
            'source_type' => 'DEMO_SEED',
        ]);
    }

    /**
     * Demo terms carry a synthetic salary so payroll can actually calculate.
     * The amount is obviously fake and exists only to exercise the pipeline.
     */
    private function terms(Employment $employment, Clock $clock, int $baseSalaryMinor = 1_000_000): void
    {
        EmploymentTerms::query()->firstOrCreate(
            ['employment_id' => (int) $employment->id, 'version' => 1],
            [
                'effective_from' => '2026-01-01',
                'effective_to' => '9999-12-31',
                'probation_end_date' => null,
                'work_location' => '上海',
                'work_schedule' => 'STANDARD',
                'salary_scheme_code' => 'DEMO-SCHEME',
                'base_salary_minor' => $baseSalaryMinor,
                'salary_currency' => 'CNY',
                'notice_period_days' => 30,
                'confidentiality' => true,
                'non_compete' => false,
                'signed_at' => '2026-01-01 00:00:00',
                'recorded_at' => $clock->now(),
                'source_type' => 'DEMO_SEED',
            ],
        );
    }
}
