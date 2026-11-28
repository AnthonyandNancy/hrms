<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Services;

use App\Modules\Platform\Contracts\ImportAuthorization;
use App\Shared\Auth\AuthenticatedPrincipal;
use Illuminate\Auth\Access\AuthorizationException;

/**
 * Fail-closed fallback when no authorization adapter is installed.
 */
final class DenyImportAuthorization implements ImportAuthorization
{
    public function canManage(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): bool {
        return false;
    }

    public function assertDomainManager(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): void {
        throw new AuthorizationException('Forbidden.');
    }

    public function canReadAnyJob(AuthenticatedPrincipal $principal, string $businessDate): bool
    {
        return false;
    }
}
