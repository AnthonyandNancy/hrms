<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitTransaction;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\Talent\Models\PerformanceGoal;
use App\Modules\Talent\Models\PerformanceReview;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\PeopleScenario;
use Tests\Support\SeedsCapabilityStates;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

/**
 * Step 1 / BUG-0158: constrain() must resolve ORG_UNIT and ORG_SUBTREE via the
 * Shared PersonEmploymentDirectory for models that only carry employment_id.
 */
final class EmploymentDerivedOrgScopeTest extends TestCase
{
    use RefreshDatabase;
    use SeedsCapabilityStates;

    protected function setUp(): void
    {
        parent::setUp();

        $clock = new FrozenClock('2026-11-23T01:00:00Z');
        $this->app->instance(Clock::class, $clock);
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(\App\Shared\Authorization\Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->seedActiveCapabilityStates();
    }

    public function test_org_unit_grant_constrains_benefit_enrollment_and_transaction_by_derived_employment_ids(): void
    {
        [$user, $inScope, $outOfScope] = $this->twoEmploymentsWithOrgUnitBinding('benefit.read');

        $enrollment = BenefitEnrollment::query()->create([
            'employment_id' => (int) $inScope->id,
            'plan_id' => 1,
            'base_amount_cents' => 100_000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        BenefitEnrollment::query()->create([
            'employment_id' => (int) $outOfScope->id,
            'plan_id' => 1,
            'base_amount_cents' => 200_000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        BenefitTransaction::query()->create([
            'employment_id' => (int) $inScope->id,
            'enrollment_id' => (int) $enrollment->id,
            'period' => '2026-11',
            'base_amount_cents' => 100_000,
            'employee_amount_cents' => 5_000,
            'employer_amount_cents' => 10_000,
            'total_amount_cents' => 15_000,
            'entry_type' => 'RECORD',
            'status' => 'POSTED',
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        BenefitTransaction::query()->create([
            'employment_id' => (int) $outOfScope->id,
            'enrollment_id' => 999,
            'period' => '2026-11',
            'base_amount_cents' => 200_000,
            'employee_amount_cents' => 10_000,
            'employer_amount_cents' => 20_000,
            'total_amount_cents' => 30_000,
            'entry_type' => 'RECORD',
            'status' => 'POSTED',
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);

        $principal = new TestPrincipal(userId: (int) $user->id);

        $enrollments = app(CapabilityAuthorizer::class)
            ->constrain(BenefitEnrollment::query()->orderBy('id'), $principal, 'benefit.read', '2026-11-23')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
        $transactions = app(CapabilityAuthorizer::class)
            ->constrain(BenefitTransaction::query()->orderBy('id'), $principal, 'benefit.read', '2026-11-23')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $this->assertSame([(int) $inScope->id], $enrollments);
        $this->assertSame([(int) $inScope->id], $transactions);
        $this->assertNotContains((int) $outOfScope->id, $enrollments);
        $this->assertNotContains((int) $outOfScope->id, $transactions);
    }

    public function test_org_unit_grant_constrains_performance_reviews_and_goals_by_employment_id(): void
    {
        [$user, $inScope, $outOfScope] = $this->twoEmploymentsWithOrgUnitBinding('performance.cycle.read');

        $review = PerformanceReview::query()->create([
            'cycle_id' => 1,
            'employment_id' => (int) $inScope->id,
            'status' => 'DRAFT',
            'recorded_at' => app(Clock::class)->now(),
        ]);
        $outsideReview = PerformanceReview::query()->create([
            'cycle_id' => 1,
            'employment_id' => (int) $outOfScope->id,
            'status' => 'DRAFT',
            'recorded_at' => app(Clock::class)->now(),
        ]);
        PerformanceGoal::query()->create([
            'cycle_id' => 1,
            'employment_id' => (int) $inScope->id,
            'title' => 'In scope goal',
            'target_value' => '1',
            'weight' => 100,
            'status' => 'DRAFT',
            'recorded_at' => app(Clock::class)->now(),
        ]);
        PerformanceGoal::query()->create([
            'cycle_id' => 1,
            'employment_id' => (int) $outOfScope->id,
            'title' => 'Out of scope goal',
            'target_value' => '1',
            'weight' => 100,
            'status' => 'DRAFT',
            'recorded_at' => app(Clock::class)->now(),
        ]);

        $principal = new TestPrincipal(userId: (int) $user->id);
        $reviews = app(CapabilityAuthorizer::class)
            ->constrain(PerformanceReview::query()->orderBy('id'), $principal, 'performance.cycle.read', '2026-11-23')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
        $goals = app(CapabilityAuthorizer::class)
            ->constrain(PerformanceGoal::query()->orderBy('id'), $principal, 'performance.cycle.read', '2026-11-23')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $this->assertSame([(int) $review->id], $reviews);
        $this->assertSame([(int) $inScope->id], $goals);
        $this->assertNotContains((int) $outsideReview->id, $reviews);
        $this->assertNotContains((int) $outOfScope->id, $goals);
    }

    public function test_org_subtree_grant_derives_descendant_employment_scope(): void
    {
        [$user, $inScope, $outOfScope, $unit] = $this->twoEmploymentsWithOrgUnitBinding('benefit.read');
        $clock = new FrozenClock('2026-11-23T01:00:00Z');
        $scenario = new PeopleScenario($clock);
        $child = OrgUnit::query()->create([
            'parent_id' => (int) $unit->id,
            'code' => 'DERIVED-ORG-CHILD',
            'name' => 'DERIVED-ORG-CHILD',
            'type' => 'DEPARTMENT',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => app(Clock::class)->now(),
            'source_type' => 'TEST',
        ]);
        \App\Modules\Organization\Models\OrgUnitClosure::query()->create([
            'ancestor_id' => (int) $unit->id,
            'descendant_id' => (int) $child->id,
            'depth' => 1,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => app(Clock::class)->now(),
            'source_type' => 'TEST',
        ]);
        $childEmployment = $scenario->employment($scenario->person(['legal_name' => 'Derived Child']), 'DERIVED-CHILD');
        $scenario->assignment($childEmployment, $child);
        BenefitEnrollment::query()->create([
            'employment_id' => (int) $childEmployment->id,
            'plan_id' => 1,
            'base_amount_cents' => 300_000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        BenefitEnrollment::query()->create([
            'employment_id' => (int) $inScope->id,
            'plan_id' => 1,
            'base_amount_cents' => 100_000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        BenefitEnrollment::query()->create([
            'employment_id' => (int) $outOfScope->id,
            'plan_id' => 1,
            'base_amount_cents' => 200_000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => app(Clock::class)->now(),
        ]);
        AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('capability_code', 'benefit.read')
            ->delete();
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::ORG_SUBTREE, (int) $unit->id, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'benefit.read',
                'purpose_code' => 'TEST_DERIVED_ORG_SUBTREE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $principal = new TestPrincipal(userId: (int) $user->id);
        $employmentIds = app(CapabilityAuthorizer::class)
            ->constrain(BenefitEnrollment::query()->orderBy('id'), $principal, 'benefit.read', '2026-11-23')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
        $expected = [(int) $inScope->id, (int) $childEmployment->id];
        sort($expected);
        sort($employmentIds);

        $this->assertSame($expected, $employmentIds);
        $this->assertNotContains((int) $outOfScope->id, $employmentIds);
    }

    public function test_unknown_model_without_scope_column_fails_closed_without_sql_error(): void
    {
        [$user] = $this->twoEmploymentsWithOrgUnitBinding('people.employee.read');
        $model = new class extends \Illuminate\Database\Eloquent\Model
        {
            protected $table = 'unknown_scope_rows';
        };

        $query = $model->newQuery();
        $principal = new TestPrincipal(userId: (int) $user->id);
        $sql = app(CapabilityAuthorizer::class)
            ->constrain($query, $principal, 'people.employee.read', '2026-11-23')
            ->toSql();

        $this->assertStringContainsString('1 = 0', $sql);
    }

    /**
     * @return array{0: User, 1: Employment, 2: Employment, 3: OrgUnit}
     */
    private function twoEmploymentsWithOrgUnitBinding(string $capability): array
    {
        $clock = new FrozenClock('2026-11-23T01:00:00Z');
        $scenario = new PeopleScenario($clock);
        $unit = $scenario->orgUnit('DERIVED-ORG');
        $other = $scenario->orgUnit('DERIVED-ORG-OTHER');
        $inScope = $scenario->employment($scenario->person(['legal_name' => 'Derived In Scope']), 'DERIVED-IN');
        $scenario->assignment($inScope, $unit);
        $outOfScope = $scenario->employment($scenario->person(['legal_name' => 'Derived Out Of Scope']), 'DERIVED-OUT');
        $scenario->assignment($outOfScope, $other);

        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::ORG_UNIT, (int) $unit->id, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'TEST_DERIVED_ORG_SCOPE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        return [$user, $inScope, $outOfScope, $unit];
    }
}
