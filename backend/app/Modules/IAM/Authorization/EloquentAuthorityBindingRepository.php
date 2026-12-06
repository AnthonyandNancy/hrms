<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\RoleCapability;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingGrant;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Cache;

/**
 * SQL-backed binding repository with a short per-principal cache. The
 * single-company instance has no tenant predicate; revocation is expressed by
 * auth_version so a stale cache entry can never be served.
 * Revocation is expressed by auth_version, so an auth_version mismatch can
 * never be served from a stale cache entry.
 */
final class EloquentAuthorityBindingRepository implements AuthorityBindingRepository
{
    public function __construct(
        private readonly PageCatalogRepository $pageCatalog,
        private readonly CapabilityAvailability $availability,
        private readonly AssignedCaseAuthority $assignedCases,
        private readonly AssignedRunAuthority $assignedRuns,
    ) {}

    public function effectiveBindings(
        int $principalId,
        string $capabilityCode,
        int $authVersion,
        string $utcDate,
    ): array {
        $candidates = array_values(array_unique([$capabilityCode, CapabilityWildcard::WILDCARD]));
        $candidateKey = crc32(implode('|', $candidates));
        $catalogVersion = $this->pageCatalog->catalogVersion();
        $stateDigest = $this->availability->stateDigest();
        $cacheKey = sprintf(
            'iam:bindings:%d:%d:%d:%s:v%d:%s',
            $principalId,
            $authVersion,
            $candidateKey,
            $utcDate,
            $catalogVersion,
            $stateDigest,
        );
        $ttl = (int) config('iam.authorization.binding_cache_seconds', 60);

        /** @var list<array<string, mixed>> $rows */
        $rows = Cache::remember($cacheKey, $ttl, function () use ($principalId, $candidates, $authVersion, $utcDate): array {
            $query = AuthorityBinding::query()
                ->where('principal_id', $principalId)
                ->whereIn('capability_code', $candidates)
                ->where('auth_version', $authVersion);

            return BindingValidity::whereActiveOn($query, $utcDate)
                ->orderBy('id')
                ->get()
                ->map(fn (AuthorityBinding $binding): array => [
                    'id' => (int) $binding->id,
                    'principal_id' => (int) $binding->principal_id,
                    'capability_code' => (string) $binding->capability_code,
                    'anchor_type' => (string) $binding->anchor_type,
                    'anchor_id' => $binding->anchor_id === null ? null : (int) $binding->anchor_id,
                    'field_profile' => (string) $binding->field_profile,
                    'valid_from' => $binding->valid_from->utc()->toDateTimeString(),
                    'valid_to' => $binding->valid_to?->utc()->toDateTimeString(),
                    'auth_version' => (int) $binding->auth_version,
                    'purpose_code' => (string) $binding->purpose_code,
                ])
                ->all();
        });

        // Dynamic anchors are declared on the role, so the resolver is chosen
        // by the published declaration rather than by a hardcoded capability.
        if ($this->hasDynamicDeclaration($capabilityCode, 'CASE')) {
            $rows = [...$rows, ...$this->assignedCases->grants($principalId, $authVersion, $utcDate)];
        }

        if ($this->hasDynamicDeclaration($capabilityCode, 'PAYROLL_RUN')) {
            $rows = [...$rows, ...$this->assignedRuns->grants($principalId, $authVersion, $utcDate)];
        }

        return array_map(static fn (array $row): BindingGrant => new BindingGrant(
            id: (int) $row['id'],
            principalId: (int) $row['principal_id'],
            capabilityCode: (string) $row['capability_code'],
            anchorType: AnchorType::from((string) $row['anchor_type']),
            anchorId: $row['anchor_id'] === null ? null : (int) $row['anchor_id'],
            fieldProfile: FieldProfile::from((string) $row['field_profile']),
            validFrom: (string) $row['valid_from'],
            validTo: $row['valid_to'] === null ? null : (string) $row['valid_to'],
            authVersion: (int) $row['auth_version'],
            purposeCode: (string) $row['purpose_code'],
            taskScoped: isset($row['source_binding_key']),
        ), $rows);
    }

    /**
     * Whether any published role declares this capability through a dynamic
     * resolver for the given anchor type. This is the only switch that decides
     * whether a resolver expands rows; role codes are never special-cased.
     */
    private function hasDynamicDeclaration(string $capabilityCode, string $anchorType): bool
    {
        return RoleCapability::query()
            ->where('capability_code', $capabilityCode)
            ->where('anchor_type', $anchorType)
            ->where('anchor_mode', 'DYNAMIC')
            ->whereNull('anchor_id')
            ->exists();
    }
}
