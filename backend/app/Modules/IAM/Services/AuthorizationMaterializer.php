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
 * generations, remain untouched. Every affected active account is replayed
 * once into a new snapshot generation before the transaction commits.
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
    ) {}

    /**
     * @return int number of role-derived bindings materialized for the user
     */
    public function rebuildForUser(User $user, string $reason): int
    {
        return DB::transaction(function () use ($user, $reason): int {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $result = $this->rebuildUserBindings($locked);
            $this->replayWhenNeeded($locked, $result, $reason);

            return $result['bindings'];
        });
    }

    /**
     * @return array{role_code: string, user_ids: list<int>, bindings: int}
     */
    public function rebuildForRole(string $roleCode, string $reason): array
    {
        $roleCode = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($roleCode, $reason): array {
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

            foreach ($userIds as $userId) {
                /** @var User $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();
                $result = $this->rebuildUserBindings($user);
                $bindings += $result['bindings'];
                $this->replayWhenNeeded($user, $result, $reason);
            }

            return [
                'role_code' => $roleCode,
                'user_ids' => $userIds,
                'bindings' => $bindings,
            ];
        });
    }

    /**
     * @param  list<int>  $userIds
     * @return int number of role-derived bindings materialized
     */
    public function rebuildForUsers(array $userIds, string $reason): int
    {
        $ids = array_values(array_unique(array_filter(
            array_map(static fn (mixed $id): int => (int) $id, $userIds),
            static fn (int $id): bool => $id > 0,
        )));
        sort($ids);

        return DB::transaction(function () use ($ids, $reason): int {
            $bindings = 0;

            foreach ($ids as $userId) {
                /** @var User|null $user */
                $user = User::query()->whereKey($userId)->lockForUpdate()->first();

                if (! $user instanceof User) {
                    continue;
                }

                $result = $this->rebuildUserBindings($user);
                $bindings += $result['bindings'];
                $this->replayWhenNeeded($user, $result, $reason);
            }

            return $bindings;
        });
    }

    /**
     * @return array{bindings: int, changed: bool}
     */
    private function rebuildUserBindings(User $user): array
    {
        $version = (int) $user->auth_version;
        $deleted = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', $version)
            ->where('source_type', 'ROLE')
            ->delete();

        if (! $user->isActive()) {
            return ['bindings' => 0, 'changed' => $deleted > 0];
        }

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

        if ($userRoles->isEmpty()) {
            return ['bindings' => 0, 'changed' => $deleted > 0];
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

        $rows = [];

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
                    $signature = implode("\0", [
                        (string) $userRole->binding_key,
                        (string) $grant->capability_code,
                        $anchorType->value,
                        (string) $anchorKey,
                        $window['from']->format('Y-m-d H:i:s'),
                        $window['to']->format('Y-m-d H:i:s'),
                    ]);

                    $row = [
                        'principal_id' => (int) $user->id,
                        'capability_code' => (string) $grant->capability_code,
                        'anchor_type' => $anchorType->value,
                        'anchor_id' => $anchorId,
                        'anchor_key' => $anchorKey,
                        'field_profile' => (string) $grant->field_profile,
                        'purpose_code' => 'ROLE_'.(string) $userRole->role_code,
                        'valid_from' => $window['from'],
                        'valid_to' => $window['to'],
                        'source_type' => 'ROLE',
                        'source_id' => (int) $userRole->id,
                        'source_binding_key' => (string) $userRole->binding_key,
                        'auth_version' => $version,
                        'created_at' => $now,
                    ];

                    if (! isset($rows[$signature])) {
                        $rows[$signature] = $row;

                        continue;
                    }

                    // The persistence key intentionally excludes field_profile.
                    // Within one role source, keep the wider profile rather
                    // than emitting duplicate rows for the same anchor identity.
                    if (FieldProfile::from((string) $row['field_profile'])->rank()
                        > FieldProfile::from((string) $rows[$signature]['field_profile'])->rank()) {
                        $rows[$signature] = $row;
                    }
                }
            }
        }

        $this->insertRows($user, $version, $rows);

        return ['bindings' => count($rows), 'changed' => $deleted > 0 || $rows !== []];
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
     * @param  array<string, array<string, mixed>>  $rows
     */
    private function insertRows(User $user, int $version, array $rows): void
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

    /**
     * An affected active account always moves to a new snapshot generation,
     * even when its role currently contributes no bindings. Page grants and
     * role status are authorization changes too, so an unchanged role-derived
     * row count must not leave stale sessions usable.
     *
     * @param  array{bindings: int, changed: bool}  $result
     */
    private function replayWhenNeeded(User $user, array $result, string $reason): void
    {
        if (! $user->isActive()) {
            return;
        }

        $this->snapshot->replay($user, $reason);
    }
}
