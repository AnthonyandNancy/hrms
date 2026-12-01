<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Contracts\PeopleWorkspaceDirectory;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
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
        private readonly OrganizationScopeDirectory $organization,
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
        $now = $this->clock->now();
        $all = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->with(['role', 'anchors'])
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();
        $current = [];
        $history = [];

        foreach ($all as $binding) {
            $row = $this->bindingPayload($binding);
            $isCurrent = (int) $binding->auth_version === (int) $user->auth_version
                && (string) $binding->state === 'ACTIVE'
                && $binding->revoked_at === null
                && BindingValidity::isActiveOn(
                    CarbonImmutable::parse((string) $binding->valid_from)->format('Y-m-d H:i:s'),
                    $binding->valid_to === null
                        ? '2038-01-19 03:14:06'
                        : CarbonImmutable::parse((string) $binding->valid_to)->format('Y-m-d H:i:s'),
                    $now->toDateString(),
                )
                && $binding->role !== null
                && (string) $binding->role->status === 'ACTIVE'
                && ($binding->role->expires_at === null || CarbonImmutable::parse((string) $binding->role->expires_at)->greaterThan($now));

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
     * @return array{user_id:int,auth_version:int,row_version:int,catalog_version:int,bindings:list<array<string,mixed>>}
     */
    public function replace(
        int $userId,
        int $expectedVersion,
        int $catalogVersion,
        array $bindings,
        string $reason,
        int $actorUserId,
        Request $request,
    ): array {
        return $this->catalogLock->run(fn (): array => DB::transaction(function () use (
            $userId,
            $expectedVersion,
            $catalogVersion,
            $bindings,
            $reason,
            $actorUserId,
            $request,
        ): array {
            /** @var User $user */
            $user = User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();
            $current = UserRole::query()
                ->where('user_id', $userId)
                ->where('auth_version', (int) $user->auth_version)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            $this->assertVersions($user, $expectedVersion, $catalogVersion);
            $candidates = $this->validateCandidates($user, $current, $bindings, $actorUserId);
            $this->assertLastSuperAdminPreserved($user, $current, $candidates, $actorUserId);

            $before = $this->bindingPayloads($current);
            $now = $this->clock->now();
            $activeByKey = $current->keyBy(static fn (UserRole $row): string => (string) $row->binding_key);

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

                UserRoleAnchor::query()->where('user_role_id', (int) $roleBinding->id)->delete();
                foreach ($candidate['parameters'] as $parameter) {
                    UserRoleAnchor::query()->create([
                        'user_role_id' => (int) $roleBinding->id,
                        'parameter_key' => $parameter['key'],
                        'anchor_type' => $parameter['anchor_type'],
                        'anchor_id' => $parameter['anchor_id'],
                        'anchor_key' => (string) $parameter['anchor_id'],
                        'created_at' => $now,
                        'updated_at' => $now,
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
                ->with(['role', 'anchors'])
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

            return [
                'user_id' => $userId,
                'auth_version' => (int) $user->auth_version,
                'row_version' => (int) $user->row_version,
                'catalog_version' => $catalogVersion,
                'bindings' => $after,
            ];
        }, 3));
    }

    /**
     * @param  Collection<int,UserRole>  $current
     * @param  list<array<string,mixed>>  $bindings
     * @return list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null,parameters:list<array{key:string,anchor_type:string,anchor_id:int}>}>
     */
    private function validateCandidates(User $user, Collection $current, array $bindings, int $actorUserId): array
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
            $role = Role::query()->whereKey($roleCode)->first();
            if (! $role instanceof Role || (string) $role->status !== 'ACTIVE' || ($role->expires_at !== null && CarbonImmutable::parse((string) $role->expires_at)->lessThanOrEqualTo($now))) {
                throw new ValidationException(["bindings.{$index}.role_code" => ['Role is missing, inactive, or expired.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
            $from = $this->parseDate($raw['valid_from'] ?? null, $now->startOfDay());
            $to = isset($raw['valid_to']) && $raw['valid_to'] !== '' ? $this->parseDate($raw['valid_to'], null) : null;
            if ($to !== null && $to->lessThanOrEqualTo($from)) {
                throw new ValidationException(["bindings.{$index}.valid_to" => ['valid_to must be after valid_from.']], 'The given data was invalid.', ['reason' => 'BINDING_WINDOW_INVALID']);
            }
            $roleExpiry = $role->expires_at === null ? null : CarbonImmutable::parse((string) $role->expires_at);
            if ($to === null && $roleExpiry !== null) {
                $to = $roleExpiry;
            }
            if ($roleExpiry !== null && ($to === null || $to->greaterThan($roleExpiry))) {
                $to = $roleExpiry;
            }

            $parameters = $this->validateParameters($roleCode, $raw['parameters'] ?? [], $index);
            $this->adminProtection->assertRoleAssignmentWithinActorCeiling(
                $actorUserId,
                $roleCode,
                array_combine(
                    array_column($parameters, 'key'),
                    array_map(static fn (array $parameter): array => [
                        'type' => $parameter['anchor_type'],
                        'id' => $parameter['anchor_id'],
                    ], $parameters),
                ) ?: [],
                $from->format('Y-m-d H:i:s'),
                $to?->format('Y-m-d H:i:s'),
            );
            $candidates[] = [
                'binding_id' => $bindingId === null ? null : (string) $bindingId,
                'role_code' => $roleCode,
                'valid_from' => $from,
                'valid_to' => $to,
                'parameters' => $parameters,
            ];
        }

        $this->assertNoOverlaps($candidates);

        return $candidates;
    }

    /** @return list<array{key:string,anchor_type:string,anchor_id:int}> */
    private function validateParameters(string $roleCode, mixed $rawParameters, int $index): array
    {
        if (! is_array($rawParameters)) {
            throw new ValidationException(["bindings.{$index}.parameters" => ['Parameters must be a list.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETERS_INVALID']);
        }
        $grants = RoleCapability::query()->where('role_code', $roleCode)->orderBy('id')->get();
        $required = [];
        foreach ($grants as $grant) {
            if (strtoupper((string) $grant->anchor_mode) === 'BINDING') {
                $required[(string) $grant->anchor_key] = strtoupper((string) $grant->anchor_type);
            }
        }
        $parameters = [];
        foreach ($rawParameters as $parameterIndex => $raw) {
            if (! is_array($raw)) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}" => ['Parameter must be an object.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETERS_INVALID']);
            }
            $key = trim((string) ($raw['key'] ?? ''));
            $type = strtoupper(trim((string) ($raw['anchor_type'] ?? '')));
            $id = filter_var($raw['anchor_id'] ?? null, FILTER_VALIDATE_INT);
            if ($key === '' || ! isset($required[$key]) || $required[$key] !== $type || $id === false || $id === null || $id < 1) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}" => ['Parameter does not match a required role anchor.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETER_MISMATCH']);
            }
            if ($type === AnchorType::ORG_UNIT->value || $type === AnchorType::ORG_SUBTREE->value) {
                if (! $this->organization->orgUnitExists($id)) {
                    throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}.anchor_id" => ['Organization anchor does not exist.']], 'The given data was invalid.', ['reason' => 'ANCHOR_NOT_FOUND']);
                }
            }
            $parameters[] = ['key' => $key, 'anchor_type' => $type, 'anchor_id' => $id];
        }
        if (count($parameters) !== count($required)) {
            throw new ValidationException(["bindings.{$index}.parameters" => ['All role parameters must be supplied exactly once.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETER_REQUIRED']);
        }

        return $parameters;
    }

    /**
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null,parameters:list<array{key:string,anchor_type:string,anchor_id:int}>}>  $candidates
     */
    private function assertNoOverlaps(array $candidates): void
    {
        $end = '9999-12-31 23:59:59';
        for ($i = 0; $i < count($candidates); $i++) {
            for ($j = $i + 1; $j < count($candidates); $j++) {
                $left = $candidates[$i];
                $right = $candidates[$j];
                if ($left['role_code'] !== $right['role_code']) {
                    continue;
                }
                $leftAnchors = array_map(static fn (array $row): string => $row['anchor_type'].':'.$row['anchor_id'], $left['parameters']);
                $rightAnchors = array_map(static fn (array $row): string => $row['anchor_type'].':'.$row['anchor_id'], $right['parameters']);
                sort($leftAnchors);
                sort($rightAnchors);
                if ($leftAnchors !== $rightAnchors) {
                    continue;
                }
                $overlap = $left['valid_from']->format('Y-m-d H:i:s') < ($right['valid_to']?->format('Y-m-d H:i:s') ?? $end)
                    && $right['valid_from']->format('Y-m-d H:i:s') < ($left['valid_to']?->format('Y-m-d H:i:s') ?? $end);
                if ($overlap) {
                    throw new ValidationException(['bindings' => ['Two bindings for the same role, anchors and validity window overlap.']], 'The given data was invalid.', ['reason' => 'BINDING_OVERLAP']);
                }
            }
        }
    }

    /**
     * @param  Collection<int,UserRole>  $current
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null,parameters:list<array{key:string,anchor_type:string,anchor_id:int}>}>  $candidates
     */
    private function assertLastSuperAdminPreserved(User $user, Collection $current, array $candidates, int $actorUserId): void
    {
        $remains = false;
        foreach ($candidates as $candidate) {
            if ($candidate['role_code'] === 'SUPER_ADMIN'
                && $candidate['valid_from']->lessThan($this->clock->now()->addDay()->startOfDay())
                && ($candidate['valid_to'] === null || $candidate['valid_to']->greaterThan($this->clock->now()->startOfDay()))) {
                $remains = true;
            }
        }
        if ($remains) {
            return;
        }
        foreach ($current as $row) {
            if ((string) $row->role_code === 'SUPER_ADMIN') {
                $this->adminProtection->assertNotLastSuperAdminRoleCodeRemoval((int) $user->id, 'SUPER_ADMIN', $actorUserId);

                return;
            }
        }
    }

    private function assertVersions(User $user, int $expectedVersion, int $catalogVersion): void
    {
        if ((int) $user->row_version !== $expectedVersion) {
            throw new ConflictException('The user role bindings changed since they were loaded.', [
                'reason' => 'USER_VERSION_CONFLICT',
                'expected_version' => $expectedVersion,
                'current_version' => (int) $user->row_version,
            ]);
        }
        $currentCatalog = $this->lockedCatalogVersion();
        if ($currentCatalog !== $catalogVersion) {
            throw new ConflictException('The IAM catalog changed since it was loaded.', [
                'reason' => 'STALE_CATALOG',
                'expected_catalog_version' => $catalogVersion,
                'current_catalog_version' => $currentCatalog,
            ]);
        }
    }

    private function lockedCatalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version')->lockForUpdate()->value('version') ?? 0);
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

    private function parseDate(mixed $raw, ?CarbonImmutable $default): CarbonImmutable
    {
        if ($raw === null || $raw === '') {
            if ($default !== null) {
                return $default;
            }
            throw new ValidationException(['valid_to' => ['A date-time is required.']], 'The given data was invalid.', ['reason' => 'BINDING_WINDOW_INVALID']);
        }
        try {
            return CarbonImmutable::parse((string) $raw)->utc();
        } catch (\Throwable) {
            throw new ValidationException(['valid_from' => ['A valid date-time is required.']], 'The given data was invalid.', ['reason' => 'BINDING_WINDOW_INVALID']);
        }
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
        $binding->loadMissing(['role', 'anchors']);

        return [
            'binding_id' => (string) $binding->binding_key,
            'role_code' => (string) $binding->role_code,
            'role_name' => (string) $binding->role->name,
            'state' => (string) $binding->state,
            'parameters' => $binding->anchors->map(static fn (UserRoleAnchor $anchor): array => [
                'key' => (string) $anchor->parameter_key,
                'anchor_type' => (string) $anchor->anchor_type,
                'anchor_id' => $anchor->anchor_id === null ? null : (int) $anchor->anchor_id,
            ])->values()->all(),
            'valid_from' => CarbonImmutable::parse((string) $binding->valid_from)->utc()->toIso8601ZuluString(),
            'valid_to' => $binding->valid_to === null
                ? null
                : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toIso8601ZuluString(),
            'granted_by' => $binding->granted_by === null ? null : (int) $binding->granted_by,
            'reason' => (string) $binding->reason,
            'source' => 'USER_ROLE',
            'row_version' => (int) $binding->row_version,
        ];
    }
}
