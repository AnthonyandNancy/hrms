<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Contracts;

interface RoleReferenceReader
{
    public function countRoleReferences(string $roleCode): int;
}
