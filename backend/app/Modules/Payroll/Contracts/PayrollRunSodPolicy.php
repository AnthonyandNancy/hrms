<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Contracts;

interface PayrollRunSodPolicy
{
    /**
     * @param  array{prepared_by: int|null, reviewed_by: int|null, approved_by: int|null, published_by: int|null}  $actors
     * @return list<'preparer'|'reviewer'|'approver'|'publisher'>
     */
    public function conflicts(int $actorUserId, array $actors): array;
}
