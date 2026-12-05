<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PageUiPermissionService;
use App\Modules\IAM\Services\RolePageService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\AuthorizationSnapshot;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Publish the compiled page/action/capability contract into IAM-owned read
 * models. No role, page grant or authority binding is created here; the only
 * exceptional mutation is an explicitly accepted security reduction.
 */
final class SyncCatalogCommand extends Command
{
    protected $signature = 'iam:sync-catalog {--dry-run} {--reason=} {--accept-security-reduction}';

    protected $description = 'Publish the compiled IAM capability, page and action catalog (dry-run supported)';

    public function handle(
        CapabilityCatalog $catalog,
        RegisteredResourceCatalog $registered,
        Clock $clock,
    ): int {
        $dryRun = (bool) $this->option('dry-run');
        $reason = trim((string) $this->option('reason'));

        if ($reason === '') {
            $reason = 'CLI iam:sync-catalog';
        }

        if ($dryRun) {
            $plan = $this->preparePlan($catalog, $registered, $clock, false);

            if (($plan['error'] ?? null) !== null) {
                $this->error((string) $plan['error']);

                return self::FAILURE;
            }

            $reduction = $plan['reduction'];
            $preview = $this->canonicalPreview($plan, $reduction);
            $this->printPlan(
                $plan['capabilityPlan'],
                $plan['pagePlan'],
                $plan['directoryPlan'],
                $plan['actionPlan'],
                $reduction,
                (string) $plan['resources']['registry_digest'],
                $plan['menuEvidence'],
                $preview,
            );
            $this->info('iam:sync-catalog dry run completed; zero database writes were made.');

            return self::SUCCESS;
        }

        try {
            $result = $this->publish(
                null,
                $reason,
                null,
                (bool) $this->option('accept-security-reduction'),
            );
        } catch (ConflictException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }

        if (($result['status'] ?? null) === 'version_conflict') {
            $this->error(sprintf(
                'Catalog version conflict: expected %d, current %d.',
                $result['expected_catalog_version'],
                $result['current_catalog_version'],
            ));

            return self::FAILURE;
        }

        if (($result['status'] ?? null) === 'invalid') {
            $this->error((string) ($result['error'] ?? 'Catalog plan is invalid.'));

            return self::FAILURE;
        }

        if (($result['status'] ?? null) === 'blocked') {
            $this->error(sprintf(
                'Refusing to publish a security reduction: %d role grant(s) and %d authority binding(s) exceed the new ceiling. Re-run with --accept-security-reduction after review.',
                $result['role_grants'],
                $result['authority_bindings'],
            ));

            return self::FAILURE;
        }

        if (($result['status'] ?? null) === 'unchanged') {
            $this->info(sprintf(
                'Catalog unchanged at version %d; no database writes were made.',
                $result['version'],
            ));

            return self::SUCCESS;
        }

        $this->info(sprintf(
            'Published catalog version %d: %d capabilities, %d pages, %d directories, %d published nodes, %d actions; affected %d user(s), replayed %d user(s).',
            $result['version'],
            $result['capabilities'],
            $result['pages'],
            $result['directories'],
            $result['published_nodes'],
            $result['actions'],
            $result['affected'],
            $result['replayed'],
        ));
        $this->line(sprintf(
            'published-node summary: pages=%d directories=%d total=%d',
            $result['pages'],
            $result['directories'],
            $result['published_nodes'],
        ));

        return self::SUCCESS;
    }

    /**
     * Atomic apply path shared by the CLI and the page-admin sync API. The
     * expected revision is checked and the apply plan is rebuilt while the
     * PUBLISHED revision rows, catalog pages and actions are locked in one
     * transaction.
     *
     * @return array<string, mixed>
     */
    public function publish(
        ?int $expectedCatalogVersion,
        string $reason,
        ?int $actorUserId = null,
        bool $acceptSecurityReduction = false,
    ): array {
        $reason = trim($reason);

        if ($reason === '') {
            $reason = 'iam:sync-catalog';
        }

        $publicationLock = app(CatalogPublicationLock::class);

        return $publicationLock->run(fn (): array => DB::transaction(function () use ($publicationLock, $expectedCatalogVersion, $reason, $actorUserId, $acceptSecurityReduction): array {
            $publicationLock->lockRevisionWriter();
            $currentCatalogVersion = (int) (IamCatalogRevision::query()
                ->where('status', 'PUBLISHED')
                ->orderByDesc('version')
                ->lockForUpdate()
                ->value('version') ?? 0);

            if ($expectedCatalogVersion !== null && $currentCatalogVersion !== $expectedCatalogVersion) {
                return [
                    'status' => 'version_conflict',
                    'expected_catalog_version' => $expectedCatalogVersion,
                    'current_catalog_version' => $currentCatalogVersion,
                ];
            }

            $plan = $this->preparePlan(
                app(CapabilityCatalog::class),
                app(RegisteredResourceCatalog::class),
                app(Clock::class),
                true,
            );

            if (($plan['error'] ?? null) !== null) {
                return [
                    'status' => 'invalid',
                    'error' => (string) $plan['error'],
                    'retirement_conflicts' => $plan['retirement_conflicts'] ?? [],
                ];
            }

            return $this->executePlan($plan, $currentCatalogVersion, $reason, $actorUserId, $acceptSecurityReduction);
        }));
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private function executePlan(
        array $plan,
        int $currentCatalogVersion,
        string $reason,
        ?int $actorUserId,
        bool $acceptSecurityReduction,
    ): array {
        $resources = $plan['resources'];
        $definitions = $plan['definitions'];
        $existingCapabilities = $plan['existingCapabilities'];
        $existingPages = $plan['existingPages'];
        $existingActions = $plan['existingActions'];
        $existingUiPermissions = $plan['existingUiPermissions'];
        $uiSourcePlan = $plan['uiSourcePlan'];
        $publicationPages = $plan['publicationPages'];
        $capabilityPlan = $plan['capabilityPlan'];
        $directories = $plan['directories'];
        $directoryPlan = $plan['directoryPlan'];
        $pagePlan = $plan['pagePlan'];
        $actionPlan = $plan['actionPlan'];
        $publishedNodeCount = (int) $plan['menuEvidence']['published_nodes'];
        $now = $plan['now'];
        $audit = app(AuditRecorder::class);
        $snapshot = app(AuthorizationSnapshot::class);

        $reduction = $plan['reduction'];

        $uiReduction = $uiSourcePlan['reduction'];
        if ($uiReduction['blockers'] !== []) {
            return [
                'status' => 'blocked',
                'role_grants' => count($reduction['role_grants']) + $uiReduction['role_grants'],
                'authority_bindings' => count($reduction['authority_bindings']),
                'blockers' => $uiReduction['blockers'],
            ];
        }
        if (($reduction['role_grants'] !== [] || $reduction['authority_bindings'] !== [] || $uiReduction['role_grants'] > 0)
            && ! $acceptSecurityReduction) {
            return [
                'status' => 'blocked',
                'role_grants' => count($reduction['role_grants']) + $uiReduction['role_grants'],
                'authority_bindings' => count($reduction['authority_bindings']),
            ];
        }

        if ($this->planIsUnchanged($plan)) {
            return [
                'status' => 'unchanged',
                'version' => $currentCatalogVersion,
                'diff' => $this->canonicalDiff($plan, $reduction),
            ];
        }

        $firstPublication = $currentCatalogVersion === 0;
        $nextVersion = (int) (IamCatalogRevision::query()->orderByDesc('version')->lockForUpdate()->value('version') ?? 0) + 1;
        $affects = [
            'role_codes' => $reduction['role_codes'],
            'affected_user_ids' => $reduction['affected_user_ids'],
            'replayed_user_ids' => $reduction['replayed_user_ids'],
        ];

        foreach ($capabilityPlan['create'] as $row) {
            Capability::query()->create($row);
        }

        foreach ($capabilityPlan['update'] as $row) {
            $capability = $existingCapabilities->get((string) $row['code']);

            if (! $capability instanceof Capability) {
                continue;
            }

            unset($row['code']);
            $capability->forceFill($row)->save();
        }

        foreach ($capabilityPlan['retire'] as $code) {
            $capability = $existingCapabilities->get($code);

            if ($capability instanceof Capability && $capability->state !== 'RETIRED') {
                $capability->forceFill([
                    'state' => 'RETIRED',
                    'version' => (int) $capability->version + 1,
                    'synced_at' => $now,
                ])->save();
            }
        }

        $directoryIds = [];

        foreach ($directoryPlan['create'] as $directory) {
            IamPage::query()->create([
                'page_code' => (string) $directory['page_code'],
                'node_type' => 'DIRECTORY',
                'parent_id' => null,
                'route_key' => null,
                'component_key' => null,
                'name_zh' => (string) $directory['label'],
                'icon_key' => (string) ($directory['icon'] ?? 'Menu'),
                'sort_order' => (int) $directory['order'],
                'menu_visible' => true,
                'state' => (string) ($directory['state'] ?? ($firstPublication ? 'ACTIVE' : 'DRAFT')),
                'required_read_code' => null,
                'detail_of' => null,
                'protected' => (bool) ($directory['protected'] ?? false),
                'origin' => IamPage::ORIGIN_CATALOG,
                'version' => 1,
                'created_by' => null,
                'updated_by' => null,
            ]);
        }

        foreach ($directoryPlan['update'] as $update) {
            $directoryPage = $existingPages->get((string) $update['page_code']);

            if (! $directoryPage instanceof IamPage) {
                continue;
            }

            $changes = $update['changes'];

            if ($directoryPage->origin === IamPage::ORIGIN_MANUAL) {
                // Manual directories own presentation. The only catalog-owned
                // repair is promoting an inactive repair target to ACTIVE.
                $changes = array_intersect_key($changes, ['state' => true]);
            }

            if ($changes === []) {
                continue;
            }

            $directoryPage->forceFill([
                ...$changes,
                'version' => (int) $directoryPage->version + 1,
            ])->save();
        }

        $directoryNodes = IamPage::query()
            ->whereIn('page_code', array_column($directories, 'page_code'))
            ->lockForUpdate()
            ->get()
            ->keyBy('page_code');
        $directoryIdsByCode = [];

        foreach ($directories as $directory) {
            $directoryNode = $directoryNodes->get((string) $directory['page_code']);

            if (! $directoryNode instanceof IamPage) {
                throw new \LogicException('Published menu directory disappeared during transaction.');
            }

            $directoryIds[(string) $directory['label']] = (int) $directoryNode->id;
            $directoryIdsByCode[(string) $directory['page_code']] = (int) $directoryNode->id;
        }

        foreach ($plan['pageParentUpdates'] as $update) {
            $page = IamPage::query()
                ->where('page_code', (string) $update['page_code'])
                ->lockForUpdate()
                ->first();
            $directoryId = $directoryIdsByCode[(string) $update['directory_page_code']] ?? null;

            if (! $page instanceof IamPage || $directoryId === null) {
                throw new \LogicException('Compiled page parent repair target disappeared during transaction.');
            }

            $page->forceFill([
                'parent_id' => $directoryId,
                'version' => (int) $page->version + 1,
            ])->save();
        }

        foreach ($directoryPlan['retire'] as $pageCode) {
            $directoryPage = $existingPages->get($pageCode);

            if ($directoryPage instanceof IamPage
                && $directoryPage->origin === IamPage::ORIGIN_CATALOG
                && $directoryPage->state !== 'RETIRED') {
                $directoryPage->forceFill([
                    'state' => 'RETIRED',
                    'version' => (int) $directoryPage->version + 1,
                ])->save();
            }
        }

        $pageCodes = [];
        $pageIndex = 0;

        foreach ($resources['pages'] as $pageCode => $resource) {
            $pageCodes[] = (string) $pageCode;
            $page = $existingPages->get((string) $pageCode);
            $pageIndex++;
            $publicationPage = $publicationPages[(string) $pageCode];
            $menu = $publicationPage['menu'];

            if (! $page instanceof IamPage) {
                IamPage::query()->create([
                    'page_code' => (string) $pageCode,
                    'node_type' => (string) $resource['kind'],
                    'parent_id' => $menu !== null ? ($directoryIds[(string) $menu['group']] ?? null) : null,
                    'route_key' => (string) $resource['route_key'],
                    'component_key' => (string) $resource['component_key'],
                    'name_zh' => (string) $resource['name_zh'],
                    'icon_key' => $menu !== null ? (string) $menu['icon'] : null,
                    'sort_order' => $menu !== null ? (int) $menu['order'] : $pageIndex,
                    'menu_visible' => $menu !== null,
                    'state' => $firstPublication ? 'ACTIVE' : 'DRAFT',
                    'required_read_code' => (string) $resource['required_read_code'],
                    'detail_of' => $publicationPage['detail_of'],
                    'protected' => in_array((string) $pageCode, IamPage::PROTECTED_PAGE_CODES, true),
                    'origin' => IamPage::ORIGIN_CATALOG,
                    'version' => 1,
                    'created_by' => null,
                    'updated_by' => null,
                ]);

                continue;
            }

            $dirty = $this->pageCodeOwnedFields($page) !== [
                'node_type' => (string) $resource['kind'],
                'route_key' => (string) $resource['route_key'],
                'component_key' => (string) $resource['component_key'],
                'required_read_code' => (string) $resource['required_read_code'],
            ];

            $changes = [
                'node_type' => (string) $resource['kind'],
                'route_key' => (string) $resource['route_key'],
                'component_key' => (string) $resource['component_key'],
                'required_read_code' => (string) $resource['required_read_code'],
            ];
            $localizedName = $this->localizedDefaultPageName($page, $resource);
            if ($localizedName !== null) {
                $changes['name_zh'] = $localizedName;
                $dirty = true;
            }

            if ($dirty) {
                $changes['version'] = (int) $page->version + 1;
            }

            $page->forceFill($changes)->save();
        }

        foreach ($pagePlan['retire'] as $pageCode) {
            $page = $existingPages->get($pageCode);

            if ($page instanceof IamPage && $page->state !== 'RETIRED') {
                $page->forceFill([
                    'state' => 'RETIRED',
                    'version' => (int) $page->version + 1,
                ])->save();
            }
        }

        $addedActions = array_fill_keys($actionPlan['added'], true);

        foreach ($resources['pages'] as $pageCode => $resource) {
            foreach ($resource['actions'] as $actionIndex => $action) {
                $key = (string) $pageCode.'|'.(string) $action['action_key'];
                $existing = $existingActions->get($key);
                $row = [
                    'page_code' => (string) $pageCode,
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'label_zh' => (string) $action['label'],
                    'registry_ref' => (string) $pageCode.'@'.(string) $action['action_key'],
                ];

                if (! $existing instanceof IamPageAction) {
                    if (! isset($addedActions[$key])) {
                        continue;
                    }

                    IamPageAction::query()->create([
                        ...$row,
                        'sort_order' => $actionIndex + 1,
                        'state' => 'ACTIVE',
                        'version' => 1,
                    ]);

                    continue;
                }

                $existing->forceFill($row)->save();
            }
        }

        foreach ($actionPlan['retire'] as $key) {
            $action = $existingActions->get($key);

            if ($action instanceof IamPageAction && $action->state !== 'RETIRED') {
                $action->forceFill([
                    'state' => 'RETIRED',
                    'version' => (int) $action->version + 1,
                ])->save();
            }
        }

        foreach ($reduction['role_grants'] as $grant) {
            $definition = $definitions[$grant->capability_code] ?? null;

            if (! $definition instanceof CapabilityDefinition) {
                continue;
            }

            if (! $this->anchorAllowed((string) $grant->anchor_type, $definition)
                || ! $this->anchorIdentityAllowed($grant)) {
                $grant->delete();

                continue;
            }

            $grant->forceFill(['field_profile' => $definition->fieldProfileMax->value])->save();
        }

        foreach ($reduction['authority_bindings'] as $binding) {
            $definition = $definitions[$binding->capability_code] ?? null;

            if (! $definition instanceof CapabilityDefinition) {
                continue;
            }

            if (! $this->anchorAllowed((string) $binding->anchor_type, $definition)
                || ! $this->anchorIdentityAllowed($binding)) {
                $binding->delete();

                continue;
            }

            $binding->forceFill(['field_profile' => $definition->fieldProfileMax->value])->save();
        }

        $replayed = $affects['replayed_user_ids'] !== []
            ? $snapshot->replayUsers($affects['replayed_user_ids'], 'iam.catalog.security_reduction')
            : 0;
        $affectedUsers = count($affects['affected_user_ids']);

        IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->update([
                'status' => 'SUPERSEDED',
                'updated_at' => $now,
            ]);

        if ($uiReduction['pairs'] !== []) {
            app(RolePageService::class)->revokeUiPermissionPairs(
                $uiReduction['pairs'],
                $uiReduction['impact_hash'],
                $actorUserId,
                $reason,
            );
        }

        $diff = $this->canonicalDiff($plan, $reduction, $replayed);

        $this->publishUiPermissions($nextVersion, $now, $existingUiPermissions, $firstPublication, $uiSourcePlan);

        $revision = IamCatalogRevision::query()->create([
            'version' => $nextVersion,
            'registry_digest' => (string) $resources['registry_digest'],
            'status' => 'PUBLISHED',
            'actor_user_id' => $actorUserId,
            'diff_json' => $diff,
            'reason' => $reason,
            'published_at' => $now,
        ]);

        if ($diff['security_reduction']['role_grants'] > 0
            || $diff['security_reduction']['authority_bindings'] > 0) {
            $audit->record(
                actorUserId: $actorUserId,
                action: 'iam.catalog.security_reduction',
                aggregateType: 'iam_catalog',
                aggregateId: (string) $revision->version,
                metadata: [
                    'reason' => $reason,
                    'role_grants_trimmed' => $diff['security_reduction']['role_grants'],
                    'authority_bindings_trimmed' => $diff['security_reduction']['authority_bindings'],
                    'role_codes' => $affects['role_codes'],
                    'affected_user_ids' => $affects['affected_user_ids'],
                    'replayed_user_ids' => $affects['replayed_user_ids'],
                    'affected_users' => $affectedUsers,
                    'replayed_users' => $replayed,
                ],
            );
        }

        return [
            'status' => 'published',
            'version' => (int) $revision->version,
            'capabilities' => count($definitions),
            'pages' => count($pageCodes),
            'directories' => count($directories),
            'published_nodes' => $publishedNodeCount,
            'actions' => array_sum(array_map(
                static fn (array $page): int => count($page['actions']),
                $resources['pages'],
            )),
            'affected' => $affectedUsers,
            'replayed' => $replayed,
            'diff' => $diff,
        ];
    }

    /**
     * @param  Collection<string, IamUiPermission>  $existingUiPermissions
     * @param  array<string, mixed>  $uiSourcePlan
     */
    private function publishUiPermissions(
        int $catalogVersion,
        \DateTimeInterface $now,
        Collection $existingUiPermissions,
        bool $firstPublication,
        array $uiSourcePlan,
    ): void {
        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $ownerCodes = IamPage::query()->pluck('page_code')->map(static fn (mixed $code): string => (string) $code)->all();
        $knownOwners = array_fill_keys($ownerCodes, true);
        $definitions = app(PageCatalogRepository::class)->uiPermissionDefinitionsForDirectories(
            IamPage::query()->where('node_type', 'DIRECTORY')->pluck('page_code')->map(static fn (mixed $code): string => (string) $code)->all(),
        );
        foreach ($definitions as $row) {
            if (! isset($knownOwners[(string) $row['page_code']])) {
                continue;
            }
            $key = $this->uiPermissionPairKey((string) $row['permission_key'], (string) $row['operation_key']);
            $existing = $existingUiPermissions->get($key);
            $attributes = $this->uiPermissionSourceAttributes($row, (string) $compiled['source_hash']);
            if ($existing instanceof IamUiPermission) {
                $restored = ! $existing->source_present;
                if ($restored) {
                    $attributes['configured'] = false;
                    $attributes['state'] = 'RETIRED';
                }
                $existing->forceFill($attributes);
                if ($existing->isDirty()) {
                    $existing->forceFill(['catalog_version' => $catalogVersion, 'updated_at' => $now])->save();
                }
            } else {
                IamUiPermission::query()->create([
                    ...$attributes,
                    'permission_key' => (string) $row['permission_key'],
                    'operation_key' => (string) $row['operation_key'],
                    'configured' => $firstPublication,
                    'state' => $firstPublication ? 'ACTIVE' : 'RETIRED',
                    'catalog_version' => $catalogVersion,
                ]);
            }
        }
        foreach ($uiSourcePlan['retired'] as $pair) {
            $existing = $existingUiPermissions->get($this->uiPermissionPairKey($pair['permission_key'], $pair['operation_key']));
            if ($existing instanceof IamUiPermission) {
                $existing->forceFill([
                    'source_present' => false,
                    'state' => 'RETIRED',
                    'catalog_version' => $catalogVersion,
                    'updated_at' => $now,
                ])->save();
            }
        }
    }

    /**
     * Canonical read-only preview shared by the CLI dry run and the page-admin
     * sync endpoint. It performs no writes and always uses the same planner and
     * diff payload as the apply path.
     *
     * @return array<string, mixed>
     */
    public function preview(): array
    {
        $plan = $this->preparePlan(
            app(CapabilityCatalog::class),
            app(RegisteredResourceCatalog::class),
            app(Clock::class),
            false,
        );

        if (($plan['error'] ?? null) !== null) {
            return [
                'error' => (string) $plan['error'],
                'retirement_conflicts' => $plan['retirement_conflicts'] ?? [],
            ];
        }

        return $this->canonicalPreview($plan, $plan['reduction']);
    }

    /**
     * @return array<string, mixed>
     */
    private function preparePlan(
        CapabilityCatalog $catalog,
        RegisteredResourceCatalog $registered,
        Clock $clock,
        bool $lockPlan,
    ): array {
        $resources = $registered->resources();
        $definitions = [];

        foreach ($catalog->all() as $definition) {
            $definitions[$definition->code] = $definition;
        }

        $validationError = $this->validateResources($resources, $definitions);

        if ($validationError !== null) {
            return ['error' => $validationError];
        }

        $now = $clock->now();
        $existingCapabilities = Capability::query()
            ->when($lockPlan, static fn ($query) => $query->lockForUpdate())
            ->get()
            ->keyBy('code');
        $existingPages = IamPage::query()
            ->when($lockPlan, static fn ($query) => $query->lockForUpdate())
            ->get()
            ->keyBy('page_code');
        $existingActions = IamPageAction::query()
            ->when($lockPlan, static fn ($query) => $query->lockForUpdate())
            ->get()
            ->keyBy(
                static fn (IamPageAction $action): string => $action->page_code.'|'.$action->action_key,
            );
        $existingUiPermissions = IamUiPermission::query()
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->when($lockPlan, static fn ($query) => $query->lockForUpdate())
            ->get()
            ->keyBy(fn (IamUiPermission $permission): string => $this->uiPermissionPairKey(
                (string) $permission->permission_key,
                (string) $permission->operation_key,
            ));
        $unknownReferenceError = $this->unknownReferenceError($definitions, $existingCapabilities);

        if ($unknownReferenceError !== null) {
            return ['error' => $unknownReferenceError];
        }

        $publicationPages = $this->publicationPages($resources['pages'], $registered);
        $capabilityPlan = $this->capabilityPlan($definitions, $existingCapabilities, $now);
        $directories = $this->menuDirectories($publicationPages);
        $directoryPlan = $this->directoryPlan($directories, $existingPages, $publicationPages);
        $pageParentUpdates = $this->pageParentRepairPlan(
            $publicationPages,
            $existingPages,
            $directoryPlan['retire'],
        );
        $directoryPlan = $this->promoteDirectories(
            $directoryPlan,
            array_values(array_unique(array_column($pageParentUpdates, 'directory_page_code'))),
            $existingPages,
        );
        $pagePlan = $this->pagePlan($resources['pages'], $existingPages);
        $retirementConflicts = $this->retirementConflicts(
            $existingPages,
            $directoryPlan['retire'],
            $pagePlan['retire'],
            $pageParentUpdates,
        );

        if ($retirementConflicts !== []) {
            return [
                'error' => 'Refusing to retire protected catalog nodes: '
                    .implode(', ', array_values(array_unique(array_column($retirementConflicts, 'page_code')))),
                'retirement_conflicts' => $retirementConflicts,
            ];
        }

        $actionPlan = $this->actionPlan($resources['pages'], $existingActions, $existingPages);
        $menuEvidence = $this->menuEvidence($publicationPages, $directories);
        $reduction = $this->currentSecurityReduction($definitions, $now, $lockPlan);
        $uiSourcePlan = $this->uiPermissionPlan($existingUiPermissions, $lockPlan, array_column($directories, 'page_code'));

        return [
            'resources' => $resources,
            'definitions' => $definitions,
            'existingCapabilities' => $existingCapabilities,
            'existingPages' => $existingPages,
            'existingActions' => $existingActions,
            'existingUiPermissions' => $existingUiPermissions,
            'uiSourcePlan' => $uiSourcePlan,
            'publicationPages' => $publicationPages,
            'capabilityPlan' => $capabilityPlan,
            'directories' => $directories,
            'directoryPlan' => $directoryPlan,
            'pageParentUpdates' => $pageParentUpdates,
            'pagePlan' => $pagePlan,
            'actionPlan' => $actionPlan,
            'menuEvidence' => $menuEvidence,
            'retirementConflicts' => [],
            'reduction' => $reduction,
            'now' => $now,
        ];
    }

    /**
     * @param  array<string, mixed>  $plan
     * @param  array{role_grants: list<RoleCapability>, authority_bindings: list<AuthorityBinding>, role_codes: list<string>, affected_user_ids: list<int>, replayed_user_ids: list<int>}  $reduction
     * @return array<string, mixed>
     */
    private function canonicalPreview(array $plan, array $reduction, ?int $replayedUsers = null): array
    {
        $catalogVersion = (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);

        return [
            'registry_digest' => (string) $plan['resources']['registry_digest'],
            'catalog_version' => $catalogVersion,
            'node_counts' => $this->nodeCounts($plan['menuEvidence']),
            'menu' => $plan['menuEvidence'],
            'diff' => $this->canonicalDiff($plan, $reduction, $replayedUsers),
        ];
    }

    /**
     * @param  array<string, mixed>  $menuEvidence
     * @return array{pages: int, directories: int, published_nodes: int}
     */
    private function nodeCounts(array $menuEvidence): array
    {
        return [
            'pages' => count($menuEvidence['page_nodes']),
            'directories' => (int) $menuEvidence['directory_count'],
            'published_nodes' => (int) $menuEvidence['published_nodes'],
        ];
    }

    /**
     * @param  Collection<string, IamUiPermission>  $existing
     * @return array<string, mixed>
     */
    private function uiPermissionPlan(Collection $existing, bool $lock, array $directoryCodes = []): array
    {
        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $compiledPairs = [];
        $added = [];
        $changed = [];
        $restored = [];
        foreach (app(PageCatalogRepository::class)->uiPermissionDefinitionsForDirectories($directoryCodes) as $row) {
            $key = $this->uiPermissionPairKey((string) $row['permission_key'], (string) $row['operation_key']);
            $pair = ['permission_key' => (string) $row['permission_key'], 'operation_key' => (string) $row['operation_key']];
            $compiledPairs[$key] = true;
            $current = $existing->get($key);
            if (! $current instanceof IamUiPermission) {
                $added[] = $pair;

                continue;
            }
            if (! $current->source_present) {
                $restored[] = $pair;

                continue;
            }
            foreach ($this->uiPermissionSourceAttributes($row, (string) $compiled['source_hash']) as $field => $value) {
                if ($current->getAttribute($field) !== $value) {
                    $changed[] = $pair;
                    break;
                }
            }
        }
        $retired = [];
        $removed = [];
        foreach ($existing as $key => $permission) {
            if (isset($compiledPairs[$key]) || ! $permission->source_present) {
                continue;
            }
            $pair = ['permission_key' => (string) $permission->permission_key, 'operation_key' => (string) $permission->operation_key];
            $retired[] = $pair;
            if ($permission->configured || $permission->state === 'ACTIVE') {
                $removed[] = $pair;
            }
        }
        $impact = app(RolePageService::class)->uiPermissionImpact($removed, false, $lock);
        $blockers = app(PageUiPermissionService::class)->recoveryBlockers($removed);

        return [
            'added' => $added,
            'changed' => $changed,
            'retired' => $retired,
            'restored' => $restored,
            'reduction' => [
                'pairs' => $removed,
                'role_grants' => count($impact['rows']),
                'role_codes' => $impact['role_codes'],
                'impact_hash' => (string) $impact['impact_hash'],
                'blockers' => $blockers,
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    private function uiPermissionSourceAttributes(array $row, string $sourceHash): array
    {
        return [
            'page_code' => (string) $row['page_code'],
            'kind' => (string) $row['kind'],
            'label_zh' => (string) $row['label_zh'],
            'operation_label_zh' => (string) $row['operation_label_zh'],
            'responsibility_zh' => (string) $row['responsibility_zh'],
            'sort_order' => (int) $row['sort_order'],
            'source_hash' => $sourceHash,
            'source_present' => true,
        ];
    }

    /** @param array<string, mixed> $plan */
    private function planIsUnchanged(array $plan): bool
    {
        foreach ([$plan['capabilityPlan'], $plan['directoryPlan'], $plan['pagePlan'], $plan['actionPlan']] as $part) {
            if (($part['added'] ?? []) !== [] || ($part['changed'] ?? []) !== [] || ($part['retire'] ?? []) !== []) {
                return false;
            }
        }

        return ($plan['pageParentUpdates'] ?? []) === []
            && ($plan['uiSourcePlan']['added'] ?? []) === []
            && ($plan['uiSourcePlan']['changed'] ?? []) === []
            && ($plan['uiSourcePlan']['retired'] ?? []) === []
            && ($plan['uiSourcePlan']['restored'] ?? []) === []
            && ($plan['reduction']['role_grants'] ?? []) === []
            && ($plan['reduction']['authority_bindings'] ?? []) === [];
    }

    /**
     * @param  array<string, mixed>  $plan
     * @param  array{role_grants: list<RoleCapability>, authority_bindings: list<AuthorityBinding>, role_codes: list<string>, affected_user_ids: list<int>, replayed_user_ids: list<int>}  $reduction
     * @return array<string, mixed>
     */
    private function canonicalDiff(array $plan, array $reduction, ?int $replayedUsers = null): array
    {
        $capabilityPlan = $plan['capabilityPlan'];
        $pagePlan = $plan['pagePlan'];
        $directoryPlan = $plan['directoryPlan'];
        $actionPlan = $plan['actionPlan'];
        $menuEvidence = $plan['menuEvidence'];
        $actionDiff = [
            'added' => $actionPlan['added'],
            'changed' => $actionPlan['changed'],
            'retired' => $actionPlan['retire'],
        ];
        $securityReduction = [
            'role_grants' => count($reduction['role_grants']),
            'authority_bindings' => count($reduction['authority_bindings']),
            'role_codes' => $reduction['role_codes'],
            'affected_user_ids' => $reduction['affected_user_ids'],
            'replayed_user_ids' => $reduction['replayed_user_ids'],
            'affected_users' => count($reduction['affected_user_ids']),
            'replayed_users' => $replayedUsers ?? count($reduction['replayed_user_ids']),
        ];

        return [
            'capabilities' => [
                'added' => $capabilityPlan['added'],
                'changed' => $capabilityPlan['changed'],
                'retired' => $capabilityPlan['retire'],
            ],
            'pages' => [
                'added' => $pagePlan['added'],
                'changed' => $pagePlan['changed'],
                'retired' => $pagePlan['retire'],
            ],
            'directories' => [
                'added' => $directoryPlan['added'],
                'changed' => $directoryPlan['changed'],
                'retired' => $directoryPlan['retire'],
                'reparented_pages' => array_column($plan['pageParentUpdates'], 'page_code'),
                'published' => count($plan['directories']),
            ],
            'actions' => $actionDiff,
            'page_actions' => $actionDiff,
            'node_counts' => $this->nodeCounts($menuEvidence),
            'menu' => $menuEvidence,
            'ui_permissions' => [
                'added' => $plan['uiSourcePlan']['added'],
                'changed' => $plan['uiSourcePlan']['changed'],
                'retired' => $plan['uiSourcePlan']['retired'],
                'restored' => $plan['uiSourcePlan']['restored'],
                'affected_role_count' => count($plan['uiSourcePlan']['reduction']['role_codes']),
                'revoked_rows' => $plan['uiSourcePlan']['reduction']['role_grants'],
                'impact_hash' => $plan['uiSourcePlan']['reduction']['impact_hash'],
                'blockers' => $plan['uiSourcePlan']['reduction']['blockers'],
            ],
            'security_reduction' => $securityReduction,
        ];
    }

    /**
     * @param  array<string, mixed>  $resources
     * @param  array<string, CapabilityDefinition>  $definitions
     */
    private function validateResources(array $resources, array $definitions): ?string
    {
        foreach ($resources['pages'] as $pageCode => $page) {
            if (! is_array($page)) {
                return "Generated page {$pageCode} must be an array.";
            }

            $requiredRead = (string) ($page['required_read_code'] ?? '');

            if ($requiredRead !== '' && $requiredRead !== 'public') {
                if (! isset($definitions[$requiredRead])) {
                    return "Generated page {$pageCode} references unknown read capability {$requiredRead}.";
                }
            }

            foreach ((array) ($page['actions'] ?? []) as $action) {
                if (! is_array($action)) {
                    return "Generated page {$pageCode} contains a malformed action.";
                }

                $capability = (string) ($action['capability_code'] ?? '');

                if ($capability === '' || ! isset($definitions[$capability])) {
                    return "Generated page {$pageCode} references unknown action capability {$capability}.";
                }
            }
        }

        foreach ($resources['service_actions'] as $action) {
            if (! is_array($action)) {
                return 'Generated service action must be an array.';
            }

            foreach (preg_split('/\s*,\s*/', (string) ($action['capability_code'] ?? '')) ?: [] as $capability) {
                if ($capability !== '' && $capability !== 'public' && ! isset($definitions[$capability])) {
                    return "Generated service action references unknown capability {$capability}.";
                }
            }
        }

        return null;
    }

    /**
     * @param  array<string, CapabilityDefinition>  $definitions
     * @param  Collection<string, Capability>  $existing
     */
    private function unknownReferenceError(array $definitions, $existing): ?string
    {
        $references = array_values(array_unique([
            ...RoleCapability::query()
                ->where('capability_code', '!=', '*')
                ->distinct()
                ->pluck('capability_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all(),
            ...AuthorityBinding::query()
                ->where('capability_code', '!=', '*')
                ->distinct()
                ->pluck('capability_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all(),
        ]));

        $unknown = [];

        foreach ($references as $code) {
            if (! isset($definitions[$code]) && ! $existing->has($code)) {
                $unknown[] = $code;
            }
        }

        sort($unknown);

        return $unknown === []
            ? null
            : 'Refusing to remove referenced capability codes: '.implode(', ', $unknown);
    }

    /**
     * @param  array<string, CapabilityDefinition>  $definitions
     * @param  Collection<string, Capability>  $existing
     * @return array{
     *     create: list<array<string, mixed>>,
     *     update: list<array<string, mixed>>,
     *     added: list<string>,
     *     changed: list<string>,
     *     retire: list<string>
     * }
     */
    private function capabilityPlan(array $definitions, $existing, CarbonImmutable $now): array
    {
        $create = [];
        $update = [];
        $added = [];
        $changed = [];

        foreach ($definitions as $code => $definition) {
            $current = $existing->get($code);

            if (! $current instanceof Capability) {
                $added[] = $code;
                $create[] = [
                    ...$definition->toCatalogRow(),
                    'synced_at' => $now,
                ];

                continue;
            }

            $codeOwned = $this->capabilityCodeOwnedFields($definition);

            if ($this->capabilityChanged($current, $codeOwned)) {
                $changed[] = $code;
            }

            $update[] = [
                'code' => $code,
                ...$codeOwned,
                'synced_at' => $now,
            ];
        }

        $retire = [];

        foreach ($existing as $code => $capability) {
            if (! isset($definitions[(string) $code]) && $capability->state !== 'RETIRED') {
                $retire[] = (string) $code;
            }
        }

        sort($retire);

        return [
            'create' => $create,
            'update' => $update,
            'added' => $added,
            'changed' => $changed,
            'retire' => $retire,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function capabilityCodeOwnedFields(CapabilityDefinition $definition): array
    {
        return [
            'resource' => $definition->resource,
            'actions_json' => $definition->actions,
            'anchor_types_json' => array_map(static fn (AnchorType $anchor): string => $anchor->value, $definition->anchorTypes),
            'field_profile_max' => $definition->fieldProfileMax->value,
            'risk' => $definition->risk,
            'sod_group' => $definition->sodGroup,
            'description' => $definition->description,
            'registry_ref' => $definition->registryRef,
            'protected' => $definition->protected,
        ];
    }

    /**
     * @param  array<string, mixed>  $pages
     * @return array<string, array{
     *     kind: string,
     *     menu: array{key: string, group: string, label: string, order: int, icon: string}|null,
     *     detail_of: string|null
     * }>
     */
    private function publicationPages(array $pages, RegisteredResourceCatalog $registered): array
    {
        $result = [];

        foreach ($pages as $pageCode => $resource) {
            $pageCode = (string) $pageCode;
            $kind = (string) $resource['kind'];
            $menu = null;

            if (! in_array($kind, ['base', 'detail'], true)) {
                $compiledMenu = $registered->menuFor($pageCode);
                $menu = [
                    'key' => (string) ($compiledMenu['key'] ?? ''),
                    'group' => (string) ($compiledMenu['group'] ?? $this->pageDisplayName($pageCode)),
                    'label' => (string) ($compiledMenu['label'] ?? $this->pageDisplayName($pageCode)),
                    'order' => (int) ($compiledMenu['order'] ?? 0),
                    'icon' => (string) ($compiledMenu['icon'] ?? 'Menu'),
                ];
            }

            $result[$pageCode] = [
                'kind' => $kind,
                'menu' => $menu,
                'detail_of' => $kind === 'detail' ? $registered->detailParentFor($pageCode) : null,
            ];
        }

        return $result;
    }

    /**
     * @param  list<array{page_code: string, label: string, order: int, icon: string}>  $directories
     * @param  Collection<string, IamPage>  $existing
     * @param  array<string, array{kind: string, menu: array{key: string, group: string, label: string, order: int, icon: string}|null, detail_of: string|null}>  $publicationPages
     * @return array{
     *     create: list<array{page_code: string, label: string, order: int, icon: string, protected: bool}>,
     *     update: list<array{page_code: string, changes: array<string, mixed>}>,
     *     added: list<string>,
     *     changed: list<string>,
     *     retire: list<string>
     * }
     */
    private function directoryPlan(array $directories, $existing, array $publicationPages): array
    {
        $create = [];
        $update = [];
        $added = [];
        $changed = [];
        $generated = [];
        $protectedDirectoryCodes = [];

        foreach ($publicationPages as $pageCode => $publicationPage) {
            if (! in_array((string) $pageCode, IamPage::PROTECTED_PAGE_CODES, true)) {
                continue;
            }

            $menu = $publicationPage['menu'];

            if ($menu !== null) {
                $protectedDirectoryCodes[(string) $menu['key']] = true;
            }
        }

        $allExistingDirectories = $existing->filter(
            static fn (IamPage $page): bool => $page->node_type === 'DIRECTORY',
        );
        $catalogDirectories = $allExistingDirectories->filter(
            static fn (IamPage $page): bool => $page->origin === IamPage::ORIGIN_CATALOG,
        );

        foreach ($directories as $directory) {
            $pageCode = (string) $directory['page_code'];
            $generated[$pageCode] = true;
            $current = $catalogDirectories->get($pageCode);

            if (! $current instanceof IamPage) {
                // A MANUAL node may deliberately reuse a compiled menu key.
                // It owns its presentation and lifecycle; sync never rewrites it.
                if ($allExistingDirectories->has($pageCode)) {
                    continue;
                }

                $added[] = $pageCode;
                $create[] = [
                    ...$directory,
                    'protected' => isset($protectedDirectoryCodes[$pageCode]),
                ];

                continue;
            }

            $expected = [
                'node_type' => 'DIRECTORY',
                'route_key' => null,
                'component_key' => null,
                'required_read_code' => null,
                'protected' => isset($protectedDirectoryCodes[$pageCode]),
            ];
            $actual = [
                'node_type' => (string) $current->node_type,
                'route_key' => $current->route_key,
                'component_key' => $current->component_key,
                'required_read_code' => $current->required_read_code,
                'protected' => (bool) $current->protected,
            ];

            if ($actual !== $expected) {
                $changed[] = $pageCode;
                $update[] = ['page_code' => $pageCode, 'changes' => $expected];
            }
        }

        $retire = [];

        foreach ($catalogDirectories as $pageCode => $directory) {
            if (! isset($generated[(string) $pageCode]) && $directory->state !== 'RETIRED') {
                $retire[] = (string) $pageCode;
            }
        }

        sort($added);
        sort($changed);
        sort($retire);

        return [
            'create' => $create,
            'update' => $update,
            'added' => $added,
            'changed' => $changed,
            'retire' => $retire,
        ];
    }

    /**
     * Repair compiled pages that currently live under a retiring directory
     * before that directory is retired. This keeps protected recovery pages
     * attached to the newly compiled menu ancestor atomically.
     *
     * @param  array<string, array{kind: string, menu: array{key: string, group: string, label: string, order: int, icon: string}|null, detail_of: string|null}>  $publicationPages
     * @param  Collection<string, IamPage>  $existing
     * @param  list<string>  $retiringDirectoryCodes
     * @return list<array{page_code: string, directory_page_code: string, previous_directory_page_code: string}>
     */
    private function pageParentRepairPlan(array $publicationPages, $existing, array $retiringDirectoryCodes): array
    {
        $retiring = array_fill_keys($retiringDirectoryCodes, true);
        $byId = $existing->keyBy(static fn (IamPage $page): int => (int) $page->id);
        $updates = [];

        foreach ($existing as $page) {
            if ((string) $page->node_type === 'DIRECTORY' || $page->parent_id === null) {
                continue;
            }

            /** @var IamPage|null $parent */
            $parent = $byId->get((int) $page->parent_id);

            if (! $parent instanceof IamPage || ! isset($retiring[(string) $parent->page_code])) {
                continue;
            }

            $publicationPage = $publicationPages[(string) $page->page_code] ?? null;
            $menu = is_array($publicationPage) ? $publicationPage['menu'] : null;
            $targetCode = $menu !== null ? (string) $menu['key'] : null;

            if ($targetCode === null || $targetCode === (string) $parent->page_code) {
                continue;
            }

            $updates[] = [
                'page_code' => (string) $page->page_code,
                'directory_page_code' => $targetCode,
                'previous_directory_page_code' => (string) $parent->page_code,
            ];
        }

        usort($updates, static fn (array $left, array $right): int => $left['page_code'] <=> $right['page_code']);

        return $updates;
    }

    /**
     * A new compiled menu key that receives existing pages must be ACTIVE in
     * the same publication; otherwise moving an ACTIVE protected page would
     * immediately break its parent chain.
     *
     * @param  array{
     *     create: list<array{page_code: string, label: string, order: int, icon: string, protected: bool}>,
     *     update: list<array{page_code: string, changes: array<string, mixed>}>,
     *     added: list<string>,
     *     changed: list<string>,
     *     retire: list<string>
     * }  $directoryPlan
     * @param  list<string>  $activeDirectoryCodes
     * @param  Collection<string, IamPage>  $existing
     * @return array{
     *     create: list<array{page_code: string, label: string, order: int, icon: string, protected: bool, state?: string}>,
     *     update: list<array{page_code: string, changes: array<string, mixed>}>,
     *     added: list<string>,
     *     changed: list<string>,
     *     retire: list<string>
     * }
     */
    private function promoteDirectories(array $directoryPlan, array $activeDirectoryCodes, $existing): array
    {
        $active = array_fill_keys($activeDirectoryCodes, true);
        $added = array_fill_keys($directoryPlan['added'], true);
        $changed = array_fill_keys($directoryPlan['changed'], true);

        foreach ($directoryPlan['create'] as &$create) {
            if (isset($active[(string) $create['page_code']])) {
                $create['state'] = 'ACTIVE';
            }
        }
        unset($create);

        foreach ($directoryPlan['update'] as &$update) {
            /** @var IamPage|null $current */
            $current = $existing->get((string) $update['page_code']);

            if (isset($active[(string) $update['page_code']])
                && $current instanceof IamPage
                && (string) $current->state !== 'ACTIVE') {
                $update['changes']['state'] = 'ACTIVE';
                $changed[(string) $update['page_code']] = true;
            }
        }
        unset($update);

        $updated = array_fill_keys(array_column($directoryPlan['update'], 'page_code'), true);

        foreach ($activeDirectoryCodes as $pageCode) {
            if (isset($added[$pageCode])) {
                continue;
            }

            /** @var IamPage|null $current */
            $current = $existing->get($pageCode);

            if (! $current instanceof IamPage || (string) $current->state === 'ACTIVE') {
                continue;
            }

            if (! isset($updated[$pageCode])) {
                $directoryPlan['update'][] = [
                    'page_code' => $pageCode,
                    'changes' => ['state' => 'ACTIVE'],
                ];
                $updated[$pageCode] = true;
            }

            $changed[$pageCode] = true;
        }

        $directoryPlan['changed'] = array_keys($changed);
        sort($directoryPlan['changed']);

        return $directoryPlan;
    }

    /**
     * Reject retirement of a protected page or any directory whose simulated
     * post-reparent subtree still contains a protected page.
     *
     * @param  Collection<string, IamPage>  $existing
     * @param  list<string>  $directoryRetire
     * @param  list<string>  $pageRetire
     * @param  list<array{page_code: string, directory_page_code: string, previous_directory_page_code: string}>  $pageParentUpdates
     * @return list<array{page_code: string, reason: string, protected_page_code: string}>
     */
    private function retirementConflicts(
        $existing,
        array $directoryRetire,
        array $pageRetire,
        array $pageParentUpdates,
    ): array {
        $byCode = $existing->keyBy(static fn (IamPage $page): string => (string) $page->page_code);
        $byId = $existing->keyBy(static fn (IamPage $page): int => (int) $page->id);
        $parentByCode = [];

        foreach ($existing as $page) {
            $parentCode = null;

            if ($page->parent_id !== null) {
                /** @var IamPage|null $parent */
                $parent = $byId->get((int) $page->parent_id);
                $parentCode = $parent instanceof IamPage ? (string) $parent->page_code : null;
            }

            $parentByCode[(string) $page->page_code] = $parentCode;
        }

        foreach ($pageParentUpdates as $update) {
            $parentByCode[(string) $update['page_code']] = (string) $update['directory_page_code'];
        }

        $children = [];

        foreach ($parentByCode as $pageCode => $parentCode) {
            if ($parentCode !== null) {
                $children[$parentCode][] = (string) $pageCode;
            }
        }

        $intrinsicProtected = static function (IamPage $page): bool {
            if (in_array((string) $page->page_code, IamPage::PROTECTED_PAGE_CODES, true)) {
                return true;
            }

            return (string) $page->node_type !== 'DIRECTORY' && (bool) $page->protected;
        };

        $candidates = array_values(array_unique([...$directoryRetire, ...$pageRetire]));
        sort($candidates);
        $conflicts = [];

        foreach ($candidates as $pageCode) {
            /** @var IamPage|null $page */
            $page = $byCode->get($pageCode);

            if (! $page instanceof IamPage) {
                continue;
            }

            if ($intrinsicProtected($page)) {
                $conflicts[] = [
                    'page_code' => $pageCode,
                    'reason' => 'protected_node',
                    'protected_page_code' => $pageCode,
                ];

                continue;
            }

            $stack = $children[$pageCode] ?? [];
            $seen = [(string) $page->page_code => true];

            while ($stack !== []) {
                $descendantCode = (string) array_pop($stack);

                if (isset($seen[$descendantCode])) {
                    continue;
                }

                $seen[$descendantCode] = true;
                /** @var IamPage|null $descendant */
                $descendant = $byCode->get($descendantCode);

                if (! $descendant instanceof IamPage) {
                    continue;
                }

                if ($intrinsicProtected($descendant)) {
                    $conflicts[] = [
                        'page_code' => $pageCode,
                        'reason' => 'protected_descendant',
                        'protected_page_code' => $descendantCode,
                    ];

                    break;
                }

                foreach ($children[$descendantCode] ?? [] as $childCode) {
                    $stack[] = $childCode;
                }
            }
        }

        return $conflicts;
    }

    /**
     * @param  array<string, array{kind: string, menu: array{key: string, group: string, label: string, order: int, icon: string}|null, detail_of: string|null}>  $pages
     * @param  list<array{page_code: string, label: string, order: int, icon: string}>  $directories
     * @return array{
     *     digest: string,
     *     directory_count: int,
     *     menu_page_count: int,
     *     hidden_page_count: int,
     *     published_nodes: int,
     *     directories: list<array{page_code: string, label: string, order: int, icon: string}>,
     *     page_nodes: list<array{
     *         page_code: string,
     *         node_type: string,
     *         directory_page_code: string|null,
     *         menu_visible: bool,
     *         detail_of: string|null,
     *         sort_order: int|null
     *     }>
     * }
     */
    private function menuEvidence(array $pages, array $directories): array
    {
        ksort($pages);
        $menuPageCount = 0;
        $hiddenPageCount = 0;
        $directoryByGroup = [];

        foreach ($directories as $directory) {
            $directoryByGroup[(string) $directory['label']] = (string) $directory['page_code'];
        }

        $pageNodes = [];

        foreach ($pages as $pageCode => $page) {
            if ($page['menu'] === null) {
                $hiddenPageCount++;
                $directoryPageCode = null;
                $menuVisible = false;
                $sortOrder = null;
            } else {
                $menuPageCount++;
                $directoryPageCode = $directoryByGroup[(string) $page['menu']['group']] ?? null;
                $menuVisible = true;
                $sortOrder = (int) $page['menu']['order'];
            }

            $pageNodes[] = [
                'page_code' => (string) $pageCode,
                'node_type' => (string) $page['kind'],
                'directory_page_code' => $directoryPageCode,
                'menu_visible' => $menuVisible,
                'detail_of' => $page['detail_of'],
                'sort_order' => $sortOrder,
            ];
        }

        $payload = [
            'directories' => $directories,
            'pages' => $pages,
        ];

        return [
            'digest' => hash('sha256', json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)),
            'directory_count' => count($directories),
            'menu_page_count' => $menuPageCount,
            'hidden_page_count' => $hiddenPageCount,
            'published_nodes' => count($directories) + count($pages),
            'directories' => $directories,
            'page_nodes' => $pageNodes,
        ];
    }

    /**
     * @param  array<string, array{kind: string, menu: array{key: string, group: string, label: string, order: int, icon: string}|null, detail_of: string|null}>  $pages
     * @return list<array{page_code: string, label: string, order: int, icon: string}>
     */
    private function menuDirectories(array $pages): array
    {
        $groups = [];

        foreach ($pages as $page) {
            $menu = $page['menu'];

            if ($menu === null) {
                continue;
            }

            $key = (string) $menu['key'];
            $groups[$key] ??= [
                'page_code' => $key,
                'label' => (string) $menu['group'],
                'order' => (int) $menu['order'],
                'icon' => (string) $menu['icon'],
            ];

            if ((int) $menu['order'] < (int) $groups[$key]['order']) {
                $groups[$key]['order'] = (int) $menu['order'];
                $groups[$key]['icon'] = (string) $menu['icon'];
            }
        }

        $directories = array_values($groups);
        usort($directories, static fn (array $left, array $right): int => $left['order'] <=> $right['order']
            ?: $left['label'] <=> $right['label']);

        return $directories;
    }

    /**
     * @param  array<string, mixed>  $pages
     * @param  Collection<string, IamPage>  $existing
     * @return array{added: list<string>, changed: list<string>, retire: list<string>}
     */
    private function pagePlan(array $pages, $existing): array
    {
        $added = [];
        $changed = [];

        foreach ($pages as $pageCode => $page) {
            $current = $existing->get((string) $pageCode);

            if (! $current instanceof IamPage) {
                $added[] = (string) $pageCode;

                continue;
            }

            if ($this->localizedDefaultPageName($current, $page) !== null || $this->pageCodeOwnedFields($current) !== [
                'node_type' => (string) $page['kind'],
                'route_key' => (string) $page['route_key'],
                'component_key' => (string) $page['component_key'],
                'required_read_code' => (string) $page['required_read_code'],
            ]) {
                $changed[] = (string) $pageCode;
            }
        }

        $retire = [];
        $generatedPageCodes = array_fill_keys(array_map('strval', array_keys($pages)), true);

        foreach ($existing as $code => $page) {
            if ($page->node_type === 'DIRECTORY') {
                continue;
            }

            if (! isset($generatedPageCodes[(string) $code]) && $page->state !== 'RETIRED') {
                $retire[] = (string) $code;
            }
        }

        sort($retire);

        return [
            'added' => $added,
            'changed' => $changed,
            'retire' => $retire,
        ];
    }

    /**
     * @param  array<string, mixed>  $pages
     * @param  Collection<string, IamPageAction>  $existing
     * @param  Collection<string, IamPage>  $existingPages
     * @return array{added: list<string>, changed: list<string>, retire: list<string>}
     */
    private function actionPlan(array $pages, $existing, $existingPages): array
    {
        $generated = [];
        $existingByPage = [];

        foreach ($existing as $action) {
            $existingByPage[(string) $action->page_code] = true;
        }

        foreach ($pages as $pageCode => $page) {
            foreach ((array) $page['actions'] as $action) {
                $generated[(string) $pageCode.'|'.(string) $action['action_key']] = true;
            }
        }

        $added = [];
        $changed = [];

        foreach ($pages as $pageCode => $page) {
            $currentPage = $existingPages->get((string) $pageCode);
            $materializeMissing = ! $currentPage instanceof IamPage
                || ((int) $currentPage->version === 1 && ! isset($existingByPage[(string) $pageCode]));

            foreach ((array) $page['actions'] as $action) {
                $key = (string) $pageCode.'|'.(string) $action['action_key'];
                $current = $existing->get($key);

                if (! $current instanceof IamPageAction) {
                    if ($materializeMissing) {
                        $added[] = $key;
                    }

                    continue;
                }

                if ($this->pageActionCodeOwnedFields($current) !== [
                    'page_code' => (string) $pageCode,
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'label_zh' => (string) $action['label'],
                    'registry_ref' => (string) $pageCode.'@'.(string) $action['action_key'],
                ]) {
                    $changed[] = $key;
                }
            }
        }

        $retire = [];

        foreach ($existing as $key => $action) {
            if (! isset($generated[(string) $key]) && $action->state !== 'RETIRED') {
                $retire[] = (string) $key;
            }
        }

        sort($retire);

        return [
            'added' => $added,
            'changed' => $changed,
            'retire' => $retire,
        ];
    }

    /**
     * Calculate reductions from current authority definitions only. Every
     * non-RETIRED role definition is scanned even when unassigned. Historical
     * snapshots and stale bindings are never trimmed. Current bindings for
     * disabled users are trimmed as latent authority; only ACTIVE users with
     * current live role assignments are replayed.
     *
     * @param  array<string, CapabilityDefinition>  $definitions
     * @return array{
     *     role_grants: list<RoleCapability>,
     *     authority_bindings: list<AuthorityBinding>,
     *     role_codes: list<string>,
     *     affected_user_ids: list<int>,
     *     replayed_user_ids: list<int>
     * }
     */
    private function currentSecurityReduction(array $definitions, CarbonImmutable $now, bool $lock): array
    {
        $utcDate = $now->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($utcDate);
        $roleGrants = [];
        $authorityBindings = [];
        $affectedRoleCodes = [];
        $affectedUserIds = [];
        $replayedUserIds = [];
        /** @var array<string, array<int, true>> $roleUserIds */
        $roleUserIds = [];
        /** @var array<string, array<int, true>> $activeRoleUserIds */
        $activeRoleUserIds = [];

        $roleDefinitions = Role::query()
            ->where('status', '!=', 'RETIRED')
            ->orderBy('code')
            ->when($lock, static fn ($query) => $query->lockForUpdate())
            ->get();
        $definitionRoleCodes = $roleDefinitions
            ->pluck('code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $replayRoleCodes = Role::query()
            ->where('status', 'ACTIVE')
            ->where(static fn ($query) => BindingValidity::whereRoleActiveOn($query, $utcDate))
            ->orderBy('code')
            ->when($lock, static fn ($query) => $query->lockForUpdate())
            ->pluck('code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();

        $users = User::query()
            ->orderBy('id')
            ->when($lock, static fn ($query) => $query->lockForUpdate())
            ->get();

        foreach ($users as $user) {
            $userId = (int) $user->id;
            $authVersion = (int) $user->auth_version;
            $isActive = $user->status === User::STATUS_ACTIVE;

            if ($replayRoleCodes !== []) {
                $userRoles = UserRole::query()
                    ->where('user_id', $userId)
                    ->where('auth_version', $authVersion)
                    ->whereIn('role_code', $replayRoleCodes)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->where('valid_from', '<', $nextDayStart)
                    ->where(static fn ($query) => $query
                        ->whereNull('valid_to')
                        ->orWhere('valid_to', '>=', $nextDayStart))
                    ->orderBy('id')
                    ->when($lock, static fn ($query) => $query->lockForUpdate())
                    ->get();

                foreach ($userRoles as $userRole) {
                    $roleCode = (string) $userRole->role_code;
                    $roleUserIds[$roleCode][$userId] = true;

                    if ($isActive) {
                        $activeRoleUserIds[$roleCode][$userId] = true;
                    }
                }
            }

            $bindings = BindingValidity::whereActiveOn(
                AuthorityBinding::query()
                    ->where('principal_id', $userId)
                    ->where('auth_version', $authVersion),
                $utcDate,
            )
                ->orderBy('id')
                ->when($lock, static fn ($query) => $query->lockForUpdate())
                ->get();

            foreach ($bindings as $binding) {
                $definition = $definitions[$binding->capability_code] ?? null;

                if (! $definition instanceof CapabilityDefinition || $this->grantAllowed($binding, $definition)) {
                    continue;
                }

                $authorityBindings[] = $binding;
                $affectedUserIds[$userId] = true;

                if ($isActive) {
                    $replayedUserIds[$userId] = true;
                }
            }
        }

        if ($definitionRoleCodes !== []) {
            $grants = RoleCapability::query()
                ->whereIn('role_code', $definitionRoleCodes)
                ->orderBy('id')
                ->when($lock, static fn ($query) => $query->lockForUpdate())
                ->get();

            foreach ($grants as $grant) {
                $definition = $definitions[$grant->capability_code] ?? null;

                if (! $definition instanceof CapabilityDefinition || $this->grantAllowed($grant, $definition)) {
                    continue;
                }

                $roleGrants[] = $grant;
                $roleCode = (string) $grant->role_code;
                $affectedRoleCodes[$roleCode] = true;

                foreach (array_keys($roleUserIds[$roleCode] ?? []) as $userId) {
                    $affectedUserIds[(int) $userId] = true;
                }

                foreach (array_keys($activeRoleUserIds[$roleCode] ?? []) as $userId) {
                    $replayedUserIds[(int) $userId] = true;
                }
            }
        }

        $roleCodes = array_keys($affectedRoleCodes);
        sort($roleCodes);
        $affected = array_keys($affectedUserIds);
        sort($affected);
        $replayed = array_keys($replayedUserIds);
        sort($replayed);

        return [
            'role_grants' => $roleGrants,
            'authority_bindings' => $authorityBindings,
            'role_codes' => $roleCodes,
            'affected_user_ids' => $affected,
            'replayed_user_ids' => $replayed,
        ];
    }

    private function uiPermissionPairKey(string $permissionKey, string $operationKey): string
    {
        return $permissionKey."\0".$operationKey;
    }

    private function grantAllowed(RoleCapability|AuthorityBinding $grant, CapabilityDefinition $definition): bool
    {
        $profile = FieldProfile::tryFrom((string) $grant->field_profile);

        if ($profile === null || $profile->rank() > $definition->fieldProfileMax->rank()) {
            return false;
        }

        if (! $this->anchorAllowed((string) $grant->anchor_type, $definition)) {
            return false;
        }

        return $this->anchorIdentityAllowed($grant);
    }

    private function anchorIdentityAllowed(RoleCapability|AuthorityBinding $grant): bool
    {
        $anchor = AnchorType::tryFrom((string) $grant->anchor_type);

        if ($anchor === null) {
            return false;
        }

        $anchorId = $grant->anchor_id;
        $anchorKey = (string) ($grant->anchor_key ?? '');
        $anchorMode = $grant instanceof RoleCapability
            ? strtoupper((string) $grant->anchor_mode)
            : 'FIXED';

        if (! $anchor->requiresAnchorId()) {
            return $anchorMode === 'FIXED' && $anchorId === null && $anchorKey === '0';
        }

        if ($grant instanceof RoleCapability && $anchorMode === 'BINDING') {
            $parameterKey = trim($anchorKey);

            return $anchorId === null && $parameterKey !== '' && $parameterKey !== '0';
        }

        if ($anchorMode !== 'FIXED') {
            return false;
        }

        if ($anchorId !== null && $anchorId > 0 && $anchorKey === (string) $anchorId) {
            return true;
        }

        return $grant instanceof RoleCapability
            && $anchorId === null
            && $anchorKey === '0'
            && $this->templateAnchorPlaceholderAllowed($grant);
    }

    private function templateAnchorPlaceholderAllowed(RoleCapability $grant): bool
    {
        $template = RoleTemplateCatalog::find((string) $grant->role_code);

        if ($template === null) {
            return false;
        }

        $anchor = AnchorType::tryFrom((string) $grant->anchor_type);

        foreach ($template->grants as $templateGrant) {
            if ($templateGrant->capabilityCode === (string) $grant->capability_code
                && $templateGrant->anchorType === $anchor) {
                return true;
            }
        }

        return false;
    }

    private function anchorAllowed(string $anchorType, CapabilityDefinition $definition): bool
    {
        $anchor = AnchorType::tryFrom($anchorType);

        return $anchor !== null && in_array($anchor, $definition->anchorTypes, true);
    }

    /**
     * @param  array<string, mixed>  $row
     */
    private function capabilityChanged(Capability $current, array $row): bool
    {
        foreach ($row as $key => $value) {
            if ($key === 'version') {
                continue;
            }

            if ($current->getAttribute($key) != $value) {
                return true;
            }
        }

        return false;
    }

    /**
     * @return array{node_type: string, route_key: string, component_key: string, required_read_code: string}
     */
    private function pageCodeOwnedFields(IamPage $page): array
    {
        return [
            'node_type' => (string) $page->node_type,
            'route_key' => (string) $page->route_key,
            'component_key' => (string) $page->component_key,
            'required_read_code' => (string) $page->required_read_code,
        ];
    }

    /**
     * @return array{page_code: string, action_key: string, capability_code: string, label_zh: string, registry_ref: string}
     */
    private function pageActionCodeOwnedFields(IamPageAction $action): array
    {
        return [
            'page_code' => (string) $action->page_code,
            'action_key' => (string) $action->action_key,
            'capability_code' => (string) $action->capability_code,
            'label_zh' => (string) $action->label_zh,
            'registry_ref' => (string) $action->registry_ref,
        ];
    }

    private function pageDisplayName(string $pageCode): string
    {
        return app(RegisteredResourceCatalog::class)->displayNameFor($pageCode) ?? ucwords(str_replace(['-', '/'], ' ', $pageCode));
    }

    /** @param array<string, mixed> $resource */
    private function localizedDefaultPageName(IamPage $page, array $resource): ?string
    {
        $name = (string) $resource['name_zh'];
        $pageCode = (string) $page->page_code;
        $historicalName = ucwords(str_replace(['-', '/'], ' ', $pageCode));

        return $page->origin === IamPage::ORIGIN_CATALOG
            && $resource['menu'] === null
            && in_array($page->name_zh, [$pageCode, $historicalName], true)
            && $page->name_zh !== $name
            ? $name
            : null;
    }

    /**
     * @param  array{create: list<array<string, mixed>>, update: list<array<string, mixed>>, added: list<string>, changed: list<string>, retire: list<string>}  $capabilityPlan
     * @param  array{added: list<string>, changed: list<string>, retire: list<string>}  $pagePlan
     * @param  array{create: list<array{page_code: string, label: string, order: int, icon: string, protected: bool}>, update: list<array{page_code: string, changes: array<string, mixed>}>, added: list<string>, changed: list<string>, retire: list<string>}  $directoryPlan
     * @param  array{added: list<string>, changed: list<string>, retire: list<string>}  $actionPlan
     * @param  array{role_grants: list<RoleCapability>, authority_bindings: list<AuthorityBinding>, role_codes: list<string>, affected_user_ids: list<int>, replayed_user_ids: list<int>}  $reduction
     * @param  array{digest: string, directory_count: int, menu_page_count: int, hidden_page_count: int, published_nodes: int, directories: list<array{page_code: string, label: string, order: int, icon: string}>}  $menuEvidence
     * @param  array<string, mixed>  $preview
     */
    private function printPlan(
        array $capabilityPlan,
        array $pagePlan,
        array $directoryPlan,
        array $actionPlan,
        array $reduction,
        string $digest,
        array $menuEvidence,
        array $preview,
    ): void {
        $this->line('dry-run preview='.json_encode($preview, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        $this->line(sprintf(
            'dry run: capabilities added=%d changed=%d retired=%d; pages added=%d changed=%d retired=%d; directories added=%d changed=%d retired=%d; actions added=%d changed=%d retired=%d; published_nodes=%d; digest=%s; menu_digest=%s',
            count($capabilityPlan['added']),
            count($capabilityPlan['changed']),
            count($capabilityPlan['retire']),
            count($pagePlan['added']),
            count($pagePlan['changed']),
            count($pagePlan['retire']),
            count($directoryPlan['added']),
            count($directoryPlan['changed']),
            count($directoryPlan['retire']),
            count($actionPlan['added']),
            count($actionPlan['changed']),
            count($actionPlan['retire']),
            $menuEvidence['published_nodes'],
            $digest,
            $menuEvidence['digest'],
        ));

        $this->line(sprintf(
            'dry-run directories: added=%d changed=%d retired=%d',
            count($directoryPlan['added']),
            count($directoryPlan['changed']),
            count($directoryPlan['retire']),
        ));
        $this->line(sprintf('dry-run published_nodes=%d', $menuEvidence['published_nodes']));
        $this->line('menu_digest='.$menuEvidence['digest']);

        if ($capabilityPlan['added'] !== []) {
            $this->line('added capabilities: '.implode(', ', $capabilityPlan['added']));
        }
        if ($capabilityPlan['changed'] !== []) {
            $this->line('changed capabilities: '.implode(', ', $capabilityPlan['changed']));
        }
        if ($capabilityPlan['retire'] !== []) {
            $this->line('retired capabilities: '.implode(', ', $capabilityPlan['retire']));
        }
        if ($pagePlan['added'] !== []) {
            $this->line('new pages: '.implode(', ', $pagePlan['added']));
        }
        if ($pagePlan['changed'] !== []) {
            $this->line('changed pages: '.implode(', ', $pagePlan['changed']));
        }
        if ($pagePlan['retire'] !== []) {
            $this->line('retired pages: '.implode(', ', $pagePlan['retire']));
        }
        if ($directoryPlan['added'] !== []) {
            $this->line('new directories: '.implode(', ', $directoryPlan['added']));
        }
        if ($directoryPlan['changed'] !== []) {
            $this->line('changed directories: '.implode(', ', $directoryPlan['changed']));
        }
        if ($directoryPlan['retire'] !== []) {
            $this->line('retired directories: '.implode(', ', $directoryPlan['retire']));
        }
        if ($actionPlan['added'] !== []) {
            $this->line('new page actions: '.implode(', ', $actionPlan['added']));
        }
        if ($actionPlan['changed'] !== []) {
            $this->line('changed page actions: '.implode(', ', $actionPlan['changed']));
        }
        if ($actionPlan['retire'] !== []) {
            $this->line('retired page actions: '.implode(', ', $actionPlan['retire']));
        }

        if ($reduction['role_grants'] !== [] || $reduction['authority_bindings'] !== []) {
            $this->warn(sprintf(
                'security reduction: %d role grant(s) and %d authority binding(s); affected_users=%s replayed_users=%s',
                count($reduction['role_grants']),
                count($reduction['authority_bindings']),
                $reduction['affected_user_ids'] === [] ? '(none)' : implode(', ', array_map('strval', $reduction['affected_user_ids'])),
                $reduction['replayed_user_ids'] === [] ? '(none)' : implode(', ', array_map('strval', $reduction['replayed_user_ids'])),
            ));
            $this->warn(
                'security-reduction affected_roles='
                .($reduction['role_codes'] === [] ? '(none)' : implode(', ', $reduction['role_codes'])),
            );
        }
    }
}
