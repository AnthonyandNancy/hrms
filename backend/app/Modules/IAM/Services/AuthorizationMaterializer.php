<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AuthorizationSnapshot;
use App\Shared\Authorization\RoleAuthorityPlanner;
use App\Shared\Observability\AuditRecorder;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Coordinates role-derived authority changes around the single shared
 * RoleAuthorityPlanner.
 *
 * Active users materialize by replaying into a new generation: the snapshot
 * copies direct authority and regenerates ROLE rows from the planner. Disabled
 * users remain on their current generation, so their role rows are reconciled
 * in place because no request may observe them while disabled. Every
 * destructive diff is audited, and replay occurs only when authority changed
 * or the caller explicitly marks the operation as authorization sensitive.
 */
final class AuthorizationMaterializer
{
    public function __construct(
        private readonly AuthorizationSnapshot $snapshot,
        private readonly RoleAuthorityPlanner $planner,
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

            return $this->materialize($locked, $plan, $reason, $forceReplay);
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
                $bindings += $this->materialize($user, $plan, $reason, $forceReplay);

                if ($plan['changed']) {
                    $changedUserIds[] = (int) $user->id;
                }
                if ($user->isActive() && ($plan['changed'] || $forceReplay)) {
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
                $bindings += $this->materialize($user, $plan, $reason, $forceReplay);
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
        $projected = $this->planner->planForVersion($user, $version);
        $rows = $projected['rows'];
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
            'deduplicated_count' => $projected['deduplicated_count'],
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
            $this->recordDeduplicationAudit($user, $plan, $reason);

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

        $this->recordMaterializationAudit($user, $plan, $reason);

        return count($plan['rows']);
    }

    /**
     * Active users materialize by replaying into a new generation, where the
     * snapshot regenerates ROLE rows through the same planner. Disabled users
     * stay on their current generation, so their role rows are reconciled in
     * place because no request may observe them while disabled.
     *
     * @param  array{
     *     rows: array<string, array<string, mixed>>,
     *     current: Collection<int, AuthorityBinding>,
     *     changed: bool,
     *     deduplicated_count: int
     * }  $plan
     */
    private function materialize(User $user, array $plan, string $reason, bool $forceReplay): int
    {
        if (! $user->isActive()) {
            return $this->applyPlan($user, $plan, $reason);
        }

        if (! $plan['changed'] && ! $forceReplay) {
            $this->recordDeduplicationAudit($user, $plan, $reason);

            return 0;
        }

        if ($plan['changed']) {
            $this->recordMaterializationAudit($user, $plan, $reason);
        }

        $this->snapshot->replay($user, $reason);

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
    private function recordDeduplicationAudit(User $user, array $plan, string $reason): void
    {
        if ($plan['deduplicated_count'] <= 0) {
            return;
        }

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

    /**
     * @param  array{
     *     rows: array<string, array<string, mixed>>,
     *     current: Collection<int, AuthorityBinding>,
     *     changed: bool,
     *     deduplicated_count: int
     * }  $plan
     */
    private function recordMaterializationAudit(User $user, array $plan, string $reason): void
    {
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
                'auth_version' => (int) $user->auth_version,
                'deleted_count' => $plan['current']->count(),
                'created_count' => count($plan['rows']),
                'deduplicated_count' => $plan['deduplicated_count'],
                'source_binding_keys' => array_values(array_unique([...$deletedSourceKeys, ...$createdSourceKeys])),
            ],
        );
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
            $row['valid_to'] === null
                ? 'NULL'
                : CarbonImmutable::parse((string) $row['valid_to'])->format('Y-m-d H:i:s'),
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
            $binding->valid_to?->format('Y-m-d H:i:s') ?? 'NULL',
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
