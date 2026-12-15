<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\PayrollTestCase;

/**
 * M14 object pickers. The plan reference is an authorized lookup; it never
 * returns an employee amount. Enrollment reads mask the base when the caller
 * lacks the P3 field profile.
 */
final class BenefitReferencePickerTest extends PayrollTestCase
{
    public function test_plan_picker_returns_only_authorized_plans_with_versions(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $plan = BenefitPlan::query()->create([
            'code' => 'PICKER_PLAN',
            'name' => 'Synthetic picker plan',
            'employer_rate' => '7.500000',
            'employee_rate' => '2.500000',
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
        BenefitEnrollment::query()->create([
            'employment_id' => $employmentId,
            'plan_id' => (int) $plan->id,
            'base_amount_cents' => 500000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);

        $rows = $this->getJson('/v1/benefits/references/plans?employment_id='.$employmentId)
            ->assertOk()
            ->assertJsonPath('data.items.0.id', (int) $plan->id)
            ->assertJsonPath('data.items.0.code', 'PICKER_PLAN')
            ->assertJsonPath('data.items.0.version', 1);
        $this->assertArrayNotHasKey('base_amount_cents', $rows->json('data.items.0'));
    }

    public function test_enrollment_reference_masks_the_base_for_a_p2_reader(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $plan = BenefitPlan::query()->create([
            'code' => 'PICKER_MASK',
            'name' => 'Synthetic masked picker plan',
            'employer_rate' => '7.500000',
            'employee_rate' => '2.500000',
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
        $enrollment = BenefitEnrollment::query()->create([
            'employment_id' => $employmentId,
            'plan_id' => (int) $plan->id,
            'base_amount_cents' => 500000,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(Authorizer::class);
        $authorizer->fieldProfiles['benefit.read'] = FieldProfile::P2_SENSITIVE;

        $this->getJson('/v1/benefits/references/enrollments/'.(int) $enrollment->id)
            ->assertOk()
            ->assertJsonPath('data.plan.code', 'PICKER_MASK')
            ->assertJsonPath('data.base_amount_cents', null);
    }

    public function test_employee_without_an_enrollment_has_no_plan_candidates_instead_of_all_plans(): void
    {
        $base = $this->seedPayrollBase();
        $plan = $this->referencePlan('UNRELATED_PLAN', '2026-01-01');
        $before = BenefitPlan::query()->get()->toArray();

        $this->getJson('/v1/benefits/references/plans?employment_id='.(int) $base['employment_id'])
            ->assertOk()
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.total', 0);
        $this->getJson('/v1/benefits/references/plans?employment_id=999999')
            ->assertOk()
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.total', 0);

        $this->assertSame($before, BenefitPlan::query()->get()->toArray());
        $this->assertSame(1, BenefitPlan::query()->whereKey((int) $plan->id)->count());
        $this->assertSame(0, BenefitEnrollment::query()->count());
    }

    public function test_reference_candidates_use_the_requested_half_open_plan_range(): void
    {
        $this->seedPayrollBase();
        $past = $this->referencePlan('RANGE_PAST', '2026-01-01', '2027-01-01');
        $current = $this->referencePlan('RANGE_CURRENT', '2027-01-01', '2027-02-01');
        $future = $this->referencePlan('RANGE_FUTURE', '2027-02-01');
        $before = BenefitPlan::query()->get()->toArray();

        foreach ([
            '2026-12-31' => (int) $past->id,
            '2027-01-01' => (int) $current->id,
            '2027-01-31' => (int) $current->id,
            '2027-02-01' => (int) $future->id,
        ] as $date => $expectedId) {
            $this->getJson('/v1/benefits/references/plans?as_of='.$date)
                ->assertOk()
                ->assertJsonPath('data.total', 1)
                ->assertJsonPath('data.items.0.id', $expectedId)
                ->assertJsonPath('data.as_of', $date);
        }

        $this->assertSame($before, BenefitPlan::query()->get()->toArray());
    }

    public function test_reference_default_as_of_is_the_company_day_not_the_utc_day(): void
    {
        $this->seedPayrollBase();
        $this->clock->set('2026-12-31T16:30:00Z');
        $this->referencePlan('COMPANY_ENDED', '2026-01-01', '2027-01-01');
        $current = $this->referencePlan('COMPANY_STARTED', '2027-01-01');

        $this->getJson('/v1/benefits/references/plans')
            ->assertOk()
            ->assertJsonPath('data.as_of', '2027-01-01')
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', (int) $current->id);
    }

    public function test_benefit_manage_does_not_authorize_reference_reads_and_routes_keep_company_scope(): void
    {
        $base = $this->seedPayrollBase();
        $this->referencePlan('READ_BOUNDARY', '2026-01-01');
        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(Authorizer::class);
        $authorizer->deniedCapabilities = ['benefit.read'];

        $this->getJson('/v1/benefits/references/plans?employment_id='.(int) $base['employment_id'])
            ->assertForbidden();

        foreach (['benefits.references.plans', 'benefits.references.enrollment'] as $name) {
            $route = app('router')->getRoutes()->getByName($name);
            $this->assertNotNull($route);
            $this->assertContains('capability:benefit.read,COMPANY', $route->gatherMiddleware());
        }
        $this->assertNotContains('benefit.manage', array_column($authorizer->calls, 'capability'));
    }

    private function referencePlan(string $code, string $from, ?string $to = null): BenefitPlan
    {
        return BenefitPlan::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'employer_rate' => '0.160000',
            'employee_rate' => '0.080000',
            'effective_from' => $from,
            'effective_to' => $to,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }
}
