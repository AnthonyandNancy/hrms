<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Contracts\PeopleWorkspaceDirectory;
use App\Shared\Authorization\BindingDateRange;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\SodRules;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Transactional owner for complete user role-binding replacement.
 * All candidate bindings are validated before any mutation, then the shared
 * role planner/materializer rebuilds authority once and snapshots replay once.
 */
final class UserRoleBindingService
{
    public function __construct(
        private readonly CatalogPublicationLock $catalogLock,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly AuthorizationMaterializer $materializer,
        private readonly SessionManager $sessions,
        private readonly PeopleDirectory $people,
        private readonly PeopleWorkspaceDirectory $workspaceProfiles,
        private readonly CompanyBusinessDate $businessDates,
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
        private readonly SecurityEventService $events,
    ) {}

    /** @return array{user:array{id:int,username:string,display_name:string},expected_version:int,catalog_version:int,current:list<array<string,mixed>>,history:list<array<string,mixed>>} */
    public function list(User $user): array
    {
        $today = $this->clock->now()->utc()->toDateString();
        $all = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->with(['role'])
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();
        $current = [];
        $history = [];

        foreach ($all as $binding) {
            $row = $this->bindingPayload($binding);
            $roleExpiry = $binding->role?->expires_at instanceof CarbonInterface
                ? $binding->role->expires_at->utc()->toDateString()
                : null;
            $isCurrent = (int) $binding->auth_version === (int) $user->auth_version
                && (string) $binding->state === 'ACTIVE'
                && $binding->revoked_at === null
                && BindingValidity::isActiveOn(
                    CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateString(),
                    $binding->valid_to === null
                        ? null
                        : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateString(),
                    $today,
                )
                && $binding->role !== null
                && (string) $binding->role->status === 'ACTIVE'
                && ($roleExpiry === null || $roleExpiry > $today);

            if ($isCurrent) {
                $current[] = $row;
            } else {
                $history[] = $row;
            }
        }

        return [
            'user' => [
                'id' => (int) $user->id,
                'username' => (string) $user->username,
                'display_name' => $this->displayName($user),
            ],
            'expected_version' => (int) $user->row_version,
            'catalog_version' => $this->catalogVersion(),
            'current' => $current,
            'history' => $history,
        ];
    }

    /**
     * @param  list<array<string,mixed>>  $bindings
     * @return array{user_id:int,auth_version:int,row_version:int,catalog_version:int,bindings:list<array<string,mixed>>,warnings:list<array{pair:array{0:string,1:string},kind:string}>}
     */
    public function replace(
        int $userId,
        int $expectedVersion,
        int $catalogVersion,
        array $bindings,
        string $reason,
        int $actorUserId,
        Request $request,
        bool $acknowledgeSodRisk = false,
    ): array {
        return $this->catalogLock->run(fn (): array => DB::transaction(function () use (
            $userId,
            $expectedVersion,
            $catalogVersion,
            $bindings,
            $reason,
            $actorUserId,
            $request,
            $acknowledgeSodRisk,
        ): array {
            $this->assertCatalogVersion($catalogVersion);
            $roleCodes = $this->roleCodesForReplacement($userId, $bindings);
            $lockedRoles = $this->lockRoles($roleCodes);
            $user = User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();
            $this->assertUserVersion($user, $expectedVersion);
            $current = $this->lockCurrentBindings($user, $roleCodes, $lockedRoles);

            return $this->applyReplacement($user, $expectedVersion, $catalogVersion, $bindings, $reason, $actorUserId, $request, $acknowledgeSodRisk, $current, $lockedRoles);
        }, 3));
    }

    /**
     * @param  list<array<string,mixed>>  $bindings
     * @param  Collection<int, UserRole>  $allCurrentRows
     * @param  Collection<string, Role>  $lockedRoles
     * @return array{user_id:int,auth_version:int,row_version:int,catalog_version:int,bindings:list<array<string,mixed>>,warnings:list<array{pair:array{0:string,1:string},kind:string}>}
     */
    private function applyReplacement(
        User $user,
        int $expectedVersion,
        int $catalogVersion,
        array $bindings,
        string $reason,
        int $actorUserId,
        Request $request,
        bool $acknowledgeSodRisk,
        Collection $allCurrentRows,
        Collection $lockedRoles,
    ): array {
        $userId = (int) $user->id;
        $writableCurrent = $allCurrentRows->filter(fn (UserRole $row): bool => $this->isCurrentWritableBinding($row))->values();
        $candidates = $this->validateCandidates($user, $writableCurrent, $allCurrentRows, $bindings, $actorUserId, $lockedRoles);
        $this->assertLastSuperAdminPreserved($user, $writableCurrent, $candidates, $actorUserId);
        $sodRisks = $this->replacementSodRisks($user, $allCurrentRows, $writableCurrent, $candidates);
        if ($sodRisks !== [] && ! $acknowledgeSodRisk) {
            throw new ValidationException(
                ['acknowledge_sod_risk' => ['This replacement creates a separation-of-duties risk. Confirm to proceed.']],
                'The given data was invalid.',
                ['reason' => 'SOD_RISK_NOT_ACKNOWLEDGED', 'risks' => $sodRisks],
            );
        }

        $before = $this->bindingPayloads($allCurrentRows);
        $now = $this->clock->now();
        $activeByKey = $writableCurrent->keyBy(static fn (UserRole $row): string => (string) $row->binding_key);

        foreach ($candidates as $candidate) {
            $key = $candidate['binding_id'] ?? (string) Str::ulid();
            /** @var UserRole|null $existing */
            $existing = $activeByKey->get($key);

            if ($existing !== null) {
                $existing->forceFill([
                    'role_code' => $candidate['role_code'],
                    'valid_from' => $candidate['valid_from'],
                    'valid_to' => $candidate['valid_to'],
                    'reason' => $reason,
                    'row_version' => (int) $existing->row_version + 1,
                ])->save();
                $roleBinding = $existing;
            } else {
                $roleBinding = UserRole::query()->create([
                    'binding_key' => $key,
                    'user_id' => $userId,
                    'role_code' => $candidate['role_code'],
                    'valid_from' => $candidate['valid_from'],
                    'valid_to' => $candidate['valid_to'],
                    'granted_by' => $actorUserId,
                    'reason' => $reason,
                    'auth_version' => (int) $user->auth_version,
                    'state' => 'ACTIVE',
                    'row_version' => 1,
                    'created_at' => $now,
                ]);
            }

            unset($activeByKey[$key]);
        }

        foreach ($activeByKey as $removed) {
            $removed->forceFill([
                'state' => 'REVOKED',
                'revoked_at' => $now,
                'revoked_by' => $actorUserId,
                'row_version' => (int) $removed->row_version + 1,
                'updated_at' => $now,
            ])->save();
        }

        $user->forceFill(['row_version' => (int) $user->row_version + 1])->save();
        $this->materializer->rebuildForUser($user, 'iam.user.role-bindings.replaced', true);
        $this->sessions->revokeAllForUser($userId);
        $user->refresh();
        $after = $this->bindingPayloads(UserRole::query()
            ->where('user_id', $userId)
            ->where('auth_version', (int) $user->auth_version)
            ->with(['role'])
            ->orderBy('id')
            ->get());

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'iam.user.role-bindings.replaced',
            aggregateType: 'user',
            aggregateId: $userId,
            before: ['bindings' => $before],
            after: ['bindings' => $after],
            metadata: [
                'reason' => $reason,
                'expected_version' => $expectedVersion,
                'catalog_version' => $catalogVersion,
            ],
        );
        $this->events->record($actorUserId, 'role.bindings.replaced', 'SUCCESS', [
            'target_user_id' => $userId,
            'reason' => $reason,
        ], $request);
        if ($sodRisks !== []) {
            $this->events->record($actorUserId, 'security.sod_risk_accepted', 'SUCCESS', [
                'target_user_id' => $userId,
                'reason' => $reason,
                'risks' => $sodRisks,
            ], $request);
        }

        return [
            'user_id' => $userId,
            'auth_version' => (int) $user->auth_version,
            'row_version' => (int) $user->row_version,
            'catalog_version' => $catalogVersion,
            'bindings' => $after,
            'warnings' => $sodRisks,
        ];
    }

    /**
     * @return array{role_code:string,expected_role_version:int,catalog_version:int,current:list<array<string,mixed>>,history:list<array<string,mixed>>}
     */
    public function membersForRole(string $roleCode): array
    {
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();
        if (! $role instanceof Role) {
            throw new NotFoundOrForbiddenException;
        }

        $today = $this->clock->now()->utc()->toDateString();
        $roleExpiry = $role->expires_at instanceof CarbonInterface
            ? $role->expires_at->utc()->toDateString()
            : null;
        $current = [];
        $history = [];

        foreach (UserRole::query()
            ->where('role_code', (string) $role->code)
            ->with(['user'])
            ->orderBy('user_id')
            ->orderBy('id')
            ->get() as $binding) {
            $user = $binding->user;
            $row = $this->bindingPayload($binding);
            $row['user_id'] = $user === null ? (int) $binding->user_id : (int) $user->id;
            $row['username'] = $user === null ? '' : (string) $user->username;
            $row['display_name'] = $user === null ? (string) $binding->user_id : $this->displayName($user);
            $row['user_auth_version'] = $user === null ? null : (int) $user->auth_version;
            $isCurrent = $user instanceof User
                && (int) $binding->auth_version === (int) $user->auth_version
                && (string) $binding->state === 'ACTIVE'
                && $binding->revoked_at === null
                && BindingValidity::isActiveOn(
                    CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateString(),
                    $binding->valid_to === null
                        ? null
                        : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateString(),
                    $today,
                )
                && (string) $role->status === 'ACTIVE'
                && ($roleExpiry === null || $roleExpiry > $today);

            if ($isCurrent) {
                $current[] = $row;
            } else {
                $history[] = $row;
            }
        }

        return [
            'role_code' => (string) $role->code,
            'expected_role_version' => (int) $role->version,
            'catalog_version' => $this->catalogVersion(),
            'current' => $current,
            'history' => $history,
        ];
    }

    /**
     * @param  list<array<string,mixed>>  $changes
     * @return array{role_code:string,expected_role_version:int,affected_user_ids:list<int>,results:list<array<string,mixed>>}
     */
    public function replaceMembers(
        string $roleCode,
        int $expectedRoleVersion,
        int $catalogVersion,
        array $changes,
        string $reason,
        int $actorUserId,
        Request $request,
        bool $acknowledgeSodRisk = false,
    ): array {
        $code = strtoupper(trim($roleCode));

        return $this->catalogLock->run(fn (): array => DB::transaction(function () use (
            $code,
            $expectedRoleVersion,
            $catalogVersion,
            $changes,
            $reason,
            $actorUserId,
            $request,
            $acknowledgeSodRisk,
        ): array {
            $this->assertCatalogVersion($catalogVersion);
            $userIds = array_values(array_unique(array_map(
                static fn (array $change): int => (int) ($change['user_id'] ?? 0),
                $changes,
            )));
            sort($userIds);
            $roleCodes = [$code];
            foreach ($userIds as $userId) {
                $roleCodes = [...$roleCodes, ...$this->roleCodesForReplacement($userId, [])];
            }
            $lockedRoles = $this->lockRoles(array_values(array_unique($roleCodes)));
            $role = $lockedRoles->get($code);
            if (! $role instanceof Role) {
                throw new NotFoundOrForbiddenException;
            }
            if ((int) $role->version !== $expectedRoleVersion) {
                throw new ConflictException('The role changed since its members were loaded.', [
                    'reason' => 'ROLE_VERSION_CONFLICT',
                    'expected_role_version' => $expectedRoleVersion,
                    'current_role_version' => (int) $role->version,
                ]);
            }

            /** @var Collection<int,User> $users */
            $users = User::query()
                ->whereIn('id', $userIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy(static fn (User $user): int => (int) $user->id);
            if ($users->count() !== count($userIds)) {
                throw new NotFoundOrForbiddenException;
            }

            /** @var array<int,array{user:User,expected_version:int,changes:list<array<string,mixed>>}> $grouped */
            $grouped = [];
            foreach ($changes as $change) {
                $userId = (int) ($change['user_id'] ?? 0);
                $user = $users->get($userId);
                if (! $user instanceof User) {
                    throw new NotFoundOrForbiddenException;
                }
                $expectedVersion = (int) ($change['expected_user_version'] ?? 0);
                if (isset($grouped[$userId]) && $grouped[$userId]['expected_version'] !== $expectedVersion) {
                    throw new ValidationException(
                        ['changes' => ['All changes for one user must use the same expected_user_version.']],
                        'The given data was invalid.',
                        ['reason' => 'USER_VERSION_CONFLICT'],
                    );
                }
                $grouped[$userId] ??= ['user' => $user, 'expected_version' => $expectedVersion, 'changes' => []];
                $grouped[$userId]['changes'][] = $change;
            }
            ksort($grouped);

            $affectedUserIds = [];
            $results = [];
            $currentByUser = [];
            foreach ($grouped as $userId => $group) {
                $this->assertUserVersion($group['user'], $group['expected_version']);
                $currentByUser[$userId] = $this->lockCurrentBindings($group['user'], $roleCodes, $lockedRoles);
            }
            foreach ($grouped as $userId => $group) {
                $writable = $currentByUser[$userId]
                    ->filter(fn (UserRole $row): bool => $this->isCurrentWritableBinding($row))
                    ->values();

                /** @var list<array<string,mixed>> $bindings */
                $bindings = $writable->map(fn (UserRole $row): array => [
                    'binding_id' => (string) $row->binding_key,
                    'role_code' => (string) $row->role_code,
                    'valid_from' => CarbonImmutable::parse((string) $row->valid_from)->utc()->toDateString(),
                    'valid_to' => $row->valid_to === null
                        ? null
                        : CarbonImmutable::parse((string) $row->valid_to)->utc()->toDateString(),
                ])->values()->all();

                foreach ($group['changes'] as $change) {
                    $operation = strtoupper((string) ($change['operation'] ?? ''));
                    $bindingId = isset($change['binding_id']) ? strtoupper(trim((string) $change['binding_id'])) : '';
                    $index = $bindingId === '' ? null : $this->bindingIndex($bindings, $bindingId);

                    if ($operation === 'REVOKE') {
                        if ($index === null || $bindings[$index]['role_code'] !== $code) {
                            throw new ValidationException(
                                ['changes' => ['The binding to revoke is not a current binding for this role.']],
                                'The given data was invalid.',
                                ['reason' => 'MEMBER_BINDING_NOT_CURRENT'],
                            );
                        }
                        array_splice($bindings, $index, 1);

                        continue;
                    }

                    $replacement = [
                        'role_code' => $code,
                        'valid_from' => (string) ($change['valid_from'] ?? ''),
                        'valid_to' => $change['valid_to'] ?? null,
                    ];
                    if ($index !== null) {
                        if ($bindings[$index]['role_code'] !== $code) {
                            throw new ValidationException(
                                ['changes' => ['The binding to update is not a current binding for this role.']],
                                'The given data was invalid.',
                                ['reason' => 'MEMBER_BINDING_NOT_CURRENT'],
                            );
                        }
                        $bindings[$index] = ['binding_id' => $bindingId, ...$replacement];

                        continue;
                    }
                    if ($bindingId !== '') {
                        throw new ValidationException(
                            ['changes' => ['The binding to update is not a current writable binding.']],
                            'The given data was invalid.',
                            ['reason' => 'MEMBER_BINDING_NOT_CURRENT'],
                        );
                    }

                    $bindings[] = $replacement;
                }

                $result = $this->applyReplacement(
                    user: $group['user'],
                    expectedVersion: (int) $group['expected_version'],
                    catalogVersion: $catalogVersion,
                    bindings: $bindings,
                    reason: $reason,
                    actorUserId: $actorUserId,
                    request: $request,
                    acknowledgeSodRisk: $acknowledgeSodRisk,
                    allCurrentRows: $currentByUser[$userId],
                    lockedRoles: $lockedRoles,
                );
                $affectedUserIds[] = $userId;
                $results[] = $result;
            }

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'iam.role.members.changed',
                aggregateType: 'role',
                aggregateId: $code,
                before: ['expected_role_version' => $expectedRoleVersion],
                after: ['affected_user_ids' => $affectedUserIds],
                metadata: ['reason' => $reason, 'catalog_version' => $catalogVersion],
            );

            return [
                'role_code' => $code,
                'expected_role_version' => $expectedRoleVersion,
                'affected_user_ids' => $affectedUserIds,
                'results' => $results,
            ];
        }, 3));
    }

    /**
     * @param  list<array<string,mixed>>  $bindings
     */
    private function bindingIndex(array $bindings, string $bindingId): ?int
    {
        foreach ($bindings as $index => $binding) {
            if (strtoupper((string) ($binding['binding_id'] ?? '')) === $bindingId) {
                return $index;
            }
        }

        return null;
    }

    /**
     * @param  Collection<int,UserRole>  $current
     * @param  Collection<int,UserRole>  $allCurrentRows
     * @param  list<array<string,mixed>>  $bindings
     * @param  Collection<string,Role>  $lockedRoles
     * @return list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null}>
     */
    private function validateCandidates(User $user, Collection $current, Collection $allCurrentRows, array $bindings, int $actorUserId, Collection $lockedRoles): array
    {
        $seenIds = [];
        $candidates = [];
        $now = $this->clock->now();
        $currentByKey = $current->keyBy(static fn (UserRole $row): string => (string) $row->binding_key);

        foreach ($bindings as $index => $raw) {
            if (! is_array($raw)) {
                throw new ValidationException(["bindings.{$index}" => ['Binding must be an object.']], 'The given data was invalid.', ['reason' => 'BINDING_INVALID']);
            }
            $bindingId = isset($raw['binding_id']) ? strtoupper(trim((string) $raw['binding_id'])) : null;
            if ($bindingId !== null && (! preg_match('/^[0-9A-HJKMNP-TV-Z]{26}$/', $bindingId) || isset($seenIds[$bindingId]) || ! $currentByKey->has($bindingId))) {
                throw new ValidationException(["bindings.{$index}.binding_id" => ['Binding id is invalid or does not belong to the current user.']], 'The given data was invalid.', ['reason' => 'BINDING_ID_INVALID']);
            }
            if ($bindingId !== null) {
                $seenIds[$bindingId] = true;
            }
            $roleCode = strtoupper(trim((string) ($raw['role_code'] ?? '')));
            $role = $lockedRoles->get($roleCode);
            $roleExpiryDate = $role?->expires_at instanceof CarbonInterface
                ? $role->expires_at->utc()->toDateString()
                : null;
            if (! $role instanceof Role
                || (string) $role->status !== 'ACTIVE'
                || ($roleExpiryDate !== null && $roleExpiryDate <= $now->utc()->toDateString())) {
                throw new ValidationException(["bindings.{$index}.role_code" => ['Role is missing, inactive, or expired.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
            $range = BindingDateRange::fromRequest(
                $raw['valid_from'] ?? null,
                array_key_exists('valid_to', $raw) ? $raw['valid_to'] : null,
            );
            $from = CarbonImmutable::parse($range->validFrom.' 00:00:00', 'UTC');
            $to = $range->validTo === null
                ? null
                : CarbonImmutable::parse($range->validTo.' 00:00:00', 'UTC');
            if ($roleExpiryDate !== null && $range->validFrom >= $roleExpiryDate) {
                throw new ValidationException(["bindings.{$index}.valid_from" => ['The role expires before this binding becomes effective.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
            if ($roleExpiryDate !== null && ($to === null || $to->toDateString() > $roleExpiryDate)) {
                $to = CarbonImmutable::parse($roleExpiryDate.' 00:00:00', 'UTC');
            }

            $existing = $bindingId === null ? null : $currentByKey->get($bindingId);
            $preserved = $existing instanceof UserRole
                && (string) $existing->role_code === $roleCode
                && CarbonImmutable::parse((string) $existing->valid_from)->utc()->toDateString() === $from->toDateString()
                && ($existing->valid_to === null
                    ? $to === null
                    : $to !== null && CarbonImmutable::parse((string) $existing->valid_to)->utc()->toDateString() === $to->toDateString());

            if (! $preserved) {
                $this->adminProtection->assertRoleAssignmentWithinActorCeiling(
                    $actorUserId,
                    $roleCode,
                    $from->format('Y-m-d H:i:s'),
                    $to?->format('Y-m-d H:i:s'),
                );
            }
            $candidates[] = [
                'binding_id' => $bindingId === null ? null : (string) $bindingId,
                'role_code' => $roleCode,
                'valid_from' => $from,
                'valid_to' => $to,
            ];
        }

        $scheduledRows = $allCurrentRows->filter(fn (UserRole $row): bool => ! $current->contains('id', (int) $row->id));
        $overlapSet = [...$candidates, ...$scheduledRows
            ->filter(fn (UserRole $row): bool => (string) $row->state === 'ACTIVE'
                && $row->revoked_at === null
                && $row->role instanceof Role
                && (string) $row->role->status === 'ACTIVE'
                && BindingValidity::isRoleActiveOn(
                    $row->role->expires_at,
                    CarbonImmutable::parse((string) $row->valid_from)->utc()->toDateString(),
                )
                && CarbonImmutable::parse((string) $row->valid_from)->greaterThanOrEqualTo(BindingValidity::nextDayStart($now->utc()->toDateString()))
                && ($row->valid_to === null || CarbonImmutable::parse((string) $row->valid_to)->greaterThan(CarbonImmutable::parse((string) $row->valid_from))))
            ->map(fn (UserRole $row): array => [
                'binding_id' => (string) $row->binding_key,
                'role_code' => (string) $row->role_code,
                'valid_from' => CarbonImmutable::parse((string) $row->valid_from)->utc(),
                'valid_to' => $row->valid_to === null ? null : CarbonImmutable::parse((string) $row->valid_to)->utc(),
            ])
            ->all()];
        $this->assertNoOverlaps($overlapSet);

        return $candidates;
    }

    /**
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null}>  $candidates
     */
    private function assertNoOverlaps(array $candidates): void
    {
        $end = '9999-12-31';
        for ($i = 0; $i < count($candidates); $i++) {
            for ($j = $i + 1; $j < count($candidates); $j++) {
                $left = $candidates[$i];
                $right = $candidates[$j];
                if ($left['role_code'] !== $right['role_code']) {
                    continue;
                }
                $overlap = $left['valid_from']->toDateString() < ($right['valid_to']?->toDateString() ?? $end)
                    && $right['valid_from']->toDateString() < ($left['valid_to']?->toDateString() ?? $end);
                if ($overlap) {
                    throw new ValidationException(['bindings' => ['Two bindings for the same role and validity window overlap.']], 'The given data was invalid.', ['reason' => 'BINDING_OVERLAP']);
                }
            }
        }
    }

    /**
     * @param  Collection<int,UserRole>  $current
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null}>  $candidates
     */
    private function assertLastSuperAdminPreserved(User $user, Collection $current, array $candidates, int $actorUserId): void
    {
        $candidateById = [];
        foreach ($candidates as $candidate) {
            if ($candidate['binding_id'] !== null) {
                $candidateById[$candidate['binding_id']] = $candidate;
            }
        }

        $endangeredIds = [];
        foreach ($current as $row) {
            if ((string) $row->role_code !== 'SUPER_ADMIN') {
                continue;
            }

            $replacement = $candidateById[(string) $row->binding_key] ?? null;
            $oldEnd = $row->valid_to === null
                ? null
                : CarbonImmutable::parse((string) $row->valid_to)->utc();
            $roleExpiry = $row->role?->expires_at === null
                ? null
                : CarbonImmutable::parse((string) $row->role->expires_at)->utc()->startOfDay();
            if ($roleExpiry !== null && ($oldEnd === null || $roleExpiry->lessThan($oldEnd))) {
                $oldEnd = $roleExpiry;
            }
            $newEnd = $replacement['valid_to'] ?? null;
            if ($newEnd !== null && $roleExpiry !== null && $roleExpiry->lessThan($newEnd)) {
                $newEnd = $roleExpiry;
            }
            $startWasDelayed = $replacement !== null
                && $replacement['valid_from']->greaterThan(CarbonImmutable::parse((string) $row->valid_from)->utc());
            $roleWasChanged = $replacement !== null && $replacement['role_code'] !== 'SUPER_ADMIN';
            $endWasReduced = $oldEnd === null
                ? $newEnd !== null
                : ($newEnd !== null && $newEnd->lessThan($oldEnd));
            if ($replacement === null || $roleWasChanged || $startWasDelayed || $endWasReduced) {
                $endangeredIds[] = (int) $row->id;
            }
        }

        if ($endangeredIds !== []) {
            $this->adminProtection->assertNotLastSuperAdminRoleRemoval((int) $user->id, $endangeredIds, $actorUserId);
        }
    }

    /**
     * @param  list<string>  $roleCodes
     * @param  Collection<string, Role>  $lockedRoles
     * @return Collection<int, UserRole>
     */
    private function lockCurrentBindings(User $user, array $roleCodes, Collection $lockedRoles): Collection
    {
        $current = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', (int) $user->auth_version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();
        if (array_diff($current->pluck('role_code')->all(), $roleCodes) !== []) {
            throw new ConflictException('The role catalog changed while bindings were being prepared.', ['reason' => 'STALE_CATALOG']);
        }
        foreach ($current as $binding) {
            $binding->setRelation('role', $lockedRoles->get((string) $binding->role_code));
        }

        return $current;
    }

    /**
     * Lock complete role definitions after the catalog revision and before user rows.
     * The returned models are the only role definitions used during validation.
     *
     * @param  list<string>  $codes
     * @return Collection<string, Role>
     */
    private function lockRoles(array $codes): Collection
    {
        if ($codes === []) {
            return new Collection;
        }

        return Role::query()
            ->whereIn('code', $codes)
            ->orderBy('code')
            ->lockForUpdate()
            ->get()
            ->keyBy(static fn (Role $role): string => (string) $role->code);
    }

    /**
     * @param  list<array<string,mixed>>  $bindings
     * @return list<string>
     */
    private function roleCodesForReplacement(int $userId, array $bindings): array
    {
        $authVersion = (int) User::query()->whereKey($userId)->value('auth_version');
        $codes = array_map(static fn (array $binding): string => strtoupper(trim((string) ($binding['role_code'] ?? ''))), $bindings);
        $codes = [...$codes, ...UserRole::query()
            ->where('user_id', $userId)
            ->where('auth_version', $authVersion)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all()];
        $codes = array_values(array_unique(array_filter($codes, static fn (string $code): bool => $code !== '')));
        sort($codes);

        return $codes;
    }

    /**
     * Evaluate cumulative SoD against the complete replacement that will be
     * authoritative in the planner's current UTC business-day generation.
     *
     * @param  Collection<int,UserRole>  $allCurrentRows
     * @param  Collection<int,UserRole>  $writableCurrent
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null}>  $candidates
     * @return list<array{pair:array{0:string,1:string},kind:string}>
     */
    private function replacementSodRisks(User $user, Collection $allCurrentRows, Collection $writableCurrent, array $candidates): array
    {
        $now = $this->clock->now();
        $businessDate = $now->utc()->toDateString();
        $effectiveRoleCodes = [];

        $candidateWindows = [];
        foreach ($candidates as $candidate) {
            $candidateWindows[$candidate['binding_id'] ?? 'new:'.count($candidateWindows)] = $candidate;
            if ($this->validOnDate($candidate['valid_from'], $candidate['valid_to'], $businessDate)) {
                $effectiveRoleCodes[] = $candidate['role_code'];
            }
        }

        foreach ($allCurrentRows as $row) {
            if ($writableCurrent->contains('id', (int) $row->id)) {
                // A writable row only survives if it is present in the submitted
                // full replacement. Its new role/window is covered above.
                continue;
            }
            if ((string) $row->state !== 'ACTIVE' || $row->revoked_at !== null
                || ! $row->role instanceof Role || (string) $row->role->status !== 'ACTIVE'
                || ! BindingValidity::isRoleActiveOn($row->role->expires_at, $businessDate)) {
                continue;
            }
            $from = CarbonImmutable::parse((string) $row->valid_from)->utc();
            $to = $row->valid_to === null ? null : CarbonImmutable::parse((string) $row->valid_to)->utc();
            if ($this->validOnDate($from, $to, $businessDate)) {
                // Preserve non-writable rows, including those whose company-date
                // classification differs from the planner's current UTC date.
                $effectiveRoleCodes[] = (string) $row->role_code;
            }
        }

        $directCapabilities = BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', (int) $user->auth_version)
                ->where('source_type', '!=', 'ROLE'),
            $businessDate,
        )->pluck('capability_code')->map(static fn (mixed $code): string => (string) $code)->all();

        $roleCapabilities = $effectiveRoleCodes === []
            ? []
            : RoleCapability::query()
                ->whereIn('role_code', array_values(array_unique($effectiveRoleCodes)))
                ->pluck('capability_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all();

        return array_values(array_filter(
            SodRules::risks(array_values(array_unique([...$directCapabilities, ...$roleCapabilities]))),
            static fn (array $risk): bool => $risk['kind'] === SodRules::KIND_CUMULATIVE,
        ));
    }

    private function validOnDate(CarbonImmutable $from, ?CarbonImmutable $to, string $date): bool
    {
        return $from->lessThan(BindingValidity::nextDayStart($date))
            && ($to === null || $to->greaterThanOrEqualTo(BindingValidity::nextDayStart($date)));
    }

    private function isCurrentWritableBinding(UserRole $binding): bool
    {
        $today = $this->clock->now()->utc()->toDateString();
        if ((string) $binding->state !== 'ACTIVE'
            || $binding->revoked_at !== null
            || ! BindingValidity::isActiveOn(
                CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateString(),
                $binding->valid_to === null
                    ? null
                    : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateString(),
                $today,
            )) {
            return false;
        }

        $role = $binding->role;
        $roleExpiry = $role?->expires_at instanceof CarbonInterface
            ? $role->expires_at->utc()->toDateString()
            : null;

        return $role !== null
            && (string) $role->status === 'ACTIVE'
            && ($roleExpiry === null || $roleExpiry > $today);
    }

    private function assertUserVersion(User $user, int $expectedVersion): void
    {
        if ((int) $user->row_version !== $expectedVersion) {
            throw new ConflictException('The user role bindings changed since they were loaded.', [
                'reason' => 'USER_VERSION_CONFLICT',
                'expected_version' => $expectedVersion,
                'current_version' => (int) $user->row_version,
            ]);
        }
    }

    private function assertCatalogVersion(int $expected): void
    {
        $current = (int) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version')->lockForUpdate()->value('version') ?? 0);
        if ($expected !== $current) {
            throw new ConflictException('The IAM catalog changed since it was loaded.', [
                'reason' => 'STALE_CATALOG',
                'expected_catalog_version' => $expected,
                'current_catalog_version' => $current,
            ]);
        }
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version')->value('version') ?? 0);
    }

    private function displayName(User $user): string
    {
        $explicit = trim((string) $user->display_name);
        if ($explicit !== '') {
            return $explicit;
        }

        $employmentId = $this->people->employmentForUser((int) $user->id);
        if ($employmentId !== null) {
            $businessDate = $this->businessDates->today()->value();
            $snapshot = $this->people->employmentSnapshot($employmentId, $businessDate);
            $profile = $this->workspaceProfiles->profile($employmentId, $businessDate);
            $name = trim((string) ($profile !== null ? $profile->personName : ($snapshot !== null ? $snapshot->personName : '')));
            if ($name !== '') {
                return $name;
            }
        }

        return (string) $user->username;
    }

    /**
     * @param  Collection<int,UserRole>  $bindings
     * @return list<array<string,mixed>>
     */
    private function bindingPayloads(Collection $bindings): array
    {
        return $bindings->map(fn (UserRole $binding): array => $this->bindingPayload($binding))->all();
    }

    /** @return array<string,mixed> */
    private function bindingPayload(UserRole $binding): array
    {
        $binding->loadMissing(['role.roleCapabilities']);

        return [
            'binding_id' => (string) $binding->binding_key,
            'auth_version' => (int) $binding->auth_version,
            'role_code' => (string) $binding->role_code,
            'role_name' => $binding->role instanceof Role ? (string) $binding->role->name : (string) $binding->role_code,
            'state' => (string) $binding->state,
            'scope' => $this->scopePayload($binding),
            'valid_from' => CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateString(),
            'valid_to' => $binding->valid_to === null
                ? null
                : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateString(),
            'granted_by' => $binding->granted_by === null ? null : (int) $binding->granted_by,
            'reason' => (string) $binding->reason,
            'source' => 'USER_ROLE',
            'row_version' => (int) $binding->row_version,
        ];
    }

    /**
     * Read-only description of the scope the role already owns. Assigning a
     * role never edits it, so this is a projection of the definition.
     *
     * @return array{mode:string, anchors:list<array{anchor_type:string, anchor_id:int|null, label:string}>}
     */
    private function scopePayload(UserRole $binding): array
    {
        $role = $binding->role;
        if (! $role instanceof Role) {
            return ['mode' => 'FIXED', 'anchors' => []];
        }

        $mode = 'FIXED';
        $anchors = [];
        foreach ($role->roleCapabilities as $grant) {
            if (strtoupper((string) $grant->anchor_mode) === 'DYNAMIC') {
                $mode = 'DYNAMIC';
                $anchors[] = [
                    'anchor_type' => strtoupper((string) $grant->anchor_type),
                    'anchor_id' => null,
                    'label' => (string) $grant->anchor_key,
                ];

                continue;
            }

            $anchors[] = [
                'anchor_type' => strtoupper((string) $grant->anchor_type),
                'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                'label' => $grant->anchor_id === null
                    ? strtoupper((string) $grant->anchor_type)
                    : strtoupper((string) $grant->anchor_type).' #'.(int) $grant->anchor_id,
            ];
        }

        return ['mode' => $mode, 'anchors' => $anchors];
    }
}
