<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\Person;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\PeopleScenario;
use Tests\Support\SeedsCapabilityStates;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

/**
 * Regression for BUG-0129: a multi-role administrator who holds both a
 * COMPANY binding and an ORG_UNIT binding for the same capability produced
 * `Unknown column 'employments.org_unit_id'`. IAM must resolve employment
 * organization scope through the People-owned PersonEmploymentDirectory
 * contract rather than assuming a direct column on `employments` or reading
 * People tables directly.
 */
final class EmploymentOrgUnitConstrainTest extends TestCase
{
    use RefreshDatabase;
    use SeedsCapabilityStates;

    protected function setUp(): void
    {
        parent::setUp();

        // Use the production directory adapters so the contract and SQL path
        // are identical to production.
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(\App\Shared\Authorization\Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
    }

    public function test_org_unit_grant_constrains_employments_through_the_directory_contract_without_sql_error(): void
    {
        [$user, $inScope, $outOfScope, $mine] = $this->scenarioWithTwoAssignments();

        $principal = new TestPrincipal(userId: (int) $user->id);
        $rows = app(CapabilityAuthorizer::class)
            ->constrain(Employment::query()->orderBy('id'), $principal, 'people.employee.read', '2026-11-23')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $this->assertSame([(int) $inScope->id], $rows);
        $this->assertNotContains((int) $outOfScope->id, $rows, "Org unit {$mine->id} must not expose out-of-scope employment.");
    }

    public function test_company_plus_org_unit_bindings_return_the_union_including_all_employments(): void
    {
        [$user, $inScope, $outOfScope] = $this->scenarioWithTwoAssignments();

        // The admin role attribution adds a COMPANY grant alongside the ORG_UNIT grant.
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'people.employee.read',
                'purpose_code' => 'TEST_HR_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $principal = new TestPrincipal(userId: (int) $user->id);
        $rows = app(CapabilityAuthorizer::class)
            ->constrain(Employment::query()->orderBy('id'), $principal, 'people.employee.read', '2026-11-23')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $expected = [(int) $inScope->id, (int) $outOfScope->id];
        sort($expected);
        $this->assertSame($expected, $rows);
    }

    public function test_org_subtree_grant_includes_descendant_org_assignments_and_excludes_others(): void
    {
        [$user, $inScope, $outOfScope, $mine] = $this->scenarioWithTwoAssignments();
        $scenario = new PeopleScenario(new FrozenClock('2026-11-23T01:00:00Z'));
        $child = OrgUnit::query()->create([
            'parent_id' => $mine->id,
            'code' => 'AUTH-ORG-CHILD',
            'name' => 'AUTH-ORG-CHILD',
            'type' => 'DEPARTMENT',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => app(\App\Shared\Time\Clock::class)->now(),
            'source_type' => 'TEST',
        ]);
        \App\Modules\Organization\Models\OrgUnitClosure::query()->create([
            'ancestor_id' => (int) $mine->id,
            'descendant_id' => (int) $child->id,
            'depth' => 1,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => app(\App\Shared\Time\Clock::class)->now(),
            'source_type' => 'TEST',
        ]);
        $childEmployment = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Child Org']), 'AUTH-SCOPE-CHILD');
        $scenario->assignment($childEmployment, $child);

        AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('capability_code', 'people.employee.read')
            ->delete();
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::ORG_SUBTREE, (int) $mine->id, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'people.employee.read',
                'purpose_code' => 'TEST_ORG_SUBTREE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $principal = new TestPrincipal(userId: (int) $user->id);
        $rows = app(CapabilityAuthorizer::class)
            ->constrain(Employment::query()->orderBy('id'), $principal, 'people.employee.read', '2026-11-23')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $expected = [(int) $inScope->id, (int) $childEmployment->id];
        sort($expected);
        $this->assertSame($expected, $rows);
        $this->assertNotContains((int) $outOfScope->id, $rows);
    }

    public function test_org_unit_branch_respects_assignment_validity_window(): void
    {
        [$user, , , $mine] = $this->scenarioWithTwoAssignments();

        // Create an assignment that starts after the queried business date.
        $future = Employment::query()->create([
            'person_id' => Person::query()->create([
                'legal_name' => 'Synthetic Future Scope',
                'birth_date' => '1990-01-01',
                'created_at' => now('UTC'),
                'updated_at' => now('UTC'),
            ])->id,
            'employee_no' => 'AUTH-SCOPE-FUTURE',
            'employment_type' => 'FULL_TIME',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'hire_date' => '2026-01-01',
            'seniority_start_date' => '2026-01-01',
            'recorded_at' => now('UTC'),
            'source_type' => 'TEST',
        ]);
        Assignment::query()->create([
            'employment_id' => $future->id,
            'org_unit_id' => $mine->id,
            'position_id' => null,
            'manager_assignment_id' => null,
            'assignment_type' => 'PRIMARY',
            'is_primary' => true,
            'valid_from' => '2026-12-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => now('UTC'),
            'source_type' => 'TEST',
        ]);

        $principal = new TestPrincipal(userId: (int) $user->id);
        $rows = app(CapabilityAuthorizer::class)
            ->constrain(Employment::query()->orderBy('id'), $principal, 'people.employee.read', '2026-11-23')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $this->assertNotContains((int) $future->id, $rows, 'A future assignment must not satisfy org scope on an earlier business date.');
    }

    public function test_aliased_employments_query_uses_the_contract_scope_without_invalid_column_sql(): void
    {
        [$user, $inScope, $outOfScope] = $this->scenarioWithTwoAssignments();

        $principal = new TestPrincipal(userId: (int) $user->id);
        $rows = app(CapabilityAuthorizer::class)
            ->constrain(
                Employment::query()->from('employments as e')->select('e.id')->orderBy('e.id'),
                $principal,
                'people.employee.read',
                '2026-11-23',
            )
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $this->assertSame([(int) $inScope->id], $rows);
        $this->assertNotContains((int) $outOfScope->id, $rows);
    }

    /**
     * @return array{0: User, 1: Employment, 2: Employment, 3: OrgUnit}
     */
    private function scenarioWithTwoAssignments(): array
    {
        $clock = new FrozenClock('2026-11-23T01:00:00Z');
        $this->app->instance(\App\Shared\Time\Clock::class, $clock);
        $this->seedActiveCapabilityStates();

        $scenario = new PeopleScenario($clock);
        $mine = $scenario->orgUnit('AUTH-ORG-MINE');
        $other = $scenario->orgUnit('AUTH-ORG-OTHER');

        $inScope = $scenario->employment($scenario->person(['legal_name' => 'Synthetic In Scope']), 'AUTH-SCOPE-IN');
        $scenario->assignment($inScope, $mine);

        $outOfScope = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Out Of Scope']), 'AUTH-SCOPE-OUT');
        $scenario->assignment($outOfScope, $other);

        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::ORG_UNIT, (int) $mine->id, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'people.employee.read',
                'purpose_code' => 'TEST_HR_SPECIALIST',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        return [$user, $inScope, $outOfScope, $mine];
    }
}
