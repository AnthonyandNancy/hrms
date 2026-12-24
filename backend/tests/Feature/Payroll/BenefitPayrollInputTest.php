<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Models\BenefitTransaction;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollRunEmployee;
use App\Modules\Payroll\Models\Payslip;
use App\Modules\Payroll\Models\PayslipLine;
use App\Modules\Payroll\Services\BenefitPayrollInputService;
use App\Modules\Payroll\Services\BenefitService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Payroll\Services\TaxParameterResolver;
use App\Shared\Exceptions\ConflictException;
use Tests\Support\PayrollTestCase;

final class BenefitPayrollInputTest extends PayrollTestCase
{
    public function test_multiple_benefit_plans_enter_employee_deductions_and_employer_cost(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $this->closeTimeFact($employmentId, '2026-01', [
            ['business_date' => '2026-01-01', 'scheduled_minutes' => 10_560, 'worked_minutes' => 10_560],
        ]);

        $medical = $this->plan('MEDICAL', 'Medical supplement', '0.160000', '0.080000');
        $supplementary = $this->plan('SUPPLEMENTARY', 'Supplementary medical', '0.030000', '0.020000');
        $first = $this->enrollment($employmentId, $medical, 1_000_000, '2026-01-01');
        $second = $this->enrollment($employmentId, $supplementary, 1_000_000, '2026-01-01');
        $service = app(BenefitService::class);
        $firstTransaction = $service->createTransaction(10, ['enrollment_id' => (int) $first->id, 'period' => '2026-01']);
        $service->createTransaction(10, ['enrollment_id' => (int) $second->id, 'period' => '2026-01']);

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-01']);
        $run = $runs->lockInputs((int) $run->id, 10);
        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertCount(2, (array) $snapshot->payload_json['benefits']);
        $service->reverseTransaction(11, (int) $firstTransaction->id, 'Synthetic post-lock reversal must not alter the frozen snapshot.');
        $this->assertCount(2, (array) $snapshot->refresh()->payload_json['benefits']);

        $result = app(CalculationService::class)->calculate($run, 10);
        $this->assertSame(1_000_000, $result['gross_cents']);
        $employee = PayrollRunEmployee::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertSame(1_420_000, (int) $employee->employer_cost_cents);
        $this->assertSame(739_500, (int) $employee->net_cents);

        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $lines = PayslipLine::query()->where('payslip_id', $payslip->id)->get();
        $employeeLines = $lines->where('category', 'DEDUCTION')->whereIn('item_code', ['BENEFIT_MEDICAL', 'BENEFIT_SUPPLEMENTARY']);
        $this->assertSame(100_000, (int) $employeeLines->sum('amount_cents'));
        $this->assertTrue($lines->contains(static fn (PayslipLine $line): bool => $line->item_code === 'BENEFIT_MEDICAL_EMPLOYER'));
        $this->assertSame(190_000, (int) $lines->where('category', 'EMPLOYER_COST')->whereIn('item_code', ['BENEFIT_MEDICAL_EMPLOYER', 'BENEFIT_SUPPLEMENTARY_EMPLOYER'])->sum('amount_cents'));
    }

    public function test_reversal_append_is_netted_and_cannot_be_repeated(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $this->closeTimeFact($employmentId, '2026-02', [
            ['business_date' => '2026-02-01', 'scheduled_minutes' => 9_600, 'worked_minutes' => 9_600],
        ]);

        $plan = $this->plan('DENTAL', 'Dental', '0.100000', '0.050000');
        $enrollment = $this->enrollment($employmentId, $plan, 1_000_000, '2026-02-01');
        $service = app(BenefitService::class);
        $transaction = $service->createTransaction(10, ['enrollment_id' => (int) $enrollment->id, 'period' => '2026-02']);
        $reversal = $service->reverseTransaction(11, (int) $transaction->id, 'Synthetic duplicate contribution reversal.');

        $this->assertSame('REVERSAL', (string) $reversal->entry_type);
        $this->assertSame((int) $transaction->id, (int) $reversal->reversal_of_id);
        $this->assertSame(2, BenefitTransaction::query()->count());

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-02']);
        $run = $runs->lockInputs((int) $run->id, 10);
        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertSame([], (array) $snapshot->payload_json['benefits']);

        $this->expectException(ConflictException::class);
        $service->reverseTransaction(11, (int) $transaction->id, 'Synthetic duplicate reversal attempt.');
    }

    public function test_same_enrollment_cannot_record_the_same_month_twice(): void
    {
        $base = $this->seedPayrollBase();
        $plan = $this->plan('SYNTHETIC', 'Synthetic benefit', '0.080000', '0.020000');
        $enrollment = $this->enrollment((int) $base['employment_id'], $plan, 5_000_000, '2027-01-01');
        $service = app(BenefitService::class);
        $service->createTransaction(10, ['enrollment_id' => $enrollment->id, 'period' => '2027-03']);

        try {
            $service->createTransaction(10, ['enrollment_id' => $enrollment->id, 'period' => '2027-03']);
            $this->fail('The same enrollment month must be rejected.');
        } catch (ConflictException $exception) {
            $this->assertSame('BENEFIT_PERIOD_DUPLICATE', $exception->details()['reason']);
        }

        $this->assertSame(1, BenefitTransaction::query()->count());
    }

    public function test_a_new_enrollment_version_cannot_record_an_already_recorded_month(): void
    {
        $base = $this->seedPayrollBase();
        $plan = $this->plan('SYNTHETIC', 'Synthetic benefit', '0.080000', '0.020000');
        $first = $this->enrollment((int) $base['employment_id'], $plan, 5_000_000, '2027-01-01');
        $latest = $first->replicate()->fill(['version' => 2, 'base_amount_cents' => 8_000_000, 'created_at' => $this->clock->now()]);
        $latest->save();
        $service = app(BenefitService::class);
        $service->createTransaction(10, ['enrollment_id' => $first->id, 'period' => '2027-03']);

        try {
            $service->createTransaction(10, ['enrollment_id' => $latest->id, 'period' => '2027-03']);
            $this->fail('A revised enrollment must not duplicate the employee plan month.');
        } catch (ConflictException $exception) {
            $this->assertSame('BENEFIT_PERIOD_DUPLICATE', $exception->details()['reason']);
        }

        $this->assertSame(1, BenefitTransaction::query()->count());
    }

    public function test_historical_duplicate_versions_only_contribute_the_latest_version(): void
    {
        [$first, $latest, $transaction] = $this->historicalDuplicateVersions();

        $rows = app(BenefitPayrollInputService::class)->frozenForPeriod((int) $first->employment_id, '2027-03');

        $this->assertCount(1, $rows);
        $this->assertSame(160_000, $rows[0]['employee_amount_cents']);
        $this->assertSame(640_000, $rows[0]['employer_amount_cents']);
        $this->assertSame('employment:'.$first->employment_id.'|plan:'.$first->plan_id, $rows[0]['source_id']);
        $this->assertSame(800 + (int) $first->id, $rows[0]['sort_order']);
        $this->assertSame('BENEFIT_SYNTHETIC', $rows[0]['item_code']);
        $this->assertSame(2, BenefitTransaction::query()->count());
        $this->assertSame((int) $latest->id, (int) $transaction->enrollment_id);
    }

    public function test_a_reversed_latest_version_does_not_fall_back_to_the_old_version(): void
    {
        [$first, , $transaction] = $this->historicalDuplicateVersions();
        app(BenefitService::class)->reverseTransaction(11, (int) $transaction->id, 'Synthetic latest version reversal.');

        $this->assertSame([], app(BenefitPayrollInputService::class)->frozenForPeriod((int) $first->employment_id, '2027-03'));
        $this->assertSame(3, BenefitTransaction::query()->count());
    }

    public function test_historical_duplicate_versions_enter_payroll_once(): void
    {
        $this->clock->set('2027-03-31T01:00:00Z');
        $this->seed2027StatutoryParameters();
        [$first, $latest] = $this->historicalDuplicateVersions();
        $employmentId = (int) $first->employment_id;
        $this->closeTimeFact($employmentId, '2027-03', [
            ['business_date' => '2027-03-01', 'scheduled_minutes' => 10_560, 'worked_minutes' => 10_560],
        ]);

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, [
            'scheme_id' => (int) \App\Modules\Payroll\Models\PayrollScheme::query()->value('id'),
            'period' => '2027-03',
        ]);
        $run = $runs->lockInputs((int) $run->id, 10);

        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $benefits = (array) $snapshot->payload_json['benefits'];
        $this->assertCount(1, $benefits);
        $this->assertSame('BENEFIT_SYNTHETIC', $benefits[0]['item_code']);
        $this->assertSame(160_000, $benefits[0]['employee_amount_cents']);
        $this->assertSame(640_000, $benefits[0]['employer_amount_cents']);

        $result = app(CalculationService::class)->calculate($run, 10);
        $this->assertGreaterThan(0, (int) $result['gross_cents']);

        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $lines = PayslipLine::query()->where('payslip_id', $payslip->id)->get();
        $employeeLines = $lines->where('category', 'DEDUCTION')->where('item_code', 'BENEFIT_SYNTHETIC')->values();
        $employerLines = $lines->where('category', 'EMPLOYER_COST')->where('item_code', 'BENEFIT_SYNTHETIC_EMPLOYER')->values();

        $this->assertCount(1, $employeeLines);
        $this->assertSame(160_000, (int) $employeeLines[0]->amount_cents);
        $this->assertCount(1, $employerLines);
        $this->assertSame(640_000, (int) $employerLines[0]->amount_cents);
        $this->assertSame((int) $latest->id, (int) $latest->refresh()->id);
        $this->assertSame(2, BenefitTransaction::query()->count());
    }

    public function test_reversed_latest_version_produces_no_benefit_in_payroll(): void
    {
        $this->clock->set('2027-03-31T01:00:00Z');
        $this->seed2027StatutoryParameters();
        [$first, , $transaction] = $this->historicalDuplicateVersions();
        $employmentId = (int) $first->employment_id;
        $this->closeTimeFact($employmentId, '2027-03', [
            ['business_date' => '2027-03-01', 'scheduled_minutes' => 10_560, 'worked_minutes' => 10_560],
        ]);
        app(BenefitService::class)->reverseTransaction(11, (int) $transaction->id, 'Synthetic latest version reversal.');

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, [
            'scheme_id' => (int) \App\Modules\Payroll\Models\PayrollScheme::query()->value('id'),
            'period' => '2027-03',
        ]);
        $run = $runs->lockInputs((int) $run->id, 10);

        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertSame([], (array) $snapshot->payload_json['benefits']);
        $this->assertSame(3, BenefitTransaction::query()->count());
    }

    private function seed2027StatutoryParameters(): void
    {
        $resolver = app(TaxParameterResolver::class);
        $resolver->createVersion([
            'parameter_set' => 'TAX',
            'version' => 'DEMO-TAX-2027',
            'effective_from' => '2027-01-01',
            'effective_to' => '2027-12-31',
            'THRESHOLD_CENTS' => 500_000,
            'brackets' => [
                ['lower_bound_cents' => 0, 'upper_bound_cents' => 1_000_000, 'rate_bps' => 3, 'quick_deduction_cents' => 0],
                ['lower_bound_cents' => 1_000_000, 'upper_bound_cents' => 3_000_000, 'rate_bps' => 10, 'quick_deduction_cents' => 70_000],
                ['lower_bound_cents' => 3_000_000, 'upper_bound_cents' => null, 'rate_bps' => 20, 'quick_deduction_cents' => 370_000],
            ],
        ], 99, true, 'SYNTHETIC-2027-PAYROLL-TEST');

        foreach (['SOCIAL_INSURANCE', 'HOUSING_FUND'] as $set) {
            $resolver->createVersion([
                'parameter_set' => $set,
                'version' => 'DEMO-'.$set.'-2027',
                'effective_from' => '2027-01-01',
                'effective_to' => '2027-12-31',
                'MIN_BASE_CENTS' => 400_000,
                'MAX_BASE_CENTS' => 3_000_000,
                'EMPLOYEE_RATE' => $set === 'SOCIAL_INSURANCE' ? '8.000000' : '7.000000',
                'EMPLOYER_RATE' => $set === 'SOCIAL_INSURANCE' ? '16.000000' : '7.000000',
            ], 99, true, 'SYNTHETIC-2027-PAYROLL-TEST');
        }
    }

    /** @return array{BenefitEnrollment, BenefitEnrollment, BenefitTransaction} */
    private function historicalDuplicateVersions(): array
    {
        $base = $this->seedPayrollBase();
        $plan = $this->plan('SYNTHETIC', 'Synthetic benefit', '0.080000', '0.020000');
        $first = $this->enrollment((int) $base['employment_id'], $plan, 5_000_000, '2027-01-01');
        $latest = $first->replicate()->fill(['version' => 2, 'base_amount_cents' => 8_000_000, 'created_at' => $this->clock->now()]);
        $latest->save();
        $original = app(BenefitService::class)->createTransaction(10, ['enrollment_id' => $first->id, 'period' => '2027-03']);
        $transaction = $original->replicate()->fill([
            'enrollment_id' => $latest->id,
            'base_amount_cents' => 8_000_000,
            'employee_amount_cents' => 160_000,
            'employer_amount_cents' => 640_000,
            'total_amount_cents' => 800_000,
            'source_hash' => null,
            'created_at' => $this->clock->now(),
        ]);
        $transaction->save();

        return [$first, $latest, $transaction];
    }

    private function plan(string $code, string $name, string $employerRate, string $employeeRate): BenefitPlan
    {
        return BenefitPlan::query()->create([
            'code' => $code,
            'name' => $name,
            'employer_rate' => $employerRate,
            'employee_rate' => $employeeRate,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function enrollment(int $employmentId, BenefitPlan $plan, int $baseCents, string $from): BenefitEnrollment
    {
        return BenefitEnrollment::query()->create([
            'employment_id' => $employmentId,
            'plan_id' => (int) $plan->id,
            'base_amount_cents' => $baseCents,
            'effective_from' => $from,
            'effective_to' => null,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }
}
