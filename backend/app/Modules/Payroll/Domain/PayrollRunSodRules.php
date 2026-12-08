<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Domain;

use App\Modules\Payroll\Contracts\PayrollRunSodPolicy;

final class PayrollRunSodRules implements PayrollRunSodPolicy
{
    public function conflicts(int $actorUserId, array $actors): array
    {
        $conflicts = [];
        foreach (['prepared_by' => 'preparer', 'reviewed_by' => 'reviewer', 'approved_by' => 'approver', 'published_by' => 'publisher'] as $field => $label) {
            if ((int) ($actors[$field] ?? 0) === $actorUserId) {
                $conflicts[] = $label;
            }
        }

        return array_values(array_unique($conflicts));
    }
}
