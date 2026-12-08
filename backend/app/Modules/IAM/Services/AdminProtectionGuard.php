<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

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

            if (! $this->isUsableSuperAdmin($user, currentRead: true)) {
                return;
            }

            if ($operation === 'ROLE_REVOKE' || $operation === 'ROLE_REMOVAL' || $removing !== []) {
                $liveRoleIds = $this->activeSuperAdminRoles($user, currentRead: true)
                    ->pluck('id')->map(static fn (mixed $id): int => (int) $id)->all();
                $removedLiveIds = array_values(array_intersect(
                    $liveRoleIds,
                    array_map(static fn (mixed $id): int => (int) $id, $removing),
                ));

                if ($removedLiveIds === []) {
                    return;
                }

                if ($this->isUsableSuperAdmin($user, $removedLiveIds, currentRead: true)) {
                    return;
                }

                if ($this->countUsableSuperAdmins((int) $user->id, currentRead: true) > 0) {
                    return;
                }

                $field = $actorUserId === $userId ? 'role_code' : 'roles';

                throw new ValidationException(
                    [$field => ['不能撤销最后一名可登录的超级管理员角色。']],
                    '不能撤销最后一名可登录的超级管理员角色。',
                    ['reason' => self::REASON_LAST_ADMIN],
                );
            }

            if ($this->countUsableSuperAdmins((int) $user->id, currentRead: true) > 0) {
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

            if (! $this->isUsableSuperAdmin($user, currentRead: true)
                || (int) $binding->auth_version !== (int) $user->auth_version
                || strtoupper((string) $binding->anchor_type) !== AnchorType::COMPANY->value
                || $binding->anchor_id !== null
                || ! $this->bindingActive($binding)) {
                return;
            }

            if ($this->effectiveWildcard($user, [], [(int) $binding->id => true], currentRead: true) !== null) {
                return;
            }

            if ($this->countUsableSuperAdmins((int) $user->id, currentRead: true) > 0) {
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

        if ($anchor === null || $profile === null || ! in_array($mode, ['FIXED', 'DYNAMIC'], true)) {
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

        if ($mode === 'DYNAMIC' && (! $anchor->requiresAnchorId() || $anchorId !== null)) {
            throw new ValidationException(
                ['anchor_id' => ['A DYNAMIC grant must be resolved from membership and cannot carry an id.']],
                'The given data was invalid.',
                ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
            );
        }

        if (CapabilityWildcard::is($capabilityCode) && ! $this->isSuperAdmin($actorUserId)) {
            $this->deny(self::REASON_ESCALATION, '只有现有超级管理员可以授予通配符权限。');
        }

        [$targetFrom, $targetTo] = $this->targetValidity($validFrom, $validTo);
        $coverage = $this->coverageFor(
            actorUserId: $actorUserId,
            capabilityCode: $capabilityCode,
            anchor: $anchor,
            profile: $profile,
            anchorMode: $mode,
            anchorId: $anchorId,
            targetFrom: $targetFrom,
            targetTo: $targetTo,
        );

        if ($coverage['covered']) {
            return;
        }

        $reason = (string) $coverage['reason'];

        if ($reason === 'CAPABILITY_NOT_HELD' || $reason === 'NO_EFFECTIVE_GRANTS') {
            $this->deny(self::REASON_ESCALATION, '不能授予操作者自身不具备的能力。');
        }

        if ($reason === 'FIELD_PROFILE_NOT_COVERED') {
            $this->deny(self::REASON_ESCALATION, '不能授予超过操作者自身字段权限的字段档位。');
        }

        if ($reason === 'VALIDITY_NOT_COVERED') {
            $this->deny(self::REASON_ESCALATION, '授权有效期不能超过操作者自身的授权有效期。');
        }

        $this->deny(self::REASON_ESCALATION, '不能授予超过操作者自身范围的锚点。');
    }

    /**
     * Read-only ceiling calculation used by both write validation and the
     * assignable-validity projection.
     *
     * @return array{covered:bool,max_valid_to:CarbonImmutable|null,reason:string|null}
     */
    public function coverageFor(
        int $actorUserId,
        string $capabilityCode,
        AnchorType $anchor,
        FieldProfile $profile,
        string $anchorMode,
        ?int $anchorId,
        ?CarbonImmutable $targetFrom,
        ?CarbonImmutable $targetTo,
        bool $ceilingOnly = false,
    ): array {
        return $this->coverageForBatch(
            actorUserId: $actorUserId,
            targets: [[
                'capability_code' => $capabilityCode,
                'anchor_type' => $anchor,
                'field_profile' => $profile,
                'anchor_mode' => $anchorMode,
                'anchor_id' => $anchorId,
            ]],
            targetFrom: $targetFrom,
            targetTo: $targetTo,
            ceilingOnly: $ceilingOnly,
        )[0];
    }

    /**
     * Read-only ceiling calculation for many target grants. The actor, their
     * effective bindings and anchor facts are loaded once per call; every
     * target is still evaluated independently against the same rules.
     *
     * @param  list<array{
     *     capability_code: string,
     *     anchor_type: AnchorType,
     *     field_profile: FieldProfile,
     *     anchor_mode: string,
     *     anchor_id: int|null
     * }>  $targets
     * @return list<array{covered:bool,max_valid_to:CarbonImmutable|null,reason:string|null}>
     */
    public function coverageForBatch(
        int $actorUserId,
        array $targets,
        ?CarbonImmutable $targetFrom,
        ?CarbonImmutable $targetTo = null,
        bool $ceilingOnly = false,
    ): array {
        /** @var User|null $actor */
        $actor = User::query()->whereKey($actorUserId)->first();
        $grants = $actor instanceof User ? $this->effectiveGrantsFor($actor) : collect();

        if (! $actor instanceof User || $grants->isEmpty()) {
            return array_map(
                static fn (): array => ['covered' => false, 'max_valid_to' => null, 'reason' => 'NO_EFFECTIVE_GRANTS'],
                $targets,
            );
        }

        $results = [];
        $anchorQueries = [];
        $anchorTargets = [];

        foreach ($targets as $index => $target) {
            $matching = $grants->filter(
                static fn (AuthorityBinding $grant): bool => CapabilityWildcard::is((string) $grant->capability_code)
                    || (string) $grant->capability_code === $target['capability_code'],
            );

            if ($matching->isEmpty()) {
                $results[$index] = ['covered' => false, 'max_valid_to' => null, 'reason' => 'CAPABILITY_NOT_HELD'];

                continue;
            }

            $profileBlocked = false;
            $anchorBlocked = false;
            $validityBlocked = false;
            $eligible = [];

            foreach ($matching as $holder) {
                $holderProfile = FieldProfile::tryFrom((string) $holder->field_profile);

                if ($holderProfile === null || $target['field_profile']->rank() > $holderProfile->rank()) {
                    $profileBlocked = true;

                    continue;
                }

                if ($targetFrom !== null
                    && $targetFrom->lessThan(CarbonImmutable::instance($holder->valid_from)->utc()->startOfDay())) {
                    $validityBlocked = true;

                    continue;
                }

                if ($target['anchor_mode'] === 'DYNAMIC') {
                    if (! $this->typeCovers($holder, $target['anchor_type'])) {
                        $anchorBlocked = true;

                        continue;
                    }
                } else {
                    $anchorTargets[$index][] = $holder;
                }

                if (! $ceilingOnly && ! $this->holderCoversValidity($holder, $targetFrom, $targetTo)) {
                    $validityBlocked = true;

                    continue;
                }

                $eligible[] = $holder;
            }

            $results[$index] = [
                'profileBlocked' => $profileBlocked,
                'anchorBlocked' => $anchorBlocked,
                'validityBlocked' => $validityBlocked,
                'eligible' => $eligible,
            ];
        }

        $fixedQueries = [];
        foreach ($anchorTargets as $index => $holders) {
            foreach ($holders as $holder) {
                $fixedQueries[] = [
                    'index' => $index,
                    'held' => $holder,
                    'target_type' => $targets[$index]['anchor_type'],
                    'target_id' => $targets[$index]['anchor_id'],
                ];
            }
        }

        if ($fixedQueries !== []) {
            $anchorCoverage = $this->anchorCoverage->coversMany(
                principal: $actor,
                queries: array_map(static fn (array $query): array => [
                    'held' => $query['held'],
                    'target_type' => $query['target_type'],
                    'target_id' => $query['target_id'],
                ], $fixedQueries),
            );
            foreach ($anchorCoverage as $position => $covered) {
                $index = $fixedQueries[$position]['index'];
                $holder = $fixedQueries[$position]['held'];
                if (! $covered) {
                    $results[$index]['anchorBlocked'] = true;
                    $results[$index]['eligible'] = array_values(array_filter(
                        $results[$index]['eligible'],
                        static fn (AuthorityBinding $eligible): bool => (int) $eligible->id !== (int) $holder->id,
                    ));
                }
            }
        }

        return array_map(static function (array $result): array {
            if (array_key_exists('covered', $result)) {
                return $result;
            }

            $maxTo = null;
            $unbounded = false;

            foreach ($result['eligible'] as $holder) {
                $holderTo = $holder->valid_to instanceof \DateTimeInterface
                    ? CarbonImmutable::instance($holder->valid_to)->utc()
                    : null;

                if ($holderTo === null) {
                    $unbounded = true;
                } elseif ($maxTo === null || $holderTo->greaterThan($maxTo)) {
                    $maxTo = $holderTo;
                }
            }

            if ($maxTo !== null || $unbounded) {
                return ['covered' => true, 'max_valid_to' => $unbounded ? null : $maxTo, 'reason' => null];
            }

            return [
                'covered' => false,
                'max_valid_to' => null,
                'reason' => $result['profileBlocked'] ? 'FIELD_PROFILE_NOT_COVERED'
                    : ($result['validityBlocked'] ? 'VALIDITY_NOT_COVERED'
                    : ($result['anchorBlocked'] ? 'ANCHOR_NOT_COVERED' : self::REASON_ESCALATION)),
            ];
        }, $results);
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
    /**
     * The scope of an assigned role lives on the role definition, so the
     * ceiling is checked against the role's own grants. Nothing about the
     * assignment request can widen or narrow it.
     */
    public function assertRoleAssignmentWithinActorCeiling(
        int $actorUserId,
        string $roleCode,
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

            $this->assertGrantWithinActorCeiling(
                $actorUserId,
                (string) $grant->capability_code,
                (string) $grant->anchor_type,
                (string) $grant->field_profile,
                $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                $validFrom,
                $validTo,
                $mode === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED',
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
    private function isUsableSuperAdmin(User $user, array $ignoringUserRoleIds = [], bool $currentRead = false): bool
    {
        if (! $user->isActive()) {
            return false;
        }

        $ignoring = array_fill_keys(array_map(static fn (mixed $id): int => (int) $id, $ignoringUserRoleIds), true);
        $activeRoles = $this->activeSuperAdminRoles($user, $ignoring, $currentRead);
        if ($activeRoles->isEmpty()) {
            return false;
        }

        return $this->effectiveWildcard($user, $ignoring, currentRead: $currentRead) !== null;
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
        bool $currentRead = false,
    ): ?AuthorityBinding {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $activeRoles = $this->activeSuperAdminRoles($user, $ignoringUserRoleIds, $currentRead);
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
                ->orderBy('id')
                ->when($currentRead, static fn ($query) => $query->lockForUpdate()),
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
    private function activeSuperAdminRoles(User $user, array $ignoringUserRoleIds = [], bool $currentRead = false): Collection
    {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($utcDate);

        $query = UserRole::query()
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
            ->orderBy('id');

        return $query->when($currentRead, static fn ($query) => $query->lockForUpdate())->get();
    }

    private function countUsableSuperAdmins(int $exceptUserId, bool $currentRead = false): int
    {
        $candidateIds = UserRole::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->distinct()
            ->orderBy('user_id')
            ->when($currentRead, static fn ($query) => $query->lockForUpdate())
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
            if ($this->isUsableSuperAdmin($candidate, currentRead: $currentRead)) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * @return Collection<int, AuthorityBinding>
     */
    private function effectiveGrantsFor(User $user): Collection
    {
        if (! $user->isActive()) {
            return collect();
        }

        return BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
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

        if ($targetFrom === null || $targetFrom->lessThan($holder->valid_from)) {
            return false;
        }

        if ($targetTo === null) {
            return $holder->valid_to === null;
        }

        return $holder->valid_to === null
            || $targetTo->lessThanOrEqualTo($holder->valid_to);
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
