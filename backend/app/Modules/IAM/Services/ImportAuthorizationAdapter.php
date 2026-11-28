<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Platform\Contracts\ImportAuthorization;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Authorization\Authorizer;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Auth\Access\AuthorizationException;

/**
 * IAM implementation of the Platform import authorization seam. It rechecks
 * both the generic job capability and the owning domain import capability on
 * every upload/validate/commit/retry request.
 */
final class ImportAuthorizationAdapter implements ImportAuthorization
{
    public function __construct(
        private readonly Authorizer $authorizer,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    public function canManage(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): bool {
        $iamPrincipal = $this->iamPrincipal($principal);
        $on = $this->businessDates->resolve($businessDate)->value();

        return $this->authorizer->permits($iamPrincipal, 'platform.import.job.manage', $on)
            && $this->authorizer->permits($iamPrincipal, $domainCapability, $on);
    }

    public function assertDomainManager(
        AuthenticatedPrincipal $principal,
        string $domainCapability,
        string $businessDate,
    ): void {
        if (! $this->canManage($principal, $domainCapability, $businessDate)) {
            throw new AuthorizationException('Forbidden.');
        }
    }

    public function canReadAnyJob(AuthenticatedPrincipal $principal, string $businessDate): bool
    {
        $iamPrincipal = $this->iamPrincipal($principal);
        $on = $this->businessDates->resolve($businessDate)->value();

        return $this->authorizer->permits($iamPrincipal, 'platform.import.job.manage', $on);
    }

    private function iamPrincipal(AuthenticatedPrincipal $principal): Principal
    {
        if ($principal instanceof Principal) {
            return $principal;
        }

        $resolved = app(\App\Shared\Authorization\PrincipalResolver::class)->resolve();

        return $resolved;
    }
}
