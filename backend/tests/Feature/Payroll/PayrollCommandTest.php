<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PayrollTestCase;

final class PayrollCommandTest extends PayrollTestCase
{
    #[DataProvider('sodCommandConflicts')]
    public function test_direct_sod_commands_reject_conflicts_without_changing_financial_facts(string $action, int $actorId, string $conflict): void
    {
        $approval = app(ApprovalService::class);
        if ($action !== 'review') {
            $approval->review((int) $this->run->id, 11);
        }
        if ($action === 'publish') {
            $approval->approve((int) $this->run->id, 12);
        }
        $this->actAs($actorId);
        $before = $this->sodFinancialFacts();
        $auditCount = DB::table('audit_events')->count();

        $this->postJson('/v1/payroll/runs/'.(int) $this->run->id.'/'.$action, [], ['Idempotency-Key' => 'direct-sod-'.$action.'-'.$actorId])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'SOD_CONFLICT')
            ->assertJsonPath('data.step', $action)
            ->assertJsonPath('data.conflicts_with', [$conflict]);

        $this->assertSame($before, $this->sodFinancialFacts());
        $this->assertSame($auditCount, DB::table('audit_events')->count());
    }

    /** @return iterable<string, array{string, int, string}> */
    public static function sodCommandConflicts(): iterable
    {
        yield 'preparer cannot review' => ['review', 10, 'preparer'];
        yield 'preparer cannot approve' => ['approve', 10, 'preparer'];
        yield 'reviewer cannot approve' => ['approve', 11, 'reviewer'];
        yield 'preparer cannot publish' => ['publish', 10, 'preparer'];
        yield 'reviewer cannot publish' => ['publish', 11, 'reviewer'];
        yield 'approver cannot publish' => ['publish', 12, 'approver'];
    }

    #[DataProvider('incompatiblePreparerCapabilities')]
    public function test_real_membership_adapter_does_not_grant_approval_or_publication_to_a_preparer(string $capability): void
    {
        $directory = new \App\Modules\Payroll\Authorization\EloquentPayrollRunMembershipDirectory;
        $this->assertTrue($directory->isMember(10, (int) $this->run->id, 'payroll.run.prepare'));
        $this->assertFalse($directory->isMember(10, (int) $this->run->id, $capability));
    }

    public function test_explicit_approval_and_publisher_memberships_are_capability_specific_and_do_not_bypass_sod(): void
    {
        $directory = new \App\Modules\Payroll\Authorization\EloquentPayrollRunMembershipDirectory;
        foreach ([[21, 'APPROVER'], [22, 'PUBLISHER'], [10, 'APPROVER']] as [$userId, $role]) {
            \App\Modules\Payroll\Models\PayrollRunMember::query()->create([
                'run_id' => $this->run->id, 'user_id' => $userId, 'member_role' => $role,
                'assigned_by' => 30, 'reason' => 'Synthetic explicit responsibility', 'valid_from' => $this->clock->now(),
            ]);
        }
        $this->assertTrue($directory->isMember(21, (int) $this->run->id, 'payroll.run.approve'));
        $this->assertFalse($directory->isMember(21, (int) $this->run->id, 'payroll.run.publish'));
        $this->assertTrue($directory->isMember(22, (int) $this->run->id, 'payroll.run.publish'));
        $this->assertFalse($directory->isMember(22, (int) $this->run->id, 'payroll.run.approve'));
        $this->assertTrue($directory->isMember(10, (int) $this->run->id, 'payroll.run.approve'));
        app(ApprovalService::class)->review((int) $this->run->id, 11);
        $before = $this->sodFinancialFacts();
        try {
            app(ApprovalService::class)->approve((int) $this->run->id, 10);
            $this->fail('Explicit membership does not waive the preparer conflict.');
        } catch (\App\Shared\Exceptions\ConflictException $exception) {
            $this->assertSame('SOD_CONFLICT', $exception->details()['reason']);
        }
        $this->assertSame($before, $this->sodFinancialFacts());
    }

    /** @return iterable<string, array{string}> */
    public static function incompatiblePreparerCapabilities(): iterable
    {
        yield 'preparer is not an approver' => ['payroll.run.approve'];
        yield 'preparer is not a publisher' => ['payroll.run.publish'];
    }

    public function test_already_published_sod_actor_replay_keeps_publication_and_all_financial_facts_unchanged(): void
    {
        $approval = app(ApprovalService::class);
        $approval->review((int) $this->run->id, 11);
        $approval->approve((int) $this->run->id, 12);
        $approval->publish((int) $this->run->id, 13);
        $before = $this->sodFinancialFacts();
        $auditCount = DB::table('audit_events')->count();

        $approval->publish((int) $this->run->id, 13);

        $this->assertSame($before, $this->sodFinancialFacts());
        $this->assertSame($auditCount, DB::table('audit_events')->count());
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function sodFinancialFacts(): array
    {
        $facts = [];
        foreach (['payroll_runs', 'payroll_run_employees', 'payroll_input_snapshots', 'payslips'] as $table) {
            $query = DB::table($table);
            $query->where($table === 'payroll_runs' ? 'id' : 'run_id', (int) $this->run->id);
            $facts[$table] = $query->orderBy('id')->get()->map(static fn (object $row): array => (array) $row)->all();
        }
        $payslipIds = DB::table('payslips')->where('run_id', (int) $this->run->id)->pluck('id');
        $facts['payslip_lines'] = DB::table('payslip_lines')->whereIn('payslip_id', $payslipIds)->orderBy('id')->get()->map(static fn (object $row): array => (array) $row)->all();
        $facts['payroll_ytd'] = DB::table('payroll_ytd')->orderBy('id')->get()->map(static fn (object $row): array => (array) $row)->all();

        return $facts;
    }

    public function test_parallel_check_passes_for_matching_export(): void
    {
        $run = $this->run;

        $path = tempnam(sys_get_temp_dir(), 'payroll-parallel-');
        $this->assertIsString($path);
        file_put_contents($path, implode("\n", [
            'employment_id,gross_cents,net_cents',
            $this->employmentId.','.$run->gross_cents.','.$run->net_cents,
        ]));

        try {
            $this->artisan('payroll:parallel-check', [
                '--period' => '2026-01',
                '--old-file' => $path,
            ])->assertSuccessful();
        } finally {
            @unlink($path);
        }
    }

    public function test_parallel_check_reports_failed_employee_rows_as_blockers(): void
    {
        $run = $this->run;

        // A failed employee row is not a zero-value calculation. It must be
        // reported explicitly and fail the check even when the legacy export
        // has no row for it either.
        \App\Modules\Payroll\Models\PayrollRunEmployee::query()->create([
            'run_id' => (int) $run->id,
            'employment_id' => 999_001,
            'status' => \App\Modules\Payroll\Enums\PayrollEmployeeStatus::FAILED,
            'gross_cents' => 0,
            'taxable_cents' => 0,
            'deductions_cents' => 0,
            'net_cents' => 0,
            'employer_cost_cents' => 0,
            'employee_si_cents' => 0,
            'employee_hf_cents' => 0,
            'employer_si_cents' => 0,
            'employer_hf_cents' => 0,
            'tax_cents' => 0,
            'ytd_taxable_opening_cents' => 0,
            'ytd_tax_withheld_opening_cents' => 0,
            'ytd_applied' => false,
            'failure_reason' => 'Synthetic failure for the parallel-run blocker test.',
        ]);

        $path = tempnam(sys_get_temp_dir(), 'payroll-parallel-');
        $this->assertIsString($path);
        file_put_contents($path, implode('
', [
            'employment_id,gross_cents,net_cents',
            $this->employmentId.','.$run->gross_cents.','.$run->net_cents,
        ]));

        try {
            $this->artisan('payroll:parallel-check', [
                '--period' => '2026-01',
                '--old-file' => $path,
            ])->assertExitCode(1);
        } finally {
            @unlink($path);
        }
    }

    public function test_parallel_check_fails_for_cent_level_difference(): void
    {
        $run = $this->run;

        $path = sys_get_temp_dir().DIRECTORY_SEPARATOR.'payroll-parallel-diff-'.bin2hex(random_bytes(4)).'.csv';
        file_put_contents($path, implode("\n", [
            'employment_id,gross_cents,net_cents',
            $this->employmentId.','.$run->gross_cents.','.((int) $run->net_cents - 2),
        ]));

        try {
            $this->artisan('payroll:parallel-check', [
                '--period' => '2026-01',
                '--old-file' => $path,
            ])->assertExitCode(1);
        } finally {
            @unlink($path);
        }
    }

    public function test_parallel_check_missing_file_is_exit_two(): void
    {
        $this->artisan('payroll:parallel-check', [
            '--period' => '2026-01',
            '--old-file' => 'D:/missing/demo.csv',
        ])->assertExitCode(2);
    }

    public function test_parallel_check_headcount_mismatch_fails(): void
    {
        $run = $this->run;

        $path = sys_get_temp_dir().DIRECTORY_SEPARATOR.'payroll-parallel-head-'.bin2hex(random_bytes(4)).'.csv';
        file_put_contents($path, implode("\n", [
            'employment_id,gross_cents,net_cents',
            $this->employmentId.','.$run->gross_cents.','.$run->net_cents,
            '999999,100,100',
        ]));

        try {
            $this->artisan('payroll:parallel-check', [
                '--period' => '2026-01',
                '--old-file' => $path,
            ])->assertExitCode(1);
        } finally {
            @unlink($path);
        }
    }

    public function test_reconciliation_passes_for_clean_run_and_fails_on_corruption(): void
    {
        $run = $this->run;

        $this->artisan('payroll:reconciliation', [
            '--run' => (string) $run->id,
        ])->assertSuccessful();

        // Corrupt an employee total below the immutable/status guards by
        // changing it while the run is still CALCULATED.
        DB::table('payroll_run_employees')
            ->where('run_id', $run->id)
            ->update(['net_cents' => (int) $run->net_cents - 100]);

        $this->artisan('payroll:reconciliation', [
            '--run' => (string) $run->id,
        ])->assertFailed();
    }

    public function test_seed_parameters_requires_year_and_evidence_actor(): void
    {
        $this->artisan('payroll:seed-parameters')->assertFailed();
        $this->artisan('payroll:seed-parameters', [
            '--year' => '2026',
            '--approved-by' => '99',
        ])->assertSuccessful();

        $this->assertDatabaseHas('statutory_parameters', [
            'parameter_set' => 'TAX',
            'is_demo' => true,
        ]);
    }

    private int $employmentId = 0;

    private \App\Modules\Payroll\Models\PayrollRun $run;

    protected function setUp(): void
    {
        parent::setUp();

        $base = $this->seedPayrollBase();
        $this->employmentId = (int) $base['employment_id'];

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-01']);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);
        $this->run = $run->refresh();
    }
}
