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
 * Role-derived authority is never copied as rows: only current role
 * assignments/anchors and non-role bindings move forward, then the single
 * RoleAuthorityPlanner regenerates ROLE rows for the target generation.
 */
final class AuthorizationSnapshot
{
    public function __construct(
        private readonly Clock $clock,
        private readonly RoleAuthorityPlanner $planner,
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

            $this->copyEffectiveRoles($locked, $fromVersion, $toVersion);
            $this->copyScheduledRoles($locked, $fromVersion, $toVersion);
            $this->copyDirectBindings($locked, $fromVersion, $toVersion);
            $rolePlan = $this->planner->planForVersion($locked, $toVersion);
            $this->insertRoleBindings($locked, $toVersion, $rolePlan['rows']);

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
                    'role_binding_count' => count($rolePlan['rows']),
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
     * Copy only effective assignments and their selected anchors. The planner
     * remains the sole authority on which role grants become effective rows.
     */
    private function copyEffectiveRoles(User $user, int $fromVersion, int $toVersion): void
    {
        foreach ($this->planner->effectiveUserRoles($user, $fromVersion) as $role) {
            $copy = $role->replicate();
            $copy->auth_version = $toVersion;
            $copy->save();

            foreach ($role->anchors as $anchor) {
                $anchorCopy = $anchor->replicate();
                $anchorCopy->user_role_id = (int) $copy->id;
                $anchorCopy->save();
            }
        }
    }

    /**
     * Preserve scheduled role assignments across a generation change without
     * making them effective early. The planner still selects only assignments
     * effective on the current business date; it will rebuild the authority
     * rows once the scheduled window starts.
     */
    private function copyScheduledRoles(User $user, int $fromVersion, int $toVersion): void
    {
        $now = $this->clock->now();
        $rows = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', $fromVersion)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '>=', BindingValidity::nextDayStart($now->toDateString()))
            ->where(static function ($query): void {
                $query->whereNull('valid_to')->orWhereColumn('valid_to', '>', 'valid_from');
            })
            ->whereHas('role', static function ($query) use ($now): void {
                $query->where('status', 'ACTIVE')
                    ->where(static function ($expiry): void {
                        $expiry->whereNull('expires_at')
                            ->orWhereColumn('expires_at', '>', 'user_roles.valid_from');
                    })
                    ->where(static function ($expiry) use ($now): void {
                        $expiry->whereNull('expires_at')->orWhere('expires_at', '>', $now);
                    });
            })
            ->with('anchors')
            ->orderBy('id')
            ->get();

        foreach ($rows as $role) {
            $copy = $role->replicate();
            $copy->auth_version = $toVersion;
            $copy->save();

            foreach ($role->anchors as $anchor) {
                $anchorCopy = $anchor->replicate();
                $anchorCopy->user_role_id = (int) $copy->id;
                $anchorCopy->save();
            }
        }
    }

    /**
     * Copy direct/manual/CLI/break-glass authority only. ROLE rows are never
     * trusted, even when they carry a source binding key.
     */
    private function copyDirectBindings(User $user, int $fromVersion, int $toVersion): void
    {
        $businessDate = $this->clock->now()->toDateString();

        BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', $fromVersion),
            $businessDate,
        )
            ->orderBy('id')
            ->get()
            ->each(function (AuthorityBinding $binding) use ($toVersion): void {
                if (strtoupper((string) $binding->source_type) === 'ROLE') {
                    return;
                }

                $copy = $binding->replicate();
                $sourceKey = (string) $binding->source_binding_key;

                if (strtoupper((string) $binding->source_type) === 'MANUAL' && $sourceKey === '') {
                    $sourceKey = $this->deterministicManualSourceKey($binding);
                }

                $copy->auth_version = $toVersion;
                $copy->source_binding_key = $sourceKey;
                $copy->last_used_at = null;
                $copy->save();
            });
    }

    /**
     * @param  array<string, array<string, mixed>>  $rows
     */
    private function insertRoleBindings(User $user, int $version, array $rows): void
    {
        foreach ($rows as $row) {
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
}
