<?php

declare(strict_types=1);

namespace App\Modules\People\Authorization;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\People\Contracts\EmploymentScopeDirectory;
use App\Modules\People\Models\Employment;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\Authorizer;
use Illuminate\Database\QueryException;

/**
 * Production adapter for the People employment-scope port. It applies the
 * single Authorizer to the People-owned Employment table; no other module
 * needs to import that model or re-implement row scope.
 */
final class EloquentEmploymentScopeDirectory implements EmploymentScopeDirectory
{
    public function __construct(private readonly Authorizer $authorizer) {}

    /** @return list<int>|null */
    public function visibleEmploymentIds(Principal $principal, string $capability, string $businessDate): ?array
    {
        if ($this->authorizer->allows($principal, $capability, AnchorRef::company(), $businessDate)) {
            return null;
        }

        if (! $this->authorizer->permits($principal, $capability, $businessDate)) {
            return [];
        }

        try {
            return $this->authorizer
                ->constrain(Employment::query()->select('id'), $principal, $capability, $businessDate)
                ->pluck('id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->filter(static fn (int $id): bool => $id > 0)
                ->unique()
                ->values()
                ->all();
        } catch (QueryException) {
            return [];
        }
    }
}
