<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\RoleReferenceReader;
use App\Modules\Engagement\Models\Notice;

final class EloquentRoleReferenceReader implements RoleReferenceReader
{
    public function countRoleReferences(string $roleCode): int
    {
        return Notice::query()->get(['audience_json'])->filter(
            static fn (Notice $notice): bool => in_array(
                strtoupper($roleCode),
                array_map('strtoupper', array_map('strval', (array) (($notice->audience_json ?? [])['role_codes'] ?? []))),
                true,
            ),
        )->count();
    }
}
