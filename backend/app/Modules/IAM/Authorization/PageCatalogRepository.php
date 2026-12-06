<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\IamUiPermission;
use Illuminate\Support\Collection;

/**
 * Runtime reader for the published IAM page tree.
 *
 * Only ACTIVE nodes whose complete parent chain is ACTIVE are exposed as
 * published pages. menu_visible is deliberately not part of this predicate:
 * it controls navigation, never page access. Route/component/path atoms come
 * from the generated compile contract, but all mutable authorization and
 * publication state comes from IAM tables.
 */
final class PageCatalogRepository
{
    /** @var list<array<string, mixed>>|null Request-lifetime cache of the immutable shipped UI identities. */
    private ?array $uiDefinitions = null;

    public function __construct(private readonly ?RegisteredResourceCatalog $registered = null) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function publishedPages(): array
    {
        $rows = $this->allPages();

        return array_values(array_filter(
            $rows,
            static fn (array $page): bool => $page['state'] === 'ACTIVE' && $page['parent_chain_active'] === true,
        ));
    }

    /**
     * Every database node, including DRAFT/DISABLED/RETIRED nodes and nodes
     * with an invalid parent chain. Callers use this only to explain denials;
     * runtime page access must use publishedPages()/findActive().
     *
     * @return list<array<string, mixed>>
     */
    public function allPages(): array
    {
        $registered = $this->registered();
        $models = IamPage::query()
            ->orderBy('sort_order')
            ->orderBy('page_code')
            ->get();
        $byId = $models->keyBy(static fn (IamPage $page): int => (int) $page->id);
        $byCode = $models->keyBy(static fn (IamPage $page): string => (string) $page->page_code);
        $rows = [];

        foreach ($models as $page) {
            $compiled = $registered->find((string) $page->page_code);
            $parent = $page->parent_id === null ? null : $byId->get((int) $page->parent_id);
            $parent = $parent instanceof IamPage ? $parent : null;
            $menu = $registered->menuFor((string) $page->page_code);
            $actionCapabilities = [];
            $requiredApis = [];

            foreach ($registered->requiredApisFor((string) $page->page_code) as $api) {
                $requiredApis[$api] = true;
            }

            foreach ($registered->actionsFor((string) $page->page_code) as $action) {
                $capability = (string) ($action['capability_code'] ?? '');
                if ($capability !== '') {
                    $actionCapabilities[$capability] = true;
                }

                $api = (string) ($action['api'] ?? '');
                if ($api !== '' && ! isset($requiredApis[$api])) {
                    $requiredApis[$api] = true;
                }
            }

            $required = $page->required_read_code !== null && $page->required_read_code !== ''
                ? (string) $page->required_read_code
                : 'public';

            if ($required !== 'public') {
                $actionCapabilities[$required] = true;
            }

            $actions = array_keys($actionCapabilities);
            sort($actions);
            $apis = array_keys($requiredApis);
            $menuGroup = $parent?->name_zh;

            if (($menuGroup === null || $menuGroup === '') && $page->detail_of !== null) {
                $detailParent = $byCode->get((string) $page->detail_of);
                $detailParent = $detailParent instanceof IamPage ? $detailParent : null;
                $detailParentDirectory = $detailParent?->parent_id === null
                    ? null
                    : $byId->get((int) $detailParent->parent_id);
                $detailParentDirectory = $detailParentDirectory instanceof IamPage ? $detailParentDirectory : null;
                $menuGroup = $detailParentDirectory instanceof IamPage
                    ? $detailParentDirectory->name_zh
                    : ($detailParent instanceof IamPage ? $detailParent->name_zh : null);
            }

            $menuGroup ??= $menu['group'] ?? null;

            $rows[] = [
                'id' => (int) $page->id,
                'page_code' => (string) $page->page_code,
                'node_type' => (string) $page->node_type,
                'parent_id' => $page->parent_id === null ? null : (int) $page->parent_id,
                'parent_code' => $parent?->page_code,
                'route_key' => $page->route_key,
                'path' => $compiled !== null ? (string) $compiled['path'] : $this->fallbackPath($page),
                'component_key' => $page->component_key ?? ($compiled['component_key'] ?? null),
                'name_zh' => (string) $page->name_zh,
                'menu_group' => $menuGroup,
                'menu_label' => (string) $page->name_zh,
                'label' => (string) $page->name_zh,
                'icon_key' => $page->icon_key,
                'icon' => $page->icon_key ?? ($menu['icon'] ?? 'Menu'),
                'sort_order' => (int) $page->sort_order,
                'order' => (int) $page->sort_order,
                'menu_visible' => (bool) $page->menu_visible,
                'state' => (string) $page->state,
                'required_read_code' => $page->required_read_code,
                'required_capability' => $required,
                'detail_of' => $page->detail_of,
                'protected' => (bool) $page->protected,
                'version' => (int) $page->version,
                'actions' => $actions,
                'required_apis' => $apis,
                'parent_chain_active' => $this->parentChainActive($page, $byId),
            ];
        }

        return $rows;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findActive(string $pageCode): ?array
    {
        foreach ($this->publishedPages() as $page) {
            if ((string) $page['page_code'] === $pageCode) {
                return $page;
            }
        }

        return null;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function find(string $pageCode): ?array
    {
        foreach ($this->allPages() as $page) {
            if ((string) $page['page_code'] === $pageCode) {
                return $page;
            }
        }

        return null;
    }

    /**
     * Code-owned UI identities shared by administration, role validation and
     * session projection. Database metadata cannot make an operation executable.
     *
     * @return list<array<string, mixed>>
     */
    public function uiPermissionDefinitions(): array
    {
        if ($this->uiDefinitions === null) {
            $compiled = require __DIR__.'/uiBusinessPermissions.generated.php';
            $directoryCodes = IamPage::query()
                ->where('node_type', 'DIRECTORY')
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $pageCode): string => (string) $pageCode)
                ->all();
            $this->uiDefinitions = $this->withDirectoryEntryTemplates(array_values($compiled['rows']), $directoryCodes);
        }

        return $this->uiDefinitions;
    }

    /**
     * Include templates for compiled directories that will be materialized by
     * the current catalog publication, as well as existing directory nodes.
     *
     * @param  list<string>  $directoryCodes
     * @return list<array<string, mixed>>
     */
    public function uiPermissionDefinitionsForDirectories(array $directoryCodes): array
    {
        return $this->withDirectoryEntryTemplates($this->uiPermissionDefinitions(), $directoryCodes);
    }

    /**
     * @param  list<array<string, mixed>>  $definitions
     * @param  list<string>  $directoryCodes
     * @return list<array<string, mixed>>
     */
    private function withDirectoryEntryTemplates(array $definitions, array $directoryCodes): array
    {
        $knownPairs = [];
        foreach ($definitions as $definition) {
            $knownPairs[$this->permissionPair((string) $definition['permission_key'], (string) $definition['operation_key'])] = true;
        }

        foreach (array_unique($directoryCodes) as $pageCode) {
            $permissionKey = 'nav.directory.entry.'.hash('sha256', (string) $pageCode);
            $pair = $this->permissionPair($permissionKey, 'read');
            if (isset($knownPairs[$pair])) {
                continue;
            }

            $directory = IamPage::query()
                ->where('page_code', (string) $pageCode)
                ->where('node_type', 'DIRECTORY')
                ->first();
            $sortOrder = $directory instanceof IamPage ? (int) $directory->sort_order : 0;
            $definitions[] = [
                'permission_key' => $permissionKey,
                'operation_key' => 'read',
                'page_code' => (string) $pageCode,
                'kind' => 'DIRECTORY',
                'label_zh' => '显示目录入口',
                'operation_label_zh' => '显示目录入口',
                'responsibility_zh' => '控制目录入口的显示',
                'sort_order' => $sortOrder,
            ];
            $knownPairs[$pair] = true;
        }

        usort($definitions, static fn (array $left, array $right): int => [
            (string) $left['page_code'],
            (int) $left['sort_order'],
            (string) $left['permission_key'],
            (string) $left['operation_key'],
        ] <=> [
            (string) $right['page_code'],
            (int) $right['sort_order'],
            (string) $right['permission_key'],
            (string) $right['operation_key'],
        ]);

        return $definitions;
    }

    /**
     * Project the published UI grant tree and known database candidates.
     *
     * @return list<array<string, mixed>>
     */
    public function uiNodes(): array
    {
        $pages = $this->allPages();
        $pageCodes = array_map(static fn (array $page): string => (string) $page['page_code'], $pages);
        $definitions = [];
        foreach ($this->uiPermissionDefinitions() as $definition) {
            $definitions[$this->permissionPair((string) $definition['permission_key'], (string) $definition['operation_key'])] = $definition;
        }

        $permissions = IamUiPermission::query()
            ->whereIn('page_code', $pageCodes)
            ->orderBy('sort_order')
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get();
        $permissionsByPage = $permissions->groupBy(static fn (IamUiPermission $permission): string => (string) $permission->page_code);
        $registered = $this->registered();
        $nodes = [];

        foreach ($pages as $page) {
            $pageCode = (string) $page['page_code'];
            $chainActive = (bool) $page['parent_chain_active'];
            $state = (string) $page['state'];
            $grantable = $state === 'ACTIVE' && $chainActive && (string) $page['node_type'] !== 'DIRECTORY';
            $effectiveState = $chainActive ? $state : 'DISABLED';
            $nodePermissions = [];
            $entryPermission = null;
            $items = [];

            foreach ($permissionsByPage->get($pageCode, collect()) as $permission) {
                $pair = $this->permissionPair((string) $permission->permission_key, (string) $permission->operation_key);
                $definition = $definitions[$pair] ?? null;
                if ($definition === null && (string) $permission->origin !== 'CUSTOM') {
                    continue;
                }
                if ($definition === null && (string) $permission->source_hash !== '') {
                    continue;
                }

                $permissionKey = (string) $permission->permission_key;
                if (! isset($items[$permissionKey])) {
                    $items[$permissionKey] = [
                        'permission_key' => $permissionKey,
                        'label' => (string) ($permission->label_zh_override ?? $permission->label_zh),
                        'kind' => (string) ($definition['kind'] ?? $permission->kind),
                        'responsibility' => (string) ($permission->responsibility_zh_override ?? $permission->responsibility_zh),
                        'sort_order' => (int) ($permission->sort_order_override ?? $permission->sort_order),
                        'configured' => false,
                        'grantable' => $grantable,
                        'operations' => [],
                        'origin' => (string) $permission->origin,
                    ];
                }

                $configured = (bool) $permission->configured && (string) $permission->state === 'ACTIVE';
                $items[$permissionKey]['configured'] = $items[$permissionKey]['configured'] || $configured;
                $items[$permissionKey]['operations'][] = [
                    'operation_key' => (string) $permission->operation_key,
                    'label' => (string) ($permission->operation_label_zh_override ?? $permission->operation_label_zh),
                    'configured' => $configured,
                    'publication_state' => (string) $permission->state,
                    'grantable' => $grantable && $configured,
                ];

                if ((string) $page['node_type'] === 'DIRECTORY'
                    && (string) $permission->operation_key === 'read'
                    && str_starts_with($permissionKey, 'nav.directory.entry.')
                    && (bool) $permission->source_present
                    && (string) $permission->state === 'ACTIVE') {
                    $entryPermission = ['permission_key' => $permissionKey, 'operation_key' => 'read'];
                }
            }

            $nodePermissions = array_values($items);
            $menu = $registered->menuFor($pageCode);
            $nodes[] = [
                'page_code' => $pageCode,
                'node_type' => (string) $page['node_type'],
                'parent_code' => $page['parent_code'],
                'detail_of' => $page['detail_of'],
                'logical_menu_code' => $menu === null || $menu['key'] === '' ? null : $menu['key'],
                'name_zh' => (string) $page['name_zh'],
                'sort_order' => (int) $page['sort_order'],
                'menu_visible' => (bool) $page['menu_visible'],
                'effective_state' => $effectiveState,
                'grantable_page' => $grantable,
                'ui_permissions' => $nodePermissions,
                'entry_permission' => $entryPermission,
            ];
        }

        return $nodes;
    }

    public function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @return non-empty-string
     */
    private function permissionPair(string $permissionKey, string $operationKey): string
    {
        return $permissionKey."\0".$operationKey;
    }

    /**
     * Resolve runtime publication state for the exact compiled API route.
     *
     * @return array{owned: bool, active: bool, reason: string|null}
     */
    public function exactRouteState(string $capability, string $method, string $path): array
    {
        $ownership = $this->registered()->ownershipFor($method, $path, $capability);

        if ($ownership['service_only'] || ! $ownership['capability_owned']) {
            return ['owned' => $ownership['capability_owned'], 'active' => true, 'reason' => null];
        }

        $activePages = [];
        foreach ($this->publishedPages() as $page) {
            if ((string) $page['node_type'] !== 'DIRECTORY') {
                $activePages[(string) $page['page_code']] = true;
            }
        }

        if ($ownership['action_owners'] !== []) {
            $ownerPairs = [];
            foreach ($ownership['action_owners'] as $owner) {
                $ownerPairs[$owner['page_code'].'|'.$owner['action_key']] = true;
            }

            $pageCodes = array_values(array_unique(array_column($ownership['action_owners'], 'page_code')));
            $activeOwners = IamPageAction::query()
                ->where('capability_code', $capability)
                ->where('state', 'ACTIVE')
                ->whereIn('page_code', $pageCodes)
                ->get(['page_code', 'action_key']);

            foreach ($activeOwners as $activeOwner) {
                $pair = (string) $activeOwner->page_code.'|'.(string) $activeOwner->action_key;

                if (isset($ownerPairs[$pair]) && isset($activePages[(string) $activeOwner->page_code])) {
                    return ['owned' => true, 'active' => true, 'reason' => null];
                }
            }

            return ['owned' => true, 'active' => false, 'reason' => 'ACTION_NOT_ACTIVE'];
        }

        if ($ownership['page_codes'] !== []) {
            foreach ($ownership['page_codes'] as $pageCode) {
                if (isset($activePages[$pageCode])) {
                    return ['owned' => true, 'active' => true, 'reason' => null];
                }
            }

            return ['owned' => true, 'active' => false, 'reason' => 'PAGE_NOT_ACTIVE'];
        }

        return ['owned' => true, 'active' => false, 'reason' => 'PAGE_OWNER_UNKNOWN'];
    }

    private function registered(): RegisteredResourceCatalog
    {
        return $this->registered ?? new RegisteredResourceCatalog;
    }

    /**
     * @param  Collection<int, IamPage>  $byId
     */
    private function parentChainActive(IamPage $page, $byId): bool
    {
        $seen = [];
        $current = $page;

        while ($current->parent_id !== null) {
            $parentId = (int) $current->parent_id;

            if (isset($seen[$parentId])) {
                return false;
            }

            $seen[$parentId] = true;
            $parent = $byId->get($parentId);

            if (! $parent instanceof IamPage || $parent->state !== 'ACTIVE') {
                return false;
            }

            $current = $parent;
        }

        return true;
    }

    private function fallbackPath(IamPage $page): string
    {
        $routeKey = trim((string) $page->route_key);

        if ($routeKey === '') {
            return '/'.ltrim((string) $page->page_code, '/');
        }

        return str_starts_with($routeKey, '/') ? $routeKey : '/'.ltrim($routeKey, '/');
    }
}
