<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

/**
 * Transaction-scoped People-owned anchor for all history of one employment.
 * Acquire it before contract/terms/history row locks. The real Employment row
 * serializes even the first append; history readers still use current reads.
 */
interface EmploymentHistoryLock
{
    public function lock(int $employmentId): void;
}
