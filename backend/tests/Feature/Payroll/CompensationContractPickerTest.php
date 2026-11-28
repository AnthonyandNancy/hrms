<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Payroll\Models\PayrollScheme;
use Tests\Support\PayrollTestCase;

/**
 * M13: compensation is contract-anchored. The contract picker must never allow
 * a cross-employee contract, an out-of-contract effective date or a retired
 * scheme; pay amounts remain integer minor units.
 */
final class CompensationContractPickerTest extends PayrollTestCase
{
    public function test_contract_version_must_belong_to_the_selected_employee(): void
    {
        $base = $this->seedPayrollBase();
        $other = $this->scenario->employment('E0002', 900000);
        $otherContract = EmploymentContractVersion::query()->create([
            'employment_id' => (int) $other->id,
            'terms_version' => 1,
            'document_version' => 1,
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-12-31',
            'agreed_currency' => 'CNY',
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => (int) $base['employment_id'],
            'contract_version_id' => (int) $otherContract->id,
            'effective_from' => '2026-02-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
        ], ['Idempotency-Key' => 'contract-cross-employee'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'COMPENSATION_CONTRACT_EMPLOYMENT_MISMATCH');

        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_compensation_date_must_be_inside_the_selected_contract(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $contract = EmploymentContractVersion::query()->create([
            'employment_id' => $employmentId,
            'terms_version' => 1,
            'document_version' => 1,
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-06-30',
            'agreed_currency' => 'CNY',
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'contract_version_id' => (int) $contract->id,
            'effective_from' => '2026-07-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
        ], ['Idempotency-Key' => 'contract-outside'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'COMPENSATION_CONTRACT_NOT_EFFECTIVE');
    }

    public function test_retired_scheme_is_rejected_with_a_stable_reason(): void
    {
        $base = $this->seedPayrollBase();
        $scheme = PayrollScheme::query()->create([
            'code' => 'RETIRED_PICKER_SCHEME',
            'name' => 'Synthetic retired picker scheme',
            'frequency' => 'MONTHLY',
            'currency' => 'CNY',
            'version' => 1,
            'status' => 'RETIRED',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'proration_divisor' => 'ANNUAL_DAYS_365',
            'rounding_mode' => 'HALF_UP',
            'overtime_multiplier' => '1.500000',
            'allow_negative_net' => false,
            'base_salary_cents' => 0,
        ]);

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-02-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
            'payroll_scheme_id' => (int) $scheme->id,
        ], ['Idempotency-Key' => 'retired-picker'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'COMPENSATION_SCHEME_NOT_ACTIVE');
    }
}
