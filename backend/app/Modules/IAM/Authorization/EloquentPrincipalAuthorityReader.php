<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Contracts\PrincipalAuthorityReader;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\CapabilityWildcard;

/**
 * Reads the caller's currently effective bindings for cross-module principal
 * bridges. The wildcard is a coverage declaration, not a capability code, so
 * it is expanded here against the code-owned catalog. A concrete binding for
 * the same code always wins because it carries a narrower, auditable anchor.
 */
final class EloquentPrincipalAuthorityReader implements PrincipalAuthorityReader
{
    public function __construct(
        private readonly CapabilityCatalog $catalog,
        private readonly AssignedCaseAuthority $assignedCases,
    ) {}

    public function grants(Principal $principal, string $utcDate): array
    {
        $query = AuthorityBinding::query()
            ->where('principal_id', $principal->userId())
            ->where('auth_version', $principal->authVersion());

        $rows = BindingValidity::whereActiveOn($query, $utcDate)
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_id')
            ->get();

        $wildcard = $rows->first(
            static fn (AuthorityBinding $binding): bool => CapabilityWildcard::is((string) $binding->capability_code),
        );

        $grants = [];
        $concreteCapabilities = [];

        foreach ($rows as $binding) {
            if (CapabilityWildcard::is((string) $binding->capability_code)) {
                continue;
            }

            // Preserve every concrete binding for the same capability. A
            // caller may hold an HR_ADMIN COMPANY binding and an
            // HR_SPECIALIST ORG_UNIT binding for the same capability; collapsing
            // them into a capability-keyed map silently dropped the broader
            // COMPANY scope and produced spurious 404s (BUG-0130).
            $capability = (string) $binding->capability_code;
            $row = $this->row($binding);
            $fingerprint = $capability.'|'.$row['anchor_type'].'|'.($row['anchor_id'] ?? 'null').'|'.$row['field_profile'];

            if (isset($concreteCapabilities[$fingerprint])) {
                continue;
            }

            $concreteCapabilities[$fingerprint] = true;
            $grants[] = $row;
        }

        if ($wildcard !== null) {
            $covered = [];
            foreach ($grants as $grant) {
                $covered[(string) $grant['capability']] = true;
            }

            foreach ($this->catalog->all() as $definition) {
                if (isset($covered[$definition->code])) {
                    continue;
                }

                $grants[] = [
                    'capability' => $definition->code,
                    'anchor_type' => (string) $wildcard->anchor_type,
                    'anchor_id' => $wildcard->anchor_id === null ? null : (int) $wildcard->anchor_id,
                    'field_profile' => (string) $wildcard->field_profile,
                ];
            }
        }

        $assigned = $this->assignedCases->grants($principal->userId(), $principal->authVersion(), $utcDate);

        return [...$grants, ...array_map(static fn (array $grant): array => [
            'capability' => $grant['capability_code'],
            'anchor_type' => $grant['anchor_type'],
            'anchor_id' => $grant['anchor_id'],
            'field_profile' => $grant['field_profile'],
        ], $assigned)];
    }

    /**
     * @return array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}
     */
    private function row(AuthorityBinding $binding): array
    {
        return [
            'capability' => (string) $binding->capability_code,
            'anchor_type' => (string) $binding->anchor_type,
            'anchor_id' => $binding->anchor_id === null ? null : (int) $binding->anchor_id,
            'field_profile' => (string) $binding->field_profile,
        ];
    }
}
