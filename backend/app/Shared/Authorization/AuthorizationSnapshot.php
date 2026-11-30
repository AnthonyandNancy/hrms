<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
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
     * @param  array{keys: array<string, true>, roles: array<int, array{id: int, binding_key: string, role_code: string}>, purposes: array<string, list<array{id: int, binding_key: string, role_code: string}>>}  $copiedRoles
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
                $sourceType = strtoupper((string) $binding->source_type);

                if ($sourceType === 'ROLE') {
                    if ($sourceKey !== '') {
                        if (! isset($copiedRoles['keys'][$sourceKey])) {
                            return;
                        }
                    } else {
                        $mapped = $this->legacyRoleAssignmentFor($binding, $copiedRoles);

                        if ($mapped === null || ! $this->legacyRoleBindingMatches($binding, $mapped)) {
                            return;
                        }

                        $sourceKey = (string) $mapped['binding_key'];
                        $copy->source_id = (int) $mapped['id'];
                    }
                } elseif ($sourceType === 'MANUAL' && $sourceKey === '') {
                    $sourceKey = $this->deterministicManualSourceKey($binding);
                }

                $copy->auth_version = $toVersion;
                $copy->source_binding_key = $sourceKey;
                $copy->last_used_at = null;
                $copy->save();
            });
    }

    /**
     * @param  array{keys: array<string, true>, roles: array<int, array{id: int, binding_key: string, role_code: string}>, purposes: array<string, list<array{id: int, binding_key: string, role_code: string}>>}  $copiedRoles
     * @return array{id: int, binding_key: string, role_code: string}|null
     */
    private function legacyRoleAssignmentFor(AuthorityBinding $binding, array $copiedRoles): ?array
    {
        $sourceId = $binding->source_id === null ? 0 : (int) $binding->source_id;

        if ($sourceId !== 0) {
            return $copiedRoles['roles'][$sourceId] ?? null;
        }

        $purposeAssignments = $copiedRoles['purposes'][(string) $binding->purpose_code] ?? [];

        // With no source id, the purpose code is the only legacy pointer. A
        // role can be held more than once, so ambiguity must fail closed.
        if (count($purposeAssignments) !== 1) {
            return null;
        }

        return $purposeAssignments[0];
    }

    /**
     * @param  array{id: int, binding_key: string, role_code: string}  $mapped
     */
    private function legacyRoleBindingMatches(AuthorityBinding $binding, array $mapped): bool
    {
        /** @var UserRole|null $copiedRole */
        $copiedRole = UserRole::query()
            ->with('anchors')
            ->whereKey($mapped['id'])
            ->first();

        if (! $copiedRole instanceof UserRole) {
            return false;
        }

        /** @var Role|null $role */
        $role = Role::query()->whereKey((string) $mapped['role_code'])->first();

        if (! $role instanceof Role) {
            return false;
        }

        if (CapabilityWildcard::is((string) $binding->capability_code) && ! $role->isProtected()) {
            return false;
        }

        $grants = RoleCapability::query()
            ->where('role_code', (string) $mapped['role_code'])
            ->get();

        foreach ($grants as $grant) {
            if ((string) $grant->capability_code !== (string) $binding->capability_code
                || strtoupper((string) $grant->anchor_type) !== strtoupper((string) $binding->anchor_type)
                || (string) $grant->field_profile !== (string) $binding->field_profile) {
                continue;
            }

            $mode = strtoupper((string) ($grant->anchor_mode ?: 'FIXED'));

            if ($mode === 'BINDING') {
                $anchor = $copiedRole->anchors->firstWhere(
                    'parameter_key',
                    (string) $grant->anchor_key,
                );

                if ($anchor === null
                    || strtoupper((string) $anchor->anchor_type) !== strtoupper((string) $binding->anchor_type)
                    || (int) $anchor->anchor_id !== (int) $binding->anchor_id
                    || (int) $anchor->anchor_key !== (int) $binding->anchor_key) {
                    continue;
                }

                return true;
            }

            $grantAnchorId = $grant->anchor_id === null ? null : (int) $grant->anchor_id;
            $bindingAnchorId = $binding->anchor_id === null ? null : (int) $binding->anchor_id;
            $expectedAnchorKey = $grantAnchorId ?? 0;

            if ($mode === 'FIXED'
                && $grantAnchorId === $bindingAnchorId
                && (int) $binding->anchor_key === $expectedAnchorKey) {
                return true;
            }
        }

        return false;
    }

    private function deterministicManualSourceKey(AuthorityBinding $binding): string
    {
        $identity = implode('|', [
            (int) $binding->principal_id,
            (string) $binding->capability_code,
            strtoupper((string) $binding->anchor_type),
            (int) $binding->anchor_key,
            $binding->valid_from->format('Y-m-d H:i:s'),
            $binding->valid_to->format('Y-m-d H:i:s'),
        ]);

        return 'M'.strtoupper(substr(hash('sha256', $identity), 0, 25));
    }

    /**
     * Copy every effective role assignment and its selected anchors under the
     * same stable binding_key.
     *
     * @return array{keys: array<string, true>, roles: array<int, array{id: int, binding_key: string, role_code: string}>, purposes: array<string, list<array{id: int, binding_key: string, role_code: string}>>}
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
                $roleIdentity = [
                    'id' => (int) $copy->id,
                    'binding_key' => $bindingKey,
                    'role_code' => (string) $role->role_code,
                ];
                $copied['roles'][(int) $role->id] = $roleIdentity;
                $copied['purposes'][RoleAuthoritySource::purposeCode((string) $role->role_code)][] = $roleIdentity;

                foreach ($role->anchors as $anchor) {
                    $anchorCopy = $anchor->replicate();
                    $anchorCopy->user_role_id = (int) $copy->id;
                    $anchorCopy->save();
                }
            });

        return $copied;
    }
}
