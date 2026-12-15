<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\EmploymentHistoryLock;
use App\Modules\People\Models\Employment;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use Illuminate\Support\Facades\DB;
use LogicException;

final class EmploymentHistoryLockService implements EmploymentHistoryLock
{
    public function lock(int $employmentId): void
    {
        if (DB::transactionLevel() < 1) {
            throw new LogicException('Employment history locks require the caller transaction.');
        }

        $employment = Employment::query()->whereKey($employmentId)->lockForUpdate()->first();

        if ($employment === null) {
            throw new NotFoundOrForbiddenException;
        }
    }
}
