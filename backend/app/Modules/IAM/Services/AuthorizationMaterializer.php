<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\AuthorizationSnapshot;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthoritySource;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Rebuilds role-derived authority bindings from the current role definitions
 * and user-role anchor selections.
 *
 * Only rows in the user's current auth_version whose source_type is ROLE are
 * replaced. Manual, CLI and break-glass authority, as well as historical
 * generations, remain untouched. Every destructive diff is audited, and
 * active accounts replay into a new snapshot generation only when authority
 * changed or the caller explicitly marks the operation as authorization
 * sensitive.
 */
final class AuthorizationMaterializer
{
    /**
     * MySQL TIMESTAMP upper bound. User-role grants without an explicit end
     * date remain long-lived without using a non-portable datetime sentinel.
     */
    private const OPEN_ENDED_VALID_TO = '2038-01-19 03:14:06';

    public function __construct(
        private readonly Clock $clock,
        private readonly AuthorizationSnapshot $snapshot,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * @return int number of role-derived bindings materialized
     */
    public function rebuildForUser(User $user, string $reason, bool $forceReplay = false): int
    {
        return DB::transaction(function () use ($user, $reason, $forceReplay): int {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $plan = $this->planForUser($locked);
            $materialized = $this->applyPlan($locked, $plan, $reason);
            $this->replayWhenNeeded($locked, $plan, $reason, $forceReplay);

            return $materialized;
        });
    }

    /**
     * Read-only diff for operators and tests.
     *
     * @return array{
     *     user_id: int,
     *     auth_version: int,
     *     changed: bool,
     *     deleted_count: int,
     *     created_count: int,
     *     deleted_source_binding_keys: list<string>,
     *     created_source_binding_keys: list<string>,
     *     would_delete: list<string>,
     *     would_create: list<string>
     * }
     */
    public function previewForUser(User $user): array
    {
        $plan = $this->planForUser($user);

        return [
            'user_id' => (int) $user->id,
            'auth_version' => (int) $user->auth_version,
            'changed' => $plan['changed'],
            'deleted_count' => $plan['changed'] ? $plan['current']->count() : 0,
            'created_count' => $plan['changed'] ? count($plan['rows']) : 0,
            'deleted_source_binding_keys' => $this->sourceKeys($plan['current']),
            'created_source_binding_keys' => $this->sourceKeys($plan['rows']),
            'would_delete' => $plan['current']->map(fn (AuthorityBinding $binding): string => $this->bindingSignature($binding))->values()->all(),
            'would_create' => array_values(array_map(fn (array $row): string => $this->rowSignature($row), $plan['rows'])),
        ];
    }

    /**
     * @return array{
     *     role_code: string,
     *     user_ids: list<int>,
     *     bindings: int,
     *     changed_user_ids: list<int>,
     *     replayed_user_ids: list<int>
     * }
     */
    public function rebuildForRole(string $roleCode, string $reason, bool $forceReplay = false): array
    {
        $roleCode = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($roleCode, $reason, $forceReplay): array {
            Role::query()->whereKey($roleCode)->lockForUpdate()->firstOrFail();

            $userIds = UserRole::query()
                ->join('users', 'users.id', '=', 'user_roles.user_id')
                ->where('user_roles.role_code', $roleCode)
                ->whereColumn('user_roles.auth_version', 'users.auth_version')
                ->distinct()
                ->orderBy('user_roles.user_id')
                ->pluck('user_roles.user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

            $bindings = 0;
            $changedUserIds = [];
            $replayedUserIds = [];

            foreach ($userIds as $userId) {
                /** @var User $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();
                $plan = $this->planForUser($user);
                $bindings += $this->applyPlan($user, $plan, $reason);
                $replayed = $this->replayWhenNeeded($user, $plan, $reason, $forceReplay);

                if ($plan['changed']) {
                    $changedUserIds[] = (int) $user->id;
                }
                if ($replayed) {
                    $replayedUserIds[] = (int) $user->id;
                }
            }

            return [
                'role_code' => $roleCode,
                'user_ids' => $userIds,
                'bindings' => $bindings,
                'changed_user_ids' => $changedUserIds,
                'replayed_user_ids' => $replayedUserIds,
            ];
        });
    }

    /**
     * @param  list<int>  $userIds
     * @return int number of role-derived bindings materialized
     */
    public function rebuildForUsers(array $userIds, string $reason, bool $forceReplay = false): int
    {
        $ids = array_values(array_unique(array_filter(
            array_map(static fn (mixed $id): int => (int) $id, $userIds),
            static fn (int $id): bool => $id > 0,
        )));
        sort($ids);

        return DB::transaction(function () use ($ids, $reason, $forceReplay): int {
            $bindings = 0;

            foreach ($ids as $userId) {
                /** @var User|null $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->first();

                if (! $user instanceof User) {
                    continue;
                }

                $plan = $this->planForUser($user);
                $bindings += $this->applyPlan($user, $plan, $reason);
                $this->replayWhenNeeded($user, $plan, $reason, $forceReplay);
            }

            return $bindings;
        });
    }

    /**
     * @return array{
     *     rows: array<string, array<string, mixed>>,
     *     current: Collection<int, AuthorityBinding>,
     *     changed: bool,
     *     deduplicated_count: int
     * }
     */
    private function planForUser(User $user): array
    {
        $version = (int) $user->auth_version;
        $current = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', $version)
            ->where('source_type', 'ROLE')
            ->orderBy('id')
            ->get();

        $businessDate = $this->clock->now()->toDateString();
        $now = $this->clock->now();
        $userRoles = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', $version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', BindingValidity::nextDayStart($businessDate))
            ->where(static fn ($query): mixed => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>', BindingValidity::dayStart($businessDate)))
            ->whereHas('role', static fn ($query): mixed => $query
                ->where('status', 'ACTIVE')
                ->where(static fn ($role): mixed => $role
                    ->whereNull('expires_at')
                    ->orWhere('expires_at', '>', $now)))
            ->with(['role', 'anchors'])
            ->orderBy('id')
            ->get();

        $rows = [];
        $deduplicated = 0;

        if ($userRoles->isNotEmpty()) {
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
                $roleGrantRows = $grants->get((string) $userRole->role_code, collect());
                $anchors = $userRole->anchors->keyBy(
                    static fn (UserRoleAnchor $anchor): string => (string) $anchor->parameter_key,
                );
                $window = $this->validityWindow($userRole);

                if ($window === null) {
                    continue;
                }

                foreach ($roleGrantRows as $grant) {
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
                            'auth_version' => $version,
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
                        $newValidTo = CarbonImmutable::parse((string) $row['valid_to']);
                        $existingValidTo = CarbonImmutable::parse((string) $existing['valid_to']);

                        // authority_bindings' unique key excludes field_profile
                        // and valid_to. Keep the widest profile, then the later
                        // end of the validity window, deterministically.
                        if ($newRank > $existingRank
                            || ($newRank === $existingRank && $newValidTo->greaterThan($existingValidTo))) {
                            $rows[$persistenceKey] = $row;
                        }
                    }
                }
            }
        }

        ksort($rows);
        $currentSignatures = $current
            ->map(fn (AuthorityBinding $binding): string => $this->bindingSignature($binding))
            ->sort()
            ->values()
            ->all();
        $projectedSignatures = array_values(array_map(
            fn (array $row): string => $this->rowSignature($row),
            $rows,
        ));
        sort($projectedSignatures);

        return [
            'rows' => $rows,
            'current' => $current,
            'changed' => $currentSignatures !== $projectedSignatures,
            'deduplicated_count' => $deduplicated,
        ];
    }

    /**
     * @param  array{
     *     rows: array<string, array<string, mixed>>,
     *     current: Collection<int, AuthorityBinding>,
     *     changed: bool,
     *     deduplicated_count: int
     * }  $plan
     */
    private function applyPlan(User $user, array $plan, string $reason): int
    {
        if (! $plan['changed']) {
            if ($plan['deduplicated_count'] > 0) {
                $sourceKeys = $this->sourceKeys($plan['current']);
                $this->audit->record(
                    actorUserId: null,
                    action: 'authorization.role.materialization.deduplicated',
                    aggregateType: 'user',
                    aggregateId: (string) $user->id,
                    before: ['count' => $plan['current']->count(), 'source_binding_keys' => $sourceKeys],
                    after: ['count' => $plan['current']->count(), 'source_binding_keys' => $sourceKeys],
                    metadata: [
                        'reason' => $reason,
                        'user_id' => (int) $user->id,
                        'auth_version' => (int) $user->auth_version,
                        'deduplicated_count' => $plan['deduplicated_count'],
                    ],
                );
            }

            return 0;
        }

        $ids = $plan['current']
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        if ($ids !== []) {
            AuthorityBinding::query()->whereIn('id', $ids)->delete();
        }

        $version = (int) $user->auth_version;

        foreach ($plan['rows'] as $row) {
            AuthorityBinding::query()->create([
                'principal_id' => (int) $user->id,
                'capability_code' => (string) $row['capability_code'],
                'anchor_type' => (string) $row['anchor_type'],
                'anchor_id' => $row['anchor_id'] === null ? null : (int) $row['anchor_id'],
                'anchor_key' => (int) $row['anchor_key'],
                'field_profile' => (string) $row['field_profile'],
                'purpose_code' => (string) $row['purpose_code'],
                'valid_from' => $row['valid_from'],
                'valid_to' => $row['valid_to'],
                'source_type' => 'ROLE',
                'source_id' => (int) $row['source_id'],
                'source_binding_key' => (string) $row['source_binding_key'],
                'auth_version' => $version,
                'created_at' => $row['created_at'],
            ]);
        }

        $deletedSourceKeys = $this->sourceKeys($plan['current']);
        $createdSourceKeys = $this->sourceKeys($plan['rows']);

        $this->audit->record(
            actorUserId: null,
            action: 'authorization.role.materialized',
            aggregateType: 'user',
            aggregateId: (string) $user->id,
            before: [
                'count' => $plan['current']->count(),
                'source_binding_keys' => $deletedSourceKeys,
            ],
            after: [
                'count' => count($plan['rows']),
                'source_binding_keys' => $createdSourceKeys,
            ],
            metadata: [
                'reason' => $reason,
                'user_id' => (int) $user->id,
                'auth_version' => $version,
                'deleted_count' => $plan['current']->count(),
                'created_count' => count($plan['rows']),
                'deduplicated_count' => $plan['deduplicated_count'],
                'source_binding_keys' => array_values(array_unique([...$deletedSourceKeys, ...$createdSourceKeys])),
            ],
        );

        return count($plan['rows']);
    }

    /**
     * @param  array{
     *     rows: array<string, array<string, mixed>>,
     *     current: Collection<int, AuthorityBinding>,
     *     changed: bool,
     *     deduplicated_count: int
     * }  $plan
     */
    private function replayWhenNeeded(
        User $user,
        array $plan,
        string $reason,
        bool $forceReplay,
    ): bool {
        if (! $user->isActive() || (! $plan['changed'] && ! $forceReplay)) {
            return false;
        }

        $this->snapshot->replay($user, $reason);

        return true;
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
     * @return array{from: CarbonImmutable, to: CarbonImmutable}|null
     */
    private function validityWindow(UserRole $userRole): ?array
    {
        $role = $userRole->role;
        $from = CarbonImmutable::parse((string) $userRole->valid_from);
        $to = $userRole->valid_to === null
            ? CarbonImmutable::parse(self::OPEN_ENDED_VALID_TO, 'UTC')
            : CarbonImmutable::parse((string) $userRole->valid_to);

        if ($role instanceof Role && $role->expires_at !== null) {
            $expiry = CarbonImmutable::parse((string) $role->expires_at);

            if ($expiry->lessThan($to)) {
                $to = $expiry;
            }
        }

        if ($to->lessThanOrEqualTo($from)) {
            return null;
        }

        return ['from' => $from, 'to' => $to];
    }

    /**
     * Persistence identity matching authority_bindings' source unique key.
     * Field profile and valid_to are deliberately excluded; they are resolved
     * deterministically before insert.
     *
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

    /**
     * @param  array<string, mixed>  $row
     */
    private function rowSignature(array $row): string
    {
        return implode("\0", [
            (string) $row['source_binding_key'],
            (string) $row['capability_code'],
            (string) $row['anchor_type'],
            $row['anchor_id'] === null ? '0' : (string) $row['anchor_id'],
            (string) $row['anchor_key'],
            (string) $row['field_profile'],
            (string) $row['purpose_code'],
            CarbonImmutable::parse((string) $row['valid_from'])->format('Y-m-d H:i:s'),
            CarbonImmutable::parse((string) $row['valid_to'])->format('Y-m-d H:i:s'),
        ]);
    }

    private function bindingSignature(AuthorityBinding $binding): string
    {
        return implode("\0", [
            (string) $binding->source_binding_key,
            (string) $binding->capability_code,
            (string) $binding->anchor_type,
            $binding->anchor_id === null ? '0' : (string) $binding->anchor_id,
            (string) $binding->anchor_key,
            (string) $binding->field_profile,
            (string) $binding->purpose_code,
            $binding->valid_from->format('Y-m-d H:i:s'),
            $binding->valid_to->format('Y-m-d H:i:s'),
        ]);
    }

    /**
     * @param  Collection<int, AuthorityBinding>|array<string, array<string, mixed>>  $rows
     * @return list<string>
     */
    private function sourceKeys(Collection|array $rows): array
    {
        $keys = [];

        foreach ($rows as $row) {
            $key = $row instanceof AuthorityBinding
                ? (string) $row->source_binding_key
                : (string) ($row['source_binding_key'] ?? '');

            if ($key !== '') {
                $keys[$key] = true;
            }
        }

        return array_keys($keys);
    }
}
