<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Contracts;

interface MigrationRoleReferenceReader
{
    /** @return list<array{role_code:string,source:string,reference_count:int,canonical?:bool}> */
    public function roleReferences(): array;
}
