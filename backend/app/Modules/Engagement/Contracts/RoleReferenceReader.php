<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Contracts;

interface RoleReferenceReader
{
    public function countRoleReferences(string $roleCode): int;
}
