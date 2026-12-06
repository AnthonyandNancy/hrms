<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

final class RolePageService
{
    public function __construct(
        private readonly PermissionResourceCatalog $catalog,
        private readonly PageCatalogRepository $publishedPages,
        private readonly RegisteredResourceCatalog $registered,
        private readonly AuthorizationMaterializer $materializer,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
    ) {}

    /**
     * Compatibility read for the role-authorization workbench. It returns the
     * same selected page/action/scope/field union as the atomic write so old
     * GET /roles/{id}/pages clients do not need a second authority source.
     *
     * @return array{role_code: string, version: int, pages: list<array<string, mixed>>, page_codes: list<string>, capabilities: list<array<string, mixed>>}
     */
    public function show(string $roleCode): array
    {
        $role = $this->roleOrFail($roleCode);
        $assignablePageCodes = $this->catalog->assignablePageCodes();
        $assignable = array_fill_keys($assignablePageCodes, true);
        $pageCodes = RolePage::query()
            ->where('role_code', (string) $role->code)
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->filter(static fn (string $code): bool => isset($assignable[$code]))
            ->values()
            ->all();
        $set = array_fill_keys($pageCodes, true);

        $pages = array_values(array_filter(
            $this->catalog->assignablePages(),
            static fn (array $page): bool => isset($set[(string) $page['page_code']]),
        ));

        return [
            'role_code' => (string) $role->code,
            'version' => (int) $role->version,
            'pages' => $pages,
            'page_codes' => $pageCodes,
            'capabilities' => RoleCapability::query()
                ->where('role_code', (string) $role->code)
                ->orderBy('capability_code')
                ->orderBy('anchor_type')
                ->orderBy('anchor_key')
                ->get()
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])
                ->values()
                ->all(),
        ];
    }

    /**
     * Canonical authorization read from one database snapshot. Grants remain
     * one row per stable anchor identity; UI choices include every saved pair.
     *
     * @return array{role_code: string, version: int, catalog_version: int, pages: list<array<string, mixed>>, page_codes: list<string>, grants: list<array<string, mixed>>, ui_permissions: list<array{permission_key: string, operations: list<string>}>}
     */
    public function authorization(string $roleCode): array
    {
        return DB::transaction(function () use ($roleCode): array {
            $projection = $this->show($roleCode);
            $pageCodes = RolePage::query()->where('role_code', $projection['role_code'])->orderBy('page_code')->pluck('page_code')->all();
            $pageSet = array_fill_keys($pageCodes, true);
            $pageDetails = array_values(array_filter($this->publishedPages->allPages(),
                static fn (array $page): bool => isset($pageSet[(string) $page['page_code']])));

            return [
                'role_code' => $projection['role_code'],
                'version' => $projection['version'],
                'catalog_version' => $this->publishedPages->catalogVersion(),
                'pages' => $pageDetails,
                'page_codes' => $pageCodes,
                'grants' => $projection['capabilities'],
                'ui_permissions' => $this->uiPermissionSnapshot($projection['role_code']),
            ];
        });
    }

    /**
     * @param  list<mixed>|null  $uiPermissions
     * @return list<array{permission_key: string, operations: list<string>}>|null
     */
    public function validateUiPermissions(?array $uiPermissions, int $catalogVersion, ?string $roleCode = null): ?array
    {
        if ($uiPermissions === null) {
            return null;
        }

        $available = $this->grantableUiPairs($roleCode);
        $validated = [];
        foreach ($uiPermissions as $index => $permission) {
            $key = is_array($permission) && is_string($permission['permission_key'] ?? null) ? trim($permission['permission_key']) : '';
            $operations = is_array($permission) && is_array($permission['operations'] ?? null) ? array_values($permission['operations']) : [];
            if ($key === '' || ! array_key_exists($key, $available)) {
                throw new ValidationException(["ui_permissions.{$index}.permission_key" => ['Unknown UI permission.']],
                    'The given data was invalid.', ['reason' => 'UNKNOWN_UI_PERMISSION', 'permission_key' => $key]);
            }
            if (isset($validated[$key])) {
                throw new ValidationException(["ui_permissions.{$index}.permission_key" => ['Duplicate UI permission.']],
                    'The given data was invalid.', ['reason' => 'DUPLICATE_UI_PERMISSION', 'permission_key' => $key]);
            }
            $seen = [];
            $normalized = [];
            foreach ($operations as $operation) {
                $operation = is_string($operation) ? trim($operation) : '';
                if (isset($seen[$operation])) {
                    throw new ValidationException(["ui_permissions.{$index}.operations" => ['Duplicate UI operation.']],
                        'The given data was invalid.', ['reason' => 'DUPLICATE_UI_OPERATION', 'permission_key' => $key, 'operation_key' => $operation]);
                }
                $seen[$operation] = true;
                if (! isset($available[$key][$operation])) {
                    throw new ValidationException(["ui_permissions.{$index}.operations" => ['Unknown UI operation.']],
                        'The given data was invalid.', ['reason' => 'UNKNOWN_UI_OPERATION', 'permission_key' => $key, 'operation_key' => $operation]);
                }
                $normalized[] = $operation;
            }
            sort($normalized);
            $validated[$key] = ['permission_key' => $key, 'operations' => $normalized];
        }
        ksort($validated);

        return array_values($validated);
    }

    /** @return array<string, array<string, true>> */
    private function grantableUiPairs(?string $roleCode = null): array
    {
        $definitions = [];
        $available = [];
        foreach ($this->publishedPages->uiPermissionDefinitions() as $definition) {
            $key = (string) $definition['permission_key'];
            $definitions[$key][(string) $definition['operation_key']] = (string) $definition['page_code'];
            $available[$key] = [];
        }
        $nodes = array_column($this->publishedPages->allPages(), null, 'page_code');
        $saved = [];
        if ($roleCode !== null) {
            foreach ($this->uiPermissionSnapshot($roleCode, true) as $permission) {
                foreach ($permission['operations'] as $operation) {
                    $saved[$permission['permission_key']][$operation] = true;
                }
            }
        }
        foreach (IamUiPermission::query()->where('state', 'ACTIVE')->where('configured', true)->where('source_present', true)
            ->orderBy('permission_key')->orderBy('operation_key')->get() as $row) {
            $key = (string) $row->permission_key;
            $operation = (string) $row->operation_key;
            $owner = (string) $row->page_code;
            $node = $nodes[$owner] ?? null;
            $compiledOwner = $definitions[$key][$operation] ?? null;
            $custom = (string) $row->origin === 'CUSTOM' && $compiledOwner === null;
            if (($compiledOwner !== $owner && ! $custom) || $node === null) {
                continue;
            }
            $active = $node['state'] === 'ACTIVE' && $node['parent_chain_active'] === true;
            $preservedPause = isset($saved[$key][$operation]) && $this->isPausedNode($node, $nodes);
            if ($active || $preservedPause) {
                $available[$key][$operation] = true;
            }
        }

        return $available;
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  array<string, array<string, mixed>>  $nodes
     */
    private function isPausedNode(array $node, array $nodes): bool
    {
        $seen = [];
        $paused = false;
        while (true) {
            $code = (string) $node['page_code'];
            if (isset($seen[$code]) || ! in_array($node['state'], ['ACTIVE', 'DISABLED'], true)) {
                return false;
            }
            $seen[$code] = true;
            $paused = $paused || $node['state'] === 'DISABLED';
            $parentCode = $node['parent_code'] ?? null;
            if ($parentCode === null) {
                return $paused && $node['parent_id'] === null;
            }
            if (! isset($nodes[$parentCode])) {
                return false;
            }
            $node = $nodes[$parentCode];
        }
    }

    /**
     * @param  list<array{permission_key: string, operations: list<string>}>  $permissions
     */
    public function replaceUiPermissions(string $roleCode, array $permissions): void
    {
        $requested = [];
        foreach ($permissions as $permission) {
            foreach ($permission['operations'] as $operation) {
                $requested[$permission['permission_key']."\0".$operation] = [
                    'permission_key' => $permission['permission_key'],
                    'operation_key' => $operation,
                ];
            }
        }

        foreach (RoleUiPermission::query()->where('role_code', $roleCode)
            ->orderBy('permission_key')->orderBy('operation_key')->lockForUpdate()->get() as $existing) {
            $key = $existing->permission_key."\0".$existing->operation_key;
            if (isset($requested[$key])) {
                unset($requested[$key]);
            } else {
                $existing->delete();
            }
        }

        $now = $this->clock->now();
        foreach ($requested as $pair) {
            RoleUiPermission::query()->create(['role_code' => $roleCode, ...$pair, 'created_at' => $now]);
        }
    }

    /**
     * Compute a stable impact snapshot from the actual role UI rows. The hash
     * includes role versions and row identities so a newly-added or edited role
     * invalidates a previously displayed destructive confirmation.
     *
     * @param  list<array{permission_key: string, operation_key: string}>  $pairs
     * @return array{impact_hash: string, rows: list<array{role_code: string, role_version: int, role_ui_permission_id: int, permission_key: string, operation_key: string}>, role_codes: list<string>, role_details: list<array{role_code: string, name: string, version: int}>}
     */
    public function uiPermissionImpact(array $pairs, bool $includeRoleNames = false, bool $lock = false): array
    {
        $pairSet = $this->uiPermissionPairSet($pairs);
        if ($pairSet === []) {
            return [
                'impact_hash' => hash('sha256', '[]'),
                'rows' => [],
                'role_codes' => [],
                'role_details' => [],
            ];
        }

        $permissionKeys = array_values(array_unique(array_map(
            static fn (array $pair): string => (string) $pair['permission_key'],
            $pairs,
        )));
        $roles = collect();
        if ($lock) {
            $roles = Role::query()
                ->orderBy('code')
                ->lockForUpdate()
                ->get()
                ->keyBy('code');
        }
        $roleRowsQuery = RoleUiPermission::query()
            ->whereIn('permission_key', $permissionKeys)
            ->orderBy('role_code')
            ->orderBy('id');
        if ($lock) {
            $roleRowsQuery->lockForUpdate();
        }
        $roleRows = $roleRowsQuery->get();
        if (! $lock) {
            $candidateCodes = $roleRows
                ->map(static fn (RoleUiPermission $roleRow): string => (string) $roleRow->role_code)
                ->unique()
                ->sort()
                ->values()
                ->all();
            $roles = $candidateCodes === []
                ? collect()
                : Role::query()->whereIn('code', $candidateCodes)->get()->keyBy('code');
        }

        $impactRows = [];
        foreach ($roleRows as $roleRow) {
            $pairKey = (string) $roleRow->permission_key."\0".(string) $roleRow->operation_key;
            if (! isset($pairSet[$pairKey])) {
                continue;
            }

            $roleCode = (string) $roleRow->role_code;
            $role = $roles->get($roleCode);
            if (! $role instanceof Role) {
                continue;
            }
            $impactRows[] = [
                'role_code' => $roleCode,
                'role_version' => (int) $role->version,
                'role_ui_permission_id' => (int) $roleRow->id,
                'permission_key' => (string) $roleRow->permission_key,
                'operation_key' => (string) $roleRow->operation_key,
            ];
        }

        usort($impactRows, static function (array $left, array $right): int {
            return [$left['role_code'], $left['role_ui_permission_id']]
                <=> [$right['role_code'], $right['role_ui_permission_id']];
        });
        $roleCodes = array_values(array_unique(array_map(
            static fn (array $row): string => $row['role_code'],
            $impactRows,
        )));
        sort($roleCodes);

        $hashRows = array_map(static fn (array $row): array => [
            'role_code' => $row['role_code'],
            'role_version' => $row['role_version'],
            'role_ui_permission_id' => $row['role_ui_permission_id'],
            'permission_key' => $row['permission_key'],
            'operation_key' => $row['operation_key'],
        ], $impactRows);
        $roleDetails = [];
        if ($includeRoleNames) {
            foreach ($roleCodes as $roleCode) {
                $role = $roles->get($roleCode);
                if ($role instanceof Role) {
                    $roleDetails[] = [
                        'role_code' => $roleCode,
                        'name' => (string) $role->name,
                        'version' => (int) $role->version,
                    ];
                }
            }
        }

        return [
            'impact_hash' => hash('sha256', json_encode($hashRows, JSON_THROW_ON_ERROR)),
            'rows' => $impactRows,
            'role_codes' => $roleCodes,
            'role_details' => $roleDetails,
        ];
    }

    /**
     * Remove exact UI pairs through the role snapshot writer while preserving
     * pages, capabilities and member bindings. The caller must hold the catalog
     * publication transaction; this method locks affected roles and validates
     * the confirmation hash before any delete occurs.
     *
     * @param  list<array{permission_key: string, operation_key: string}>  $pairs
     * @return array{revoked_role_count: int, affected_roles: list<string>, revoked_rows: int, impact_hash: string}
     */
    public function revokeUiPermissionPairs(
        array $pairs,
        ?string $expectedImpactHash,
        ?int $actorUserId,
        string $reason,
    ): array {
        $pairSet = $this->uiPermissionPairSet($pairs);
        if ($pairSet === []) {
            return [
                'revoked_role_count' => 0,
                'affected_roles' => [],
                'revoked_rows' => 0,
                'impact_hash' => hash('sha256', '[]'),
            ];
        }

        $impact = $this->uiPermissionImpact($pairs, false, true);
        if ($expectedImpactHash !== null && $expectedImpactHash !== '' && ! hash_equals($impact['impact_hash'], $expectedImpactHash)) {
            throw new ConflictException(
                'The UI permission impact changed since it was previewed.',
                [
                    'reason' => 'UI_PERMISSION_IMPACT_STALE',
                    'expected_impact_hash' => $expectedImpactHash,
                    'current_impact_hash' => $impact['impact_hash'],
                ],
            );
        }
        if ($impact['rows'] === []) {
            return [
                'revoked_role_count' => 0,
                'affected_roles' => [],
                'revoked_rows' => 0,
                'impact_hash' => $impact['impact_hash'],
            ];
        }
        if ($expectedImpactHash === null || $expectedImpactHash === '') {
            throw new ConflictException(
                'Removing configured UI operations requires a fresh impact confirmation.',
                ['reason' => 'UI_PERMISSION_IMPACT_CONFIRMATION_REQUIRED', 'impact_hash' => $impact['impact_hash']],
            );
        }

        $roleCodes = $impact['role_codes'];
        $roles = Role::query()
            ->whereIn('code', $roleCodes)
            ->orderBy('code')
            ->lockForUpdate()
            ->get()
            ->keyBy('code');
        $revokedRows = 0;
        $affectedRoles = [];
        foreach ($roleCodes as $roleCode) {
            $role = $roles->get($roleCode);
            if (! $role instanceof Role) {
                continue;
            }
            $before = $this->uiPermissionSnapshot($roleCode, true);
            $remaining = [];
            $roleRevokedRows = 0;
            foreach ($before as $permission) {
                $operations = array_values(array_filter(
                    $permission['operations'],
                    static fn (string $operation): bool => ! isset($pairSet[(string) $permission['permission_key']."\0".$operation]),
                ));
                $roleRevokedRows += count($permission['operations']) - count($operations);
                if ($operations !== []) {
                    $remaining[] = ['permission_key' => $permission['permission_key'], 'operations' => $operations];
                }
            }
            if ($roleRevokedRows === 0) {
                continue;
            }
            $previousVersion = (int) $role->version;
            $this->replaceUiPermissions($roleCode, $remaining);
            $nextVersion = $previousVersion + 1;
            $role->forceFill(['version' => $nextVersion, 'updated_at' => $this->clock->now()])->save();
            $revokedRows += $roleRevokedRows;
            $affectedRoles[] = $roleCode;
            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'iam.role.ui_permission.revoked',
                aggregateType: 'role',
                aggregateId: $roleCode,
                before: ['version' => $previousVersion, 'ui_permissions' => $before],
                after: ['version' => $nextVersion, 'ui_permissions' => $remaining],
                metadata: ['reason' => $reason, 'removed_pairs' => $pairs],
            );
        }

        return [
            'revoked_role_count' => count($affectedRoles),
            'affected_roles' => $affectedRoles,
            'revoked_rows' => $revokedRows,
            'impact_hash' => $impact['impact_hash'],
        ];
    }

    /**
     * @param  list<array{permission_key: string, operation_key: string}>  $pairs
     * @return array<string, true>
     */
    private function uiPermissionPairSet(array $pairs): array
    {
        $set = [];
        foreach ($pairs as $pair) {
            $permissionKey = trim((string) ($pair['permission_key'] ?? ''));
            $operationKey = trim((string) ($pair['operation_key'] ?? ''));
            if ($permissionKey !== '' && $operationKey !== '') {
                $set[$permissionKey."\0".$operationKey] = true;
            }
        }

        return $set;
    }

    /**
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    public function uiPermissionSnapshot(string $roleCode, bool $lock = false): array
    {
        $grouped = [];
        $query = RoleUiPermission::query()
            ->where('role_code', $roleCode)
            ->orderBy('permission_key')
            ->orderBy('operation_key');
        if ($lock) {
            $query->lockForUpdate();
        }
        $rows = $query->get();

        foreach ($rows as $row) {
            $grouped[(string) $row->permission_key][] = (string) $row->operation_key;
        }

        $snapshot = [];
        foreach ($grouped as $key => $operations) {
            $snapshot[] = ['permission_key' => (string) $key, 'operations' => $operations];
        }

        return $snapshot;
    }

    /**
     * Copy only explicit pages that can still be granted in the current catalog.
     *
     * @return list<string>
     */
    public function availablePageCodes(string $roleCode): array
    {
        $assignable = array_fill_keys($this->catalog->assignablePageCodes(), true);
        $published = array_fill_keys(array_column($this->publishedPages->publishedPages(), 'page_code'), true);
        $pageCodes = RolePage::query()->where('role_code', $roleCode)
            ->orderBy('page_code')->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->filter(static fn (string $code): bool => isset($assignable[$code], $published[$code]))
            ->values()->all();

        return $this->validateAuthorizationPages($pageCodes)['page_codes'];
    }

    /**
     * Copy only saved UI pairs whose compiled owner is currently active and
     * whose configured source row is still present. A paused source choice is
     * intentionally excluded from a copied role.
     *
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    public function availableUiPermissionSnapshot(string $roleCode, int $catalogVersion): array
    {
        $definitions = [];
        foreach ($this->publishedPages->uiPermissionDefinitions() as $definition) {
            $definitions[(string) $definition['permission_key']][(string) $definition['operation_key']] = (string) $definition['page_code'];
        }
        $activePages = array_fill_keys(array_column($this->publishedPages->publishedPages(), 'page_code'), true);
        $available = [];
        foreach (IamUiPermission::query()
            ->where('state', 'ACTIVE')
            ->where('configured', true)
            ->where('source_present', true)
            ->get() as $row) {
            $permissionKey = (string) $row->permission_key;
            $operationKey = (string) $row->operation_key;
            $pageCode = (string) $row->page_code;
            if (($definitions[$permissionKey][$operationKey] ?? null) === $pageCode && isset($activePages[$pageCode])) {
                $available[$permissionKey][$operationKey] = true;
            }
        }

        $selected = [];
        foreach ($this->uiPermissionSnapshot($roleCode) as $permission) {
            $operations = array_values(array_filter(
                $permission['operations'],
                static fn (string $operation): bool => isset($available[$permission['permission_key']][$operation]),
            ));
            if ($operations !== []) {
                $selected[] = ['permission_key' => $permission['permission_key'], 'operations' => $operations];
            }
        }

        return $this->validateUiPermissions($selected, $catalogVersion) ?? [];
    }

    /**
     * Validate the page half of an atomic role authorization. New selections
     * must be assignable active published pages. A saved page may round-trip
     * through an ACTIVE or DISABLED node and its ACTIVE/DISABLED parent chain;
     * retired or unknown identities are always rejected.
     *
     * @param  list<mixed>  $pageCodes
     * @return array{page_codes: list<string>, pages: array<string, array<string, mixed>>}
     */
    public function validateAuthorizationPages(array $pageCodes, ?string $roleCode = null): array
    {
        $assignable = array_fill_keys($this->catalog->assignablePageCodes(), true);
        $saved = $roleCode === null
            ? []
            : array_fill_keys(RolePage::query()->where('role_code', strtoupper(trim($roleCode)))->pluck('page_code')->all(), true);
        $nodes = array_column($this->publishedPages->allPages(), null, 'page_code');
        $unique = [];
        $pages = [];

        foreach ($pageCodes as $index => $rawPageCode) {
            $pageCode = trim((string) $rawPageCode);

            if (isset($unique[$pageCode])) {
                continue;
            }

            $node = $nodes[$pageCode] ?? null;
            $compiled = $this->registered->find($pageCode);
            $isSaved = isset($saved[$pageCode]);
            $isRetained = $isSaved && $node !== null && $compiled !== null && $this->isActiveOrPausedPath($node, $nodes);
            $isNewlyAssignable = ! $isSaved
                && isset($assignable[$pageCode])
                && $node !== null
                && $node['state'] === 'ACTIVE'
                && $node['parent_chain_active'] === true;

            if ($pageCode === '' || (! $isRetained && ! $isNewlyAssignable)) {
                throw new ValidationException(
                    ["pages.{$index}" => ['Unknown or unpublished page code.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_PAGE_CODE', 'unknown' => [$pageCode]],
                );
            }

            $unique[$pageCode] = true;
            $pages[$pageCode] = $node;
        }

        return ['page_codes' => array_keys($unique), 'pages' => $pages];
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  array<string, array<string, mixed>>  $nodes
     */
    private function isActiveOrPausedPath(array $node, array $nodes): bool
    {
        $seen = [];
        while (true) {
            $code = (string) ($node['page_code'] ?? '');
            if ($code === '' || isset($seen[$code]) || ! in_array($node['state'] ?? null, ['ACTIVE', 'DISABLED'], true)) {
                return false;
            }
            $seen[$code] = true;
            $parentCode = $node['parent_code'] ?? null;
            if ($parentCode === null) {
                return ($node['parent_id'] ?? null) === null;
            }
            if (! isset($nodes[$parentCode])) {
                return false;
            }
            $node = $nodes[$parentCode];
        }
    }

    /**
     * Add the compiled system-permissions page to an existing eligible
     * SYSTEM_ADMIN without replacing any operator-managed grants.
     */
    public function ensureSystemAdminPermissionsPageGrant(): bool
    {
        return DB::transaction(function (): bool {
            $role = Role::query()->whereKey('SYSTEM_ADMIN')->lockForUpdate()->first();

            if (! $role instanceof Role || (string) $role->kind !== 'NORMAL' || (string) $role->status !== 'ACTIVE') {
                return false;
            }

            $resource = $this->registered->find('system-permissions');
            $page = $this->publishedPages->findActive('system-permissions');
            if ($resource === null || $page === null || (string) $page['page_code'] !== 'system-permissions') {
                return false;
            }

            $assignment = RolePage::query()->firstOrCreate([
                'role_code' => 'SYSTEM_ADMIN',
                'page_code' => 'system-permissions',
            ], [
                'created_at' => $this->clock->now(),
            ]);

            if (! $assignment->wasRecentlyCreated) {
                return false;
            }

            $role->forceFill([
                'version' => (int) $role->version + 1,
                'updated_at' => $this->clock->now(),
            ])->save();

            $this->materializer->rebuildForRole('SYSTEM_ADMIN', 'iam.role.page_grant.repaired', true);
            $this->audit->record(
                actorUserId: null,
                action: 'iam.role.page_grant.repaired',
                aggregateType: 'role',
                aggregateId: 'SYSTEM_ADMIN',
                before: ['page_grant_exists' => false],
                after: ['page_grant_exists' => true, 'page_code' => 'system-permissions'],
                metadata: ['reason' => 'repair system-permissions page grant'],
            );

            return true;
        });
    }

    /**
     * @param  list<string>  $pageCodes
     * @return array{role_code: string, pages: list<array<string, mixed>>, page_codes: list<string>}
     */
    public function replace(string $roleCode, array $pageCodes, bool $materialize = true): array
    {
        $role = $this->roleOrFail($roleCode);

        if ($role->isProtected()) {
            throw new ConflictException(
                'The protected SUPER_ADMIN role cannot be changed through this operation.',
                ['reason' => 'PROTECTED_ROLE_IMMUTABLE'],
            );
        }

        $validated = $this->validateAuthorizationPages($pageCodes, $roleCode);
        $unique = $validated['page_codes'];

        DB::transaction(function () use ($role, $unique, $materialize): void {
            RolePage::query()->where('role_code', (string) $role->code)->delete();

            foreach ($unique as $pageCode) {
                RolePage::query()->create([
                    'role_code' => (string) $role->code,
                    'page_code' => $pageCode,
                    'created_at' => $this->clock->now(),
                ]);
            }

            if ($materialize) {
                $this->materializer->rebuildForRole((string) $role->code, 'role.pages.changed', true);
            }
        });

        return $this->show((string) $role->code);
    }

    private function roleOrFail(string $roleCode): Role
    {
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        return $role;
    }
}
