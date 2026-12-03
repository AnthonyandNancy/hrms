<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Contracts;

/** Read-only lookup for Workflow templates seeded from Lifecycle's role rules. */
interface RoleReferenceReader
{
    public function countRoleReferences(string $roleCode): int;
}
