<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\AssignedCaseAuthority;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthoritySource;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Central anti-escalation and last-SUPER_ADMIN guard.
 *
 * Ordinary role managers are not protected administrators. Only a login-ready
 * user holding the protected SUPER_ADMIN role and an effective COMPANY
 * wildcard counts as a usable super administrator. Ceiling checks compare the
 * concrete anchor identity, validity window and field profile; an anchor type
 * match alone is never sufficient.
 */
final class AdminProtectionGuard
{
    /** @var list<string> */
    public const ADMIN_CAPABILITIES = [
        'iam.role.manage',
        'iam.binding.manage',
        CapabilityWildcard::WILDCARD,
    ];

    public const ADMIN_CAPABILITY = 'iam.role.manage';

    public const REASON_LAST_ADMIN = 'LAST_ENABLED_ADMIN_PROTECTED';

    public const REASON_LAST_SUPER_ADMIN = self::REASON_LAST_ADMIN;

    public const REASON_ESCALATION = 'PRIVILEGE_ESCALATION_FORBIDDEN';

    public const REASON_SUPER_ADMIN = 'SUPER_ADMIN_GRANT_FORBIDDEN';

    public function __construct(
        private readonly Clock $clock,
        private readonly AnchorCoverageService $anchorCoverage,
    ) {}

    /**
     * Backwards-compatible entry point used by the user-admin flow.
     */
    public function assertNotLastAdminDisable(int $userId): void
    {
        $this->assertNotLastSuperAdmin($userId, 'DISABLE');
    }

    /**
     * @param  list<int>  $roleIds  user_roles.id values being removed
     */
    public function assertNotLastAdminRoleRemoval(int $userId, array $roleIds, ?int $actorUserId = null): void
    {
        $this->assertNotLastSuperAdminRoleRemoval($userId, $roleIds, $actorUserId);
    }

    /**
     * Reject an operation that would leave no usable protected SUPER_ADMIN.
     *
     * @param  int|list<int>|null  $userRoleIds
     */
    public function assertNotLastSuperAdmin(
        int $userId,
        string $operation = 'DISABLE',
        int|array|null $userRoleIds = null,
        ?int $actorUserId = null,
    ): void {
        $operation = strtoupper(trim($operation));
        $removing = is_array($userRoleIds)
            ? array_values(array_map(static fn (mixed $id): int => (int) $id, $userRoleIds))
            : ($userRoleIds === null ? [] : [(int) $userRoleIds]);

        DB::transaction(function () use ($userId, $operation, $removing, $actorUserId): void {
            Role::query()->whereKey('SUPER_ADMIN')->lockForUpdate()->first();
            /** @var User|null $user */
            $user = User::query()->whereKey($userId)->lockForUpdate()->first();

            if (! $user instanceof User) {
                return;
            }

            UserRole::query()
                ->where('user_id', $userId)
                ->where('role_code', 'SUPER_ADMIN')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            if (! $this->isUsableSuperAdmin($user)) {
                return;
            }

            if ($operation === 'ROLE_REVOKE' || $operation === 'ROLE_REMOVAL' || $removing !== []) {
                $liveRoleIds = $this->activeSuperAdminRoleIds($user);
                $removedLiveIds = array_values(array_intersect(
                    $liveRoleIds,
                    array_map(static fn (mixed $id): int => (int) $id, $removing),
                ));

                if ($removedLiveIds === []) {
                    return;
                }

                if ($this->isUsableSuperAdmin($user, $removedLiveIds)) {
                    return;
                }

                if ($this->countUsableSuperAdmins((int) $user->id) > 0) {
                    return;
                }

                $field = $actorUserId === $userId ? 'role_code' : 'roles';

                throw new ValidationException(
                    [$field => ['不能撤销最后一名可登录的超级管理员角色。']],
                    '不能撤销最后一名可登录的超级管理员角色。',
                    ['reason' => self::REASON_LAST_ADMIN],
                );
            }

            if ($this->countUsableSuperAdmins((int) $user->id) > 0) {
                return;
            }

            throw new ValidationException(
                ['status' => ['至少需要保留一名可登录的超级管理员。']],
                '至少需要保留一名可登录的超级管理员。',
                ['reason' => self::REASON_LAST_ADMIN],
            );
        }, 3);
    }

    /**
     * @param  list<int>  $userRoleIds
     */
    public function assertNotLastSuperAdminRoleRemoval(
        int $userId,
        array $userRoleIds,
        ?int $actorUserId = null,
    ): void {
        $this->assertNotLastSuperAdmin($userId, 'ROLE_REVOKE', $userRoleIds, $actorUserId);
    }

    /**
     * Resolve the actual current user_roles rows for a role code and enforce
     * the last-SUPER_ADMIN invariant. Callers must not pass a role primary key
     * where a user_roles.id is expected.
     */
    public function assertNotLastSuperAdminRoleCodeRemoval(
        int $userId,
        string $roleCode,
        ?int $actorUserId = null,
    ): void {
        $roleCode = strtoupper(trim($roleCode));

        if ($roleCode !== 'SUPER_ADMIN') {
            return;
        }

        DB::transaction(function () use ($userId, $roleCode, $actorUserId): void {
            Role::query()->whereKey('SUPER_ADMIN')->lockForUpdate()->first();
            /** @var User|null $user */
            $user = User::query()->whereKey($userId)->lockForUpdate()->first();

            if (! $user instanceof User) {
                return;
            }

            $utcDate = $this->clock->now()->utc()->toDateString();
            $roleIds = BindingValidity::whereActiveOn(
                UserRole::query()
                    ->where('user_id', (int) $user->id)
                    ->where('role_code', $roleCode)
                    ->where('auth_version', (int) $user->auth_version)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->orderBy('id')
                    ->lockForUpdate(),
                $utcDate,
            )
                ->pluck('id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

            if ($roleIds === []) {
                return;
            }

            $this->assertNotLastSuperAdminRoleRemoval((int) $user->id, $roleIds, $actorUserId);
        }, 3);
    }

    /**
     * Protect the final effective wildcard when the direct binding route tries
     * to delete a role-derived SUPER_ADMIN row.
     */
    public function assertNotLastSuperAdminBindingRemoval(
        int $userId,
        AuthorityBinding $binding,
        ?int $actorUserId = null,
    ): void {
        DB::transaction(function () use ($userId, $binding, $actorUserId): void {
            Role::query()->whereKey('SUPER_ADMIN')->lockForUpdate()->first();
            /** @var User|null $user */
            $user = User::query()->whereKey($userId)->lockForUpdate()->first();

            if (! $user instanceof User || (int) $binding->principal_id !== (int) $user->id) {
                return;
            }

            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', (int) $user->auth_version)
                ->where('capability_code', CapabilityWildcard::WILDCARD)
                ->where('anchor_type', AnchorType::COMPANY->value)
                ->whereNull('anchor_id')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            if (! $this->isUsableSuperAdmin($user)
                || (int) $binding->auth_version !== (int) $user->auth_version
                || strtoupper((string) $binding->anchor_type) !== AnchorType::COMPANY->value
                || $binding->anchor_id !== null
                || ! $this->bindingActive($binding)) {
                return;
            }

            if ($this->effectiveWildcard($user, [], [(int) $binding->id => true]) !== null) {
                return;
            }

            if ($this->countUsableSuperAdmins((int) $user->id) > 0) {
                return;
            }

            $field = $actorUserId === $userId ? 'binding_id' : 'bindings';

            throw new ValidationException(
                [$field => ['不能删除最后一名可登录超级管理员的通配符授权。']],
                '不能删除最后一名可登录超级管理员的通配符授权。',
                ['reason' => self::REASON_LAST_ADMIN],
            );
        }, 3);
    }

    /**
     * Check a concrete grant against an actor's effective ceiling.
     */
    public function assertGrantWithinActorCeiling(
        int $actorUserId,
        string $capabilityCode,
        string $anchorType,
        string $fieldProfileMax,
        ?int $anchorId = null,
        ?string $validFrom = null,
        ?string $validTo = null,
        string $anchorMode = 'FIXED',
    ): void {
        $anchor = AnchorType::tryFrom(strtoupper($anchorType));
        $profile = FieldProfile::tryFrom($fieldProfileMax);
        $mode = strtoupper(trim($anchorMode));

        if ($anchor === null || $profile === null || ! in_array($mode, ['FIXED', 'BINDING'], true)) {
            $this->deny(self::REASON_ESCALATION, 'Unknown anchor type, binding mode or field profile.');
        }

        if ($mode === 'FIXED' && ! $this->targetAnchorShapeValid($anchor, $anchorId)) {
            $reason = $anchor->requiresAnchorId()
                ? 'CAPABILITY_ANCHOR_ID_REQUIRED'
                : 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED';

            throw new ValidationException(
                ['anchor_id' => ['The target anchor id does not match the selected anchor type.']],
                'The given data was invalid.',
                ['reason' => $reason],
            );
        }

        if ($mode === 'BINDING' && (! $anchor->requiresAnchorId() || ($anchorId !== null && $anchorId > 0))) {
            throw new ValidationException(
                ['anchor_id' => ['A BINDING grant must carry a parameter key instead of a concrete id.']],
                'The given data was invalid.',
                ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
            );
        }

        if (CapabilityWildcard::is($capabilityCode) && ! $this->isSuperAdmin($actorUserId)) {
            $this->deny(self::REASON_ESCALATION, '只有现有超级管理员可以授予通配符权限。');
        }

        [$targetFrom, $targetTo] = $this->targetValidity($validFrom, $validTo);
        $grants = $this->effectiveGrants($actorUserId);

        if ($grants->isEmpty()) {
            $this->deny(self::REASON_ESCALATION, '当前操作者没有任何有效授权，不能授予权限。');
        }

        $matching = $grants->filter(
            static fn (AuthorityBinding $grant): bool => CapabilityWildcard::is((string) $grant->capability_code)
                || (string) $grant->capability_code === $capabilityCode,
        );

        if ($matching->isEmpty()) {
            $this->deny(self::REASON_ESCALATION, '不能授予操作者自身不具备的能力。');
        }

        $profileBlocked = false;
        $anchorBlocked = false;
        $validityBlocked = false;

        foreach ($matching as $holder) {
            /** @var AuthorityBinding $holder */
            $holderProfile = FieldProfile::tryFrom((string) $holder->field_profile);

            if ($holderProfile === null || $profile->rank() > $holderProfile->rank()) {
                $profileBlocked = true;

                continue;
            }

            if (! $this->holderCoversValidity($holder, $targetFrom, $targetTo)) {
                $validityBlocked = true;

                continue;
            }

            $covered = $mode === 'BINDING'
                ? $this->typeCovers($holder, $anchor)
                : $this->anchorCoverage->covers($holder, $anchor, $anchorId);

            if (! $covered) {
                $anchorBlocked = true;

                continue;
            }

            return;
        }

        if ($profileBlocked) {
            $this->deny(self::REASON_ESCALATION, '不能授予超过操作者自身字段权限的字段档位。');
        }

        if ($validityBlocked) {
            $this->deny(self::REASON_ESCALATION, '授权有效期不能超过操作者自身的授权有效期。');
        }

        if ($anchorBlocked) {
            $this->deny(self::REASON_ESCALATION, '不能授予超过操作者自身范围的锚点。');
        }

        $this->deny(self::REASON_ESCALATION, '不能授予超过操作者自身范围的锚点。');
    }

    /**
     * Backwards-compatible 4-argument entry point.
     */
    public function assertNoPrivilegeEscalation(
        int $actorUserId,
        string $capabilityCode,
        string $anchorType,
        string $fieldProfileMax,
        ?int $anchorId = null,
        ?string $validFrom = null,
        ?string $validTo = null,
        string $anchorMode = 'FIXED',
    ): void {
        $this->assertGrantWithinActorCeiling(
            $actorUserId,
            $capabilityCode,
            $anchorType,
            $fieldProfileMax,
            $anchorId,
            $validFrom,
            $validTo,
            $anchorMode,
        );
    }

    /**
     * @param  list<array<string, mixed>>  $grants
     */
    public function assertRoleGrantListAllowed(int $actorUserId, array $grants): void
    {
        foreach ($grants as $grant) {
            $mode = strtoupper((string) ($grant['anchor_mode'] ?? 'FIXED'));
            $anchorId = isset($grant['anchor_id']) && (int) $grant['anchor_id'] > 0
                ? (int) $grant['anchor_id']
                : null;

            $this->assertGrantWithinActorCeiling(
                $actorUserId,
                (string) ($grant['capability'] ?? $grant['capability_code'] ?? ''),
                (string) ($grant['anchor_type'] ?? ''),
                (string) ($grant['field_profile'] ?? ''),
                $anchorId,
                isset($grant['valid_from']) ? (string) $grant['valid_from'] : null,
                isset($grant['valid_to']) ? (string) $grant['valid_to'] : null,
                $mode,
            );
        }
    }

    public function assertRoleAssignmentAllowed(int $actorUserId, string $roleCode): void
    {
        $roleCode = strtoupper(trim($roleCode));

        $this->assertRoleGrantAllowed($actorUserId, $roleCode);

        $grants = RoleCapability::query()
            ->where('role_code', $roleCode)
            ->orderBy('capability_code')
            ->get()
            ->map(static fn (RoleCapability $grant): array => [
                'capability' => (string) $grant->capability_code,
                'anchor_type' => (string) $grant->anchor_type,
                'anchor_id' => $grant->anchor_id,
                'anchor_mode' => (string) $grant->anchor_mode,
                'anchor_key' => (string) $grant->anchor_key,
                'field_profile' => (string) $grant->field_profile,
            ])
            ->all();

        if ($grants === []) {
            return;
        }

        $this->assertRoleGrantListAllowed($actorUserId, $grants);
    }

    /**
     * @param  array<string, array{type: string|AnchorType, id: int|null, assigned_case?: bool}>  $resolvedAnchorsByParameterKey
     */
    public function assertRoleAssignmentWithinActorCeiling(
        int $actorUserId,
        string $roleCode,
        array $resolvedAnchorsByParameterKey,
        ?string $validFrom = null,
        ?string $validTo = null,
    ): void {
        $roleCode = strtoupper(trim($roleCode));
        $this->assertRoleGrantAllowed($actorUserId, $roleCode);

        $grants = RoleCapability::query()
            ->where('role_code', $roleCode)
            ->orderBy('id')
            ->get();

        foreach ($grants as $grant) {
            $mode = strtoupper((string) ($grant->anchor_mode ?: 'FIXED'));
            $parameterKey = (string) $grant->anchor_key;

            if ($mode === 'BINDING') {
                $selected = $resolvedAnchorsByParameterKey[$parameterKey] ?? null;

                if (! is_array($selected)) {
                    throw new ValidationException(
                        ['binding_anchors.'.$parameterKey => ['This role requires an anchor for '.$parameterKey.'.']],
                        'The given data was invalid.',
                        ['reason' => 'ROLE_ANCHOR_REQUIRED', 'parameter_key' => $parameterKey],
                    );
                }

                $selectedType = $selected['type'] instanceof AnchorType
                    ? $selected['type']
                    : AnchorType::tryFrom(strtoupper((string) ($selected['type'] ?? '')));
                $selectedId = isset($selected['id']) ? (int) $selected['id'] : null;
                $assignedCase = ($selected['assigned_case'] ?? false)
                    && $selectedId === null
                    && AssignedCaseAuthority::allowsParameter($grant);

                if ($selectedType === null
                    || $selectedType->value !== strtoupper((string) $grant->anchor_type)
                    || (! $assignedCase && $selectedType->requiresAnchorId() && ($selectedId === null || $selectedId < 1))) {
                    throw new ValidationException(
                        ['binding_anchors.'.$parameterKey => ['The selected anchor does not match the role parameter.']],
                        'The given data was invalid.',
                        ['reason' => 'ROLE_ANCHOR_INVALID', 'parameter_key' => $parameterKey],
                    );
                }

                $this->assertGrantWithinActorCeiling(
                    $actorUserId,
                    (string) $grant->capability_code,
                    $selectedType->value,
                    (string) $grant->field_profile,
                    $selectedId,
                    $validFrom,
                    $validTo,
                    $assignedCase ? 'BINDING' : 'FIXED',
                );

                continue;
            }

            $this->assertGrantWithinActorCeiling(
                $actorUserId,
                (string) $grant->capability_code,
                (string) $grant->anchor_type,
                (string) $grant->field_profile,
                $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                $validFrom,
                $validTo,
                'FIXED',
            );
        }
    }

    public function assertRoleGrantAllowed(int $actorUserId, string $roleCode): void
    {
        if (strtoupper(trim($roleCode)) !== 'SUPER_ADMIN') {
            return;
        }

        if (! $this->isSuperAdmin($actorUserId)) {
            $this->deny(self::REASON_SUPER_ADMIN, '只有现有超级管理员可以授予超级管理员角色。');
        }
    }

    public function isEnabledRoleManager(int $userId): bool
    {
        $user = User::query()->whereKey($userId)->first();

        if (! $user instanceof User || ! $user->isActive()) {
            return false;
        }

        return BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', $userId)
                ->where('auth_version', (int) $user->auth_version)
                ->where('anchor_type', AnchorType::COMPANY->value)
                ->whereNull('anchor_id')
                ->whereIn('capability_code', self::ADMIN_CAPABILITIES),
            $this->clock->now()->utc()->toDateString(),
        )->exists();
    }

    public function isSuperAdmin(int $userId): bool
    {
        $user = User::query()->whereKey($userId)->first();

        return $user instanceof User && $this->isUsableSuperAdmin($user);
    }

    public function otherEnabledAdminCount(int $exceptUserId): int
    {
        return $this->countUsableSuperAdmins($exceptUserId);
    }

    /**
     * @param  list<int>  $ignoringUserRoleIds
     */
    private function isUsableSuperAdmin(User $user, array $ignoringUserRoleIds = []): bool
    {
        if (! $user->isActive()) {
            return false;
        }

        $ignoring = array_fill_keys(array_map(static fn (mixed $id): int => (int) $id, $ignoringUserRoleIds), true);
        $activeRoleIds = array_values(array_filter(
            $this->activeSuperAdminRoleIds($user),
            static fn (int $id): bool => ! isset($ignoring[$id]),
        ));

        if ($activeRoleIds === []) {
            return false;
        }

        return $this->effectiveWildcard($user, $ignoring) !== null;
    }

    /**
     * @return list<int>
     */
    private function activeSuperAdminRoleIds(User $user): array
    {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($utcDate);

        return UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->where('auth_version', (int) $user->auth_version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', $nextDayStart)
            ->where(static fn ($query): mixed => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>=', $nextDayStart))
            ->whereHas('role', static fn ($query): mixed => $query
                ->where(static fn ($role): mixed => $role
                    ->where('kind', 'PROTECTED')
                    ->orWhere('code', 'SUPER_ADMIN'))
                ->where('status', 'ACTIVE')
                ->where(static fn ($role): mixed => BindingValidity::whereRoleActiveOn($role, $utcDate)))
            ->orderBy('id')
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
    }

    /**
     * @param  array<int, true>  $ignoringUserRoleIds
     */
    /**
     * @param  array<int, true>  $ignoringUserRoleIds
     * @param  array<int, true>  $ignoringBindingIds
     */
    private function effectiveWildcard(
        User $user,
        array $ignoringUserRoleIds = [],
        array $ignoringBindingIds = [],
    ): ?AuthorityBinding {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $activeRoles = $this->activeSuperAdminRoles($user, $ignoringUserRoleIds);
        $activeRoleKeys = [];
        $activeRolePurposes = [];

        foreach ($activeRoles as $role) {
            $key = (string) $role->binding_key;

            if ($key !== '') {
                $activeRoleKeys[$key] = true;
            }

            $activeRolePurposes[RoleAuthoritySource::purposeCode((string) $role->role_code)] = true;
        }

        $bindings = BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', (int) $user->auth_version)
                ->where('capability_code', CapabilityWildcard::WILDCARD)
                ->where('anchor_type', AnchorType::COMPANY->value)
                ->whereNull('anchor_id')
                ->orderBy('id'),
            $utcDate,
        )->get();

        foreach ($bindings as $binding) {
            if (isset($ignoringBindingIds[(int) $binding->id])) {
                continue;
            }

            $sourceKey = (string) $binding->source_binding_key;

            if (strtoupper((string) $binding->source_type) === 'ROLE') {
                if ($sourceKey === '') {
                    // An empty source key has no assignment identity. Accept
                    // it only when its purpose names a currently active
                    // PROTECTED/SUPER_ADMIN assignment.
                    if (! isset($activeRolePurposes[(string) $binding->purpose_code])) {
                        continue;
                    }
                } elseif (! isset($activeRoleKeys[$sourceKey])) {
                    continue;
                }
            }

            return $binding;
        }

        return null;
    }

    /**
     * @param  array<int, true>  $ignoringUserRoleIds
     * @return Collection<int, UserRole>
     */
    private function activeSuperAdminRoles(User $user, array $ignoringUserRoleIds = []): Collection
    {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($utcDate);

        return UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', (int) $user->auth_version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', $nextDayStart)
            ->where(static fn ($query): mixed => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>=', $nextDayStart))
            ->whereHas('role', static fn ($query): mixed => $query
                ->where(static fn ($role): mixed => $role
                    ->where('kind', 'PROTECTED')
                    ->orWhere('code', 'SUPER_ADMIN'))
                ->where('status', 'ACTIVE')
                ->where(static fn ($role): mixed => BindingValidity::whereRoleActiveOn($role, $utcDate)))
            ->whereNotIn('id', array_keys($ignoringUserRoleIds))
            ->orderBy('id')
            ->get();
    }

    private function countUsableSuperAdmins(int $exceptUserId): int
    {
        $candidateIds = UserRole::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->distinct()
            ->orderBy('user_id')
            ->pluck('user_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->filter(static fn (int $id): bool => $id !== $exceptUserId)
            ->values()
            ->all();

        if ($candidateIds === []) {
            return 0;
        }

        $users = User::query()
            ->whereIn('id', $candidateIds)
            ->where('status', User::STATUS_ACTIVE)
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        $count = 0;

        foreach ($users as $candidate) {
            if ($this->isUsableSuperAdmin($candidate)) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * @return Collection<int, AuthorityBinding>
     */
    private function effectiveGrants(int $userId): Collection
    {
        $user = User::query()->whereKey($userId)->first();

        if (! $user instanceof User || ! $user->isActive()) {
            return collect();
        }

        return BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', $userId)
                ->where('auth_version', (int) $user->auth_version)
                ->whereIn('anchor_type', array_map(static fn (AnchorType $type): string => $type->value, AnchorType::cases()))
                ->orderBy('id'),
            $this->clock->now()->utc()->toDateString(),
        )->get();
    }

    private function bindingActive(AuthorityBinding $binding): bool
    {
        return BindingValidity::isActiveOn(
            $binding->valid_from->format('Y-m-d H:i:s'),
            $binding->valid_to?->format('Y-m-d H:i:s'),
            $this->clock->now()->utc()->toDateString(),
        );
    }

    private function targetAnchorShapeValid(AnchorType $anchor, ?int $anchorId): bool
    {
        return $anchor->requiresAnchorId()
            ? $anchorId !== null && $anchorId > 0
            : $anchorId === null || $anchorId === 0;
    }

    /**
     * @return array{0: CarbonImmutable|null, 1: CarbonImmutable|null}
     */
    private function targetValidity(?string $validFrom, ?string $validTo): array
    {
        $from = $validFrom === null || $validFrom === ''
            ? null
            : CarbonImmutable::parse($validFrom, 'UTC');
        $to = $validTo === null || $validTo === ''
            ? null
            : CarbonImmutable::parse($validTo, 'UTC');

        if ($from !== null && $to !== null && $to->lessThanOrEqualTo($from)) {
            $this->deny(self::REASON_ESCALATION, 'The target authorization validity window is invalid.');
        }

        return [$from, $to];
    }

    private function holderCoversValidity(
        AuthorityBinding $holder,
        ?CarbonImmutable $targetFrom,
        ?CarbonImmutable $targetTo,
    ): bool {
        if ($targetFrom === null && $targetTo === null) {
            return true;
        }

        // An open-ended target has no upper bound, so only an open-ended
        // holder can cover it; a bounded holder would silently shorten it.
        if ($targetTo === null) {
            return $holder->valid_to === null;
        }

        if ($targetFrom === null) {
            return false;
        }

        $holderTo = $holder->valid_to === null
            ? null
            : CarbonImmutable::parse((string) $holder->valid_to);

        return $targetFrom->greaterThanOrEqualTo(CarbonImmutable::parse((string) $holder->valid_from))
            && ($holderTo === null || $targetTo->lessThanOrEqualTo($holderTo));
    }

    private function typeCovers(AuthorityBinding $holder, AnchorType $target): bool
    {
        $held = AnchorType::tryFrom(strtoupper((string) $holder->anchor_type));

        if ($held === null) {
            return false;
        }

        return match ($held) {
            AnchorType::COMPANY => true,
            AnchorType::ORG_SUBTREE => in_array($target, [AnchorType::ORG_SUBTREE, AnchorType::ORG_UNIT], true),
            AnchorType::ORG_UNIT => $target === AnchorType::ORG_UNIT,
            AnchorType::MANAGED => in_array($target, [AnchorType::MANAGED, AnchorType::SELF], true),
            AnchorType::PAYROLL_RUN => $target === AnchorType::PAYROLL_RUN,
            AnchorType::CASE => false,
            AnchorType::SELF => $target === AnchorType::SELF,
        };
    }

    private function deny(string $reason, string $message): never
    {
        throw new AdminProtectionException($reason, $message);
    }
}
