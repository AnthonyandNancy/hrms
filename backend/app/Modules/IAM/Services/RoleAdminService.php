<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\DynamicAnchorCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Ordinary role authoring. Capability semantics are read from the code-owned
 * catalog; this service only writes role/capability selections and delegates
 * user snapshot materialization to the single authorization materializer.
 */
final class RoleAdminService
{
    private const PROTECTED_ROLE_MESSAGE = 'The protected SUPER_ADMIN role cannot be changed through this operation.';

    public function __construct(
        private readonly CapabilityCatalog $catalog,
        private readonly CapabilityAvailability $availability,
        private readonly AuthorizationMaterializer $materializer,
        private readonly Clock $clock,
        private readonly SessionManager $sessions,
        private readonly AuditRecorder $audit,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly RoleReferenceService $roleReferences,
        private readonly RolePageService $rolePages,
        private readonly CatalogPublicationLock $publicationLock,
    ) {}

    /**
     * @param  array{code: string, name: string, purpose: string, owner: int, kind?: string, status?: string, expires_at?: string|null, capabilities?: list<array{capability: string, anchor_type: string, anchor_mode?: string, anchor_key?: string, anchor_id?: int|null, field_profile: string}>}  $data
     * @return array<string, mixed>
     */
    public function create(array $data): array
    {
        $code = strtoupper(trim($data['code']));

        if (! RoleTemplateCatalog::validateCode($code)) {
            throw new ValidationException(['code' => ['Role codes must be structural uppercase identifiers.']], 'The given data was invalid.', ['reason' => 'ROLE_CODE_INVALID']);
        }

        if ($code === 'SUPER_ADMIN') {
            throw new ValidationException(
                ['code' => ['SUPER_ADMIN is reserved for the protected role preset.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_CODE_RESERVED'],
            );
        }

        if (Role::query()->whereKey($code)->exists()) {
            throw new ConflictException('This role code already exists.', ['reason' => 'ROLE_CODE_EXISTS']);
        }

        $this->assertNonEmptyPurpose((string) $data['purpose']);
        $kind = strtoupper((string) ($data['kind'] ?? 'NORMAL'));
        $status = strtoupper((string) ($data['status'] ?? 'ACTIVE'));
        $expiresAt = $this->normalizedExpiry($data['expires_at'] ?? null);
        if ($kind === 'TEMPORARY' && $expiresAt === null) {
            throw new ValidationException(['expires_at' => ['Temporary roles require an expiry date.']], 'The given data was invalid.', ['reason' => 'ROLE_EXPIRY_REQUIRED']);
        }
        if (! in_array($kind, ['NORMAL', 'TEMPORARY'], true) || ! in_array($status, ['ACTIVE', 'DRAFT'], true)) {
            throw new ValidationException(['kind' => ['Unsupported role kind or status.']], 'The given data was invalid.', ['reason' => 'ROLE_STATE_INVALID']);
        }
        $grants = $this->validateGrants((array) ($data['capabilities'] ?? []));

        return DB::transaction(function () use ($data, $code, $grants, $kind, $status, $expiresAt): array {
            /** @var Role $role */
            $role = Role::query()->create([
                'code' => $code,
                'name' => trim((string) $data['name']),
                'kind' => $kind,
                'status' => $status,
                'version' => 1,
                'owner' => (int) $data['owner'],
                'purpose' => trim((string) $data['purpose']),
                'expires_at' => $expiresAt,
            ]);

            $this->replaceGrants($code, $grants);

            return $this->payload($role);
        });
    }

    /**
     * @param  array{code: string, name: string, purpose: string, owner: int}  $data
     * @return array<string, mixed>
     */
    public function copy(string $sourceCode, array $data): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($sourceCode, $data): array {
            $this->publicationLock->lockRevisionWriter();
            $catalogVersion = (int) (IamCatalogRevision::query()
                ->where('status', 'PUBLISHED')
                ->orderByDesc('version')
                ->lockForUpdate()
                ->value('version') ?? 0);
            /** @var Role|null $source */
            $source = Role::query()->whereKey(strtoupper(trim($sourceCode)))->lockForUpdate()->first();

            if ($source === null) {
                throw new NotFoundOrForbiddenException;
            }

            $this->assertRoleMutable($source);

            $code = strtoupper(trim($data['code']));

            if (! RoleTemplateCatalog::validateCode($code)) {
                throw new ValidationException(['code' => ['Role codes must be structural uppercase identifiers.']], 'The given data was invalid.', ['reason' => 'ROLE_CODE_INVALID']);
            }

            if ($code === 'SUPER_ADMIN') {
                throw new ValidationException(
                    ['code' => ['SUPER_ADMIN is reserved for the protected role preset.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_CODE_RESERVED'],
                );
            }

            if (Role::query()->whereKey($code)->exists()) {
                throw new ConflictException('This role code already exists.', ['reason' => 'ROLE_CODE_EXISTS']);
            }

            $this->assertNonEmptyPurpose((string) $data['purpose']);
            $grants = RoleCapability::query()
                ->where('role_code', (string) $source->code)
                ->orderBy('id')
                ->get()
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])->all();

            // A copy preserves the source role's concrete anchors and dynamic
            // resolver declarations exactly as authored. A source role whose
            // fixed anchors were never resolved cannot be copied, because a
            // scope-less fixed grant would grant nothing.
            $validated = $this->validateGrants($grants);
            $this->adminProtection->assertRoleGrantListAllowed((int) $data['owner'], $validated);

            $pages = $this->rolePages->availablePageCodes((string) $source->code);

            $uiPermissions = $this->rolePages->availableUiPermissionSnapshot((string) $source->code, $catalogVersion);

            /** @var Role $role */
            $role = Role::query()->create([
                'code' => $code,
                'name' => trim((string) $data['name']),
                'kind' => 'NORMAL',
                'status' => 'DRAFT',
                'version' => 1,
                'owner' => (int) $data['owner'],
                'purpose' => trim((string) $data['purpose']),
                'expires_at' => (string) $source->kind === 'TEMPORARY' ? $source->expires_at : null,
            ]);

            $this->replaceGrants($code, $validated);
            foreach ($pages as $pageCode) {
                RolePage::query()->create(['role_code' => $code, 'page_code' => $pageCode, 'created_at' => $this->clock->now()]);
            }

            $this->rolePages->replaceUiPermissions($code, $uiPermissions);
            $payload = $this->payload($role);
            $this->audit->record(
                actorUserId: (int) $data['owner'],
                action: 'iam.role.copied',
                aggregateType: 'role',
                aggregateId: $code,
                after: [...$payload, 'pages' => $pages, 'ui_permissions' => $uiPermissions],
                metadata: [
                    'source_role_code' => (string) $source->code,
                    'source_version' => (int) $source->version,
                    'catalog_version' => $catalogVersion,
                ],
            );

            return $payload;
        }));
    }

    /**
     * Rename an ordinary role. The code is immutable because it is the
     * identity used by bindings, role_pages and user_roles.
     *
     * @param  array{name?: string, purpose?: string|null, kind?: string, expires_at?: string|null}  $data
     * @return array<string, mixed>
     */
    public function rename(string $roleCode, array $data, int $actorUserId = 0): array
    {
        if (array_key_exists('status', $data)) {
            throw new ValidationException(['status' => ['Use the role lifecycle endpoint to change status.']], 'The given data was invalid.', ['reason' => 'ROLE_STATUS_LIFECYCLE_REQUIRED']);
        }

        $code = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($code, $data, $actorUserId): array {
            /** @var Role|null $role */
            $role = Role::query()->whereKey($code)->lockForUpdate()->first();

            if ($role === null) {
                throw new NotFoundOrForbiddenException;
            }

            if ($role->isProtected() && ! $this->adminProtection->isSuperAdmin($actorUserId)) {
                throw new ConflictException(self::PROTECTED_ROLE_MESSAGE, ['reason' => 'PROTECTED_ROLE_IMMUTABLE']);
            }

            $nextKind = array_key_exists('kind', $data) ? strtoupper((string) $data['kind']) : (string) $role->kind;
            $nextExpiry = array_key_exists('expires_at', $data)
                ? $this->normalizedExpiry($data['expires_at'])
                : $this->normalizedExpiry($role->expires_at);
            $expiryChanged = $nextKind !== (string) $role->kind
                || $nextExpiry !== $this->normalizedExpiry($role->expires_at);
            if ($expiryChanged) {
                $utcDate = $this->clock->now()->utc()->toDateString();
                $nextDayStart = BindingValidity::nextDayStart($utcDate);
                $liveAssignments = UserRole::query()
                    ->where('role_code', (string) $role->code)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->whereHas('user', static fn ($query) => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                    ->where(static fn ($query) => $query->whereNull('valid_to')->orWhere('valid_to', '>=', $nextDayStart))
                    ->orderBy('id')
                    ->lockForUpdate()
                    ->first(['id']);
                if ($liveAssignments !== null) {
                    throw new ConflictException(
                        'Role kind or expiry cannot change while current or scheduled assignments exist.',
                        ['reason' => 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE'],
                    );
                }
            }

            if (array_key_exists('name', $data)) {
                $role->name = trim((string) $data['name']);
            }
            if (array_key_exists('purpose', $data)) {
                $this->assertNonEmptyPurpose((string) $data['purpose']);
                $role->purpose = trim((string) $data['purpose']);
            }
            if (array_key_exists('kind', $data)) {
                $role->kind = strtoupper((string) $data['kind']);
            }
            if (array_key_exists('expires_at', $data)) {
                $role->expires_at = $this->normalizedExpiry($data['expires_at']);
            }
            if ((string) $role->kind === 'TEMPORARY' && $role->expires_at === null) {
                throw new ValidationException(['expires_at' => ['Temporary roles require an expiry date.']], 'The given data was invalid.', ['reason' => 'ROLE_EXPIRY_REQUIRED']);
            }
            if (! in_array((string) $role->kind, ['NORMAL', 'TEMPORARY'], true)) {
                throw new ValidationException(['kind' => ['Unsupported role kind.']], 'The given data was invalid.', ['reason' => 'ROLE_STATE_INVALID']);
            }
            if ($expiryChanged) {
                $role->version = (int) $role->version + 1;
            }
            $role->save();

            return $this->payload($role->refresh());
        });
    }

    private function normalizedExpiry(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof CarbonInterface) {
            $date = $value->utc()->toDateString();
        } elseif (is_string($value)
            && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1
            && BusinessDate::tryFrom($value) !== null) {
            $date = $value;
        } else {
            throw new ValidationException(
                ['expires_at' => ['Role expiry must be a real calendar date in YYYY-MM-DD format.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_EXPIRY_DATE_INVALID'],
            );
        }

        return $date.' 00:00:00';
    }

    /**
     * Delete an unused ordinary role. Protected SUPER_ADMIN is never
     * deletable, and a role still current for a user is refused rather than
     * silently stripping authority.
     *
     * @return array{role_code: string, deleted: bool}
     */
    public function delete(string $roleCode): array
    {
        $code = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($code): array {
            /** @var Role|null $role */
            $role = Role::query()->whereKey($code)->lockForUpdate()->first();

            if ($role === null) {
                throw new NotFoundOrForbiddenException;
            }

            $this->assertRoleMutable($role);

            $references = $this->roleReferences->counts((string) $role->code);
            if (array_sum($references) > 0) {
                throw new ConflictException('This role is referenced by a domain workflow.', ['reason' => 'ROLE_REFERENCED', 'references' => $references]);
            }

            $utcDate = $this->clock->now()->utc()->toDateString();
            $nextDayStart = BindingValidity::nextDayStart($utcDate);
            $holderIds = UserRole::query()
                ->where('role_code', (string) $role->code)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->whereHas('user', static fn ($query): mixed => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                ->where(static fn ($query): mixed => $query
                    ->whereNull('valid_to')
                    ->orWhere('valid_to', '>=', $nextDayStart))
                ->orderBy('id')
                ->lockForUpdate()
                ->pluck('id')
                ->all();
            $holders = count($holderIds);

            if ($holders > 0) {
                throw new ConflictException(
                    'This role is still assigned to users.',
                    ['reason' => 'ROLE_IN_USE', 'holders' => $holders],
                );
            }

            $cliPrincipalIds = AuthorityBinding::query()
                ->where('source_type', 'CLI')
                ->where('purpose_code', 'CLI_'.$code)
                ->orderBy('id')
                ->lockForUpdate()
                ->pluck('principal_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->unique()
                ->values()
                ->all();
            AuthorityBinding::query()
                ->where('source_type', 'CLI')
                ->where('purpose_code', 'CLI_'.$code)
                ->delete();

            RoleCapability::query()->where('role_code', (string) $role->code)->delete();
            RolePage::query()->where('role_code', (string) $role->code)->delete();
            $role->delete();
            if ($cliPrincipalIds !== []) {
                $this->materializer->rebuildForUsers($cliPrincipalIds, 'role.cli_authority.removed', true);
            }

            return ['role_code' => (string) $role->code, 'deleted' => true];
        });
    }

    /** @return array<string, mixed> */
    public function detail(string $roleCode): array
    {
        return $this->listRow($this->getRole($roleCode));
    }

    /** @return list<array<string, mixed>> */
    public function list(): array
    {
        $roles = Role::query()->orderByDesc('kind')->orderBy('code')->get();
        $codes = $roles->pluck('code')->map(static fn (mixed $code): string => (string) $code)->all();
        $grantsByRole = RoleCapability::query()
            ->whereIn('role_code', $codes)
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_key')
            ->get()
            ->groupBy(static fn (RoleCapability $grant): string => (string) $grant->role_code);
        $assignmentsByRole = UserRole::query()
            ->whereIn('role_code', $codes)
            ->whereHas('user', static fn ($query): mixed => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
            ->orderBy('id')
            ->get()
            ->groupBy(static fn (UserRole $assignment): string => (string) $assignment->role_code);
        $pageCounts = RolePage::query()
            ->whereIn('role_code', $codes)
            ->selectRaw('role_code, COUNT(*) AS aggregate')
            ->groupBy('role_code')
            ->pluck('aggregate', 'role_code');
        $utcDate = $this->clock->now()->utc()->toDateString();
        $activeUserIdsByRole = $assignmentsByRole->map(
            static fn (Collection $assignments): array => $assignments->filter(static fn (UserRole $assignment): bool => (string) $assignment->state === 'ACTIVE'
                && $assignment->revoked_at === null
                && BindingValidity::isActiveOn(
                    CarbonImmutable::parse((string) $assignment->valid_from)->format('Y-m-d H:i:s'),
                    $assignment->valid_to === null
                        ? null
                        : CarbonImmutable::parse((string) $assignment->valid_to)->format('Y-m-d H:i:s'),
                    $utcDate,
                ))->pluck('user_id')->unique()->values()->all(),
        );
        $allActiveUserIds = $activeUserIdsByRole->flatten()->unique()->values()->all();
        $activeUsers = $allActiveUserIds === []
            ? collect()
            : User::query()
                ->whereIn('id', $allActiveUserIds)
                ->where('status', User::STATUS_ACTIVE)
                ->pluck('id')
                ->mapWithKeys(static fn (mixed $id): array => [(int) $id => true]);

        return $roles->map(fn (Role $role): array => $this->listRow(
            role: $role,
            grants: $grantsByRole->get((string) $role->code, collect()),
            assignments: $assignmentsByRole->get((string) $role->code, collect()),
            pageCount: (int) ($pageCounts[(string) $role->code] ?? 0),
            activeUserIds: $activeUserIdsByRole->get((string) $role->code, []),
            activeUsers: $activeUsers,
        ))->all();
    }

    /**
     * @param  Collection<int, RoleCapability>  $grants
     * @param  Collection<int, UserRole>  $assignments
     * @param  list<int>  $activeUserIds
     * @param  Collection<int, true>  $activeUsers
     * @return array<string, mixed>
     */
    private function listRow(
        Role $role,
        ?Collection $grants = null,
        ?Collection $assignments = null,
        ?int $pageCount = null,
        ?array $activeUserIds = null,
        ?Collection $activeUsers = null,
    ): array {
        $code = (string) $role->code;
        $row = $this->payload($role, $grants);
        $assignments ??= UserRole::query()
            ->where('role_code', $code)
            ->whereHas('user', static fn ($query): mixed => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
            ->orderBy('id')
            ->get();
        $utcDate = $this->clock->now()->utc()->toDateString();
        $activeUserIds ??= $assignments->filter(static fn (UserRole $assignment): bool => (string) $assignment->state === 'ACTIVE'
            && $assignment->revoked_at === null
            && BindingValidity::isActiveOn(
                CarbonImmutable::parse((string) $assignment->valid_from)->format('Y-m-d H:i:s'),
                $assignment->valid_to === null
                    ? null
                    : CarbonImmutable::parse((string) $assignment->valid_to)->format('Y-m-d H:i:s'),
                $utcDate,
            ))->pluck('user_id')->unique()->values()->all();
        $activeCount = $activeUsers !== null
            ? count(array_filter($activeUserIds, static fn (int $id): bool => $activeUsers->has($id)))
            : User::query()->whereIn('id', $activeUserIds)->where('status', User::STATUS_ACTIVE)->count();
        $pageCount ??= RolePage::query()->where('role_code', $code)->count();
        $memberCount = $assignments->pluck('user_id')->unique()->count();
        $protected = $role->isProtected();
        $lastSuper = $code === 'SUPER_ADMIN' && $activeCount <= 1;

        return $row + [
            'is_template' => $protected, 'capability_count' => count($row['capabilities']), 'page_count' => $pageCount,
            'member_count' => $memberCount, 'active_member_count' => $activeCount,
            'counts' => ['capabilities' => count($row['capabilities']), 'pages' => $pageCount, 'members' => $memberCount, 'active_members' => $activeCount],
            'last_superadmin_safe' => ['is_super_admin' => $code === 'SUPER_ADMIN', 'is_last_super_admin' => $lastSuper,
                'can_assign_users' => ! $protected, 'can_edit' => ! $protected, 'can_disable' => ! $protected && (string) $role->status === 'ACTIVE',
                'can_delete' => ! $protected && $memberCount === 0],
            'actions' => ['edit' => ! $protected, 'copy' => true, 'disable' => ! $protected && (string) $role->status === 'ACTIVE',
                'activate' => ! $protected && in_array((string) $role->status, ['DRAFT', 'DISABLED'], true), 'delete' => ! $protected && $memberCount === 0, 'assign_users' => ! $protected],
            'blockers' => $protected ? [['reason' => 'PROTECTED_ROLE_IMMUTABLE', 'message' => self::PROTECTED_ROLE_MESSAGE]] : [],
        ];
    }

    /** @return array<string, mixed> */
    public function disablePreview(string $roleCode): array
    {
        $role = $this->getRole($roleCode);
        $rows = $this->effectiveAssignmentRows((string) $role->code);
        $ids = $rows->pluck('user_id')->unique()->map(static fn ($id): int => (int) $id)->values()->all();

        return ['role_code' => (string) $role->code, 'status' => (string) $role->status,
            'affected_user_ids' => $ids, 'affected_user_count' => count($ids)];
    }

    /** @return array<string, mixed> */
    public function disable(string $roleCode, int $actorUserId, ?string $reason = null): array
    {
        $code = strtoupper(trim($roleCode));

        return DB::transaction(function () use ($code, $actorUserId, $reason): array {
            $role = Role::query()->whereKey($code)->lockForUpdate()->first();
            if (! $role instanceof Role) {
                throw new NotFoundOrForbiddenException;
            }
            $this->assertRoleMutable($role);
            if ((string) $role->status !== 'ACTIVE') {
                throw new ConflictException('Only an active role can be disabled.', ['reason' => 'ROLE_NOT_ACTIVE']);
            }
            $rows = $this->effectiveAssignmentRows($code, true);
            $byUser = $rows->groupBy(static fn (UserRole $row): int => (int) $row->user_id);
            foreach ($byUser as $userId => $assignments) {
                $this->adminProtection->assertNotLastSuperAdminRoleCodeRemoval((int) $userId, $code, $actorUserId);
                foreach ($assignments as $assignment) {
                    $assignment->forceFill(['state' => 'REVOKED', 'revoked_at' => $this->clock->now(),
                        'revoked_by' => $actorUserId, 'row_version' => (int) $assignment->row_version + 1])->save();
                }
            }
            $cliBindings = AuthorityBinding::query()
                ->where('source_type', 'CLI')
                ->where('purpose_code', 'CLI_'.$code)
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            $ids = array_values(array_unique([
                ...array_map('intval', $byUser->keys()->all()),
                ...$cliBindings->pluck('principal_id')->map(static fn (mixed $id): int => (int) $id)->all(),
            ]));
            $cliBindings->each->delete();
            $role->forceFill(['status' => 'DISABLED', 'version' => (int) $role->version + 1])->save();
            foreach ($ids as $userId) {
                $this->sessions->revokeAllForUser($userId);
            }
            $bindings = $this->materializer->rebuildForUsers($ids, 'role.disabled', true);
            $this->audit->record($actorUserId, 'iam.role.disabled', 'role', $code, ['status' => 'ACTIVE'],
                ['status' => 'DISABLED'], ['reason' => $reason, 'affected_user_ids' => $ids]);

            return ['role' => $this->payload($role->refresh()), 'revoked_user_count' => count($ids),
                'affected_user_ids' => $ids, 'replayed_bindings' => $bindings];
        }, 3);
    }

    /** @return array<string, mixed> */
    public function activate(string $roleCode, int $actorUserId): array
    {
        return DB::transaction(function () use ($roleCode, $actorUserId): array {
            $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->lockForUpdate()->first();
            if (! $role instanceof Role) {
                throw new NotFoundOrForbiddenException;
            }
            $this->assertRoleMutable($role);
            $previousStatus = (string) $role->status;
            if (! in_array($previousStatus, ['DRAFT', 'DISABLED'], true)) {
                throw new ConflictException('Only draft or disabled roles can be activated.', ['reason' => 'ROLE_NOT_ACTIVATABLE']);
            }
            $role->forceFill(['status' => 'ACTIVE', 'version' => (int) $role->version + 1])->save();
            $this->audit->record($actorUserId, 'iam.role.activated', 'role', (string) $role->code,
                ['status' => $previousStatus], ['status' => 'ACTIVE'], ['transition' => $previousStatus.'->ACTIVE']);

            return ['role' => $this->payload($role->refresh())];
        }, 3);
    }

    /** @return Collection<int, UserRole> */
    private function effectiveAssignmentRows(string $code, bool $lock = false): Collection
    {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($utcDate);
        $query = UserRole::query()->where('role_code', $code)->where('state', 'ACTIVE')->whereNull('revoked_at')
            ->whereHas('user', static fn ($query): mixed => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
            ->where('valid_from', '<', $nextDayStart)
            ->where(static fn ($q) => $q->whereNull('valid_to')->orWhere('valid_to', '>=', $nextDayStart));
        if ($lock) {
            $query->lockForUpdate();
        }

        return $query->orderBy('user_id')->orderBy('id')->get();
    }

    private function getRole(string $code): Role
    {
        return Role::query()->whereKey(strtoupper(trim($code)))->first() ?? throw new NotFoundOrForbiddenException;
    }

    /**
     * Replace capabilities and rematerialize every current holder exactly once.
     *
     * @param  list<array{capability: string, anchor_type: string, anchor_mode?: string, anchor_key?: string, anchor_id?: int|null, field_profile: string}>  $capabilities
     * @return array<string, mixed>
     */
    public function replaceCapabilities(
        string $roleCode,
        array $capabilities,
        bool $materialize = true,
    ): array {
        /** @var Role|null $role */
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertRoleMutable($role);
        $grants = $this->validateGrants($capabilities);

        return DB::transaction(function () use ($role, $grants, $materialize): array {
            $this->replaceGrants((string) $role->code, $grants);

            if ($materialize) {
                $this->materializer->rebuildForRole((string) $role->code, 'role.capabilities.changed');
            }

            return $this->payload($role->refresh());
        });
    }

    /**
     * Materialize an already-written role authorization exactly once.
     *
     * @return array<string, mixed>
     */
    public function materializeRoleAuthorization(
        string $roleCode,
        string $reason,
        bool $forceReplay = true,
    ): array {
        return $this->materializer->rebuildForRole(strtoupper(trim($roleCode)), $reason, $forceReplay);
    }

    /**
     * @param  list<array<string, mixed>>  $capabilities
     * @return list<array{capability: string, anchor_type: string, anchor_mode: string, anchor_key: string, anchor_id: int|null, field_profile: string}>
     */
    public function validateGrants(array $capabilities): array
    {
        $validated = [];
        $seen = [];

        foreach ($capabilities as $index => $row) {
            $code = (string) ($row['capability'] ?? '');

            /** @var CapabilityDefinition|null $definition */
            $definition = $this->catalog->find($code);

            if ($definition === null) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['Unknown capability code.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_CAPABILITY'],
                );
            }

            if (! $this->availability->isActive($code)) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['This capability is not active in the published catalog.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_NOT_ACTIVE', 'capability' => $code],
                );
            }

            $anchor = AnchorType::tryFrom(strtoupper((string) ($row['anchor_type'] ?? '')));

            if ($anchor === null || ! in_array($anchor, $definition->anchorTypes, true)) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_type" => ['This capability does not allow the requested anchor.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_NOT_ALLOWED'],
                );
            }

            $profile = FieldProfile::tryFrom((string) ($row['field_profile'] ?? ''));

            if ($profile === null || $profile->rank() > $definition->fieldProfileMax->rank()) {
                throw new ValidationException(
                    ["capabilities.{$index}.field_profile" => ['The field profile exceeds the capability maximum.']],
                    'The given data was invalid.',
                    ['reason' => 'FIELD_PROFILE_EXCEEDS_CAPABILITY'],
                );
            }

            $mode = strtoupper(trim((string) ($row['anchor_mode'] ?? 'FIXED')));
            $rawAnchorId = $row['anchor_id'] ?? null;
            $anchorId = is_numeric($rawAnchorId) && (int) $rawAnchorId > 0 ? (int) $rawAnchorId : null;
            $anchorKey = trim((string) ($row['anchor_key'] ?? ''));

            if (! in_array($mode, ['FIXED', 'DYNAMIC'], true)) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_mode" => ['Unknown anchor mode.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_MODE_INVALID'],
                );
            }

            if ($mode === 'DYNAMIC') {
                if (! DynamicAnchorCatalog::supports($anchorKey)) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_key" => ['This capability has no such dynamic anchor resolver.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_KEY_NOT_SUPPORTED'],
                    );
                }

                if (! DynamicAnchorCatalog::allows($anchorKey, $anchor)) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_type" => ['The dynamic anchor resolver does not expand this anchor type.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_TYPE_NOT_SUPPORTED'],
                    );
                }

                if ($anchorId !== null) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_id" => ['A DYNAMIC grant must not carry a concrete anchor id.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
                    );
                }

                $anchorKey = (string) $anchorKey;
            } elseif ($anchor->requiresAnchorId()) {
                if ($anchorId === null) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_id" => ['This capability anchor requires an anchor id.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_ID_REQUIRED'],
                    );
                }

                $anchorKey = (string) $anchorId;
            } else {
                if ($anchorId !== null) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_id" => ['This capability anchor must not carry an id.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
                    );
                }

                $anchorKey = '0';
            }

            if (strlen($anchorKey) > 64) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_key" => ['The anchor parameter key exceeds 64 characters.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_KEY_TOO_LONG'],
                );
            }

            $key = implode('|', [$code, $anchor->value, $mode, $anchorKey]);

            if (isset($seen[$key])) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['Duplicate capability and anchor pair.']],
                    'The given data was invalid.',
                    ['reason' => 'DUPLICATE_CAPABILITY_GRANT'],
                );
            }

            $seen[$key] = true;
            $validated[] = [
                'capability' => $code,
                'anchor_type' => $anchor->value,
                'anchor_mode' => $mode,
                'anchor_key' => $anchorKey,
                'anchor_id' => $anchorId,
                'field_profile' => $profile->value,
            ];
        }

        return $validated;
    }

    /**
     * @param  list<array{capability: string, anchor_type: string, anchor_mode: string, anchor_key: string, anchor_id: int|null, field_profile: string}>  $grants
     */
    private function replaceGrants(string $roleCode, array $grants): void
    {
        RoleCapability::query()->where('role_code', $roleCode)->delete();

        foreach ($grants as $grant) {
            RoleCapability::query()->create([
                'role_code' => $roleCode,
                'capability_code' => $grant['capability'],
                'anchor_type' => $grant['anchor_type'],
                'anchor_mode' => $grant['anchor_mode'],
                'anchor_key' => $grant['anchor_key'],
                'anchor_id' => $grant['anchor_id'],
                'field_profile' => $grant['field_profile'],
            ]);
        }
    }

    public function assertRoleMutable(Role $role): void
    {
        if ($this->isProtectedRole($role)) {
            throw new ConflictException(
                self::PROTECTED_ROLE_MESSAGE,
                ['reason' => 'PROTECTED_ROLE_IMMUTABLE'],
            );
        }
    }

    private function isProtectedRole(Role $role): bool
    {
        return $role->isProtected();
    }

    private function assertNonEmptyPurpose(string $purpose): void
    {
        if (mb_strlen(trim($purpose)) < 8) {
            throw new ValidationException(['purpose' => ['A purpose of at least 8 characters is required.']], 'The given data was invalid.', ['reason' => 'ROLE_PURPOSE_REQUIRED']);
        }
    }

    /**
     * @param  Collection<int, RoleCapability>|null  $grants
     * @return array<string, mixed>
     */
    private function payload(Role $role, ?Collection $grants = null): array
    {
        $updatedAt = $role->getAttribute('updated_at');
        $grants ??= RoleCapability::query()
            ->where('role_code', (string) $role->code)
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_key')
            ->get();

        return [
            'updated_at' => $updatedAt instanceof CarbonInterface ? $updatedAt->utc()->toIso8601ZuluString() : null,
            'code' => (string) $role->code,
            'name' => (string) $role->name,
            'kind' => (string) $role->kind,
            'status' => (string) $role->status,
            'protected' => $this->isProtectedRole($role),
            'version' => (int) ($role->version ?? 1),
            'purpose' => (string) $role->purpose,
            'expires_at' => $role->getAttribute('expires_at') instanceof CarbonInterface
                ? $role->getAttribute('expires_at')->utc()->toDateString()
                : null,
            'scope' => $this->scopePayload($grants),
            'capabilities' => $grants
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])->all(),
        ];
    }

    /**
     * Read-only scope summary of the role definition. Assigning a role never
     * edits its scope, so users see this instead of an editor.
     *
     * @param  Collection<int, RoleCapability>  $grants
     * @return array{mode: string, anchors: list<array{anchor_type: string, anchor_id: int|null, label: string}>}
     */
    private function scopePayload($grants): array
    {
        $mode = 'FIXED';
        $anchors = [];
        foreach ($grants as $grant) {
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
