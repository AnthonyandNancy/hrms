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

            return [
                'role_code' => $projection['role_code'],
                'version' => $projection['version'],
                'catalog_version' => $this->publishedPages->catalogVersion(),
                'pages' => $projection['pages'],
                'page_codes' => $projection['page_codes'],
                'grants' => $projection['capabilities'],
                'ui_permissions' => $this->uiPermissionSnapshot($projection['role_code']),
            ];
        });
    }

    /**
     * @param  list<mixed>|null  $uiPermissions
     * @return list<array{permission_key: string, operations: list<string>}>|null
     */
    public function validateUiPermissions(?array $uiPermissions, int $catalogVersion): ?array
    {
        if ($uiPermissions === null) {
            return null;
        }

        $compiled = IamUiPermission::query()
            ->where('state', 'ACTIVE')
            ->where('catalog_version', $catalogVersion)
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get();
        $available = [];
        foreach ($compiled as $row) {
            $available[(string) $row->permission_key][(string) $row->operation_key] = true;
        }

        $validated = [];
        foreach ($uiPermissions as $index => $permission) {
            $key = trim((string) (($permission['permission_key'] ?? '')));
            $operations = array_values((array) ($permission['operations'] ?? []));

            if ($key === '' || ! isset($available[$key])) {
                throw new ValidationException(
                    ["ui_permissions.{$index}.permission_key" => ['Unknown UI permission.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_UI_PERMISSION', 'permission_key' => $key],
                );
            }

            $seen = [];
            $normalized = [];
            foreach ($operations as $operation) {
                $operation = trim((string) $operation);
                if (isset($seen[$operation])) {
                    throw new ValidationException(
                        ["ui_permissions.{$index}.operations" => ['Duplicate UI operation.']],
                        'The given data was invalid.',
                        ['reason' => 'DUPLICATE_UI_OPERATION', 'permission_key' => $key, 'operation_key' => $operation],
                    );
                }
                $seen[$operation] = true;
                if (! isset($available[$key][$operation])) {
                    throw new ValidationException(
                        ["ui_permissions.{$index}.operations" => ['Unknown UI operation.']],
                        'The given data was invalid.',
                        ['reason' => 'UNKNOWN_UI_OPERATION', 'permission_key' => $key, 'operation_key' => $operation],
                    );
                }
                $normalized[] = $operation;
            }
            sort($normalized);
            $validated[$key] = ['permission_key' => $key, 'operations' => $normalized];
        }

        ksort($validated);

        return array_values($validated);
    }

    /**
     * @param  list<array{permission_key: string, operations: list<string>}>  $permissions
     */
    public function replaceUiPermissions(string $roleCode, array $permissions): void
    {
        RoleUiPermission::query()->where('role_code', $roleCode)->delete();
        $now = now();

        foreach ($permissions as $permission) {
            foreach ($permission['operations'] as $operation) {
                RoleUiPermission::query()->create([
                    'role_code' => $roleCode,
                    'permission_key' => $permission['permission_key'],
                    'operation_key' => $operation,
                    'created_at' => $now,
                ]);
            }
        }
    }

    /**
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    public function uiPermissionSnapshot(string $roleCode): array
    {
        $grouped = [];
        $rows = RoleUiPermission::query()
            ->where('role_code', $roleCode)
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get();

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
     * Copy only saved UI pairs that can still be granted in the current catalog.
     *
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    public function availableUiPermissionSnapshot(string $roleCode, int $catalogVersion): array
    {
        $activePages = array_fill_keys(array_column($this->publishedPages->publishedPages(), 'page_code'), true);
        $available = [];
        foreach (IamUiPermission::query()
            ->where('state', 'ACTIVE')
            ->where('catalog_version', $catalogVersion)
            ->get() as $definition) {
            if (isset($activePages[(string) $definition->page_code])) {
                $available[(string) $definition->permission_key][(string) $definition->operation_key] = true;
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
     * Validate the page half of an atomic role authorization. A page must be
     * both an assignable business page and currently published/active. The
     * returned details feed the caller's missing-read and action-page checks.
     *
     * @param  list<mixed>  $pageCodes
     * @return array{page_codes: list<string>, pages: array<string, array<string, mixed>>}
     */
    public function validateAuthorizationPages(array $pageCodes): array
    {
        $assignable = array_fill_keys($this->catalog->assignablePageCodes(), true);
        $unique = [];
        $pages = [];

        foreach ($pageCodes as $index => $rawPageCode) {
            $pageCode = trim((string) $rawPageCode);

            if (isset($unique[$pageCode])) {
                continue;
            }

            $published = $this->publishedPages->findActive($pageCode);

            if ($pageCode === '' || ! isset($assignable[$pageCode]) || $published === null) {
                throw new ValidationException(
                    ["pages.{$index}" => ['Unknown or unpublished page code.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_PAGE_CODE', 'unknown' => [$pageCode]],
                );
            }

            $unique[$pageCode] = true;
            $pages[$pageCode] = $published;
        }

        return ['page_codes' => array_keys($unique), 'pages' => $pages];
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

        $validated = $this->validateAuthorizationPages($pageCodes);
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
