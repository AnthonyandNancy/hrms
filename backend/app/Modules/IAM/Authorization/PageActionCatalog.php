<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPageAction;

/**
 * Runtime reader for the generated page-action contract.
 *
 * The generated PHP remains the compile-time action whitelist. Once a catalog
 * revision has been published, per-page reads additionally require an ACTIVE
 * page and an ACTIVE database action whose capability is still ACTIVE. This
 * class never grants an action by itself.
 */
final class PageActionCatalog
{
    /** @var array<string, list<array<string, mixed>>>|null */
    private ?array $pages = null;

    /** @var array<string, array<string, mixed>>|null */
    private ?array $byKey = null;

    /** @var array<string, list<string>>|null */
    private ?array $pagesByCapability = null;

    /**
     * Object types whose action set is a filtered projection of one page.
     *
     * @var array<string, array{page: string, keys: list<string>|null}>
     */
    private const OBJECT_ACTIONS = [
        'payroll_run' => ['page' => 'payroll-run-detail', 'keys' => null],
        'contract' => ['page' => 'hr-contracts-by-id', 'keys' => null],
        'leave_request' => [
            'page' => 'leave',
            'keys' => ['leave.request.cancel', 'leave.request.revoke'],
        ],
        'overtime_request' => [
            'page' => 'overtime',
            'keys' => ['overtime.request.approve', 'overtime.request.confirm', 'overtime.settlement.create'],
        ],
        'travel_request' => [
            'page' => 'travel',
            'keys' => ['travel.request.approve', 'travel.request.cancel', 'travel.request.change'],
        ],
    ];

    public function __construct(
        private readonly ?PageCatalogRepository $pageCatalog = null,
        private readonly ?CapabilityAvailability $availability = null,
    ) {}

    /**
     * The raw compile contract. Publication state is deliberately not applied
     * here because contract/parity gates need the complete compiled whitelist.
     *
     * @return array<string, list<array<string, mixed>>>
     */
    public function all(): array
    {
        if ($this->pages === null) {
            /** @var mixed $generated */
            $generated = require __DIR__.'/pageActions.generated.php';
            if (! is_array($generated)) {
                throw new \RuntimeException('Generated page action catalog must return an array.');
            }
            $this->pages = $generated;
        }

        return $this->pages;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function forPage(string $pageCode): array
    {
        $compiled = $this->all()[$pageCode] ?? [];

        if (! is_array($compiled)) {
            return [];
        }

        if (! $this->hasPublishedCatalog()) {
            return array_values($compiled);
        }

        if ($this->pages()->findActive($pageCode) === null) {
            return [];
        }

        $activeCapabilities = array_fill_keys($this->availability()->activeCodes(), true);
        $databaseRows = IamPageAction::query()
            ->where('page_code', $pageCode)
            ->where('state', 'ACTIVE')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();
        $compiledByKey = [];

        foreach ($compiled as $action) {
            $compiledByKey[(string) ($action['key'] ?? '')] = $action;
        }

        $allowed = [];

        foreach ($databaseRows as $databaseAction) {
            $key = (string) $databaseAction->action_key;

            if (! isset($compiledByKey[$key])
                || ! isset($activeCapabilities[(string) $databaseAction->capability_code])) {
                continue;
            }

            $allowed[] = [
                ...$compiledByKey[$key],
                'capability' => (string) $databaseAction->capability_code,
                'label' => (string) $databaseAction->label_zh,
                'sort_order' => (int) $databaseAction->sort_order,
                'state' => (string) $databaseAction->state,
            ];
        }

        return $allowed;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function forObject(string $objectType): array
    {
        $projection = self::OBJECT_ACTIONS[$objectType] ?? null;

        if ($projection === null) {
            return [];
        }

        $actions = $this->forPage($projection['page']);

        if ($projection['keys'] === null) {
            return $actions;
        }

        $allowed = array_fill_keys($projection['keys'], true);

        return array_values(array_filter(
            $actions,
            static fn (array $action): bool => isset($allowed[(string) ($action['key'] ?? '')]),
        ));
    }

    /**
     * @return array<string, mixed>|null
     */
    public function action(string $key): ?array
    {
        if ($this->hasPublishedCatalog()) {
            $databaseAction = IamPageAction::query()
                ->where('action_key', $key)
                ->where('state', 'ACTIVE')
                ->orderBy('id')
                ->first();

            if ($databaseAction === null
                || ! $this->availability()->isActive((string) $databaseAction->capability_code)
                || $this->pages()->findActive((string) $databaseAction->page_code) === null) {
                return null;
            }

            foreach ($this->forPage((string) $databaseAction->page_code) as $action) {
                if ((string) ($action['key'] ?? '') === $key) {
                    return $action;
                }
            }

            return null;
        }

        if ($this->byKey === null) {
            $this->byKey = [];

            foreach ($this->all() as $actions) {
                foreach ($actions as $action) {
                    $this->byKey[(string) $action['key']] = $action;
                }
            }
        }

        return $this->byKey[$key] ?? null;
    }

    /**
     * A capability may be reusable by multiple pages. Role authorization must
     * accept a grant when at least one owning page is active and granted, not
     * fail because the map collapsed the capability to the last page.
     *
     * @return list<string>
     */
    public function pagesForCapability(string $capability): array
    {
        if ($this->hasPublishedCatalog()) {
            if (! $this->availability()->isActive($capability)) {
                return [];
            }

            $activePages = array_fill_keys(array_map(
                static fn (array $page): string => (string) $page['page_code'],
                array_filter(
                    $this->pages()->publishedPages(),
                    static fn (array $page): bool => $page['node_type'] !== 'DIRECTORY',
                ),
            ), true);
            $pages = IamPageAction::query()
                ->where('capability_code', $capability)
                ->where('state', 'ACTIVE')
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $page): string => (string) $page)
                ->filter(static fn (string $page): bool => isset($activePages[$page]))
                ->unique()
                ->values()
                ->all();

            sort($pages);

            return $pages;
        }

        if ($this->pagesByCapability === null) {
            $this->pagesByCapability = [];

            foreach ($this->all() as $pageCode => $actions) {
                foreach ($actions as $action) {
                    $code = (string) ($action['capability'] ?? '');

                    if ($code !== '') {
                        $this->pagesByCapability[$code] ??= [];
                        $this->pagesByCapability[$code][] = (string) $pageCode;
                    }
                }
            }

            foreach ($this->pagesByCapability as &$pages) {
                $pages = array_values(array_unique($pages));
                sort($pages);
            }
            unset($pages);
        }

        return $this->pagesByCapability[$capability] ?? [];
    }

    /**
     * @param  list<string>  $pageCodes
     * @return array<string, list<array<string, mixed>>>
     */
    public function forPageCodes(array $pageCodes): array
    {
        $rows = [];

        foreach (array_values(array_unique($pageCodes)) as $pageCode) {
            $rows[(string) $pageCode] = $this->forPage((string) $pageCode);
        }

        ksort($rows);

        return $rows;
    }

    private function hasPublishedCatalog(): bool
    {
        try {
            return IamCatalogRevision::query()
                ->where('status', 'PUBLISHED')
                ->exists();
        } catch (\Throwable) {
            // Contract/unit tests may boot the application without running
            // migrations. Runtime request handlers always have the table.
            return false;
        }
    }

    private function pages(): PageCatalogRepository
    {
        return $this->pageCatalog ?? new PageCatalogRepository;
    }

    private function availability(): CapabilityAvailability
    {
        return $this->availability ?? new CapabilityAvailability;
    }
}
