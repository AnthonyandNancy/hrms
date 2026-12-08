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

        if ($roleCode === '') {
            return $this->unassignable($roleCode, $validFrom, 'ROLE_INACTIVE');
        }

        return $this->forRoles($actorUserId, [$roleCode], $validFrom)[0];
    }

    /**
     * @param  list<string>  $roleCodes
     * @return list<array{role_code:string,valid_from:string,max_valid_to:string|null,unbounded_allowed:bool,assignable:bool,reason:string|null}>
     */
    public function forRoles(int $actorUserId, array $roleCodes, string $validFrom): array
    {
        $normalizedCodes = [];
        foreach ($roleCodes as $roleCode) {
            $code = strtoupper(trim((string) $roleCode));
            if ($code !== '') {
                $normalizedCodes[$code] = true;
            }
        }
        $codes = array_keys($normalizedCodes);

        if ($codes === []) {
            return [];
        }

        $from = CarbonImmutable::parse($validFrom, 'UTC')->startOfDay();
        $roles = Role::query()
            ->whereIn('code', $codes)
            ->get()
            ->keyBy(static fn (Role $role): string => (string) $role->code);
        $grantsByRole = RoleCapability::query()
            ->whereIn('role_code', $codes)
            ->orderBy('id')
            ->get()
            ->groupBy(static fn (RoleCapability $grant): string => (string) $grant->role_code);

        $targets = [];
        $targetIndexesByGrant = [];
        $roleTargetIndexes = [];
        $immediateReasons = [];

        foreach ($codes as $code) {
            $role = $roles->get($code);
            $roleExpiry = $role instanceof Role && $role->expires_at instanceof \DateTimeInterface
                ? CarbonImmutable::instance($role->expires_at)->utc()->startOfDay()
                : null;

            if (! $role instanceof Role || (string) $role->status !== 'ACTIVE'
                || ($roleExpiry !== null && $roleExpiry->lessThanOrEqualTo($from))) {
                $immediateReasons[$code] = 'ROLE_INACTIVE';

                continue;
            }

            $grants = $grantsByRole->get($code, collect());
            if ($grants->isEmpty()) {
                $immediateReasons[$code] = 'ROLE_HAS_NO_GRANTS';

                continue;
            }

            if ($code === 'SUPER_ADMIN' && ! $this->guard->isSuperAdmin($actorUserId)) {
                $immediateReasons[$code] = AdminProtectionGuard::REASON_SUPER_ADMIN;

                continue;
            }

            foreach ($grants as $grant) {
                $anchor = AnchorType::tryFrom(strtoupper((string) $grant->anchor_type));
                $profile = FieldProfile::tryFrom((string) $grant->field_profile);
                $mode = strtoupper((string) ($grant->anchor_mode ?: 'FIXED'));

                if ($anchor === null || $profile === null) {
                    $immediateReasons[$code] = AdminProtectionGuard::REASON_ESCALATION;

                    continue 2;
                }

                $anchorId = $grant->anchor_id === null ? null : (int) $grant->anchor_id;
                if ($mode === 'FIXED' && ! $this->targetAnchorShapeValid($anchor, $anchorId)) {
                    $immediateReasons[$code] = 'CAPABILITY_ANCHOR_ID_INVALID';

                    continue 2;
                }

                $targetKey = implode('|', [
                    (string) $grant->capability_code,
                    $anchor->value,
                    $mode,
                    $anchorId === null ? 'null' : (string) $anchorId,
                    $profile->value,
                ]);
                if (! isset($targetIndexesByGrant[$targetKey])) {
                    $targetIndexesByGrant[$targetKey] = count($targets);
                    $targets[] = [
                        'capability_code' => (string) $grant->capability_code,
                        'anchor_type' => $anchor,
                        'field_profile' => $profile,
                        'anchor_mode' => $mode,
                        'anchor_id' => $anchorId,
                    ];
                }
                $roleTargetIndexes[$code][] = $targetIndexesByGrant[$targetKey];
            }
        }

        $coverage = $targets === []
            ? []
            : $this->guard->coverageForBatch($actorUserId, $targets, $from, null, true);

        $limits = [];
        foreach ($codes as $code) {
            if (isset($immediateReasons[$code])) {
                $limits[] = $this->unassignable($code, $validFrom, $immediateReasons[$code]);

                continue;
            }

            $role = $roles->get($code);
            $maxTo = null;
            $allUnbounded = true;
            $reason = null;

            foreach ($roleTargetIndexes[$code] ?? [] as $index) {
                $result = $coverage[$index];
                if (! $result['covered']) {
                    $reason = (string) $result['reason'];

                    break;
                }

                if ($result['max_valid_to'] === null) {
                    continue;
                }

                $allUnbounded = false;
                if ($maxTo === null || $result['max_valid_to']->lessThan($maxTo)) {
                    $maxTo = $result['max_valid_to'];
                }
            }

            if ($reason !== null) {
                $limits[] = $this->unassignable($code, $validFrom, $reason);

                continue;
            }

            $roleExpiry = $role instanceof Role && $role->expires_at instanceof \DateTimeInterface
                ? CarbonImmutable::instance($role->expires_at)->utc()->startOfDay()
                : null;
            if ($roleExpiry !== null && ($maxTo === null || $roleExpiry->lessThan($maxTo))) {
                $maxTo = $roleExpiry;
                $allUnbounded = false;
            }

            $limits[] = [
                'role_code' => $code,
                'valid_from' => $validFrom,
                'max_valid_to' => $maxTo?->format('Y-m-d'),
                'unbounded_allowed' => $allUnbounded,
                'assignable' => true,
                'reason' => null,
            ];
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
