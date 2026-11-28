<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollRunEmployee;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\People\Models\EmploymentTerms;
use Tests\Support\PayrollTestCase;

/**
 * V2.5 Step 8: a missing contractual/execution salary is a payroll blocker,
 * never a silent fallback to the payroll scheme's default salary.
 */
final class PayrollCompensationPendingTest extends PayrollTestCase
{
    public function test_missing_salary_is_a_blocker_and_never_uses_the_scheme_default(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];

        // Simulate a successfully onboarded employee whose compensation is
        // still pending: the terms row exists, but no salary amount does.
        EmploymentTerms::query()
            ->where('employment_id', $employmentId)
            ->update(['base_salary_minor' => null]);
        \App\Modules\Payroll\Models\EmployeeCompensation::query()
            ->where('employment_id', $employmentId)
            ->delete();

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $run = $runs->lockInputs((int) $run->id, 10);

        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $codes = array_column((array) $snapshot->payload_json['blockers'], 'code');
        $this->assertContains('COMPENSATION_PENDING', $codes);
        $this->assertNull($snapshot->payload_json['terms']['base_salary_cents'] ?? null);

        $result = app(CalculationService::class)->calculate($run, 10);

        $this->assertSame(0, $result['calculated']);
        $this->assertSame(1, $result['blocked']);
        $employee = PayrollRunEmployee::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertSame('BLOCKED', $employee->status->value);
        $this->assertSame(0, (int) $employee->gross_cents);
        $this->assertStringContainsString('COMPENSATION_PENDING', (string) $employee->failure_reason);
    }

    public function test_a_future_compensation_start_is_still_a_blocker_for_the_period(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $scheme = $base['scheme'];

        // Contract terms carry an amount to prove the blocker is about the
        // execution compensation segment, not the fallback chain.
        EmploymentTerms::query()
            ->where('employment_id', $employmentId)
            ->update(['base_salary_minor' => null]);
        \App\Modules\Payroll\Models\EmployeeCompensation::query()->create([
            'employment_id' => $employmentId,
            'contract_version_id' => null,
            'effective_from' => '2026-12-01',
            'effective_to' => null,
            'status' => 'ACTIVE',
            'currency' => 'CNY',
            'base_salary_cents' => 900_000,
            'salary_scheme_code' => (string) $scheme->code,
            'payroll_scheme_id' => (int) $scheme->id,
            'payroll_scheme_version' => (int) $scheme->version,
            'parameter_overrides_json' => [],
            'approved_case_id' => null,
            'source_type' => 'TEST',
            'source_id' => 1,
            'content_hash' => hash('sha256', 'future-compensation'),
            'supersedes_id' => null,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $scheme->id, 'period' => '2026-11']);
        $run = $runs->lockInputs((int) $run->id, 10);
        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $codes = array_column((array) $snapshot->payload_json['blockers'], 'code');

        $this->assertContains('COMPENSATION_PENDING', $codes);
    }
}
