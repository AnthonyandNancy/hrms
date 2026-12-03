<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

/**
 * Explicit commit-time test seam for role assignment revalidation.
 *
 * Production uses this no-op implementation. Tests may bind a subclass that
 * mutates the role definition after the read-only preflight and prove the
 * locked transaction re-reads and revalidates it before materialization.
 */
class RoleAssignmentRevalidationHook
{
    public function afterPreflight(): void {}
}
