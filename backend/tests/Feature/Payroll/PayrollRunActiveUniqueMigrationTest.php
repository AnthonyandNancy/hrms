<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Enums\PayrollRunType;
use App\Modules\Payroll\Models\PayrollRun;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Support\PayrollTestCase;

/**
 * Step 8 migration contract: clean SQLite databases can add the active-slot
 * unique index, duplicates abort with an inventory (never delete history), and
 * cancelled/void rows do not occupy the slot.
 */
final class PayrollRunActiveUniqueMigrationTest extends PayrollTestCase
{
    public function test_migration_adds_the_active_slot_unique_guard_to_the_payroll_runs_table(): void
    {
        $this->assertSame(
            0,
            DB::table('payroll_runs')->where('period', '2027-09')->where('run_type', 'REGULAR')->count(),
            'Precondition: no duplicate active run exists in the fixture database.',
        );
        $this->assertTrue(Schema::hasIndex('payroll_runs', 'payroll_runs_active_run_slot_unique'));
        $this->assertTrue(Schema::hasColumn('payroll_runs', 'active_run_slot'));

        $base = $this->seedPayrollBase();
        PayrollRun::query()->create([
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-09',
            'earning_period_start' => '2027-09-01',
            'earning_period_end' => '2027-09-30',
            'posting_period' => '2027-09',
            'pay_date' => '2027-09-25',
            'cutoff_at' => $this->clock->now(),
            'status' => PayrollRunStatus::DRAFT,
            'run_type' => PayrollRunType::REGULAR,
            'prepared_by' => 10,
            'rule_version' => 'DEMO-V1',
            'snapshot_version' => 1,
        ]);

        try {
            PayrollRun::query()->create([
                'scheme_id' => (int) $base['scheme']->id,
                'period' => '2027-09',
                'earning_period_start' => '2027-09-01',
                'earning_period_end' => '2027-09-30',
                'posting_period' => '2027-09',
                'pay_date' => '2027-09-25',
                'cutoff_at' => $this->clock->now(),
                'status' => PayrollRunStatus::DRAFT,
                'run_type' => PayrollRunType::REGULAR,
                'prepared_by' => 10,
                'rule_version' => 'DEMO-V1',
                'snapshot_version' => 1,
            ]);
            $this->fail('The database accepted a duplicate active run.');
        } catch (\Illuminate\Database\UniqueConstraintViolationException) {
            $this->assertSame(1, PayrollRun::query()->where('period', '2027-09')->where('run_type', 'REGULAR')->count());
        }
    }

    public function test_migration_aborts_with_duplicate_inventory_and_leaves_existing_rows_untouched(): void
    {
        $this->assertTrue(Schema::hasIndex('payroll_runs', 'payroll_runs_active_run_slot_unique'));

        Schema::table('payroll_runs', function (Blueprint $table): void {
            $table->dropUnique('payroll_runs_active_run_slot_unique');
            $table->dropColumn('active_run_slot');
        });

        $base = $this->seedPayrollBase();
        $ids = [];
        foreach ([10, 11] as $preparedBy) {
            $run = PayrollRun::query()->create([
                'scheme_id' => (int) $base['scheme']->id,
                'period' => '2027-09',
                'earning_period_start' => '2027-09-01',
                'earning_period_end' => '2027-09-30',
                'posting_period' => '2027-09',
                'pay_date' => '2027-09-25',
                'cutoff_at' => $this->clock->now(),
                'status' => PayrollRunStatus::DRAFT,
                'run_type' => PayrollRunType::REGULAR,
                'prepared_by' => $preparedBy,
                'rule_version' => 'DEMO-V1',
                'snapshot_version' => 1,
            ]);
            $ids[] = (int) $run->id;
        }

        $migration = require database_path('migrations/2026_12_16_000300_add_active_payroll_run_unique.php');

        try {
            $migration->up();
            $this->fail('Migration did not abort on duplicate active runs.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('PAYROLL_RUN_ACTIVE_DUPLICATE_PRE_MIGRATION', $exception->getMessage());
            $this->assertStringContainsString('"id":'.$ids[0], $exception->getMessage());
            $this->assertStringContainsString('"id":'.$ids[1], $exception->getMessage());
        }

        $this->assertFalse(Schema::hasColumn('payroll_runs', 'active_run_slot'));
        $this->assertSame(2, PayrollRun::query()->whereIn('id', $ids)->where('status', 'DRAFT')->count());
    }
}
