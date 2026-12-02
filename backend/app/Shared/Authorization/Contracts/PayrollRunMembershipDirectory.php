<?php

declare(strict_types=1);

namespace App\Shared\Authorization\Contracts;

/**
 * Payroll run membership port. Payroll uses run-scoped bindings so a
 * specialist cannot see a run they are not assigned to.
 */
interface PayrollRunMembershipDirectory
{
    /** Whether a payroll run business object exists, independent of membership. */
    public function runExists(int $payrollRunId): bool;

    /**
     * Whether the user participates in the run in a role compatible with the
     * requested capability.
     */
    public function isMember(int $userId, int $payrollRunId, string $capabilityCode): bool;

    /**
     * Payroll runs the user may touch on the business date.
     *
     * @return list<int>
     */
    public function runIdsForUser(int $userId, string $businessDate): array;
}
