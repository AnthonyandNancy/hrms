<?php

declare(strict_types=1);

namespace App\Modules\IAM\Contracts;

/**
 * Cross-module write handshake for owner-controlled mutable role references.
 * Callers must invoke this inside the same transaction that writes their
 * reference row. The implementation locks IAM roles in canonical order and
 * validates existence/status/expiry before returning.
 */
interface RoleReferenceLock
{
    /**
     * @param  list<string>  $roleCodes
     * @return list<string> canonical, unique, bytewise-sorted role codes
     */
    public function lockActiveRoleCodes(array $roleCodes, string $utcDate): array;
}
