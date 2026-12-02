<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Time\Clock;
use Illuminate\Database\Eloquent\Builder;

/**
 * Read model for notice audiences in the single-company instance. IAM owns user and role rows;
 * Engagement depends only on the contract.
 */
final class EloquentUserAudienceDirectory implements UserAudienceDirectory
{
    public function __construct(private readonly Clock $clock) {}

    /** @return list<int> */
    public function activeUserIds(): array
    {
        return User::query()
            ->where('status', User::STATUS_ACTIVE)
            ->orderBy('id')
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * @param  list<string>  $roleCodes
     * @return list<int>
     */
    public function userIdsWithRoles(array $roleCodes, string $businessDate): array
    {
        if ($roleCodes === []) {
            return [];
        }

        return $this->activeRoleBindings($businessDate)
            ->whereIn('user_roles.role_code', $roleCodes)
            ->orderBy('user_roles.user_id')
            ->pluck('user_roles.user_id')
            ->map(static fn ($id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /** @return list<string> */
    public function roleCodesForUser(int $userId, string $businessDate): array
    {
        return $this->activeRoleBindings($businessDate)
            ->where('user_roles.user_id', $userId)
            ->orderBy('user_roles.role_code')
            ->distinct()
            ->pluck('user_roles.role_code')
            ->map(static fn ($code): string => (string) $code)
            ->all();
    }

    /**
     * @return Builder<UserRole>
     */
    private function activeRoleBindings(string $businessDate): Builder
    {
        $now = $this->clock->now();

        return UserRole::query()
            ->join('users', 'users.id', '=', 'user_roles.user_id')
            ->join('roles', 'roles.code', '=', 'user_roles.role_code')
            ->whereColumn('user_roles.auth_version', 'users.auth_version')
            ->where('users.status', User::STATUS_ACTIVE)
            ->where('user_roles.state', 'ACTIVE')
            ->whereNull('user_roles.revoked_at')
            ->where('roles.status', 'ACTIVE')
            ->where(static fn (Builder $query): Builder => $query
                ->whereNull('roles.expires_at')
                ->orWhere('roles.expires_at', '>', $now))
            ->where('user_roles.valid_from', '<', BindingValidity::nextDayStart($businessDate))
            ->where(static fn (Builder $query): Builder => $query
                ->whereNull('user_roles.valid_to')
                ->orWhere('user_roles.valid_to', '>', BindingValidity::dayStart($businessDate)));
    }

    public function displayName(int $userId): ?string
    {
        $name = User::query()
            ->whereKey($userId)
            ->value('username');

        return $name === null ? null : (string) $name;
    }
}
