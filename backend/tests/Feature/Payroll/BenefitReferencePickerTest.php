<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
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
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->fieldProfiles['benefit.read'] = FieldProfile::P2_SENSITIVE;

        $this->getJson('/v1/benefits/references/enrollments/'.(int) $enrollment->id)
            ->assertOk()
            ->assertJsonPath('data.plan.code', 'PICKER_MASK')
            ->assertJsonPath('data.base_amount_cents', null);
    }
}
