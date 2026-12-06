<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * The single runtime page/action/field/scope projection.
 *
 * A page is accessible only through a current user-role page grant and an
 * ACTIVE published page whose required read capability is active and granted.
 * menu_visible is applied after access is established and can only remove the
 * page from navigation. Every authority binding remains an independent grant;
 * field profiles are never merged across grants.
 */
final class PermissionProjection
{
    public function __construct(
        private readonly Clock $clock,
        private readonly PageCatalogRepository $pageCatalog,
        private readonly CapabilityAvailability $availability,
        private readonly PageActionCatalog $pageActions,
        private readonly AssignedCaseAuthority $assignedCases,
        private readonly AssignedRunAuthority $assignedRuns,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function forUser(int $userId, int $authVersion): array
    {
        $user = $this->activeUser($userId, $authVersion);
        $roles = $user instanceof User ? $this->activeRoles($user, $authVersion) : [];
        [$grants, $wildcard] = $this->resolveEffectiveBindings($user, $authVersion);

        $actionCodes = [];
        $grantedCapabilities = [];
        $profiles = [];
        $grantedByCapability = [];

        foreach ($grants as $grant) {
            $capability = (string) $grant['capability'];
            $actionCodes[$capability] = true;
            $grantedCapabilities[$capability] = true;
            $profiles[(string) $grant['field_profile']] = true;
            $grantedByCapability[$capability][] = $grant;
        }

        $actionCodes = array_keys($actionCodes);
        sort($actionCodes);
        $profileValues = array_keys($profiles);
        usort($profileValues, static function (string $left, string $right): int {
            $leftProfile = FieldProfile::tryFrom($left);
            $rightProfile = FieldProfile::tryFrom($right);

            return ($leftProfile?->rank() ?? PHP_INT_MAX) <=> ($rightProfile?->rank() ?? PHP_INT_MAX)
                ?: $left <=> $right;
        });

        $pageRoles = $this->pageRoles($roles);
        $uiBusinessPermissions = $this->uiBusinessPermissions($roles, $grants);
        $allPages = $this->pageCatalog->allPages();
        $uiOwnedPages = $this->uiOwnedPages($uiBusinessPermissions, $allPages);
        $publishedCodes = [];

        foreach ($this->pageCatalog->publishedPages() as $page) {
            if ((string) $page['node_type'] !== 'DIRECTORY') {
                $publishedCodes[(string) $page['page_code']] = true;
            }
        }

        $accessiblePages = [];
        $accessibleCodes = [];
        $pageActionMap = [];

        foreach ($allPages as $page) {
            if ((string) $page['node_type'] === 'DIRECTORY') {
                continue;
            }

            $pageCode = (string) $page['page_code'];
            $reason = $this->denialReason(
                page: $page,
                user: $user,
                publishedCodes: $publishedCodes,
                pageRoles: $pageRoles,
                grantedCapabilities: $grantedCapabilities,
                uiOwnedPages: $uiOwnedPages,
            );

            if ($reason !== null) {
                continue;
            }

            $required = (string) $page['required_capability'];
            $requiredGrants = $required === 'public' ? [] : ($grantedByCapability[$required] ?? []);
            $allowedActions = [];

            foreach ($this->pageActions->forPage($pageCode) as $action) {
                $capability = (string) ($action['capability'] ?? '');

                if ($capability !== '' && isset($grantedCapabilities[$capability])) {
                    $allowedActions[] = [
                        'key' => (string) ($action['key'] ?? ''),
                        'capability' => $capability,
                    ];
                }
            }

            $actionCapabilities = array_values(array_unique(array_column($allowedActions, 'capability')));
            sort($actionCapabilities);
            $actionKeys = array_values(array_filter(array_column($allowedActions, 'key')));
            $pageProfiles = array_values(array_unique(array_map(
                static fn (array $grant): string => (string) $grant['field_profile'],
                $requiredGrants,
            )));
            $pageActionMap[$pageCode] = $actionKeys;
            $pageUiPermissions = array_values(array_filter(
                $uiBusinessPermissions,
                static fn (array $permission): bool => (string) $permission['page_code'] === $pageCode,
            ));

            $accessiblePages[] = [
                ...$page,
                'required_capability' => $required,
                'actions' => $actionCapabilities,
                'page_actions' => $actionKeys,
                'granted_by_role' => $pageRoles[$pageCode] ?? [],
                'field_profiles' => $pageProfiles,
                'field_profile_max' => $this->fieldProfileMax($requiredGrants),
                'ui_business_permissions' => $pageUiPermissions,
            ];
            $accessibleCodes[$pageCode] = true;
        }

        $denied = [];

        foreach ($allPages as $page) {
            if ((string) $page['node_type'] === 'DIRECTORY') {
                continue;
            }

            $pageCode = (string) $page['page_code'];

            if (isset($accessibleCodes[$pageCode])) {
                continue;
            }

            $denied[] = [
                'page_code' => $pageCode,
                'path' => (string) $page['path'],
                'reason' => $this->denialReason(
                    page: $page,
                    user: $user,
                    publishedCodes: $publishedCodes,
                    pageRoles: $pageRoles,
                    grantedCapabilities: $grantedCapabilities,
                    uiOwnedPages: $uiOwnedPages,
                ) ?? 'PAGE_NOT_GRANTED',
            ];
        }

        $menus = $this->buildMenus($accessiblePages, $uiBusinessPermissions);

        return [
            'catalog_version' => $this->pageCatalog->catalogVersion(),
            'auth_version' => $authVersion,
            'roles' => $roles,
            'accessible_pages' => $accessiblePages,
            'ui_business_permissions' => $uiBusinessPermissions,
            'menus' => $menus,
            'page_actions' => $pageActionMap,
            'grants' => $grants,
            'actions' => $actionCodes,
            'action_codes' => $actionCodes,
            'field_capabilities' => $profileValues,
            'scope_labels' => $this->scopeLabels($grants),
            'pages' => $accessiblePages,
            'denied' => $denied,
            'wildcard' => $wildcard,
        ];
    }

    /**
     * @return array{0: list<array<string, mixed>>, 1: bool}
     */
    public function effectiveBindings(int $userId, int $authVersion): array
    {
        $user = $this->activeUser($userId, $authVersion);

        return $this->resolveEffectiveBindings($user, $authVersion);
    }

    private function activeUser(int $userId, int $authVersion): ?User
    {
        /** @var User|null $user */
        $user = User::query()
            ->whereKey($userId)
            ->where('status', User::STATUS_ACTIVE)
            ->where('auth_version', $authVersion)
            ->first();

        return $user;
    }

    /**
     * @return list<array{code: string, name: string, valid_from: string, valid_to: string|null}>
     */
    private function activeRoles(User $user, int $authVersion): array
    {
        $rows = $this->activeRoleQuery($user->id, $authVersion)
            ->with('role')
            ->orderBy('role_code')
            ->orderBy('id')
            ->get();
        $roles = [];
        $seen = [];

        foreach ($rows as $row) {
            $code = (string) $row->role_code;

            if (isset($seen[$code])) {
                continue;
            }

            $seen[$code] = true;
            $roles[] = [
                'code' => $code,
                'name' => (string) ($row->role->name ?? $code),
                'valid_from' => CarbonImmutable::parse((string) $row->valid_from)->utc()->toDateString(),
                'valid_to' => $row->valid_to === null
                    ? null
                    : CarbonImmutable::parse((string) $row->valid_to)->utc()->toDateString(),
            ];
        }

        return $roles;
    }

    /**
     * @return Builder<UserRole>
     */
    private function activeRoleQuery(int $userId, int $authVersion): Builder
    {
        $utcDate = $this->clock->now()->utc()->toDateString();

        return UserRole::query()
            ->where('user_id', $userId)
            ->where('auth_version', $authVersion)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', BindingValidity::nextDayStart($utcDate))
            ->where(static fn (Builder $query): Builder => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>=', BindingValidity::nextDayStart($utcDate)))
            ->whereHas('role', static fn (Builder $query): Builder => BindingValidity::whereRoleActiveOn(
                $query->where('status', 'ACTIVE'),
                $utcDate,
            ));
    }

    /**
     * @return array{0: list<array<string, mixed>>, 1: bool}
     */
    private function resolveEffectiveBindings(?User $user, int $authVersion): array
    {
        if (! $user instanceof User) {
            return [[], false];
        }

        $roleRows = $this->activeRoleQuery((int) $user->id, $authVersion)
            ->with('role')
            ->orderBy('id')
            ->get();
        $validSources = [];
        $sourceRoles = [];

        foreach ($roleRows as $roleRow) {
            $key = (string) $roleRow->binding_key;

            if ($key === '') {
                continue;
            }

            $validSources[$key] = true;
            $sourceRoles[$key] = (string) $roleRow->role_code;
        }

        $businessDate = $this->clock->now()->utc()->toDateString();
        $bindings = BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('auth_version', $authVersion),
            $businessDate,
        )
            ->orderBy('id')
            ->get();

        $activeCodes = array_fill_keys($this->availability->activeCodes(), true);
        $concrete = [];
        $wildcards = [];

        foreach ($bindings as $binding) {
            $sourceBindingKey = (string) $binding->source_binding_key;

            if ($sourceBindingKey !== '' && ! isset($validSources[$sourceBindingKey])) {
                continue;
            }

            $row = $this->bindingRow(
                $binding,
                $sourceBindingKey !== '' ? ($sourceRoles[$sourceBindingKey] ?? null) : null,
            );

            if (CapabilityWildcard::is((string) $binding->capability_code)) {
                $wildcards[] = $row;

                continue;
            }

            if (! isset($activeCodes[(string) $binding->capability_code])) {
                continue;
            }

            $concrete[] = $row;
        }

        foreach ([
            ...$this->assignedCases->grants((int) $user->id, $authVersion, $businessDate),
            ...$this->assignedRuns->grants((int) $user->id, $authVersion, $businessDate),
        ] as $grant) {
            $concrete[] = [
                'capability' => $grant['capability_code'],
                'anchor_type' => $grant['anchor_type'],
                'anchor_id' => $grant['anchor_id'],
                'field_profile' => $grant['field_profile'],
                'purpose_code' => $grant['purpose_code'],
                'valid_from' => substr($grant['valid_from'], 0, 10),
                'valid_to' => $grant['valid_to'] === null ? null : substr($grant['valid_to'], 0, 10),
                'source_role' => $this->sourceRole($grant['purpose_code']),
                'source_binding_key' => $grant['source_binding_key'],
            ];
        }

        $rows = [];
        $seen = [];

        foreach ($concrete as $grant) {
            $identity = $this->grantIdentity($grant);
            if (! isset($seen[$identity])) {
                $seen[$identity] = true;
                $rows[] = $grant;
            }
        }

        foreach ($wildcards as $wildcard) {
            foreach (array_keys($activeCodes) as $capability) {
                $grant = [
                    ...$wildcard,
                    'capability' => $capability,
                    'wildcard' => true,
                ];
                $identity = $this->grantIdentity($grant);

                if (! isset($seen[$identity])) {
                    $seen[$identity] = true;
                    $rows[] = $grant;
                }
            }
        }
        usort($rows, static fn (array $left, array $right): int => [
            (string) $left['capability'],
            (string) $left['anchor_type'],
            $left['anchor_id'] === null ? 0 : (int) $left['anchor_id'],
            (string) $left['field_profile'],
            (string) $left['source_binding_key'],
        ] <=> [
            (string) $right['capability'],
            (string) $right['anchor_type'],
            $right['anchor_id'] === null ? 0 : (int) $right['anchor_id'],
            (string) $right['field_profile'],
            (string) $right['source_binding_key'],
        ]);

        return [$rows, $wildcards !== []];
    }

    /**
     * @param  array<string, mixed>  $grant
     */
    private function grantIdentity(array $grant): string
    {
        return json_encode([
            (string) $grant['capability'],
            (string) $grant['anchor_type'],
            $grant['anchor_id'],
            (string) $grant['field_profile'],
            (string) $grant['purpose_code'],
            (string) $grant['valid_from'],
            (string) $grant['valid_to'],
            $grant['source_role'],
            (string) $grant['source_binding_key'],
        ], JSON_THROW_ON_ERROR);
    }

    /**
     * @return array<string, mixed>
     */
    private function bindingRow(AuthorityBinding $binding, ?string $sourceRole): array
    {
        $row = [
            'capability' => (string) $binding->capability_code,
            'anchor_type' => (string) $binding->anchor_type,
            'anchor_id' => $binding->anchor_id === null ? null : (int) $binding->anchor_id,
            'field_profile' => (string) $binding->field_profile,
            'purpose_code' => (string) $binding->purpose_code,
            'valid_from' => $binding->valid_from->utc()->toDateString(),
            'valid_to' => $binding->valid_to === null
                ? null
                : $binding->valid_to->utc()->toDateString(),
            'source_role' => $sourceRole,
            'source_binding_key' => (string) $binding->source_binding_key,
        ];

        return $row;
    }

    /**
     * @param  list<array{code: string, name: string, valid_from: string, valid_to: string|null}>  $roles
     * @param  list<array<string, mixed>>  $grants
     * @return list<array{permission_key: string, page_code: string, operations: list<string>}>
     */
    private function uiBusinessPermissions(array $roles, array $grants): array
    {
        $roleCodes = array_column($roles, 'code');
        if ($roleCodes === []) {
            return [];
        }

        $compiled = IamUiPermission::query()
            ->where('state', 'ACTIVE')
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get()
            ->keyBy(static fn (IamUiPermission $row): string => (string) $row->permission_key."\0".(string) $row->operation_key);
        $rows = RoleUiPermission::query()
            ->whereIn('role_code', $roleCodes)
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get();
        $grouped = [];
        foreach ($rows as $row) {
            $key = (string) $row->permission_key;
            $operation = (string) $row->operation_key;
            $definition = $compiled->get($key."\0".$operation);
            if (! $definition instanceof IamUiPermission) {
                continue;
            }
            $grouped[$key] ??= [
                'permission_key' => $key,
                'page_code' => (string) $definition->page_code,
                'operations' => [],
            ];
            $grouped[$key]['operations'][] = $operation;
        }

        foreach ($grouped as &$permission) {
            $permission['operations'] = array_values(array_unique($permission['operations']));
            sort($permission['operations']);
        }
        unset($permission);

        ksort($grouped);

        return array_values($grouped);
    }

    /**
     * UI grants make their owning page and its published detail/list ancestors
     * reachable. The closure is only for page visibility; it never creates a
     * role_pages row or grants a backend capability.
     *
     * @param  list<array{permission_key: string, page_code: string, operations: list<string>}>  $permissions
     * @param  list<array<string, mixed>>  $allPages
     * @return array<string, true>
     */
    private function uiOwnedPages(array $permissions, array $allPages): array
    {
        $pages = [];
        foreach ($allPages as $page) {
            $pages[(string) $page['page_code']] = $page;
        }

        $owned = [];
        foreach ($permissions as $permission) {
            $pageCode = (string) $permission['page_code'];
            $seen = [];
            while ($pageCode !== '' && ! isset($seen[$pageCode])) {
                $seen[$pageCode] = true;
                $page = $pages[$pageCode] ?? null;
                if ($page === null) {
                    break;
                }

                $owned[$pageCode] = true;
                $detailOf = trim((string) ($page['detail_of'] ?? ''));
                if ($detailOf !== '') {
                    $pageCode = $detailOf;

                    continue;
                }

                $parentCode = trim((string) ($page['parent_code'] ?? ''));
                $pageCode = $parentCode;
            }
        }

        return $owned;
    }

    /**
     * @param  list<array{code: string, name: string, valid_from: string, valid_to: string|null}>  $roles
     * @return array<string, list<string>>
     */
    private function pageRoles(array $roles): array
    {
        $roleCodes = array_column($roles, 'code');

        if ($roleCodes === []) {
            return [];
        }

        $byPage = [];

        foreach (RolePage::query()->whereIn('role_code', $roleCodes)->orderBy('role_code')->get() as $grant) {
            $byPage[(string) $grant->page_code][] = (string) $grant->role_code;
        }

        foreach ($byPage as &$codes) {
            $codes = array_values(array_unique($codes));
            sort($codes);
        }
        unset($codes);

        return $byPage;
    }

    /**
     * @param  array<string, mixed>  $page
     * @param  array<string, true>  $publishedCodes
     * @param  array<string, list<string>>  $pageRoles
     * @param  array<string, true>  $grantedCapabilities
     * @param  array<string, true>  $uiOwnedPages
     */
    private function denialReason(
        array $page,
        ?User $user,
        array $publishedCodes,
        array $pageRoles,
        array $grantedCapabilities,
        array $uiOwnedPages = [],
    ): ?string {
        if (! $user instanceof User) {
            return 'USER_INACTIVE';
        }

        $state = (string) $page['state'];

        if ($state !== 'ACTIVE') {
            return 'PAGE_'.$state;
        }

        if (($page['parent_chain_active'] ?? false) !== true) {
            return 'PAGE_PARENT_INACTIVE';
        }

        $pageCode = (string) $page['page_code'];

        if (! isset($publishedCodes[$pageCode])) {
            return 'PAGE_NOT_PUBLISHED';
        }

        if (! isset($pageRoles[$pageCode]) && ! isset($uiOwnedPages[$pageCode])) {
            return 'PAGE_NOT_GRANTED';
        }

        if (isset($uiOwnedPages[$pageCode])) {
            return null;
        }

        $required = (string) $page['required_capability'];

        if ($required === 'public') {
            return null;
        }

        if (! $this->availability->isActive($required)) {
            return 'CAPABILITY_NOT_ACTIVE';
        }

        if (! isset($grantedCapabilities[$required])) {
            return 'CAPABILITY_NOT_GRANTED';
        }

        return null;
    }

    /**
     * @param  list<array<string, mixed>>  $accessiblePages
     * @param  list<array{permission_key: string, page_code: string, operations: list<string>}>  $uiBusinessPermissions
     * @return list<array<string, mixed>>
     */
    private function buildMenus(array $accessiblePages, array $uiBusinessPermissions = []): array
    {
        $nodes = $this->pageCatalog->publishedPages();
        $nodesById = [];

        foreach ($nodes as $node) {
            $nodesById[(int) $node['id']] = $node;
        }

        $visiblePages = [];
        foreach ($accessiblePages as $page) {
            if (($page['menu_visible'] ?? false) !== true || ! $this->menuChainVisible($page, $nodesById)) {
                continue;
            }

            $visiblePages[(string) $page['page_code']] = $page;
        }

        $workbenchTarget = isset($visiblePages['system-pages'])
            ? 'system-pages'
            : (isset($visiblePages['system-permissions']) ? 'system-permissions' : null);
        if ($workbenchTarget !== null) {
            $legacyLabel = $workbenchTarget === 'system-pages' ? '页面管理' : '权限管理';
            if ($visiblePages[$workbenchTarget]['menu_label'] === $legacyLabel) {
                $visiblePages[$workbenchTarget]['menu_label'] = '页面与权限';
            }
            if ($workbenchTarget === 'system-pages') {
                unset($visiblePages['system-permissions']);
            }
        }

        $menuPagesByParent = [];
        foreach ($visiblePages as $page) {
            $menuPagesByParent[$page['parent_id'] === null ? 0 : (int) $page['parent_id']][] = $page;
        }

        $directoryEntryCodes = [];
        foreach ($uiBusinessPermissions as $permission) {
            if (! in_array('read', $permission['operations'], true)
                || ! str_starts_with((string) $permission['permission_key'], 'nav.directory.entry.')) {
                continue;
            }

            $directoryEntryCodes[(string) $permission['page_code']] = true;
        }

        $directoriesByParent = [];
        foreach ($nodes as $node) {
            if ((string) $node['node_type'] !== 'DIRECTORY' || ($node['menu_visible'] ?? false) !== true) {
                continue;
            }

            $directoriesByParent[$node['parent_id'] === null ? 0 : (int) $node['parent_id']][] = $node;
        }

        $menus = [];

        foreach ($directoriesByParent[0] ?? [] as $directory) {
            $menu = $this->buildMenuDirectory($directory, $directoriesByParent, $menuPagesByParent, $directoryEntryCodes);

            if ($menu !== null) {
                $menus[] = $menu;
            }
        }

        foreach ($menuPagesByParent[0] ?? [] as $page) {
            $child = $this->menuPage($page);
            $menus[] = [
                'key' => (string) $page['page_code'],
                'label' => (string) $page['menu_label'],
                'path' => (string) $page['path'],
                'icon' => (string) $page['icon'],
                'order' => (int) $page['order'],
                'expandable' => false,
                'children' => [],
                'pages' => [$child],
            ];
        }

        usort($menus, static fn (array $left, array $right): int => ($left['order'] ?? 0) <=> ($right['order'] ?? 0)
            ?: (string) $left['key'] <=> (string) $right['key']);

        return $menus;
    }

    /**
     * @param  array<string, mixed>  $directory
     * @param  array<int, list<array<string, mixed>>>  $directoriesByParent
     * @param  array<int, list<array<string, mixed>>>  $menuPagesByParent
     * @param  array<string, true>  $directoryEntryCodes
     * @return array<string, mixed>|null
     */
    private function buildMenuDirectory(array $directory, array $directoriesByParent, array $menuPagesByParent, array $directoryEntryCodes = []): ?array
    {
        $id = (int) $directory['id'];
        $children = [];
        $directPages = [];

        foreach ($directoriesByParent[$id] ?? [] as $childDirectory) {
            $childMenu = $this->buildMenuDirectory($childDirectory, $directoriesByParent, $menuPagesByParent, $directoryEntryCodes);

            if ($childMenu !== null) {
                $children[] = $childMenu;
            }
        }

        foreach ($menuPagesByParent[$id] ?? [] as $page) {
            $child = $this->menuPage($page);
            $directPages[] = $child;
            $children[] = $child;
        }

        if ($children === [] && ! isset($directoryEntryCodes[(string) $directory['page_code']])) {
            return null;
        }

        usort($children, static fn (array $left, array $right): int => ($left['order'] ?? 0) <=> ($right['order'] ?? 0)
            ?: (string) $left['key'] <=> (string) $right['key']);

        $firstPath = '';
        foreach ($children as $child) {
            if (isset($child['path']) && is_string($child['path']) && $child['path'] !== '') {
                $firstPath = $child['path'];

                break;
            }
        }

        return [
            'key' => (string) $directory['page_code'],
            'label' => (string) $directory['name_zh'],
            'path' => $firstPath,
            'icon' => (string) ($directory['icon_key'] ?? 'Menu'),
            'order' => (int) $directory['order'],
            'expandable' => true,
            'children' => $children,
            'pages' => $directPages,
        ];
    }

    /**
     * @param  array<string, mixed>  $page
     * @return array<string, mixed>
     */
    private function menuPage(array $page): array
    {
        return [
            'key' => (string) $page['page_code'],
            'page_code' => (string) $page['page_code'],
            'label' => (string) $page['menu_label'],
            'path' => (string) $page['path'],
            'icon' => (string) $page['icon'],
            'order' => (int) $page['order'],
            'capability' => (string) $page['required_capability'],
        ];
    }

    /**
     * @param  array<string, mixed>  $page
     * @param  array<int, array<string, mixed>>  $nodesById
     */
    private function menuChainVisible(array $page, array $nodesById): bool
    {
        $parentId = $page['parent_id'];
        $seen = [];

        while ($parentId !== null) {
            $parentId = (int) $parentId;

            if (isset($seen[$parentId])) {
                return false;
            }

            $seen[$parentId] = true;
            $parent = $nodesById[$parentId] ?? null;

            if ($parent === null || ($parent['menu_visible'] ?? false) !== true) {
                return false;
            }

            $parentId = $parent['parent_id'];
        }

        return true;
    }

    /**
     * @param  list<array<string, mixed>>  $grants
     */
    private function fieldProfileMax(array $grants): ?string
    {
        $profiles = [];

        foreach ($grants as $grant) {
            $profile = FieldProfile::tryFrom((string) $grant['field_profile']);

            if ($profile !== null) {
                $profiles[$profile->value] = true;
            }
        }

        if ($profiles === []) {
            return FieldProfile::P0_PUBLIC->value;
        }

        if (count($profiles) > 1) {
            // Compatibility field only: never invent a page-wide ceiling by
            // taking the maximum across independent grants.
            return null;
        }

        return (string) array_key_first($profiles);
    }

    /**
     * @param  list<array<string, mixed>>  $grants
     * @return list<array{anchor_type: string, label: string}>
     */
    private function scopeLabels(array $grants): array
    {
        $labels = [
            'SELF' => '仅本人',
            'MANAGED' => '下属',
            'ORG_UNIT' => '本部门',
            'ORG_SUBTREE' => '本部门及子部门',
            'CASE' => '指定案例',
            'PAYROLL_RUN' => '指定工资批次',
            'COMPANY' => '本公司',
        ];
        $scopes = [];

        foreach ($grants as $grant) {
            $anchor = (string) $grant['anchor_type'];
            $scopes[$anchor] = ['anchor_type' => $anchor, 'label' => $labels[$anchor] ?? $anchor];
        }

        ksort($scopes);

        return array_values($scopes);
    }

    /**
     * Dynamic rows carry `ROLE_<code>` so the projection can attribute them to
     * the declaring role without assuming a single privileged role.
     */
    private function sourceRole(string $purposeCode): string
    {
        return str_starts_with($purposeCode, 'ROLE_') ? substr($purposeCode, 5) : $purposeCode;
    }
}
