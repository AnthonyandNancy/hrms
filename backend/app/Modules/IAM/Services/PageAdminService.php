<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Console\Commands\SyncCatalogCommand;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Database-published page administration over the compiled IAM resource
 * whitelist. This service owns iam_pages/iam_page_actions writes; it never
 * accepts a route, component, URL, SQL fragment or capability outside the
 * generated contract.
 */
final class PageAdminService
{
    public const TYPE_DIRECTORY = 'DIRECTORY';

    public const TYPE_PAGE = 'PAGE';

    public const TYPE_DETAIL = 'DETAIL';

    public const TYPE_SYSTEM = 'SYSTEM';

    public const STATES = ['DRAFT', 'ACTIVE', 'DISABLED', 'RETIRED'];

    /**
     * Base/login/error/account pages may be relabelled or reordered, but their
     * publication lifecycle is recovery-critical and cannot be disabled or
     * physically deleted.
     *
     * @var list<string>
     */
    public const PROTECTED_PAGE_CODES = IamPage::PROTECTED_PAGE_CODES;

    /**
     * Whitelisted server-side sort keys. Query strings are never interpolated
     * into SQL.
     *
     * @var array<string, string>
     */
    public const SORT_FIELDS = [
        'page_code' => 'page_code',
        'name' => 'name_zh',
        'name_zh' => 'name_zh',
        'type' => 'type',
        'state' => 'state',
        'menu_visible' => 'menu_visible',
        'sort_order' => 'sort_order',
        'updated_at' => 'updated_at',
        'version' => 'version',
    ];

    /** @var array<int, list<string>> */
    private array $descendantCache = [];

    private bool $descendantCacheActive = false;

    public function __construct(
        private readonly RegisteredResourceCatalog $registered,
        private readonly CapabilityCatalog $capabilities,
        private readonly CapabilityAvailability $availability,
        private readonly SyncCatalogCommand $syncCatalog,
        private readonly UiPermissionCatalogMaterializer $uiPermissionMaterializer,
        private readonly CatalogPublicationLock $publicationLock,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{
     *     items: list<array<string, mixed>>,
     *     tree: list<array<string, mixed>>,
     *     page: int,
     *     page_size: int,
     *     total: int,
     *     catalog_version: int,
     *     sort: string,
     *     direction: string,
     *     source_hash: string
     * }
     */
    public function list(array $filters): array
    {
        $this->descendantCacheActive = true;
        $this->descendantCache = [];

        try {
            $catalogVersion = $this->catalogVersion();
            $rows = $this->pageRows($catalogVersion);
            $filtered = array_values(array_filter(
                $rows,
                fn (array $row): bool => $this->matchesFilters($row, $filters),
            ));

            $sort = isset(self::SORT_FIELDS[(string) ($filters['sort'] ?? '')])
                ? (string) $filters['sort']
                : 'sort_order';
            $direction = strtolower((string) ($filters['direction'] ?? 'asc')) === 'desc' ? 'desc' : 'asc';
            $this->sortRows($filtered, self::SORT_FIELDS[$sort], $direction);

            $page = max(1, (int) ($filters['page'] ?? 1));
            $pageSize = max(1, min(100, (int) ($filters['page_size'] ?? 20)));
            $total = count($filtered);
            $items = array_slice($filtered, ($page - 1) * $pageSize, $pageSize);

            return [
                'items' => array_values($items),
                'tree' => $this->tree($filtered),
                'page' => $page,
                'page_size' => $pageSize,
                'total' => $total,
                'catalog_version' => $catalogVersion,
                'sort' => $sort,
                'direction' => $direction,
                'source_hash' => hash('sha256', json_encode($filtered, JSON_THROW_ON_ERROR)),
            ];
        } finally {
            $this->descendantCacheActive = false;
            $this->descendantCache = [];
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function show(string $pageCode): array
    {
        $page = IamPage::query()->where('page_code', $pageCode)->first();

        if (! $page instanceof IamPage) {
            throw PageAdminException::notFound(
                'PAGE_NOT_FOUND',
                'The requested page was not found.',
                ['page_code' => $pageCode],
            );
        }

        return $this->pageRow($page, $this->catalogVersion());
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function create(array $data, int $actorId): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($data, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($this->expectedCatalogVersion($data), true);
            $type = (string) ($data['type'] ?? '');

            if ($type === self::TYPE_DIRECTORY) {
                $page = $this->createDirectory($data, $actorId);
            } else {
                $page = $this->createRegisteredPage($type, $data, $actorId);
            }

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: (string) ($data['reason'] ?? 'Create page '.$page->page_code),
                diff: [
                    'action' => 'create',
                    'page_code' => (string) $page->page_code,
                    'type' => $this->publicType($page),
                    'state' => (string) $page->state,
                ],
            );

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.created',
                aggregateType: 'iam_page',
                aggregateId: (string) $page->page_code,
                after: $this->pageRow($page, $catalogVersion),
                metadata: ['catalog_version' => $catalogVersion],
            );

            return $this->pageRow($page->fresh() ?? $page, $catalogVersion);
        }));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function update(string $pageCode, array $data, int $expectedVersion, int $actorId): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $data, $expectedVersion, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($this->expectedCatalogVersion($data), true);
            $page = $this->lockPage($pageCode);
            $this->assertVersion($page, $expectedVersion);
            $this->assertNoIdentityMutation($data);

            if (array_key_exists('state', $data)) {
                throw PageAdminException::invalid(
                    'PAGE_STATE_ACTION_REQUIRED',
                    'Use publish or disable to change page lifecycle state.',
                    ['state'],
                );
            }

            $before = $this->pageRow($page, $this->catalogVersion());
            $changes = [];

            foreach (['name_zh', 'icon_key', 'description'] as $field) {
                if (! array_key_exists($field, $data)) {
                    continue;
                }

                $value = $data[$field];
                if ($field === 'name_zh' && (! is_string($value) || trim($value) === '')) {
                    throw PageAdminException::invalid('PAGE_NAME_REQUIRED', 'A Chinese page name is required.', ['name_zh']);
                }

                $changes[$field] = is_string($value) ? trim($value) : $value;
            }

            if (array_key_exists('sort_order', $data)) {
                $changes['sort_order'] = (int) $data['sort_order'];
            }

            if (array_key_exists('menu_visible', $data)) {
                $changes['menu_visible'] = (bool) $data['menu_visible'];
            }

            if (array_key_exists('parent_id', $data)) {
                $parentId = $data['parent_id'] === null ? null : (int) $data['parent_id'];

                if ($this->isProtectedPage($page) && $parentId !== $page->parent_id) {
                    throw PageAdminException::invalid(
                        'PROTECTED_PAGE_STRUCTURE_IMMUTABLE',
                        'Protected system pages must remain at the root of the menu tree.',
                        ['parent_id'],
                    );
                }

                $this->assertParent($parentId, $page);
                $changes['parent_id'] = $parentId;
            }

            if ((string) $page->state === 'ACTIVE') {
                $effectiveParentId = array_key_exists('parent_id', $changes)
                    ? $changes['parent_id']
                    : $page->parent_id;
                $this->assertParentChainActiveFrom($effectiveParentId === null ? null : (int) $effectiveParentId);
            }

            if ($changes === []) {
                return $this->pageRow($page, $this->catalogVersion());
            }

            $changes['version'] = (int) $page->version + 1;
            $changes['updated_by'] = $actorId;
            $page->forceFill($changes)->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: (string) ($data['reason'] ?? 'Update page '.$page->page_code),
                diff: [
                    'action' => 'update',
                    'page_code' => (string) $page->page_code,
                    'before' => $before,
                    'after' => $this->pageRow($page->fresh() ?? $page, $this->catalogVersion()),
                ],
            );

            $after = $this->pageRow($page->fresh() ?? $page, $catalogVersion);

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.updated',
                aggregateType: 'iam_page',
                aggregateId: (string) $page->page_code,
                before: $before,
                after: $after,
                metadata: ['catalog_version' => $catalogVersion],
            );

            return $after;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    public function publish(string $pageCode, int $expectedVersion, int $actorId, ?int $expectedCatalogVersion = null, ?string $reason = null): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $expectedVersion, $actorId, $expectedCatalogVersion, $reason): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $page = $this->lockPage($pageCode);
            $this->assertVersion($page, $expectedVersion);

            if ($page->state === 'ACTIVE') {
                throw PageAdminException::conflict('PAGE_ALREADY_ACTIVE', 'The page is already active.');
            }

            if ($page->state === 'RETIRED') {
                throw PageAdminException::conflict('PAGE_RETIRED', 'A retired page cannot be republished.');
            }

            if (! in_array((string) $page->state, ['DRAFT', 'DISABLED'], true)) {
                throw PageAdminException::conflict('PAGE_STATE_INVALID', 'Only draft or disabled pages may be published.');
            }

            if ($page->node_type === 'DIRECTORY') {
                $this->assertParentChainPublishable($page);
            } else {
                $resource = $this->registered->find((string) $page->page_code);
                if ($resource === null) {
                    throw PageAdminException::conflict(
                        'PAGE_RESOURCE_UNREGISTERED',
                        'The page is no longer present in the compiled resource contract.',
                    );
                }

                if ($this->publicTypeForResource($resource) !== $this->publicType($page)) {
                    throw PageAdminException::conflict('PAGE_RESOURCE_DRIFT', 'The page type no longer matches the compiled contract.');
                }

                if ((string) $page->route_key !== (string) $resource['route_key']
                    || (string) $page->component_key !== (string) $resource['component_key']
                    || (string) $page->required_read_code !== (string) $resource['required_read_code']) {
                    throw PageAdminException::conflict(
                        'PAGE_RESOURCE_DRIFT',
                        'The page identity no longer matches the compiled route/component/read contract.',
                    );
                }

                $requiredRead = (string) $resource['required_read_code'];
                if ($requiredRead !== 'public' && ! $this->availability->isActive($requiredRead)) {
                    throw PageAdminException::conflict(
                        'PAGE_READ_CAPABILITY_NOT_ACTIVE',
                        'The compiled page read capability is not active.',
                        ['capability' => $requiredRead],
                    );
                }

                $this->assertParentChainPublishable($page);
                $hasActionConfiguration = IamPageAction::query()
                    ->where('page_code', (string) $page->page_code)
                    ->exists();
                $this->materializeAndValidateActions(
                    $page,
                    $resource,
                    (int) $page->version === 1 && ! $hasActionConfiguration,
                );
            }

            $previousState = (string) $page->state;

            $page->forceFill([
                'state' => 'ACTIVE',
                'version' => (int) $page->version + 1,
                'updated_by' => $actorId,
            ])->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: $reason ?? 'Publish page '.$page->page_code,
                diff: [
                    'action' => 'publish',
                    'page_code' => (string) $page->page_code,
                    'previous_state' => $previousState,
                    'state' => 'ACTIVE',
                ],
            );
            $this->uiPermissionMaterializer->materializePage(
                $page,
                $catalogVersion,
                false,
                $this->clock->now(),
            );

            $after = $this->pageRow($page->fresh() ?? $page, $catalogVersion);
            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.published',
                aggregateType: 'iam_page',
                aggregateId: (string) $page->page_code,
                after: $after,
                metadata: ['catalog_version' => $catalogVersion, 'reason' => $reason],
            );

            return $after;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    public function disable(
        string $pageCode,
        int $expectedVersion,
        string $reason,
        int $actorId,
        ?int $expectedCatalogVersion = null,
    ): array {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $expectedVersion, $reason, $actorId, $expectedCatalogVersion): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $page = $this->lockPage($pageCode);
            $this->assertVersion($page, $expectedVersion);

            if ($this->isProtectedPage($page)) {
                throw PageAdminException::conflict(
                    'PROTECTED_PAGE_IMMUTABLE',
                    'This protected system page cannot be disabled.',
                    ['page_code' => $pageCode],
                );
            }

            if ((string) $page->state !== 'ACTIVE') {
                throw PageAdminException::conflict('PAGE_NOT_ACTIVE', 'Only an active page can be disabled.');
            }

            $impact = $this->impact($page);
            $before = $this->pageRow($page, $this->catalogVersion());

            $page->forceFill([
                'state' => 'DISABLED',
                'version' => (int) $page->version + 1,
                'updated_by' => $actorId,
            ])->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: $reason,
                diff: [
                    'action' => 'disable',
                    'page_code' => (string) $page->page_code,
                    'impact' => $impact,
                ],
            );

            $after = $this->pageRow($page->fresh() ?? $page, $catalogVersion);
            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.disabled',
                aggregateType: 'iam_page',
                aggregateId: (string) $page->page_code,
                before: $before,
                after: $after,
                metadata: [
                    'reason' => $reason,
                    'catalog_version' => $catalogVersion,
                    'impact' => $impact,
                    'role_pages_retained' => true,
                ],
            );

            return [...$after, 'impact' => $impact];
        }));
    }

    /**
     * @return array<string, mixed>
     */
    public function delete(string $pageCode, int $expectedVersion, int $actorId, ?int $expectedCatalogVersion = null): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $expectedVersion, $actorId, $expectedCatalogVersion): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $page = $this->lockPage($pageCode);
            $this->assertVersion($page, $expectedVersion);

            if ($this->isProtectedPage($page)) {
                throw PageAdminException::conflict(
                    'PROTECTED_PAGE_IMMUTABLE',
                    'This protected system page cannot be deleted or retired.',
                    ['page_code' => $pageCode],
                );
            }

            if ((string) $page->state === 'RETIRED') {
                throw PageAdminException::conflict('PAGE_ALREADY_RETIRED', 'The page is already retired.');
            }

            if ((string) $page->state !== 'DRAFT') {
                return $this->retire($page, $actorId);
            }

            $roles = RolePage::query()
                ->where('page_code', (string) $page->page_code)
                ->distinct()
                ->orderBy('role_code')
                ->pluck('role_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all();

            if ($roles !== []) {
                throw PageAdminException::conflict(
                    'PAGE_IN_USE',
                    'The draft page is still referenced by one or more roles.',
                    ['role_codes' => $roles],
                );
            }

            $children = IamPage::query()
                ->where('parent_id', (int) $page->id)
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all();

            if ($children !== []) {
                throw PageAdminException::conflict(
                    'PAGE_HAS_CHILDREN',
                    'The draft page still owns child nodes.',
                    ['child_page_codes' => $children],
                );
            }

            $version = (int) $page->version;
            $before = $this->pageRow($page, $this->catalogVersion());
            $impact = ['role_count' => 0, 'user_count' => 0, 'dependency_count' => 0];

            IamPageAction::query()->where('page_code', (string) $page->page_code)->delete();
            $page->delete();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: 'Delete draft page '.$pageCode,
                diff: [
                    'action' => 'delete_draft',
                    'page_code' => $pageCode,
                    'physical_delete' => true,
                ],
            );

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.deleted',
                aggregateType: 'iam_page',
                aggregateId: $pageCode,
                before: $before,
                metadata: ['catalog_version' => $catalogVersion, 'physical_delete' => true],
            );

            return [
                'page_code' => $pageCode,
                'deleted' => true,
                'retired' => false,
                'state' => null,
                'version' => $version,
                'catalog_version' => $catalogVersion,
                'impact' => $impact,
            ];
        }));
    }

    /**
     * @return array<string, mixed>
     */
    private function retire(IamPage $page, int $actorId): array
    {
        $impact = $this->impact($page);
        $before = $this->pageRow($page, $this->catalogVersion());
        $previousState = (string) $page->state;

        $page->forceFill([
            'state' => 'RETIRED',
            'version' => (int) $page->version + 1,
            'updated_by' => $actorId,
        ])->save();

        $catalogVersion = $this->appendRevision(
            actorId: $actorId,
            reason: 'Retire page '.$page->page_code,
            diff: [
                'action' => 'retire',
                'page_code' => (string) $page->page_code,
                'previous_state' => $previousState,
                'state' => 'RETIRED',
                'impact' => $impact,
            ],
        );

        $after = $this->pageRow($page->fresh() ?? $page, $catalogVersion);
        $this->audit->record(
            actorUserId: $actorId,
            action: 'iam.page.retired',
            aggregateType: 'iam_page',
            aggregateId: (string) $page->page_code,
            before: $before,
            after: $after,
            metadata: [
                'catalog_version' => $catalogVersion,
                'physical_delete' => false,
                'impact' => $impact,
                'role_pages_retained' => true,
            ],
        );

        return [
            'page_code' => (string) $page->page_code,
            'deleted' => false,
            'retired' => true,
            'state' => 'RETIRED',
            'version' => (int) $page->version,
            'catalog_version' => $catalogVersion,
            'impact' => $impact,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function sync(string $reason, bool $dryRun, int $actorId, int $expectedCatalogVersion): array
    {
        return $this->publicationLock->run(
            fn (): array => $this->syncLocked($reason, $dryRun, $actorId, $expectedCatalogVersion),
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function syncLocked(string $reason, bool $dryRun, int $actorId, int $expectedCatalogVersion): array
    {
        if ($dryRun) {
            $this->assertCatalogVersion($expectedCatalogVersion, false);
            $preview = $this->syncCatalog->preview();

            if (isset($preview['error'])) {
                throw PageAdminException::conflict(
                    'CATALOG_SYNC_PREVIEW_FAILED',
                    'The compiled catalog could not be previewed.',
                    ['error' => (string) $preview['error']],
                );
            }

            return [
                'dry_run' => true,
                'catalog_version' => (int) $preview['catalog_version'],
                'diff' => $preview['diff'],
            ];
        }

        $result = $this->syncCatalog->publish(
            $expectedCatalogVersion,
            $reason,
            $actorId,
        );

        if (($result['status'] ?? null) === 'version_conflict') {
            throw PageAdminException::conflict(
                'CATALOG_VERSION_CONFLICT',
                'The page catalog changed since it was loaded.',
                [
                    'expected_catalog_version' => (int) $result['expected_catalog_version'],
                    'current_catalog_version' => (int) $result['current_catalog_version'],
                ],
            );
        }

        if (($result['status'] ?? null) === 'invalid') {
            throw PageAdminException::conflict(
                'CATALOG_SYNC_FAILED',
                'The compiled catalog could not be published.',
                [
                    'error' => (string) ($result['error'] ?? 'Catalog plan is invalid.'),
                    'retirement_conflicts' => $result['retirement_conflicts'] ?? [],
                ],
            );
        }

        if (($result['status'] ?? null) === 'blocked') {
            throw PageAdminException::conflict(
                'CATALOG_SYNC_FAILED',
                'The compiled catalog requires an accepted security reduction.',
                [
                    'role_grants' => (int) $result['role_grants'],
                    'authority_bindings' => (int) $result['authority_bindings'],
                    'blockers' => $result['blockers'] ?? [],
                ],
            );
        }

        if (($result['status'] ?? null) === 'unchanged') {
            return [
                'dry_run' => false,
                'catalog_version' => (int) $result['version'],
                'diff' => $result['diff'],
            ];
        }

        if (($result['status'] ?? null) !== 'published') {
            throw PageAdminException::conflict(
                'CATALOG_SYNC_FAILED',
                'The compiled catalog did not produce a publication result.',
            );
        }

        $catalogVersion = (int) $result['version'];
        $diff = $result['diff'];

        $this->audit->record(
            actorUserId: $actorId,
            action: 'iam.page.catalog.synced',
            aggregateType: 'iam_catalog',
            aggregateId: (string) $catalogVersion,
            metadata: [
                'reason' => $reason,
                'diff' => $diff,
            ],
        );

        return [
            'dry_run' => false,
            'catalog_version' => $catalogVersion,
            'diff' => $diff,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function registeredResources(): array
    {
        $catalogVersion = $this->catalogVersion();
        $databasePages = IamPage::query()->get()->keyBy('page_code');
        $items = [];
        $publishablePageCodes = [];

        foreach ($this->registered->pages() as $resource) {
            $pageCode = (string) $resource['page_code'];
            /** @var IamPage|null $databasePage */
            $databasePage = $databasePages->get($pageCode);
            $state = $databasePage instanceof IamPage ? (string) $databasePage->state : 'UNPUBLISHED';
            $active = $databasePage instanceof IamPage
                && $state === 'ACTIVE'
                && $this->publishedChainActive($databasePage, $databasePages);
            $readDefinition = $this->definitionFor((string) $resource['required_read_code']);
            $actions = [];

            foreach ($resource['actions'] as $action) {
                $definition = $this->definitionFor((string) $action['capability_code']);

                $actions[] = [
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'api' => (string) $action['api'],
                    'label' => (string) $action['label'],
                    'anchor_types' => $definition === null
                        ? []
                        : array_map(static fn ($anchor): string => $anchor->value, $definition->anchorTypes),
                    'field_profile_max' => $definition?->fieldProfileMax->value,
                ];
            }

            $items[] = [
                'page_code' => $pageCode,
                'name_zh' => $databasePage->name_zh ?? $this->registered->displayNameFor($pageCode) ?? $pageCode,
                'route_key' => (string) $resource['route_key'],
                'path' => (string) $resource['path'],
                'component_key' => (string) $resource['component_key'],
                'kind' => (string) $resource['kind'],
                'type' => $this->publicTypeForResource($resource),
                'required_read_code' => (string) $resource['required_read_code'],
                'required_read_anchor_types' => $readDefinition === null
                    ? []
                    : array_map(static fn ($anchor): string => $anchor->value, $readDefinition->anchorTypes),
                'required_read_field_profile_max' => $readDefinition?->fieldProfileMax->value ?? 'P0_PUBLIC',
                'actions' => $actions,
                'apis' => array_values(array_unique(array_column($actions, 'api'))),
                'publication_state' => $state,
                'active' => $active,
                'publishable' => $active,
                'version' => $databasePage instanceof IamPage ? (int) $databasePage->version : null,
                'compatibility' => [
                    'actor_mode' => (string) $resource['required_read_code'] === 'public' ? 'public' : 'management',
                    'subject_mode' => (string) $resource['kind'] === 'detail' ? 'record' : 'managed_subject',
                ],
            ];

            if ($active) {
                $publishablePageCodes[] = $pageCode;
            }
        }

        sort($publishablePageCodes);

        return [
            'registry_digest' => $this->registered->registryDigest(),
            'catalog_version' => $catalogVersion,
            'items' => $items,
            'service_actions' => $this->registered->serviceActions(),
            'publishable_page_codes' => $publishablePageCodes,
            'total' => count($items),
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function createDirectory(array $data, int $actorId): IamPage
    {
        $pageCode = trim((string) ($data['page_code'] ?? ''));
        if ($pageCode === '') {
            $pageCode = 'dir-'.strtolower((string) Str::ulid());
        }

        if (preg_match('/^[a-z0-9][a-z0-9-]{0,159}$/', $pageCode) !== 1) {
            throw PageAdminException::invalid(
                'PAGE_CODE_INVALID',
                'Directory codes must be lowercase structural identifiers.',
                ['page_code'],
            );
        }

        if (IamPage::query()->where('page_code', $pageCode)->exists()) {
            throw PageAdminException::conflict('PAGE_CODE_EXISTS', 'That page code already exists.', ['page_code' => $pageCode]);
        }

        foreach (['route_key', 'component_key', 'required_read_code'] as $prohibited) {
            if (array_key_exists($prohibited, $data) && $data[$prohibited] !== null && $data[$prohibited] !== '') {
                throw PageAdminException::invalid(
                    'DIRECTORY_IDENTITY_FIELDS_FORBIDDEN',
                    'Directory nodes cannot carry route, component or read capability identity.',
                    [$prohibited],
                );
            }
        }

        $parentId = array_key_exists('parent_id', $data) && $data['parent_id'] !== null
            ? (int) $data['parent_id']
            : null;
        if ($parentId !== null && $parentId < 1) {
            $parentId = null;
        }
        $this->assertParent($parentId, null);

        return IamPage::query()->create([
            'page_code' => $pageCode,
            'node_type' => 'DIRECTORY',
            'parent_id' => $parentId,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => (string) $data['name_zh'],
            'icon_key' => $this->nullableString($data['icon_key'] ?? null),
            'description' => $this->nullableString($data['description'] ?? null),
            'sort_order' => (int) ($data['sort_order'] ?? 0),
            'menu_visible' => (bool) ($data['menu_visible'] ?? true),
            'state' => 'DRAFT',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_MANUAL,
            'version' => 1,
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function createRegisteredPage(string $type, array $data, int $actorId): IamPage
    {
        if (! in_array($type, [self::TYPE_PAGE, self::TYPE_DETAIL, self::TYPE_SYSTEM], true)) {
            throw PageAdminException::invalid('PAGE_TYPE_INVALID', 'Only DIRECTORY, PAGE, DETAIL or SYSTEM nodes are accepted.', ['type']);
        }

        $resource = $this->resolveResource($data);
        $expectedType = $this->publicTypeForResource($resource);

        if ($expectedType !== $type) {
            throw PageAdminException::invalid(
                'PAGE_TYPE_MISMATCH',
                'The requested node type does not match the compiled resource kind.',
                ['type'],
                ['expected_type' => $expectedType],
            );
        }

        $pageCode = (string) $resource['page_code'];
        if (IamPage::query()->where('page_code', $pageCode)->exists()) {
            throw PageAdminException::conflict('PAGE_CODE_EXISTS', 'That page code already exists.', ['page_code' => $pageCode]);
        }

        $parentId = array_key_exists('parent_id', $data) && $data['parent_id'] !== null
            ? (int) $data['parent_id']
            : null;
        if ($parentId !== null && $parentId < 1) {
            $parentId = null;
        }
        $this->assertParent($parentId, null);
        $protected = in_array($pageCode, self::PROTECTED_PAGE_CODES, true) || $type === self::TYPE_SYSTEM;

        if ($protected && $parentId !== null) {
            throw PageAdminException::invalid(
                'PROTECTED_PAGE_STRUCTURE_IMMUTABLE',
                'Protected system pages must remain at the root of the menu tree.',
                ['parent_id'],
            );
        }

        $name = trim((string) ($data['name_zh'] ?? ''));
        if ($name === '') {
            $name = $this->registered->displayNameFor($pageCode) ?? $pageCode;
        }

        return IamPage::query()->create([
            'page_code' => $pageCode,
            'node_type' => (string) $resource['kind'],
            'parent_id' => $parentId,
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'name_zh' => $name,
            'icon_key' => $this->nullableString($data['icon_key'] ?? null),
            'description' => $this->nullableString($data['description'] ?? null),
            'sort_order' => (int) ($data['sort_order'] ?? 0),
            'menu_visible' => (bool) ($data['menu_visible'] ?? ! in_array((string) $resource['kind'], ['base', 'detail'], true)),
            'state' => 'DRAFT',
            'required_read_code' => (string) $resource['required_read_code'],
            'detail_of' => (string) $resource['kind'] === 'detail' ? $this->registered->detailParentFor($pageCode) : null,
            'protected' => $protected,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ]);
    }

    /**
     * Resolve only a page code/route key that exists in the generated
     * contract, then require every supplied atom to equal the compiled atom.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function resolveResource(array $data): array
    {
        $pageCode = trim((string) ($data['page_code'] ?? ''));
        $routeKey = trim((string) ($data['route_key'] ?? ''));
        $resource = null;

        if ($pageCode !== '') {
            $resource = $this->registered->find($pageCode);

            if ($resource === null) {
                throw PageAdminException::invalid(
                    'UNKNOWN_PAGE_CODE',
                    'The page code is not present in the compiled resource registry.',
                    ['page_code'],
                );
            }
        } elseif ($routeKey !== '') {
            foreach ($this->registered->pages() as $candidate) {
                if ((string) $candidate['route_key'] === $routeKey) {
                    $resource = $candidate;
                    break;
                }
            }

            if ($resource === null) {
                throw PageAdminException::invalid(
                    'UNKNOWN_ROUTE_KEY',
                    'The route key is not present in the compiled resource registry.',
                    ['route_key'],
                );
            }
        } else {
            throw PageAdminException::invalid(
                'UNKNOWN_PAGE_CODE',
                'Select a page code or route key from the compiled resource registry.',
                ['page_code', 'route_key'],
            );
        }

        if ($routeKey !== '' && (string) $resource['route_key'] !== $routeKey) {
            throw PageAdminException::invalid(
                'UNKNOWN_ROUTE_KEY',
                'The route key does not match the selected compiled page.',
                ['route_key'],
            );
        }

        if (array_key_exists('component_key', $data)
            && trim((string) $data['component_key']) !== ''
            && (string) $resource['component_key'] !== trim((string) $data['component_key'])) {
            throw PageAdminException::invalid(
                'UNKNOWN_COMPONENT_KEY',
                'The component key does not match the selected compiled page.',
                ['component_key'],
            );
        }

        if (array_key_exists('required_read_code', $data)
            && trim((string) $data['required_read_code']) !== ''
            && (string) $resource['required_read_code'] !== trim((string) $data['required_read_code'])) {
            throw PageAdminException::invalid(
                'UNKNOWN_READ_CODE',
                'The read capability does not match the selected compiled page.',
                ['required_read_code'],
            );
        }

        return $resource;
    }

    /**
     * @param  array<string, mixed>  $resource
     */
    private function materializeAndValidateActions(IamPage $page, array $resource, bool $materializeMissing): void
    {
        $compiled = [];

        foreach ($resource['actions'] as $index => $action) {
            $key = (string) $action['action_key'];
            $capability = (string) $action['capability_code'];
            $compiled[$key] = true;

            $existing = IamPageAction::query()
                ->where('page_code', (string) $page->page_code)
                ->where('action_key', $key)
                ->lockForUpdate()
                ->first();

            if (! $existing instanceof IamPageAction) {
                if (! $materializeMissing) {
                    continue;
                }

                if (! $this->availability->isActive($capability)) {
                    throw PageAdminException::conflict(
                        'PAGE_ACTION_CAPABILITY_NOT_ACTIVE',
                        'A compiled page action capability is not active.',
                        ['action_key' => $key, 'capability' => $capability],
                    );
                }

                IamPageAction::query()->create([
                    'page_code' => (string) $page->page_code,
                    'action_key' => $key,
                    'capability_code' => $capability,
                    'label_zh' => (string) $action['label'],
                    'sort_order' => $index + 1,
                    'state' => 'ACTIVE',
                    'registry_ref' => (string) $page->page_code.'@'.$key,
                    'version' => 1,
                ]);

                continue;
            }

            if ($existing->state === 'ACTIVE' && ! $this->availability->isActive($capability)) {
                throw PageAdminException::conflict(
                    'PAGE_ACTION_CAPABILITY_NOT_ACTIVE',
                    'A compiled page action capability is not active.',
                    ['action_key' => $key, 'capability' => $capability],
                );
            }

            $expected = [
                'capability_code' => $capability,
                'label_zh' => (string) $action['label'],
                'registry_ref' => (string) $page->page_code.'@'.$key,
            ];
            $changes = [];

            foreach ($expected as $field => $value) {
                if ((string) $existing->getAttribute($field) !== $value) {
                    $changes[$field] = $value;
                }
            }

            if ($changes !== []) {
                $changes['version'] = (int) $existing->version + 1;
                $existing->forceFill($changes)->save();
            }
        }

        $active = IamPageAction::query()
            ->where('page_code', (string) $page->page_code)
            ->where('state', 'ACTIVE')
            ->get();

        foreach ($active as $action) {
            if (! isset($compiled[(string) $action->action_key])) {
                throw PageAdminException::conflict(
                    'PAGE_ACTION_UNREGISTERED',
                    'The page contains an action that is not in the compiled whitelist.',
                    ['action_key' => (string) $action->action_key],
                );
            }
        }

        if (! $materializeMissing) {
            return;
        }

        foreach (array_keys($compiled) as $key) {
            $row = IamPageAction::query()
                ->where('page_code', (string) $page->page_code)
                ->where('action_key', $key)
                ->first();

            if (! $row instanceof IamPageAction || $row->state !== 'ACTIVE') {
                throw PageAdminException::conflict(
                    'PAGE_ACTION_NOT_ACTIVE',
                    'Every compiled page action must be active before publication.',
                    ['action_key' => $key],
                );
            }

            $compiledAction = null;
            foreach ($resource['actions'] as $action) {
                if ((string) $action['action_key'] === $key) {
                    $compiledAction = $action;
                    break;
                }
            }

            if (! is_array($compiledAction)
                || (string) $row->capability_code !== (string) $compiledAction['capability_code']
                || (string) $row->registry_ref !== (string) $page->page_code.'@'.$key) {
                throw PageAdminException::conflict(
                    'PAGE_ACTION_RESOURCE_DRIFT',
                    'The persisted page action identity does not match the compiled contract.',
                    ['action_key' => $key],
                );
            }
        }
    }

    private function assertParentChainPublishable(IamPage $page): void
    {
        $this->assertParentChainActiveFrom($page->parent_id === null ? null : (int) $page->parent_id);
    }

    private function assertParentChainActiveFrom(?int $parentId): void
    {
        if ($parentId === null) {
            return;
        }

        $seen = [];
        $currentParentId = $parentId;

        while ($currentParentId !== null) {
            if (isset($seen[$currentParentId])) {
                throw PageAdminException::conflict('PAGE_PARENT_CYCLE', 'The page parent chain contains a cycle.');
            }

            $seen[$currentParentId] = true;
            $parent = IamPage::query()->whereKey($currentParentId)->first();

            if (! $parent instanceof IamPage) {
                throw PageAdminException::conflict('PAGE_PARENT_NOT_FOUND', 'A parent in the page chain no longer exists.');
            }

            if ((string) $parent->state !== 'ACTIVE') {
                throw PageAdminException::conflict(
                    'PAGE_PARENT_NOT_ACTIVE',
                    'The complete parent chain must be active before publication.',
                    ['parent_code' => (string) $parent->page_code, 'parent_state' => (string) $parent->state],
                );
            }

            $currentParentId = $parent->parent_id === null ? null : (int) $parent->parent_id;
        }
    }

    private function assertParent(?int $parentId, ?IamPage $page): void
    {
        if ($parentId === null) {
            return;
        }

        if ($page instanceof IamPage && $parentId === (int) $page->id) {
            throw PageAdminException::invalid('PAGE_PARENT_CYCLE', 'A page cannot be its own parent.', ['parent_id']);
        }

        $parent = IamPage::query()->whereKey($parentId)->first();

        if (! $parent instanceof IamPage) {
            throw PageAdminException::invalid('PAGE_PARENT_NOT_FOUND', 'The parent page does not exist.', ['parent_id']);
        }

        if ((string) $parent->node_type !== 'DIRECTORY') {
            throw PageAdminException::invalid('PAGE_PARENT_MUST_BE_DIRECTORY', 'Pages may only be nested under a directory.', ['parent_id']);
        }

        if (! $page instanceof IamPage) {
            return;
        }

        $targetId = (int) $page->id;
        $seen = [];
        $current = $parent;

        while (true) {
            $currentId = (int) $current->id;

            if ($currentId === $targetId) {
                throw PageAdminException::invalid('PAGE_PARENT_CYCLE', 'The requested parent would create a cycle.', ['parent_id']);
            }

            if (isset($seen[$currentId])) {
                throw PageAdminException::invalid('PAGE_PARENT_CYCLE', 'The existing parent chain contains a cycle.', ['parent_id']);
            }

            $seen[$currentId] = true;

            if ($current->parent_id === null) {
                break;
            }

            $next = IamPage::query()->whereKey((int) $current->parent_id)->first();

            if (! $next instanceof IamPage) {
                break;
            }

            $current = $next;
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function impact(IamPage $page): array
    {
        $roleCodes = RolePage::query()
            ->where('page_code', (string) $page->page_code)
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();

        $userIds = $roleCodes === []
            ? []
            : UserRole::query()
                ->whereIn('role_code', $roleCodes)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->whereHas('user', static fn ($query) => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                ->distinct()
                ->orderBy('user_id')
                ->pluck('user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

        $descendants = $this->descendantPageCodes($page);

        return [
            'role_count' => count($roleCodes),
            'role_codes' => $roleCodes,
            'user_count' => count($userIds),
            'user_ids' => $userIds,
            'dependency_count' => count($descendants),
            'dependency_page_codes' => $descendants,
            'role_pages_retained' => true,
        ];
    }

    /**
     * @param  Collection<int, IamPage>  $models
     */
    private function primeDescendantCache($models): void
    {
        if (! $this->descendantCacheActive) {
            return;
        }

        $children = [];

        foreach ($models as $model) {
            if ($model->parent_id !== null) {
                $children[(int) $model->parent_id][] = $model;
            }
        }

        foreach ($models as $model) {
            $pageId = (int) $model->id;
            $stack = $children[$pageId] ?? [];
            $seen = [$pageId => true];
            $result = [];

            while ($stack !== []) {
                /** @var IamPage $child */
                $child = array_pop($stack);
                $childId = (int) $child->id;

                if (isset($seen[$childId])) {
                    continue;
                }

                $seen[$childId] = true;
                $result[] = (string) $child->page_code;

                foreach ($children[$childId] ?? [] as $grandChild) {
                    $stack[] = $grandChild;
                }
            }

            sort($result);
            $this->descendantCache[$pageId] = $result;
        }
    }

    /**
     * @return list<string>
     */
    private function descendantPageCodes(IamPage $page): array
    {
        $pageId = (int) $page->id;

        if ($this->descendantCacheActive && array_key_exists($pageId, $this->descendantCache)) {
            return $this->descendantCache[$pageId];
        }

        $stack = IamPage::query()
            ->where('parent_id', $pageId)
            ->orderBy('page_code')
            ->get()
            ->all();
        $seen = [$pageId => true];
        $result = [];

        while ($stack !== []) {
            /** @var IamPage $child */
            $child = array_pop($stack);
            $childId = (int) $child->id;

            if (isset($seen[$childId])) {
                continue;
            }

            $seen[$childId] = true;
            $result[] = (string) $child->page_code;
            $grandChildren = IamPage::query()->where('parent_id', $childId)->get()->all();
            $stack = [...$stack, ...$grandChildren];
        }

        sort($result);

        if ($this->descendantCacheActive) {
            $this->descendantCache[$pageId] = $result;
        }

        return $result;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function assertNoIdentityMutation(array $data): void
    {
        $identity = ['page_code', 'route_key', 'component_key', 'required_read_code', 'node_type', 'type', 'protected', 'detail_of'];

        foreach ($identity as $field) {
            if (array_key_exists($field, $data)) {
                throw PageAdminException::invalid(
                    'PAGE_IDENTITY_IMMUTABLE',
                    'Page code, route, component, read capability and node type are compiled identity and cannot be changed.',
                    [$field],
                );
            }
        }
    }

    private function assertVersion(IamPage $page, int $expectedVersion): void
    {
        if ((int) $page->version !== $expectedVersion) {
            throw PageAdminException::conflict(
                'PAGE_VERSION_CONFLICT',
                'The page changed since it was loaded.',
                [
                    'expected_version' => $expectedVersion,
                    'current_version' => (int) $page->version,
                ],
            );
        }
    }

    private function lockPage(string $pageCode): IamPage
    {
        $page = IamPage::query()->where('page_code', $pageCode)->lockForUpdate()->first();

        if (! $page instanceof IamPage) {
            throw PageAdminException::notFound(
                'PAGE_NOT_FOUND',
                'The requested page was not found.',
                ['page_code' => $pageCode],
            );
        }

        return $page;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function expectedCatalogVersion(array $data): ?int
    {
        return array_key_exists('catalog_version', $data) ? (int) $data['catalog_version'] : null;
    }

    private function assertCatalogVersion(?int $expected, bool $lock): void
    {
        if ($expected === null && ! $lock) {
            return;
        }

        $query = IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version');
        if ($lock) {
            $query->lockForUpdate();
        }

        $current = (int) ($query->value('version') ?? 0);

        if ($expected !== null && $current !== $expected) {
            throw PageAdminException::conflict(
                'CATALOG_VERSION_CONFLICT',
                'The page catalog changed since it was loaded.',
                ['expected_catalog_version' => $expected, 'current_catalog_version' => $current],
            );
        }
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @param  array<string, mixed>  $diff
     */
    private function appendRevision(int $actorId, string $reason, array $diff): int
    {
        $now = $this->clock->now();
        $registryDigest = (string) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->latest('version')
            ->lockForUpdate()
            ->value('registry_digest') ?? $this->registered->registryDigest());
        IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->update(['status' => 'SUPERSEDED', 'updated_at' => $now]);

        $version = (int) (IamCatalogRevision::query()->orderByDesc('version')->lockForUpdate()->value('version') ?? 0) + 1;
        IamCatalogRevision::query()->create([
            'version' => $version,
            'registry_digest' => $registryDigest,
            'status' => 'PUBLISHED',
            'actor_user_id' => $actorId,
            'diff_json' => $diff,
            'reason' => mb_substr(trim($reason), 0, 255),
            'published_at' => $now,
        ]);

        return $version;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function pageRows(int $catalogVersion): array
    {
        $models = IamPage::query()
            ->orderBy('sort_order')
            ->orderBy('page_code')
            ->get();
        $this->primeDescendantCache($models);
        $byId = $models->keyBy(static fn (IamPage $page): int => (int) $page->id);
        $rows = [];

        foreach ($models as $page) {
            $parent = $page->parent_id === null ? null : $byId->get((int) $page->parent_id);
            $row = $this->pageRow(
                $page,
                $catalogVersion,
                $parent,
            );
            $row['parent_name_zh'] = $parent?->name_zh;
            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * @return array<string, mixed>
     */
    private function pageRow(IamPage $page, int $catalogVersion, ?IamPage $parent = null): array
    {
        $resource = $this->registered->find((string) $page->page_code);
        $parent ??= $page->parent_id === null ? null : IamPage::query()->find((int) $page->parent_id);
        $path = $resource !== null
            ? (string) $resource['path']
            : '/'.ltrim((string) ($page->route_key ?: $page->page_code), '/');
        $actionCount = IamPageAction::query()
            ->where('page_code', (string) $page->page_code)
            ->where('state', 'ACTIVE')
            ->count();

        return [
            'id' => (int) $page->id,
            'page_code' => (string) $page->page_code,
            'type' => $this->publicType($page),
            'kind' => (string) $page->node_type,
            'parent_id' => $page->parent_id === null ? null : (int) $page->parent_id,
            'parent_code' => $parent?->page_code,
            'route_key' => $page->route_key,
            'path' => $path,
            'component_key' => $page->component_key,
            'name_zh' => (string) $page->name_zh,
            'label' => (string) $page->name_zh,
            'icon_key' => $page->icon_key,
            'description' => $page->description,
            'sort_order' => (int) $page->sort_order,
            'menu_visible' => (bool) $page->menu_visible,
            'state' => (string) $page->state,
            'required_read_code' => $page->required_read_code,
            'detail_of' => $page->detail_of,
            'protected' => $this->isProtectedPage($page),
            'version' => (int) $page->version,
            'action_count' => $actionCount,
            'catalog_version' => $catalogVersion,
            'created_by' => $page->created_by === null ? null : (int) $page->created_by,
            'updated_by' => $page->updated_by === null ? null : (int) $page->updated_by,
            'created_at' => $page->created_at?->utc()->toIso8601ZuluString(),
            'updated_at' => $page->updated_at?->utc()->toIso8601ZuluString(),
        ];
    }

    private function publicType(IamPage $page): string
    {
        if ((string) $page->node_type === 'DIRECTORY') {
            return self::TYPE_DIRECTORY;
        }

        $resource = $this->registered->find((string) $page->page_code);

        return $resource === null
            ? ($page->node_type === 'detail' ? self::TYPE_DETAIL : self::TYPE_PAGE)
            : $this->publicTypeForResource($resource);
    }

    /**
     * @param  array<string, mixed>  $resource
     */
    private function publicTypeForResource(array $resource): string
    {
        return match ((string) $resource['kind']) {
            'detail' => self::TYPE_DETAIL,
            'base' => self::TYPE_SYSTEM,
            default => self::TYPE_PAGE,
        };
    }

    private function isProtectedPage(IamPage $page): bool
    {
        if ((bool) $page->protected || in_array((string) $page->page_code, self::PROTECTED_PAGE_CODES, true)) {
            return true;
        }

        $descendantCodes = $this->descendantPageCodes($page);

        if ($descendantCodes === []) {
            return false;
        }

        return IamPage::query()
            ->whereIn('page_code', $descendantCodes)
            ->where(static fn ($query) => $query
                ->where('protected', true)
                ->orWhereIn('page_code', IamPage::PROTECTED_PAGE_CODES))
            ->exists();
    }

    private function definitionFor(string $capability): ?CapabilityDefinition
    {
        if ($capability === '' || $capability === 'public') {
            return null;
        }

        return $this->capabilities->find($capability);
    }

    /**
     * @param  array<string, mixed>  $row
     * @param  array<string, mixed>  $filters
     */
    private function matchesFilters(array $row, array $filters): bool
    {
        $name = trim((string) ($filters['name'] ?? ''));
        if ($name !== '') {
            $haystacks = [(string) $row['name_zh'], (string) $row['page_code']];
            $matched = false;
            foreach ($haystacks as $haystack) {
                if (mb_stripos($haystack, $name) !== false) {
                    $matched = true;
                    break;
                }
            }

            if (! $matched) {
                return false;
            }
        }

        $module = strtolower(trim((string) ($filters['module'] ?? '')));
        if ($module !== '') {
            $required = (string) ($row['required_read_code'] ?? '');
            $definition = $this->definitionFor($required);
            $moduleCode = $definition instanceof CapabilityDefinition ? strtolower((string) $definition->moduleCode) : '';
            if ($moduleCode !== $module && ! str_starts_with(strtolower($required), $module.'.') && ! str_starts_with(strtolower((string) $row['page_code']), $module)) {
                return false;
            }
        }

        $readCode = trim((string) ($filters['read_code'] ?? ''));
        if ($readCode !== '' && (string) ($row['required_read_code'] ?? '') !== $readCode) {
            return false;
        }

        $type = strtoupper(trim((string) ($filters['type'] ?? '')));
        if ($type !== '' && (string) $row['type'] !== $type) {
            return false;
        }

        $state = strtoupper(trim((string) ($filters['state'] ?? '')));
        if ($state !== '' && (string) $row['state'] !== $state) {
            return false;
        }

        if (array_key_exists('menu_visible', $filters) && $filters['menu_visible'] !== null
            && (bool) $row['menu_visible'] !== filter_var($filters['menu_visible'], FILTER_VALIDATE_BOOLEAN)) {
            return false;
        }

        $parent = trim((string) ($filters['parent'] ?? ''));
        if ($parent !== '') {
            if (ctype_digit($parent)) {
                if ((int) ($row['parent_id'] ?? 0) !== (int) $parent) {
                    return false;
                }
            } elseif ((string) ($row['parent_code'] ?? '') !== $parent) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     */
    private function sortRows(array &$rows, string $field, string $direction): void
    {
        usort($rows, static function (array $left, array $right) use ($field, $direction): int {
            $a = $left[$field] ?? null;
            $b = $right[$field] ?? null;
            $comparison = is_numeric($a) && is_numeric($b)
                ? (int) $a <=> (int) $b
                : (string) $a <=> (string) $b;

            if ($comparison === 0) {
                $comparison = (string) $left['page_code'] <=> (string) $right['page_code'];
            }

            return $direction === 'desc' ? -$comparison : $comparison;
        });
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function tree(array $rows): array
    {
        $byId = [];
        $parentIds = [];

        foreach ($rows as $row) {
            $id = (int) $row['id'];
            $byId[$id] = [...$row, 'children' => []];
            $parentIds[$id] = $row['parent_id'] === null ? null : (int) $row['parent_id'];
        }

        $cycleMembers = [];

        foreach (array_keys($byId) as $startId) {
            $seen = [];
            $currentId = $startId;

            while (array_key_exists($currentId, $parentIds)) {
                if (isset($seen[$currentId])) {
                    if ($currentId === $startId) {
                        $cycleMembers[$startId] = true;
                    }

                    break;
                }

                $seen[$currentId] = true;
                $currentId = $parentIds[$currentId];

                if ($currentId === null) {
                    break;
                }
            }
        }

        $roots = [];

        foreach ($byId as $id => &$row) {
            $parentId = $row['parent_id'] === null ? null : (int) $row['parent_id'];

            if (! isset($cycleMembers[$id]) && $parentId !== null && isset($byId[$parentId]) && $parentId !== $id) {
                $byId[$parentId]['children'][] = &$row;
            } else {
                $roots[] = &$row;
            }
        }
        unset($row);

        return $roots;
    }

    /**
     * @param  Collection<string, IamPage>  $pages
     */
    private function publishedChainActive(IamPage $page, $pages): bool
    {
        $byId = $pages->keyBy(static fn (IamPage $candidate): int => (int) $candidate->id);
        $seen = [];
        $current = $page;

        while ($current->parent_id !== null) {
            $parentId = (int) $current->parent_id;

            if (isset($seen[$parentId])) {
                return false;
            }

            $seen[$parentId] = true;
            /** @var IamPage|null $parent */
            $parent = $byId->get($parentId);

            if (! $parent instanceof IamPage || (string) $parent->state !== 'ACTIVE') {
                return false;
            }

            $current = $parent;
        }

        return true;
    }

    private function nullableString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
