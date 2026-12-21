<?php

declare(strict_types=1);

namespace App\Modules\Time\Contracts;

interface OvertimePayrollRunAssignment
{
    /**
     * Attach confirmed overtime records to the concrete payroll run created by
     * Payroll. The settlement endpoint later reads this server-side fact.
     *
     * @param  list<int>  $recordIds
     */
    public function assignToRun(int $runId, string $period, array $recordIds): void;
}
