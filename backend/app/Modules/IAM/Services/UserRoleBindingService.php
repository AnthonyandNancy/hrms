<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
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
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\SodRules;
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
        private readonly CaseMembershipDirectory $cases,
        private readonly PayrollRunMembershipDirectory $payroll,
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
        $businessDate = $this->businessDates->today()->value();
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
                    $businessDate,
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
        $roleCodes = $this->roleCodesForReplacement($userId, $bindings);

        return $this->catalogLock->run(fn (): array => DB::transaction(function () use (
            $userId,
            $expectedVersion,
            $catalogVersion,
            $bindings,
            $reason,
            $actorUserId,
            $request,
            $roleCodes,
            $acknowledgeSodRisk,
        ): array {
            $lockedRoles = $this->lockRoles($roleCodes);
            $lockedRoleCodes = $lockedRoles->keys()->map(static fn (mixed $code): string => (string) $code)->all();
            $currentCatalog = $this->lockedCatalogVersion();
            if ($currentCatalog !== $catalogVersion) {
                throw new ConflictException('The IAM catalog changed since it was loaded.', [
                    'reason' => 'STALE_CATALOG',
                    'expected_catalog_version' => $catalogVersion,
                    'current_catalog_version' => $currentCatalog,
                ]);
            }
            /** @var User $user */
            $user = User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();
            $allCurrentRows = UserRole::query()
                ->where('user_id', $userId)
                ->where('auth_version', (int) $user->auth_version)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->with(['role', 'anchors'])
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            $candidateRoleCodes = $this->existingRoleCodes(array_map(static fn (array $binding): string => strtoupper(trim((string) ($binding['role_code'] ?? ''))), $bindings));
            $currentRoleCodes = $this->existingRoleCodes($allCurrentRows->pluck('role_code')->map(static fn (mixed $code): string => (string) $code)->all());
            $expectedRoleCodes = array_values(array_unique([...$candidateRoleCodes, ...$currentRoleCodes]));
            sort($expectedRoleCodes);
            if ($lockedRoleCodes !== $expectedRoleCodes) {
                throw new ConflictException('The role catalog changed while bindings were being prepared.', ['reason' => 'STALE_CATALOG']);
            }
            $preflightCandidateCodes = array_values(array_unique(array_map(static fn (array $binding): string => strtoupper(trim((string) ($binding['role_code'] ?? ''))), $bindings)));
            $preflightCandidateCodes = array_values(array_filter($preflightCandidateCodes, static fn (string $code): bool => $code !== ''));
            if (array_diff($preflightCandidateCodes, $lockedRoleCodes) !== []) {
                throw new ValidationException(['bindings' => ['Role changed while preparing the replacement.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
            $this->assertUserVersion($user, $expectedVersion);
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
        }, 3));
    }

    /**
     * @param  Collection<int,UserRole>  $current
     * @param  Collection<int,UserRole>  $allCurrentRows
     * @param  list<array<string,mixed>>  $bindings
     * @param  Collection<string,Role>  $lockedRoles
     * @return list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null,parameters:list<array{key:string,anchor_type:string,anchor_id:int}>}>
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
            $roleExpiry = $role?->expires_at === null ? null : CarbonImmutable::parse((string) $role->expires_at);
            if (! $role instanceof Role || (string) $role->status !== 'ACTIVE' || ($roleExpiry !== null && $roleExpiry->lessThanOrEqualTo($now))) {
                throw new ValidationException(["bindings.{$index}.role_code" => ['Role is missing, inactive, or expired.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
            $from = $this->parseDate($raw['valid_from'] ?? null, $now->startOfDay());
            $to = isset($raw['valid_to']) && $raw['valid_to'] !== '' ? $this->parseDate($raw['valid_to'], null) : null;
            if ($roleExpiry !== null && $roleExpiry->lessThanOrEqualTo($from)) {
                throw new ValidationException(["bindings.{$index}.valid_from" => ['The role expires before this binding becomes effective.']], 'The given data was invalid.', ['reason' => 'ROLE_INACTIVE']);
            }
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

        $scheduledRows = $allCurrentRows->filter(fn (UserRole $row): bool => ! $current->contains('id', (int) $row->id));
        $overlapSet = [...$candidates, ...$scheduledRows
            ->filter(fn (UserRole $row): bool => (string) $row->state === 'ACTIVE'
                && $row->revoked_at === null
                && $row->role instanceof Role
                && (string) $row->role->status === 'ACTIVE'
                && ($row->role->expires_at === null || CarbonImmutable::parse((string) $row->role->expires_at)->greaterThan(CarbonImmutable::parse((string) $row->valid_from)))
                && CarbonImmutable::parse((string) $row->valid_from)->greaterThanOrEqualTo(BindingValidity::nextDayStart($now->toDateString()))
                && ($row->valid_to === null || CarbonImmutable::parse((string) $row->valid_to)->greaterThan(CarbonImmutable::parse((string) $row->valid_from))))
            ->map(fn (UserRole $row): array => [
                'binding_id' => (string) $row->binding_key,
                'role_code' => (string) $row->role_code,
                'valid_from' => CarbonImmutable::parse((string) $row->valid_from)->utc(),
                'valid_to' => $row->valid_to === null ? null : CarbonImmutable::parse((string) $row->valid_to)->utc(),
                'parameters' => $row->anchors->map(static fn (UserRoleAnchor $anchor): array => [
                    'key' => (string) $anchor->parameter_key,
                    'anchor_type' => (string) $anchor->anchor_type,
                    'anchor_id' => (int) $anchor->anchor_id,
                ])->all(),
            ])
            ->all()];
        $this->assertNoOverlaps($overlapSet);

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
        $seenKeys = [];
        foreach ($rawParameters as $parameterIndex => $raw) {
            if (! is_array($raw)) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}" => ['Parameter must be an object.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETERS_INVALID']);
            }
            $key = trim((string) ($raw['key'] ?? ''));
            $type = strtoupper(trim((string) ($raw['anchor_type'] ?? '')));
            $id = filter_var($raw['anchor_id'] ?? null, FILTER_VALIDATE_INT);
            if ($key !== '' && isset($seenKeys[$key])) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}.key" => ['Parameter keys must be unique.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETER_DUPLICATE']);
            }
            if ($key !== '') {
                $seenKeys[$key] = true;
            }
            if ($key === '' || ! isset($required[$key]) || $required[$key] !== $type || $id === false || $id === null || $id < 1) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}" => ['Parameter does not match a required role anchor.']], 'The given data was invalid.', ['reason' => 'BINDING_PARAMETER_MISMATCH']);
            }
            $anchorExists = match ($type) {
                AnchorType::ORG_UNIT->value, AnchorType::ORG_SUBTREE->value => $this->organization->orgUnitExists($id),
                AnchorType::CASE->value => $this->cases->caseExists($id),
                AnchorType::PAYROLL_RUN->value => $this->payroll->runExists($id),
                default => false,
            };
            if (! $anchorExists) {
                throw new ValidationException(["bindings.{$index}.parameters.{$parameterIndex}.anchor_id" => ['The selected anchor does not exist.']], 'The given data was invalid.', ['reason' => 'ANCHOR_NOT_FOUND']);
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
                ? CarbonImmutable::parse('2038-01-19T03:14:06Z')
                : CarbonImmutable::parse((string) $row->valid_to)->utc();
            $roleExpiry = $row->role?->expires_at === null
                ? null
                : CarbonImmutable::parse((string) $row->role->expires_at)->utc();
            if ($roleExpiry !== null && $roleExpiry->lessThan($oldEnd)) {
                $oldEnd = $roleExpiry;
            }
            $newEnd = $replacement === null
                ? null
                : ($replacement['valid_to'] ?? CarbonImmutable::parse('2038-01-19T03:14:06Z'));
            if ($newEnd !== null && $roleExpiry !== null && $roleExpiry->lessThan($newEnd)) {
                $newEnd = $roleExpiry;
            }
            $startWasDelayed = $replacement !== null
                && $replacement['valid_from']->greaterThan(CarbonImmutable::parse((string) $row->valid_from)->utc());
            $roleWasChanged = $replacement !== null && $replacement['role_code'] !== 'SUPER_ADMIN';
            if ($replacement === null || $roleWasChanged || $startWasDelayed || $newEnd === null || $newEnd->lessThan($oldEnd)) {
                $endangeredIds[] = (int) $row->id;
            }
        }

        if ($endangeredIds !== []) {
            $this->adminProtection->assertNotLastSuperAdminRoleRemoval((int) $user->id, $endangeredIds, $actorUserId);
        }
    }

    /**
     * @param  list<string>  $codes
     * @return list<string>
     */
    private function existingRoleCodes(array $codes): array
    {
        $normalized = array_values(array_unique(array_filter($codes, static fn (string $code): bool => $code !== '')));
        if ($normalized === []) {
            return [];
        }

        return Role::query()->whereIn('code', $normalized)->orderBy('code')->pluck('code')->map(static fn (mixed $code): string => (string) $code)->all();
    }

    /**
     * Lock complete role definitions before catalog revision or user rows.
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
        $codes = $this->existingRoleCodes(array_map(static fn (array $binding): string => strtoupper(trim((string) ($binding['role_code'] ?? ''))), $bindings));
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
     * @param  list<array{binding_id:string|null,role_code:string,valid_from:CarbonImmutable,valid_to:CarbonImmutable|null,parameters:list<array{key:string,anchor_type:string,anchor_id:int}>}>  $candidates
     * @return list<array{pair:array{0:string,1:string},kind:string}>
     */
    private function replacementSodRisks(User $user, Collection $allCurrentRows, Collection $writableCurrent, array $candidates): array
    {
        $now = $this->clock->now();
        $businessDate = $now->toDateString();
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
                || ($row->role->expires_at !== null && CarbonImmutable::parse((string) $row->role->expires_at)->lessThanOrEqualTo($now))) {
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
            && ($to === null || $to->greaterThan(BindingValidity::dayStart($date)));
    }

    private function isCurrentWritableBinding(UserRole $binding): bool
    {
        $businessDate = $this->businessDates->today()->value();
        if ((string) $binding->state !== 'ACTIVE'
            || $binding->revoked_at !== null
            || ! BindingValidity::isActiveOn(
                CarbonImmutable::parse((string) $binding->valid_from)->format('Y-m-d H:i:s'),
                $binding->valid_to === null
                    ? '2038-01-19 03:14:06'
                    : CarbonImmutable::parse((string) $binding->valid_to)->format('Y-m-d H:i:s'),
                $businessDate,
            )) {
            return false;
        }

        $role = $binding->role;

        return $role !== null
            && (string) $role->status === 'ACTIVE'
            && ($role->expires_at === null || CarbonImmutable::parse((string) $role->expires_at)->greaterThan($this->clock->now()));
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
            'role_name' => $binding->role instanceof Role ? (string) $binding->role->name : (string) $binding->role_code,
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
