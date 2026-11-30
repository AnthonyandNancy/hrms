<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

/**
 * Stable identity helpers for role-derived authority purpose codes.
 *
 * Legacy V2.6 rows used the untruncated "ROLE_<code>" purpose, while V2.7
 * bounds the purpose to the 48-character column by appending a deterministic
 * hash for long role codes. Snapshot replay must recognise both forms.
 */
final class RoleAuthoritySource
{
    public static function purposeCode(string $roleCode): string
    {
        $purpose = 'ROLE_'.$roleCode;

        if (strlen($purpose) <= 48) {
            return $purpose;
        }

        return 'ROLE_'.substr($roleCode, 0, 30).'_'.substr(hash('sha256', $roleCode), 0, 12);
    }

    public static function matchesPurpose(string $purposeCode, string $roleCode): bool
    {
        return $purposeCode === 'ROLE_'.$roleCode
            || $purposeCode === self::purposeCode($roleCode);
    }
}
