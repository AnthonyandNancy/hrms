<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * BUG-0159 / Step 8: one active payroll run per business slot.
 *
 * The single-company schema no longer carries tenant/legal-entity columns, so
 * the business key is derived by a stored generated column:
 * - REGULAR / OFF_CYCLE / BONUS: period + run_type
 * - CORRECTION: correction_of_run_id + period while correction_status is OPEN
 * - CANCELLED / VOID corrections occupy no slot, so they can be rebuilt
 *
 * Existing duplicate active rows are never deleted or rewritten by this
 * migration. It aborts before DDL and prints the duplicate inventory for an
 * audited human decision; clean databases migrate normally.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('payroll_runs')) {
            return;
        }

        $this->assertNoActiveDuplicates();

        if (! Schema::hasColumn('payroll_runs', 'active_run_slot')) {
            $expression = $this->activeSlotExpression();

            Schema::table('payroll_runs', function (Blueprint $table) use ($expression): void {
                $table->string('active_run_slot', 191)->nullable()->storedAs($expression);
            });
        }

        if (! Schema::hasIndex('payroll_runs', 'payroll_runs_active_run_slot_unique')) {
            Schema::table('payroll_runs', function (Blueprint $table): void {
                $table->unique('active_run_slot', 'payroll_runs_active_run_slot_unique');
            });
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('payroll_runs')) {
            return;
        }

        if (Schema::hasIndex('payroll_runs', 'payroll_runs_active_run_slot_unique')) {
            Schema::table('payroll_runs', function (Blueprint $table): void {
                $table->dropUnique('payroll_runs_active_run_slot_unique');
            });
        }

        if (Schema::hasColumn('payroll_runs', 'active_run_slot')) {
            Schema::table('payroll_runs', function (Blueprint $table): void {
                $table->dropColumn('active_run_slot');
            });
        }
    }

    private function activeSlotExpression(): string
    {
        $isSqlite = DB::connection()->getDriverName() === 'sqlite';

        $regularKey = $isSqlite
            ? "period || ':' || run_type"
            : "CONCAT(period, ':', run_type)";
        $correctionKey = $isSqlite
            ? "('CORRECTION:' || COALESCE(correction_of_run_id, 0) || ':' || period)"
            : "CONCAT('CORRECTION:', COALESCE(correction_of_run_id, 0), ':', period)";

        return "CASE WHEN status = 'CANCELLED' THEN NULL "
            ."WHEN run_type = 'CORRECTION' THEN "
            ."CASE WHEN COALESCE(correction_status, 'OPEN') = 'OPEN' THEN {$correctionKey} ELSE NULL END "
            ."ELSE {$regularKey} END";
    }

    private function assertNoActiveDuplicates(): void
    {
        $rows = DB::table('payroll_runs')
            ->select(['id', 'period', 'run_type', 'status', 'correction_status', 'correction_of_run_id'])
            ->orderBy('id')
            ->get();

        /** @var array<string, list<array<string, mixed>>> $groups */
        $groups = [];

        foreach ($rows as $row) {
            $key = $this->activeSlotForRow($row);

            if ($key === null) {
                continue;
            }

            $groups[$key][] = [
                'id' => (int) $row->id,
                'period' => (string) $row->period,
                'run_type' => (string) $row->run_type,
                'status' => (string) $row->status,
                'correction_status' => $row->correction_status === null ? null : (string) $row->correction_status,
                'correction_of_run_id' => $row->correction_of_run_id === null ? null : (int) $row->correction_of_run_id,
            ];
        }

        $duplicates = array_values(array_filter(
            $groups,
            static fn (array $group): bool => count($group) > 1,
        ));

        if ($duplicates !== []) {
            throw new RuntimeException(
                'PAYROLL_RUN_ACTIVE_DUPLICATE_PRE_MIGRATION: '.json_encode($duplicates, JSON_THROW_ON_ERROR),
            );
        }
    }

    private function activeSlotForRow(object $row): ?string
    {
        if ((string) $row->status === 'CANCELLED') {
            return null;
        }

        if ((string) $row->run_type === 'CORRECTION') {
            $correctionStatus = $row->correction_status === null ? 'OPEN' : (string) $row->correction_status;

            if ($correctionStatus !== 'OPEN') {
                return null;
            }

            return 'CORRECTION:'.(int) ($row->correction_of_run_id ?? 0).':'.(string) $row->period;
        }

        return (string) $row->period.':'.(string) $row->run_type;
    }
};
