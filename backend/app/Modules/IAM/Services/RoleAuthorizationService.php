<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use Illuminate\Support\Facades\DB;

/**
 * The single transactional writer for role page/capability authorization.
 *
 * Validation uses the existing code-owned catalogs and the existing role
 * services; this class only coordinates the atomic role lock, catalog version
 * check, one grant/page replacement, one materialization fan-out and one role
 * audit event.
 */
final class RoleAuthorizationService
{
    public const AUDIT_ACTION = 'iam.role.authorization.changed';

    public function __construct(
        private readonly RoleAdminService $roles,
        private readonly RolePageService $pages,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly AuthorizationMaterializer $materializer,
        private readonly PageActionCatalog $actions,
        private readonly RegisteredResourceCatalog $registered,
        private readonly AuditRecorder $audit,
        private readonly CatalogPublicationLock $publicationLock,
    ) {}

    /**
     * @param  list<mixed>  $pages
     * @param  list<array<string, mixed>>  $grants
     * @param  list<array{permission_key: string, operations: list<string>}>|null  $uiPermissions
     * @return array{role: array<string, mixed>, pages: list<string>}
     */
    public function replace(
        string $roleCode,
        int $expectedVersion,
        int $catalogVersion,
        array $pages,
        array $grants,
        int $actorUserId,
        ?string $reason = null,
        ?array $uiPermissions = null,
        bool $replaceCapabilities = true,
    ): array {
        $roleCode = strtoupper(trim($roleCode));

        return $this->publicationLock->run(fn (): array => DB::transaction(function () use (
            $roleCode,
            $expectedVersion,
            $catalogVersion,
            $pages,
            $grants,
            $actorUserId,
            $reason,
            $uiPermissions,
            $replaceCapabilities,
        ): array {
            $this->assertCatalogVersion($catalogVersion);
            $role = Role::query()
                ->whereKey($roleCode)
                ->lockForUpdate()
                ->first();

            if (! $role instanceof Role) {
                throw new NotFoundOrForbiddenException;
            }

            $this->roles->assertRoleMutable($role);
            $this->assertRoleVersion($role, $expectedVersion);

            $validatedPages = $this->pages->validateAuthorizationPages($pages);
            $pageCodes = $validatedPages['page_codes'];
            $validatedGrants = $replaceCapabilities ? $this->roles->validateGrants($grants) : [];
            $validatedUi = $this->validateUiPermissions($uiPermissions, $catalogVersion);

            // The guard is the one anti-escalation evaluator. It compares the
            // requested anchors, profiles and validity against the actor's
            // actual effective authority.
            if ($replaceCapabilities) {
                $this->adminProtection->assertRoleGrantListAllowed($actorUserId, $validatedGrants);
                $this->assertPageReadsGranted($validatedPages['pages'], $validatedGrants, $validatedUi ?? []);
                $this->assertActionPagesGranted($pageCodes, $validatedGrants);
            }

            $before = $this->snapshot($role);
            $rolePayload = $replaceCapabilities
                ? $this->roles->replaceCapabilities($roleCode, $validatedGrants, false)
                : ['code' => (string) $role->code, 'version' => (int) $role->version];
            $pagePayload = $this->pages->replace($roleCode, $pageCodes, false);
            if ($validatedUi !== null) {
                $this->replaceUiPermissions($roleCode, $validatedUi);
            }

            $nextVersion = $expectedVersion + 1;
            $role->forceFill(['version' => $nextVersion])->save();
            $role->refresh();

            $materialization = $this->materializer->rebuildForRole(
                $roleCode,
                self::AUDIT_ACTION,
                true,
            );
            $after = $this->snapshot($role);

            $this->audit->record(
                actorUserId: $actorUserId,
                action: self::AUDIT_ACTION,
                aggregateType: 'role',
                aggregateId: $roleCode,
                before: $before,
                after: $after,
                metadata: [
                    'reason' => $reason,
                    'expected_version' => $expectedVersion,
                    'catalog_version' => $catalogVersion,
                    'affected_user_ids' => $materialization['user_ids'],
                    'replayed_user_ids' => $materialization['replayed_user_ids'],
                ],
            );

            $rolePayload['version'] = $nextVersion;

            return [
                'role' => $rolePayload,
                'pages' => $pagePayload['page_codes'] ?? $pageCodes,
                'ui_permissions' => $this->uiPermissionSnapshot($roleCode),
            ];
        }));
    }

    /**
     * @param  list<mixed>|null  $uiPermissions
     * @return list<array{permission_key: string, operations: list<string>}>|null
     */
    private function validateUiPermissions(?array $uiPermissions, int $catalogVersion): ?array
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
    private function replaceUiPermissions(string $roleCode, array $permissions): void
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
    private function uiPermissionSnapshot(string $roleCode): array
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

    private function assertCatalogVersion(int $expectedVersion): void
    {
        $currentVersion = (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->orderByDesc('version')
            ->lockForUpdate()
            ->value('version') ?? 0);

        if ($currentVersion !== $expectedVersion) {
            throw new ConflictException(
                'The IAM catalog changed since it was loaded.',
                [
                    'reason' => 'CATALOG_VERSION_CONFLICT',
                    'expected_catalog_version' => $expectedVersion,
                    'current_catalog_version' => $currentVersion,
                ],
            );
        }
    }

    private function assertRoleVersion(Role $role, int $expectedVersion): void
    {
        if ((int) $role->version !== $expectedVersion) {
            throw new ConflictException(
                'The role authorization changed since it was loaded.',
                [
                    'reason' => 'ROLE_AUTHORIZATION_VERSION_CONFLICT',
                    'expected_version' => $expectedVersion,
                    'current_version' => (int) $role->version,
                ],
            );
        }
    }

    /**
     * @param  array<string, array<string, mixed>>  $pages
     * @param  list<array<string, mixed>>  $grants
     */
    /**
     * @param  array<string, array<string, mixed>>  $pages
     * @param  list<array<string, mixed>>  $grants
     * @param  list<array{permission_key: string, operations: list<string>}>  $uiPermissions
     */
    private function assertPageReadsGranted(array $pages, array $grants, array $uiPermissions = []): void
    {
        $granted = array_fill_keys(array_map(
            static fn (array $grant): string => (string) $grant['capability'],
            $grants,
        ), true);
        $uiPageCodes = array_fill_keys(
            IamUiPermission::query()
                ->whereIn('permission_key', array_column($uiPermissions, 'permission_key'))
                ->where('state', 'ACTIVE')
                ->pluck('page_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all(),
            true,
        );
        $missing = [];

        foreach ($pages as $pageCode => $page) {
            if (isset($uiPageCodes[$pageCode])) {
                continue;
            }
            $required = (string) ($page['required_capability'] ?? $page['required_read_code'] ?? '');

            if ($required !== '' && $required !== 'public' && ! isset($granted[$required])) {
                $missing[$required] = [$pageCode];
            }
        }

        if ($missing !== []) {
            throw new ValidationException(
                ['capabilities' => [
                    'Every selected page requires its read capability: '.implode(', ', array_keys($missing)),
                ]],
                'The given data was invalid.',
                [
                    'reason' => 'PAGE_READ_REQUIRED',
                    'missing_reads' => array_keys($missing),
                    'pages' => $missing,
                ],
            );
        }
    }

    /**
     * @param  list<string>  $pageCodes
     * @param  list<array<string, mixed>>  $grants
     */
    private function assertActionPagesGranted(array $pageCodes, array $grants): void
    {
        $serviceActions = [];
        $pageReadCodes = [];
        foreach ($this->registered->pages() as $page) {
            $code = (string) ($page['required_read_code'] ?? '');
            if ($code !== '') {
                $pageReadCodes[$code] = true;
            }
        }

        foreach ($this->registered->serviceActions() as $action) {
            $capability = (string) ($action['capability_code'] ?? '');

            if ($capability !== '') {
                foreach (explode(',', $capability) as $serviceCapability) {
                    $serviceCapability = trim($serviceCapability);
                    if ($serviceCapability !== '') {
                        $serviceActions[$serviceCapability] = true;
                    }
                }
            }
        }

        $grantedPages = array_fill_keys($pageCodes, true);
        $missing = [];

        foreach (array_unique(array_map(
            static fn (array $grant): string => (string) $grant['capability'],
            $grants,
        )) as $capability) {
            if (isset($serviceActions[$capability]) || isset($pageReadCodes[$capability])) {
                continue;
            }

            $ownedPages = $this->actions->pagesForCapability($capability);

            if ($ownedPages === []) {
                throw new ValidationException(
                    ['capabilities' => ['Action grant has no active page or registered service owner.']],
                    'The given data was invalid.',
                    ['reason' => 'ACTION_OWNER_UNKNOWN', 'capability' => $capability],
                );
            }

            $covered = false;

            foreach ($ownedPages as $ownedPage) {
                if (isset($grantedPages[$ownedPage])) {
                    $covered = true;
                    break;
                }
            }

            if ($covered) {
                continue;
            }

            foreach ($ownedPages as $ownedPage) {
                $missing[$ownedPage] = true;
            }
        }

        if ($missing !== []) {
            throw new ValidationException(
                ['capabilities' => [
                    'Action capabilities require an owning page to be granted: '.implode(', ', array_keys($missing)),
                ]],
                'The given data was invalid.',
                [
                    'reason' => 'PAGE_REQUIRED_FOR_ACTION',
                    'missing_pages' => array_keys($missing),
                ],
            );
        }
    }

    /**
     * @return array{version: int, ui_permissions: list<array{permission_key: string, operations: list<string>}>, pages: list<string>, capabilities: list<array<string, mixed>>}
     */
    private function snapshot(Role $role): array
    {
        return [
            'version' => (int) $role->version,
            'ui_permissions' => $this->uiPermissionSnapshot((string) $role->code),
            'pages' => RolePage::query()
                ->where('role_code', (string) $role->code)
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $pageCode): string => (string) $pageCode)
                ->values()
                ->all(),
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
}
