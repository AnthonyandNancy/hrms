<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Contracts\OvertimePayrollRunAssignment;
use App\Modules\Time\Models\OvertimeRecord;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Support\Facades\DB;

final class OvertimePayrollRunAssignmentService implements OvertimePayrollRunAssignment
{
    public function assignToRun(int $runId, string $period, array $recordIds): void
    {
        if ($recordIds === []) {
            return;
        }

        DB::transaction(function () use ($runId, $period, $recordIds): void {
            $ids = array_values(array_unique(array_map('intval', $recordIds)));
            $records = OvertimeRecord::query()->whereIn('id', $ids)->lockForUpdate()->get();

            if ($records->count() !== count($ids)) {
                throw new ConflictException('One or more overtime records do not exist.', ['reason' => 'OVERTIME_RECORD_NOT_FOUND']);
            }

            foreach ($records as $record) {
                if ($record->business_date->format('Y-m') !== $period) {
                    throw new ConflictException('Overtime records must belong to the payroll period.', ['reason' => 'OVERTIME_PERIOD_MISMATCH']);
                }

                if ($record->payroll_run_id !== null && (int) $record->payroll_run_id !== $runId) {
                    throw new ConflictException('An overtime record is already assigned to another payroll run.', ['reason' => 'OVERTIME_RUN_ALREADY_ASSIGNED']);
                }

                $record->forceFill(['payroll_run_id' => $runId])->save();
            }
        });
    }
}
