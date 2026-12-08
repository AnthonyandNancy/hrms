<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Carbon\CarbonImmutable;

/**
 * Read-only projection of the latest validity an operator can assign for a
 * role. The write path remains authoritative and re-evaluates under lock.
 */
final class RoleValidityLimitService
{
    public function __construct(
        private readonly AdminProtectionGuard $guard,
    ) {}

    /**
     * @return array{role_code:string,valid_from:string,max_valid_to:string|null,unbounded_allowed:bool,assignable:bool,reason:string|null}
     */
    public function forRole(int $actorUserId, string $roleCode, string $validFrom): array
    {
        $roleCode = strtoupper(trim($roleCode));
        $from = CarbonImmutable::parse($validFrom, 'UTC')->startOfDay();
        $role = Role::query()->whereKey($roleCode)->first();

        if (! $role instanceof Role || (string) $role->status !== 'ACTIVE') {
            return $this->unassignable($roleCode, $validFrom, 'ROLE_INACTIVE');
        }

        $roleExpiry = $role->expires_at instanceof \DateTimeInterface
            ? CarbonImmutable::instance($role->expires_at)->utc()->startOfDay()
            : null;

        if ($roleExpiry !== null && $roleExpiry->lessThanOrEqualTo($from)) {
            return $this->unassignable($roleCode, $validFrom, 'ROLE_INACTIVE');
        }

        $grants = RoleCapability::query()->where('role_code', $roleCode)->orderBy('id')->get();

        if ($grants->isEmpty()) {
            return $this->unassignable($roleCode, $validFrom, 'ROLE_HAS_NO_GRANTS');
        }

        if ($roleCode === 'SUPER_ADMIN' && ! $this->guard->isSuperAdmin($actorUserId)) {
            return $this->unassignable($roleCode, $validFrom, AdminProtectionGuard::REASON_SUPER_ADMIN);
        }

        $maxTo = null;
        $allUnbounded = true;

        foreach ($grants as $grant) {
            $capability = (string) $grant->capability_code;
            $anchor = AnchorType::tryFrom(strtoupper((string) $grant->anchor_type));
            $profile = FieldProfile::tryFrom((string) $grant->field_profile);
            $mode = strtoupper((string) ($grant->anchor_mode ?: 'FIXED'));

            if ($anchor === null || $profile === null) {
                return $this->unassignable($roleCode, $validFrom, AdminProtectionGuard::REASON_ESCALATION);
            }

            $anchorId = $grant->anchor_id === null ? null : (int) $grant->anchor_id;

            if ($mode === 'FIXED' && ! $this->targetAnchorShapeValid($anchor, $anchorId)) {
                return $this->unassignable($roleCode, $validFrom, 'CAPABILITY_ANCHOR_ID_INVALID');
            }

            $coverage = $this->guard->coverageFor(
                actorUserId: $actorUserId,
                capabilityCode: $capability,
                anchor: $anchor,
                profile: $profile,
                anchorMode: $mode,
                anchorId: $anchorId,
                targetFrom: $from,
                targetTo: null,
                ceilingOnly: true,
            );

            if (! $coverage['covered']) {
                return $this->unassignable($roleCode, $validFrom, (string) $coverage['reason']);
            }

            if ($coverage['max_valid_to'] === null) {
                continue;
            }

            $allUnbounded = false;

            if ($maxTo === null || $coverage['max_valid_to']->lessThan($maxTo)) {
                $maxTo = $coverage['max_valid_to'];
            }
        }

        if ($roleExpiry !== null && ($maxTo === null || $roleExpiry->lessThan($maxTo))) {
            $maxTo = $roleExpiry;
            $allUnbounded = false;
        }

        return [
            'role_code' => $roleCode,
            'valid_from' => $validFrom,
            'max_valid_to' => $maxTo?->format('Y-m-d'),
            'unbounded_allowed' => $allUnbounded,
            'assignable' => true,
            'reason' => null,
        ];
    }

    /**
     * @param  list<string>  $roleCodes
     * @return list<array{role_code:string,valid_from:string,max_valid_to:string|null,unbounded_allowed:bool,assignable:bool,reason:string|null}>
     */
    public function forRoles(int $actorUserId, array $roleCodes, string $validFrom): array
    {
        $limits = [];

        foreach (array_values(array_unique(array_map(
            static fn (mixed $code): string => strtoupper(trim((string) $code)),
            $roleCodes,
        ))) as $roleCode) {
            if ($roleCode === '') {
                continue;
            }

            $limits[] = $this->forRole($actorUserId, $roleCode, $validFrom);
        }

        return $limits;
    }

    private function targetAnchorShapeValid(AnchorType $anchor, ?int $anchorId): bool
    {
        return $anchor->requiresAnchorId()
            ? $anchorId !== null && $anchorId > 0
            : $anchorId === null || $anchorId === 0;
    }

    /** @return array{role_code:string,valid_from:string,max_valid_to:string|null,unbounded_allowed:bool,assignable:bool,reason:string|null} */
    private function unassignable(string $roleCode, string $validFrom, string $reason): array
    {
        return [
            'role_code' => $roleCode,
            'valid_from' => $validFrom,
            'max_valid_to' => null,
            'unbounded_allowed' => false,
            'assignable' => false,
            'reason' => $reason,
        ];
    }
}
