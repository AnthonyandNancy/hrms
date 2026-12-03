<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Contracts\RoleReferenceLock;
use App\Modules\IAM\Models\Role;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Exceptions\ValidationException;

final class EloquentRoleReferenceLock implements RoleReferenceLock
{
    public function lockActiveRoleCodes(array $roleCodes, string $utcDate): array
    {
        $normalized = array_values(array_unique(array_filter(
            array_map(
                static fn (mixed $code): string => strtoupper(trim((string) $code)),
                $roleCodes,
            ),
            static fn (string $code): bool => $code !== '',
        )));
        sort($normalized, SORT_STRING);

        foreach ($normalized as $code) {
            if (preg_match('/^[A-Z][A-Z0-9_]{2,63}$/', $code) !== 1) {
                throw new ValidationException(
                    ['role_code' => ['Role codes must be structural uppercase identifiers.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_REFERENCE_INVALID', 'role_code' => $code],
                );
            }
        }

        if ($normalized === []) {
            return [];
        }

        $roles = Role::query()
            ->whereIn('code', $normalized)
            ->orderBy('code')
            ->lockForUpdate()
            ->get()
            ->keyBy(static fn (Role $role): string => (string) $role->code);

        foreach ($normalized as $code) {
            /** @var Role|null $role */
            $role = $roles->get($code);

            if (! $role instanceof Role
                || (string) $role->status !== 'ACTIVE'
                || ! BindingValidity::isRoleActiveOn($role->expires_at, $utcDate)) {
                throw new ValidationException(
                    ['role_code' => ['A referenced role is missing, inactive, or expired.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_REFERENCE_INACTIVE', 'role_code' => $code],
                );
            }
        }

        return $normalized;
    }
}
