<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

/**
 * Replays the user's complete effective authorization snapshot into a new
 * auth_version.
 *
 * auth_version is a snapshot generation, not a session-revocation counter.
 * Copying only the row that triggered a change silently drops every other
 * grant: the historical "password change revokes all capabilities" defect.
 * This service locks the subject and copies all currently effective bindings
 * and roles forward in the same transaction, preserving history.
 */
final class AuthorizationSnapshot
{
    public function __construct(
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * @return int the new authorization snapshot generation
     */
    public function replay(User $user, string $reason): int
    {
        return DB::transaction(function () use ($user, $reason): int {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $fromVersion = (int) $locked->auth_version;
            $toVersion = $fromVersion + 1;

            $copiedRoles = $this->copyEffectiveRoles($locked, $fromVersion, $toVersion);
            $this->copyEffectiveBindings($locked, $fromVersion, $toVersion, $copiedRoles);

            $locked->forceFill(['auth_version' => $toVersion])->save();

            $this->audit->record(
                actorUserId: (int) $locked->id,
                action: 'authorization.snapshot.replayed',
                aggregateType: 'user',
                aggregateId: (string) $locked->id,
                metadata: [
                    'from_version' => $fromVersion,
                    'to_version' => $toVersion,
                    'reason' => $reason,
                ],
            );

            return $toVersion;
        });
    }

    /**
     * Replay every user currently holding the role, exactly once per user.
     *
     * A role can have more than one live user_roles row (renewals, overlapping
     * grants); the distinct user list ensures one authority mutation produces
     * one generation bump per affected account. The whole fan-out is one
     * transaction, so a failure in any user leaves every snapshot untouched.
     */
    public function replayRole(string $roleCode, string $reason): int
    {
        $roleCode = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($roleCode, $reason): int {
            $userIds = UserRole::query()
                ->where('role_code', $roleCode)
                ->distinct()
                ->orderBy('user_id')
                ->pluck('user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

            $replayed = 0;

            foreach ($userIds as $userId) {
                /** @var User|null $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->first();

                if (! $user instanceof User) {
                    continue;
                }

                $this->replay($user, $reason);
                $replayed++;
            }

            return $replayed;
        });
    }

    /**
     * Replay the supplied users exactly once each. Duplicate ids are ignored.
     *
     * @param  list<int>  $userIds
     */
    public function replayUsers(array $userIds, string $reason): int
    {
        $unique = array_values(array_unique(array_map(static fn (mixed $id): int => (int) $id, $userIds)));

        return DB::transaction(function () use ($unique, $reason): int {
            $replayed = 0;

            foreach ($unique as $userId) {
                /** @var User|null $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->first();

                if (! $user instanceof User) {
                    continue;
                }

                $this->replay($user, $reason);
                $replayed++;
            }

            return $replayed;
        });
    }

    /**
     * @param  array{keys: array<string, true>, roles: array<int, array{id: int, binding_key: string}>, purposes: array<string, array{id: int, binding_key: string}>}  $copiedRoles
     */
    private function copyEffectiveBindings(
        User $user,
        int $fromVersion,
        int $toVersion,
        array $copiedRoles,
    ): void {
        $businessDate = $this->clock->now()->toDateString();

        BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', $fromVersion),
            $businessDate,
        )
            ->orderBy('id')
            ->each(function (AuthorityBinding $binding) use ($toVersion, $copiedRoles): void {
                $sourceKey = (string) $binding->source_binding_key;
                $copy = $binding->replicate();

                if (strtoupper((string) $binding->source_type) === 'ROLE') {
                    if ($sourceKey !== '') {
                        if (! isset($copiedRoles['keys'][$sourceKey])) {
                            return;
                        }
                    } else {
                        $mapped = $copiedRoles['roles'][(int) $binding->source_id]
                            ?? $copiedRoles['purposes'][(string) $binding->purpose_code]
                            ?? null;

                        if (! is_array($mapped)) {
                            return;
                        }

                        $sourceKey = (string) $mapped['binding_key'];
                        $copy->source_id = (int) $mapped['id'];
                    }
                }

                $copy->auth_version = $toVersion;
                $copy->source_binding_key = $sourceKey;
                $copy->last_used_at = null;
                $copy->save();
            });
    }

    /**
     * Copy every effective role assignment and its selected anchors under the
     * same stable binding_key.
     *
     * @return array{keys: array<string, true>, roles: array<int, array{id: int, binding_key: string}>, purposes: array<string, array{id: int, binding_key: string}>}
     */
    private function copyEffectiveRoles(User $user, int $fromVersion, int $toVersion): array
    {
        $now = $this->clock->now();
        $businessDate = $now->toDateString();
        $copied = ['keys' => [], 'roles' => [], 'purposes' => []];

        BindingValidity::whereActiveOn(
            UserRole::query()
                ->where('user_id', (int) $user->id)
                ->where('auth_version', $fromVersion)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at'),
            $businessDate,
        )
            ->whereHas('role', static fn ($query): mixed => $query
                ->where('status', 'ACTIVE')
                ->where(static fn ($role): mixed => $role
                    ->whereNull('expires_at')
                    ->orWhere('expires_at', '>', $now)))
            ->with('anchors')
            ->orderBy('id')
            ->each(function (UserRole $role) use ($toVersion, &$copied): void {
                $copy = $role->replicate();
                $copy->auth_version = $toVersion;
                $copy->save();

                $bindingKey = (string) $copy->binding_key;
                if ($bindingKey !== '') {
                    $copied['keys'][$bindingKey] = true;
                }
                $copied['roles'][(int) $role->id] = [
                    'id' => (int) $copy->id,
                    'binding_key' => $bindingKey,
                ];
                $copied['purposes'][RoleAuthoritySource::purposeCode((string) $role->role_code)] = [
                    'id' => (int) $copy->id,
                    'binding_key' => $bindingKey,
                ];

                foreach ($role->anchors as $anchor) {
                    $anchorCopy = $anchor->replicate();
                    $anchorCopy->user_role_id = (int) $copy->id;
                    $anchorCopy->save();
                }
            });

        return $copied;
    }
}
