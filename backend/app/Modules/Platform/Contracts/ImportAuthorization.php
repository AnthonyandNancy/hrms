<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

use App\Shared\Auth\AuthenticatedPrincipal;

/**
 * Platform-owned seam for import authorization. IAM implements it with the
 * shared Authorizer; Platform never imports IAM or a business principal type.
 */
interface ImportAuthorization
{
    public function canManage(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): bool;

    /**
     * Require the generic job capability and the owning domain capability.
     *
     * @throws \Illuminate\Auth\Access\AuthorizationException
     */
    public function assertDomainManager(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): void;

    /**
     * Whether the caller may inspect jobs uploaded by another actor.
     */
    public function canReadAnyJob(AuthenticatedPrincipal $principal, string $businessDate): bool;
}
