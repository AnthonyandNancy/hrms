<?php

declare(strict_types=1);

namespace App\Modules\Time\Contracts;

/**
 * Actor resolved from the authenticated principal. Time does not import IAM
 * models; the HTTP adapter maps the IAM principal into this narrow view.
 */
final readonly class TimeActor
{
    /**
     * @param  list<string>  $capabilities
     * @param  list<int>  $managedEmploymentIds
     * @param  array<string, list<int>|null>  $capabilityScopes
     * @param  array<string, list<string>>  $capabilityAnchors
     */
    public function __construct(
        public int $userId,
        public ?int $employmentId,
        public string $scope,
        public array $capabilities = [],
        public array $managedEmploymentIds = [],
        public array $capabilityScopes = [],
        public array $capabilityAnchors = [],
    ) {}

    public function hasCapability(string $capability): bool
    {
        return in_array($capability, $this->capabilities, true);
    }

    public function canReadEmployment(int $employmentId): bool
    {
        return match ($this->scope) {
            'SELF' => $this->employmentId === $employmentId,
            'MANAGED' => in_array($employmentId, $this->managedEmploymentIds, true),
            // The company is the only data scope left: a company-wide grant
            // sees every employment in it.
            'COMPANY', 'HR', 'ADMIN' => true,
            default => $this->employmentId === $employmentId,
        };
    }

    /**
     * @return list<int>|null null means company-wide; empty means no scope.
     */
    public function scopeFor(string $capability): ?array
    {
        if (array_key_exists($capability, $this->capabilityScopes)) {
            return $this->capabilityScopes[$capability];
        }

        if ($this->capabilityScopes !== [] || $this->capabilityAnchors !== []) {
            return [];
        }

        return match ($this->scope) {
            'COMPANY', 'HR', 'ADMIN' => null,
            'MANAGED' => $this->managedEmploymentIds,
            default => $this->employmentId !== null ? [$this->employmentId] : [],
        };
    }

    public function canAccessEmployment(string $capability, int $employmentId): bool
    {
        $scope = $this->scopeFor($capability);

        return $scope === null || in_array($employmentId, $scope, true);
    }

    public function canReadCompanyScope(string $capability): bool
    {
        return $this->scopeFor($capability) === null;
    }

    public function isSelfOnly(string $capability): bool
    {
        if (array_key_exists($capability, $this->capabilityAnchors)) {
            return $this->capabilityAnchors[$capability] === ['SELF'];
        }

        return $this->scope === 'SELF';
    }
}
