<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Single, read-only projection of role-derived authority.
 *
 * The materializer writes this projection for the current generation; snapshot
 * replay writes it for the next generation. Neither path may infer authority
 * from previously materialized ROLE rows.
 */
final class RoleAuthorityPlanner
{
    public function __construct(private readonly Clock $clock) {}

    /**
     * Effective assignments at one generation. Snapshot replay uses this to
     * copy only the user_roles and anchors that remain authoritative.
     *
     * @return Collection<int, UserRole>
     */
    public function effectiveUserRoles(User $user, int $authVersion): Collection
    {
        $utcDate = $this->clock->now()->utc()->toDateString();

        return UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', $authVersion)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', BindingValidity::nextDayStart($utcDate))
            ->where(static fn ($query): mixed => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>=', BindingValidity::nextDayStart($utcDate)))
            ->whereHas('role', static fn ($query): mixed => BindingValidity::whereRoleActiveOn(
                $query->where('status', 'ACTIVE'),
                $utcDate,
            ))
            ->with(['role', 'anchors'])
            ->orderBy('id')
            ->get();
    }

    /**
     * @return array{
     *     rows: array<string, array<string, mixed>>,
     *     deduplicated_count: int
     * }
     */
    public function plan(User $user): array
    {
        return $this->planForVersion($user, (int) $user->auth_version);
    }

    /**
     * @return array{
     *     rows: array<string, array<string, mixed>>,
     *     deduplicated_count: int
     * }
     */
    public function planForVersion(User $user, int $authVersion): array
    {
        $now = $this->clock->now();
        $userRoles = $this->effectiveUserRoles($user, $authVersion);
        $rows = [];
        $deduplicated = 0;

        if ($userRoles->isEmpty()) {
            return ['rows' => [], 'deduplicated_count' => 0];
        }

        $roleCodes = $userRoles
            ->pluck('role_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->unique()
            ->values()
            ->all();
        $grants = RoleCapability::query()
            ->whereIn('role_code', $roleCodes)
            ->orderBy('role_code')
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_mode')
            ->orderBy('anchor_key')
            ->orderBy('id')
            ->get()
            ->groupBy(static fn (RoleCapability $grant): string => (string) $grant->role_code);

        foreach ($userRoles as $userRole) {
            /** @var UserRole $userRole */
            $role = $userRole->role;

            if (! $role instanceof Role) {
                continue;
            }

            $roleGrantRows = $grants->get((string) $userRole->role_code, collect());
            $anchors = $userRole->anchors->keyBy(
                static fn (UserRoleAnchor $anchor): string => (string) $anchor->parameter_key,
            );
            $window = $this->validityWindow($userRole);

            if ($window === null) {
                continue;
            }

            foreach ($roleGrantRows as $grant) {
                // Wildcard authority is reserved for the protected role. A
                // malformed ordinary-role grant must never become effective.
                if (CapabilityWildcard::is((string) $grant->capability_code) && ! $role->isProtected()) {
                    continue;
                }

                foreach ($this->grantAnchors($grant, $anchors) as [$anchorType, $anchorId, $anchorKey]) {
                    $row = [
                        'principal_id' => (int) $user->id,
                        'capability_code' => (string) $grant->capability_code,
                        'anchor_type' => $anchorType->value,
                        'anchor_id' => $anchorId,
                        'anchor_key' => $anchorKey,
                        'field_profile' => (string) $grant->field_profile,
                        'purpose_code' => RoleAuthoritySource::purposeCode((string) $userRole->role_code),
                        'valid_from' => $window['from'],
                        'valid_to' => $window['to'],
                        'source_type' => 'ROLE',
                        'source_id' => (int) $userRole->id,
                        'source_binding_key' => (string) $userRole->binding_key,
                        'auth_version' => $authVersion,
                        'created_at' => $now,
                    ];
                    $persistenceKey = $this->persistenceKey($row);

                    if (! isset($rows[$persistenceKey])) {
                        $rows[$persistenceKey] = $row;

                        continue;
                    }

                    $deduplicated++;
                    $existing = $rows[$persistenceKey];
                    $newRank = FieldProfile::from((string) $row['field_profile'])->rank();
                    $existingRank = FieldProfile::from((string) $existing['field_profile'])->rank();
                    $newValidTo = $row['valid_to'] === null
                        ? null
                        : CarbonImmutable::parse((string) $row['valid_to']);
                    $existingValidTo = $existing['valid_to'] === null
                        ? null
                        : CarbonImmutable::parse((string) $existing['valid_to']);

                    // authority_bindings' unique key excludes field_profile
                    // and valid_to. Keep the widest profile, then the later
                    // end of the validity window, deterministically. NULL is
                    // later than any concrete timestamp because it never ends.
                    $newIsLater = $newValidTo === null
                        || ($existingValidTo !== null && $newValidTo->greaterThan($existingValidTo));

                    if ($newRank > $existingRank
                        || ($newRank === $existingRank && $newIsLater)) {
                        $rows[$persistenceKey] = $row;
                    }
                }
            }
        }

        ksort($rows);

        return [
            'rows' => $rows,
            'deduplicated_count' => $deduplicated,
        ];
    }

    /**
     * @param  Collection<string, UserRoleAnchor>  $anchors
     * @return list<array{0: AnchorType, 1: int|null, 2: int}>
     */
    private function grantAnchors(RoleCapability $grant, Collection $anchors): array
    {
        $mode = strtoupper(trim((string) ($grant->anchor_mode ?: 'FIXED')));

        if ($mode === 'BINDING') {
            $parameterKey = trim((string) $grant->anchor_key);
            $anchor = $parameterKey === '' ? null : $anchors->get($parameterKey);

            if (! $anchor instanceof UserRoleAnchor) {
                return [];
            }

            $anchorType = AnchorType::tryFrom(strtoupper((string) $anchor->anchor_type));

            if ($anchorType === null || $anchorType->value !== strtoupper((string) $grant->anchor_type)) {
                return [];
            }

            $anchorId = $anchor->anchor_id === null ? null : (int) $anchor->anchor_id;
            $anchorKey = (string) ($anchor->anchor_key !== '' ? $anchor->anchor_key : ($anchorId ?? 0));

            if (! $this->anchorIdentityValid($anchorType, $anchorId, $anchorKey)) {
                return [];
            }

            return [[$anchorType, $anchorId, (int) $anchorKey]];
        }

        if ($mode !== 'FIXED') {
            return [];
        }

        $anchorType = AnchorType::tryFrom(strtoupper((string) $grant->anchor_type));

        if ($anchorType === null) {
            return [];
        }

        $anchorId = $grant->anchor_id === null ? null : (int) $grant->anchor_id;
        $anchorKey = (string) ($grant->anchor_key ?? '');

        if ($anchorKey === '') {
            $anchorKey = $anchorId === null ? '0' : (string) $anchorId;
        }

        if (! $this->anchorIdentityValid($anchorType, $anchorId, $anchorKey)) {
            return [];
        }

        return [[$anchorType, $anchorId, (int) $anchorKey]];
    }

    private function anchorIdentityValid(AnchorType $anchorType, ?int $anchorId, string $anchorKey): bool
    {
        if ($anchorType->requiresAnchorId()) {
            return $anchorId !== null && $anchorId > 0 && $anchorKey === (string) $anchorId;
        }

        return $anchorId === null && $anchorKey === '0';
    }

    /**
     * @return array{from: CarbonImmutable, to: CarbonImmutable|null}|null
     */
    private function validityWindow(UserRole $userRole): ?array
    {
        $from = CarbonImmutable::parse((string) $userRole->valid_from);
        $to = $userRole->valid_to === null
            ? null
            : CarbonImmutable::parse((string) $userRole->valid_to);
        $role = $userRole->role;

        if ($role instanceof Role && $role->expires_at !== null) {
            $expiryDate = CarbonImmutable::parse((string) $role->expires_at)->utc()->toDateString();
            $expiry = CarbonImmutable::parse($expiryDate.' 00:00:00', 'UTC');

            // A role expiry bounds an otherwise open-ended assignment.
            if ($to === null || $expiry->lessThan($to)) {
                $to = $expiry;
            }
        }

        if ($to !== null && $to->lessThanOrEqualTo($from)) {
            return null;
        }

        return ['from' => $from, 'to' => $to];
    }

    /**
     * @param  array<string, mixed>  $row
     */
    private function persistenceKey(array $row): string
    {
        return implode("\0", [
            (string) $row['source_binding_key'],
            (string) $row['capability_code'],
            (string) $row['anchor_type'],
            (string) $row['anchor_key'],
            CarbonImmutable::parse((string) $row['valid_from'])->format('Y-m-d H:i:s'),
        ]);
    }
}
