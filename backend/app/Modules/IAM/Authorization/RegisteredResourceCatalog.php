<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

/**
 * Reader for the generated compile-time resource contract.
 *
 * This catalog describes what the application shipped: routes, components,
 * canonical APIs, page-action API bindings and menu presentation metadata. It
 * never decides runtime authorization; ACTIVE publication state is held in the
 * IAM database and evaluated by PageCatalogRepository/PageActionCatalog.
 */
final class RegisteredResourceCatalog
{
    /** @var array<string, mixed>|null */
    private ?array $resources = null;

    /**
     * @return array<string, mixed>
     */
    public function resources(): array
    {
        if ($this->resources === null) {
            /** @var mixed $resources */
            $resources = require __DIR__.'/registeredResources.generated.php';

            if (! is_array($resources)
                || ! is_array($resources['pages'] ?? null)
                || ! is_array($resources['menus'] ?? null)
                || ! is_array($resources['api_capabilities'] ?? null)
                || ! is_array($resources['service_apis'] ?? null)
                || ! is_array($resources['service_actions'] ?? null)
                || ! is_string($resources['registry_digest'] ?? null)) {
                throw new \RuntimeException('The generated IAM resource contract is missing or malformed.');
            }

            $this->resources = $resources;
        }

        return $this->resources;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function pages(): array
    {
        /** @var array<string, mixed> $pages */
        $pages = $this->resources()['pages'];
        $rows = [];

        foreach ($pages as $pageCode => $page) {
            if (! is_array($page)) {
                continue;
            }

            $code = (string) ($page['page_code'] ?? $pageCode);
            $rows[] = [
                ...$page,
                'page_code' => $code,
                'required_apis' => $this->requiredApisFor($code),
                'actions' => $this->actionsFor($code),
            ];
        }

        usort($rows, static fn (array $left, array $right): int => (string) $left['page_code'] <=> (string) $right['page_code']);

        return $rows;
    }

    /**
     * @return array<string, array{menu_key: string, label: string, order: int, icon: string}>
     */
    public function menus(): array
    {
        /** @var array<string, mixed> $menus */
        $menus = $this->resources()['menus'];
        $rows = [];

        foreach ($menus as $menuKey => $menu) {
            if (! is_array($menu)) {
                continue;
            }

            $key = (string) ($menu['menu_key'] ?? $menuKey);
            $rows[$key] = [
                'menu_key' => $key,
                'label' => (string) ($menu['label'] ?? ''),
                'order' => (int) ($menu['order'] ?? 0),
                'icon' => (string) ($menu['icon'] ?? 'Menu'),
            ];
        }

        ksort($rows);

        return $rows;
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
    public function actionsFor(string $pageCode): array
    {
        $page = $this->resources()['pages'][$pageCode] ?? null;

        if (! is_array($page) || ! is_array($page['actions'] ?? null)) {
            return [];
        }

        return array_values(array_filter(
            $page['actions'],
            static fn (mixed $action): bool => is_array($action),
        ));
    }

    /**
     * @return list<string>
     */
    public function requiredApisFor(string $pageCode): array
    {
        $page = $this->resources()['pages'][$pageCode] ?? null;

        if (! is_array($page) || ! is_array($page['required_apis'] ?? null)) {
            return [];
        }

        return array_values(array_unique(array_filter(
            array_map(static fn (mixed $api): string => (string) $api, $page['required_apis']),
            static fn (string $api): bool => $api !== '',
        )));
    }

    /**
     * @return list<string>
     */
    public function pageCodes(): array
    {
        return array_map(static fn (array $page): string => (string) $page['page_code'], $this->pages());
    }

    public function registryDigest(): string
    {
        return (string) $this->resources()['registry_digest'];
    }

    /**
     * @return list<array{api: string, capability_codes: list<string>}>
     */
    public function apiCapabilities(): array
    {
        /** @var array<string, mixed> $apis */
        $apis = $this->resources()['api_capabilities'];
        $rows = [];

        foreach ($apis as $entry) {
            if (! is_array($entry) || ! is_array($entry['capability_codes'] ?? null)) {
                continue;
            }

            $rows[] = [
                'api' => (string) ($entry['api'] ?? ''),
                'capability_codes' => array_values(array_map(
                    static fn (mixed $capability): string => (string) $capability,
                    $entry['capability_codes'],
                )),
            ];
        }

        return $rows;
    }

    /**
     * @return list<array{api: string, capability_codes: list<string>}>
     */
    public function serviceApis(): array
    {
        /** @var array<string, mixed> $apis */
        $apis = $this->resources()['service_apis'];
        $rows = [];

        foreach ($apis as $entry) {
            if (! is_array($entry) || ! is_array($entry['capability_codes'] ?? null)) {
                continue;
            }

            $rows[] = [
                'api' => (string) ($entry['api'] ?? ''),
                'capability_codes' => array_values(array_map(
                    static fn (mixed $capability): string => (string) $capability,
                    $entry['capability_codes'],
                )),
            ];
        }

        return $rows;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function serviceActions(): array
    {
        /** @var list<array<string, mixed>> $actions */
        $actions = $this->resources()['service_actions'];

        return $actions;
    }

    /**
     * @return array{key: string, group: string, label: string, order: int, icon: string}|null
     */
    public function menuFor(string $pageCode): ?array
    {
        $page = $this->resources()['pages'][$pageCode] ?? null;

        if (! is_array($page) || ! is_array($page['menu'] ?? null)) {
            return null;
        }

        return [
            'key' => (string) ($page['menu']['key'] ?? ''),
            'group' => (string) ($page['menu']['group'] ?? ''),
            'label' => (string) ($page['menu']['label'] ?? ''),
            'order' => (int) ($page['menu']['order'] ?? 0),
            'icon' => (string) ($page['menu']['icon'] ?? 'Menu'),
        ];
    }

    public function displayNameFor(string $pageCode): ?string
    {
        $menu = $this->menuFor($pageCode);

        if ($menu !== null && $menu['label'] !== '') {
            return $menu['label'];
        }

        return match ($pageCode) {
            'login' => '登录',
            'workspace' => '工作台',
            'forbidden' => '无权访问',
            'not-found' => '页面不存在',
            'employee-detail' => '员工档案详情',
            'hr-movements-by-id' => '异动审批详情',
            'hr-contracts-by-id' => '合同台账详情',
            'payroll-run-detail' => '薪资批次详情',
            'performance-cycle-detail' => '绩效周期详情',
            'recruitment-candidates-by-id' => '候选人详情',
            'workflow-case-detail' => '审批事项详情',
            default => null,
        };
    }

    /**
     * Resolve exact API ownership from the compile contract.
     *
     * Service-only APIs deliberately bypass page/action publication gates. Page
     * read APIs require an active owner page; page action APIs require an active
     * exact page/action relation. If a capability is page-owned but the request
     * API is not in the compiled contract, runtime state evaluation must fail
     * closed rather than falling back to "any active page with this capability".
     *
     * @return array{
     *     service_only: bool,
     *     capability_owned: bool,
     *     page_codes: list<string>,
     *     action_owners: list<array{page_code: string, action_key: string}>
     * }
     */
    public function ownershipFor(string $method, string $path, string $capability): array
    {
        $method = strtoupper(trim($method));
        $path = $this->normalizePath($path);

        foreach ($this->serviceApis() as $serviceApi) {
            if (in_array($capability, $serviceApi['capability_codes'], true)
                && $this->apiMatches($serviceApi['api'], $method, $path)) {
                return [
                    'service_only' => true,
                    'capability_owned' => true,
                    'page_codes' => [],
                    'action_owners' => [],
                ];
            }
        }

        $capabilityOwned = false;
        $pageCodes = [];
        $actionOwners = [];
        $apiCapabilityCodes = [];

        foreach ($this->apiCapabilities() as $apiCapability) {
            $apiCapabilityCodes[$apiCapability['api']] = $apiCapability['capability_codes'];
        }

        foreach ($this->pages() as $page) {
            $pageCode = (string) $page['page_code'];

            if ((string) ($page['required_read_code'] ?? '') === $capability) {
                $capabilityOwned = true;
            }

            foreach ($page['actions'] as $action) {
                if ((string) ($action['capability_code'] ?? '') === $capability) {
                    $capabilityOwned = true;
                }

                if ($this->apiMatches(
                    (string) ($action['api'] ?? ''),
                    $method,
                    $path,
                ) && (string) ($action['capability_code'] ?? '') === $capability) {
                    $actionOwners[] = [
                        'page_code' => $pageCode,
                        'action_key' => (string) ($action['action_key'] ?? ''),
                    ];
                }
            }

            foreach ($page['required_apis'] as $api) {
                $api = (string) $api;
                $apiCapabilities = $apiCapabilityCodes[$api] ?? [];

                if (in_array($capability, $apiCapabilities, true)) {
                    $capabilityOwned = true;
                }

                if ($this->apiMatches($api, $method, $path)) {
                    $pageCodes[] = $pageCode;
                }
            }
        }

        $pageCodes = array_values(array_unique($pageCodes));
        sort($pageCodes);
        usort($actionOwners, static fn (array $left, array $right): int => [$left['page_code'], $left['action_key']] <=> [$right['page_code'], $right['action_key']]);

        return [
            'service_only' => false,
            'capability_owned' => $capabilityOwned,
            'page_codes' => $pageCodes,
            'action_owners' => $actionOwners,
        ];
    }

    public function detailParentFor(string $pageCode): ?string
    {
        $page = $this->find($pageCode);

        if ($page === null || (string) ($page['kind'] ?? '') !== 'detail') {
            return null;
        }

        $detailPath = (string) ($page['path'] ?? '');
        $bestParent = null;
        $bestLength = 0;

        foreach ($this->pages() as $candidate) {
            $candidateCode = (string) $candidate['page_code'];

            if ($candidateCode === $pageCode || in_array((string) ($candidate['kind'] ?? ''), ['base', 'detail'], true)) {
                continue;
            }

            $candidatePath = rtrim((string) ($candidate['path'] ?? ''), '/');

            if ($candidatePath === '' || $candidatePath === '/' || ! str_starts_with($detailPath, $candidatePath.'/')) {
                continue;
            }

            if (strlen($candidatePath) > $bestLength) {
                $bestParent = $candidateCode;
                $bestLength = strlen($candidatePath);
            }
        }

        return $bestParent;
    }

    private function apiMatches(string $api, string $method, string $path): bool
    {
        $parts = preg_split('/\s+/', trim($api), 2);

        if (! is_array($parts) || count($parts) !== 2) {
            return false;
        }

        return strtoupper($parts[0]) === $method
            && $this->normalizePath($parts[1]) === $path;
    }

    private function normalizePath(string $path): string
    {
        $path = explode('?', $path, 2)[0];
        $path = '/'.trim($path, '/');
        $path = preg_replace('/\{[^}]+\}/', '{}', $path) ?? $path;

        return $path === '/' ? '/' : rtrim($path, '/');
    }
}
