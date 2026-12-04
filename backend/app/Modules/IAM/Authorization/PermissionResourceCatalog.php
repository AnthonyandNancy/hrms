<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\IamCatalogRevision;

/**
 * @deprecated Use PageCatalogRepository for runtime pages and
 *             RegisteredResourceCatalog for compile metadata. This compatibility
 *             facade intentionally contains no page list of its own.
 *
 * Existing role-editor and contract callers still receive the historical page
 * row shape. Runtime state is sourced from PageCatalogRepository whenever a
 * published database catalog exists; otherwise the generated compile contract
 * is the only fallback.
 */
final class PermissionResourceCatalog
{
    private const STATES = ['loading', 'empty', 'error', 'forbidden', 'partial'];

    private const NEGATIVE_TESTS = ['unauthenticated', 'no_capability', 'cross_anchor', 'field_or_export'];

    /**
     * Base/login/error/account/workspace nodes remain runtime routes but are
     * never business role-authorization choices.
     *
     * @var list<string>
     */
    private const NON_ASSIGNABLE_PAGE_CODES = ['login', 'forbidden', 'not-found', 'workspace', 'account'];

    /** @var list<array<string, mixed>>|null */
    private ?array $pages = null;

    public function __construct(
        private readonly ?PageCatalogRepository $pageCatalog = null,
        private readonly ?RegisteredResourceCatalog $registered = null,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function pages(): array
    {
        return $this->pages ??= $this->buildPages();
    }

    /**
     * @return list<string>
     */
    public function pageCodes(): array
    {
        return array_map(static fn (array $page): string => (string) $page['page_code'], $this->pages());
    }

    /**
     * Pages that may be selected by the role-authorization workbench. Public,
     * terminal and self-account/base routes are intentionally excluded even
     * though they remain executable runtime routes.
     *
     * @return list<array<string, mixed>>
     */
    public function assignablePages(): array
    {
        return array_values(array_filter(
            $this->pages(),
            fn (array $page): bool => $this->isAssignablePage($page),
        ));
    }

    /**
     * @return list<string>
     */
    public function assignablePageCodes(): array
    {
        return array_map(
            static fn (array $page): string => (string) $page['page_code'],
            $this->assignablePages(),
        );
    }

    /**
     * @param  array<string, mixed>  $page
     */
    private function isAssignablePage(array $page): bool
    {
        $pageCode = (string) ($page['page_code'] ?? '');
        $kind = (string) ($page['kind'] ?? '');
        $required = (string) ($page['required_capability'] ?? $page['required_read_code'] ?? '');

        return $pageCode !== ''
            && ! in_array($pageCode, self::NON_ASSIGNABLE_PAGE_CODES, true)
            && $kind !== 'base'
            && $required !== 'public';
    }

    /**
     * @return array<string, mixed>|null
     */
    public function find(string $pageCode): ?array
    {
        foreach ($this->pages() as $page) {
            if ((string) $page['page_code'] === $pageCode) {
                return $page;
            }
        }

        return null;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function pagesForCapability(string $capability): array
    {
        return array_values(array_filter(
            $this->pages(),
            static fn (array $page): bool => (string) $page['required_capability'] === $capability,
        ));
    }

    /**
     * @param  list<string>  $grantedCapabilities
     * @return list<array{key: string, label: string, order: int, icon: string, pages: list<array<string, mixed>>}>
     */
    public function menusForCapabilities(array $grantedCapabilities): array
    {
        $granted = array_fill_keys($grantedCapabilities, true);
        $menus = [];

        foreach ($this->pages() as $page) {
            $required = (string) $page['required_capability'];

            if ($required !== 'public' && ! isset($granted[$required])) {
                continue;
            }

            $group = (string) ($page['menu_group'] ?? '');

            if ($group === '') {
                continue;
            }

            $menus[$group] ??= [
                'key' => $group,
                'label' => $group,
                'order' => (int) $page['order'],
                'icon' => (string) $page['icon'],
                'pages' => [],
            ];
            $menus[$group]['order'] = min((int) $menus[$group]['order'], (int) $page['order']);
            $menus[$group]['pages'][] = $page;
        }

        $rows = array_values($menus);
        usort($rows, static fn (array $left, array $right): int => [$left['order'], $left['key']] <=> [$right['order'], $right['key']]);

        return $rows;
    }

    /**
     * @return list<string>
     */
    public function componentKeys(): array
    {
        return array_values(array_unique(array_map(
            static fn (array $page): string => (string) $page['component_key'],
            $this->pages(),
        )));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function buildPages(): array
    {
        $registered = $this->registered();

        if ($this->hasPublishedRevision()) {
            $pages = [];

            foreach ($this->runtimePages() as $page) {
                if ((string) $page['node_type'] === 'DIRECTORY') {
                    continue;
                }

                $pages[] = $this->compatibilityPage($page, $registered);
            }

            usort($pages, static fn (array $left, array $right): int => (string) $left['page_code'] <=> (string) $right['page_code']);

            return $pages;
        }

        $pages = [];

        foreach ($registered->pages() as $page) {
            $pages[] = $this->compatibilityPage($page, $registered);
        }

        return $pages;
    }

    private function hasPublishedRevision(): bool
    {
        if (! function_exists('app') || ! app()->bound('db')) {
            return false;
        }

        try {
            return IamCatalogRevision::query()
                ->where('status', 'PUBLISHED')
                ->exists();
        } catch (\Throwable) {
            return false;
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function runtimePages(): array
    {
        if (! function_exists('app') || ! app()->bound('db')) {
            return [];
        }

        try {
            return array_values(array_filter(
                $this->pageCatalog()->publishedPages(),
                static fn (array $page): bool => (string) $page['node_type'] !== 'DIRECTORY',
            ));
        } catch (\Throwable) {
            // Contract-only PHPUnit processes have no application database.
            return [];
        }
    }

    /**
     * @param  array<string, mixed>  $page
     * @return array<string, mixed>
     */
    private function compatibilityPage(array $page, RegisteredResourceCatalog $registered): array
    {
        $pageCode = (string) $page['page_code'];
        $compiled = $registered->find($pageCode);
        $menu = $registered->menuFor($pageCode);
        $kind = (string) ($page['kind'] ?? $compiled['kind'] ?? $page['node_type'] ?? 'workspace');
        $required = (string) ($page['required_capability'] ?? $page['required_read_code'] ?? $compiled['required_read_code'] ?? 'public');
        $compiledActions = $registered->actionsFor($pageCode);
        $actionCapabilities = [];
        $requiredApis = [];

        foreach ($compiled['required_apis'] ?? $page['required_apis'] ?? [] as $api) {
            $api = (string) $api;
            if ($api !== '' && ! isset($requiredApis[$api])) {
                $requiredApis[$api] = true;
            }
        }

        foreach ($compiledActions as $action) {
            $capability = (string) ($action['capability_code'] ?? '');
            if ($capability !== '') {
                $actionCapabilities[$capability] = true;
            }

            $api = (string) ($action['api'] ?? '');
            if ($api !== '' && ! isset($requiredApis[$api])) {
                $requiredApis[$api] = true;
            }
        }

        if ($required !== 'public') {
            $actionCapabilities[$required] = true;
        }

        $actions = array_keys($actionCapabilities);
        sort($actions);
        $apis = array_keys($requiredApis);
        $layer = $this->layer($kind, $pageCode);
        $menuGroup = (string) ($page['menu_group'] ?? $menu['group'] ?? '');

        if ($menuGroup === '' && $kind === 'detail') {
            $detailOf = (string) ($page['detail_of'] ?? $registered->detailParentFor($pageCode) ?? '');
            if ($detailOf !== '') {
                $menuGroup = (string) ($registered->menuFor($detailOf)['group'] ?? '');
            }
        }

        return [
            ...$page,
            'page_code' => $pageCode,
            'actor_mode' => $required === 'public' ? 'public' : 'management',
            'subject_mode' => $this->subjectMode($pageCode, $kind, $required),
            'path' => (string) ($page['path'] ?? $compiled['path'] ?? '/'.$pageCode),
            'required_capability' => $required,
            'required_read_code' => $required,
            'actions' => $actions,
            'menu_group' => $menuGroup,
            'menu_label' => (string) ($page['menu_label'] ?? $page['name_zh'] ?? $registered->displayNameFor($pageCode) ?? $pageCode),
            'order' => (int) ($page['order'] ?? $page['sort_order'] ?? $menu['order'] ?? 0),
            'icon' => (string) ($page['icon'] ?? $page['icon_key'] ?? $menu['icon'] ?? 'Menu'),
            'component_key' => (string) ($page['component_key'] ?? $compiled['component_key'] ?? ''),
            'required_apis' => $apis,
            'states' => self::STATES,
            'negative_tests' => self::NEGATIVE_TESTS,
            'layer' => $layer,
            'wave' => $layer === 'base' ? 'base' : ($layer === 'platform' ? 'Wave 5' : 'Wave 2'),
        ];
    }

    private function subjectMode(string $pageCode, string $kind, string $required): string
    {
        if ($required === 'public') {
            return 'none';
        }

        if ($kind === 'detail') {
            return 'record';
        }

        if (in_array($pageCode, ['dashboard', 'reports', 'payroll'], true)) {
            return 'none';
        }

        return 'managed_subject';
    }

    private function layer(string $kind, string $pageCode): string
    {
        if ($kind === 'base') {
            return 'base';
        }

        if ($kind === 'governance' || $pageCode === 'workflow-case-detail') {
            return 'platform';
        }

        return 'business';
    }

    private function registered(): RegisteredResourceCatalog
    {
        return $this->registered ?? new RegisteredResourceCatalog;
    }

    private function pageCatalog(): PageCatalogRepository
    {
        return $this->pageCatalog ?? new PageCatalogRepository($this->registered());
    }
}
