<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Shared page-to-permission relation service used by both the page drawer and
 * the permission drawer. Only compiled page actions may be persisted, and the
 * service never grants a capability to a role when a relation is added.
 */
final class PagePermissionService
{
    /** @var list<string> */
    private const ACTION_STATES = ['ACTIVE', 'RETIRED'];

    /** @var list<string> */
    private const ACTION_FIELDS = ['action_key', 'capability_code', 'sort_order', 'state'];

    public function __construct(
        private readonly RegisteredResourceCatalog $registered,
        private readonly CapabilityCatalog $catalog,
        private readonly CapabilityAvailability $availability,
        private readonly AuthorizationMaterializer $materializer,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
        private readonly CatalogPublicationLock $publicationLock,
        private readonly PageCatalogRepository $pageCatalog,
        private readonly AuthenticationContext $authentication,
        private readonly Authorizer $authorizer,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function show(string $pageCode): array
    {
        $page = IamPage::query()->where('page_code', $pageCode)->first();

        if (! $page instanceof IamPage) {
            throw new NotFoundOrForbiddenException;
        }

        return $this->detail($page);
    }

    public function canBindPagePermissions(Principal $principal): bool
    {
        $businessDate = $this->clock->now()->utc()->toDateString();

        return $this->authorizer->permits($principal, 'iam.permission.read', $businessDate)
            && $this->authorizer->allows(
                $principal,
                'iam.page.bind-permission',
                new AnchorRef(AnchorType::COMPANY, null),
                $businessDate,
            ) && $this->pageCatalog->exactRouteState(
                'iam.page.bind-permission',
                'PUT',
                '/v1/system/pages/{pageCode}/permissions',
            )['active'];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function previewMove(array $data): array
    {
        $pageCode = (string) $data['page_code'];
        $page = IamPage::query()->where('page_code', $pageCode)->first();

        if (! $page instanceof IamPage) {
            throw new NotFoundOrForbiddenException;
        }

        $diff = [];
        $blockers = [];
        $roles = [];
        $users = [];
        try {
            $this->assertCatalogVersion($this->expectedCatalogVersion($data), false);
            $this->assertPageVersion($page, (int) $data['expected_version']);
            $resource = $this->relationResource($page, (string) $data['read_capability']);
            $requested = $this->validateActions($data['actions'], $resource);
            $relationImpact = $this->previewRelationChange(
                $page,
                (string) $data['read_capability'],
                $data['actions'],
                (bool) ($data['confirm_remove_orphans'] ?? false),
            );
            $sourceCode = (string) $data['move_from']['page_code'];
            $source = IamPage::query()->where('page_code', $sourceCode)->first();
            $existing = $this->moveRows([$pageCode, $sourceCode], false);
            $move = $this->prepareMove($page, $source, $existing, $requested, $data['move_from']);
            $diff = [
                'actions_added' => $relationImpact['actions_added'] ?? [],
                'actions_removed' => $relationImpact['actions_removed'] ?? [],
                'actions_changed' => $relationImpact['actions_changed'] ?? [],
                'orphaned_capabilities' => $relationImpact['orphaned_capabilities'] ?? [],
                'move' => $move['relations'],
            ];
            $roles = array_values(array_unique([
                ...$move['affected_roles'],
                ...($relationImpact['affected_roles'] ?? []),
            ]));
            $users = array_values(array_unique([
                ...$move['affected_users'],
                ...($relationImpact['affected_users'] ?? []),
            ]));
            sort($roles);
            sort($users);
            foreach ($relationImpact['blockers'] ?? [] as $blocker) {
                $blockers[] = $blocker;
            }
            if ($move['blocker'] !== null) {
                $blockers[] = $move['blocker'];
            }
        } catch (ValidationException|ConflictException $exception) {
            $blockers[] = ['message' => $exception->getMessage(), ...$exception->details()];
        }

        return [
            'target' => ['page_code' => $pageCode, 'version' => (int) $page->version],
            'diff' => $diff === [] ? (object) [] : $diff,
            'scope_delta' => [],
            'field_delta' => [],
            'affected_role_count' => count($roles),
            'affected_user_count' => count($users),
            'affected_roles' => $roles,
            'affected_users' => $users,
            'blockers' => $blockers,
        ];
    }

    /**
     * Validate a proposed page relation change and calculate the same orphan
     * impact used by replace(), without mutating the catalog or authorization.
     *
     * @param  array<int|string, mixed>|null  $actions
     * @return array<string, mixed>
     */
    public function previewRelationChange(IamPage $page, ?string $readCapability, ?array $actions, bool $confirmed): array
    {
        $read = trim($readCapability ?? (string) $page->required_read_code);
        try {
            $resource = $this->relationResource($page, $read);
            if ($actions === null) {
                return [];
            }
            $requested = $this->validateActions($actions, $resource);
        } catch (ValidationException|ConflictException $exception) {
            return ['blockers' => [['message' => $exception->getMessage(), ...$exception->details()]]];
        }

        $existing = IamPageAction::query()->where('page_code', $page->page_code)->orderBy('id')->get()->keyBy('action_key');
        [$orphanCapabilities, $sharedImpact, $affectedRoles, $affectedUsers] = $this->removalImpact(
            $page,
            $existing,
            $requested,
            $read,
        );
        $blockers = [];
        if ($orphanCapabilities !== [] && $affectedRoles !== [] && ! $confirmed) {
            $blockers[] = [
                'reason' => 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED',
                'message' => 'Removing these relations orphans role capability grants; confirm the security reduction.',
                'orphaned_capabilities' => $orphanCapabilities,
                'affected_roles' => $affectedRoles,
                'affected_users' => $affectedUsers,
                'shared_pages' => $sharedImpact,
            ];
        }

        return [
            'blockers' => $blockers,
            'orphaned_capabilities' => $orphanCapabilities,
            'affected_roles' => $affectedRoles,
            'affected_users' => $affectedUsers,
            ...$this->actionDiff($existing, $requested, array_column($resource['actions'], 'action_key')),
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function replace(string $pageCode, array $data, int $expectedVersion, int $actorId): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $data, $expectedVersion, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($this->expectedCatalogVersion($data), true);
            $moveFrom = $data['move_from'] ?? null;
            $pageCodes = $moveFrom === null ? [$pageCode] : [$pageCode, (string) $moveFrom['page_code']];
            $pages = IamPage::query()->whereIn('page_code', $pageCodes)
                ->orderBy('page_code')->lockForUpdate()->get()->keyBy('page_code');
            $page = $pages->get($pageCode);

            if (! $page instanceof IamPage) {
                throw new NotFoundOrForbiddenException;
            }

            $this->assertPageVersion($page, $expectedVersion);

            $readCapability = trim((string) ($data['read_capability'] ?? ''));
            $resource = $this->relationResource($page, $readCapability);
            $requested = $this->validateActions((array) ($data['actions'] ?? []), $resource);
            $rows = $this->moveRows($pageCodes, true);
            $existing = $rows->where('page_code', $pageCode)->keyBy('action_key');
            $move = null;
            $source = null;
            $sourceBefore = null;
            if ($moveFrom !== null) {
                if (! $this->canBindPagePermissions($this->authentication->requirePrincipal())) {
                    throw new AuthorizationException;
                }
                if (! (bool) ($data['confirm_move'] ?? false)) {
                    throw $this->invalidMove('PAGE_ACTION_MOVE_CONFIRMATION_REQUIRED', 'Confirm the ownership move before publishing it.');
                }
                $move = $this->prepareMove($page, $pages->get($moveFrom['page_code']), $rows, $requested, $moveFrom, lockImpact: true);
                if ($move['blocker'] !== null) {
                    throw new ConflictException($move['blocker']['message'], [
                        ...$move['blocker'],
                        'move' => $move['relations'],
                    ]);
                }
                $sourceBefore = $this->detail($move['source']);
            }
            $before = $this->detail($page);
            [$orphanCapabilities, $sharedImpact, $affectedRoleCodes, $affectedUsers] = $this->removalImpact(
                $page,
                $existing,
                $requested,
                $readCapability,
            );
            $confirm = (bool) ($data['confirm_remove_orphans'] ?? false);

            if ($orphanCapabilities !== [] && $affectedRoleCodes !== [] && ! $confirm) {
                throw new ValidationException(
                    ['actions' => ['Removing these relations orphans role capability grants; confirm the security reduction.']],
                    'The given data was invalid.',
                    [
                        'reason' => 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED',
                        'orphaned_capabilities' => $orphanCapabilities,
                        'affected_roles' => $affectedRoleCodes,
                        'affected_users' => $affectedUsers,
                        'shared_pages' => $sharedImpact,
                        'page_version' => (int) $page->version,
                        'catalog_version' => $this->catalogVersion(),
                    ],
                );
            }

            $orphanRemoval = $this->removeOrphans(
                capabilities: $orphanCapabilities,
                roleCodes: $affectedRoleCodes,
                userIds: $affectedUsers,
                confirmed: $confirm,
            );

            $added = [];
            $removed = [];
            $changed = [];
            $compiledActionKeys = array_fill_keys(array_column($resource['actions'], 'action_key'), true);
            foreach ($existing as $actionKey => $row) {
                if (! isset($requested[$actionKey])) {
                    if ($row->state === 'RETIRED' && ! isset($compiledActionKeys[$actionKey])) {
                        continue;
                    }

                    $row->delete();
                    $removed[] = (string) $actionKey;

                    continue;
                }

                $target = $requested[$actionKey];
                $changes = [
                    'capability_code' => $target['capability_code'],
                    'label_zh' => $target['label_zh'],
                    'sort_order' => $target['sort_order'],
                    'state' => $target['state'],
                    'registry_ref' => $target['registry_ref'],
                ];

                if ($this->relationChanged($row, $changes)) {
                    $changes['version'] = (int) $row->version + 1;
                    $row->forceFill($changes)->save();
                    $changed[] = (string) $actionKey;
                }
            }

            foreach ($requested as $actionKey => $target) {
                if ($existing->has($actionKey)) {
                    continue;
                }

                IamPageAction::query()->create([
                    'page_code' => $pageCode,
                    'action_key' => (string) $actionKey,
                    'capability_code' => $target['capability_code'],
                    'label_zh' => $target['label_zh'],
                    'sort_order' => $target['sort_order'],
                    'state' => $target['state'],
                    'registry_ref' => $target['registry_ref'],
                    'version' => 1,
                ]);
                $added[] = (string) $actionKey;
            }

            $page->forceFill([
                'version' => (int) $page->version + 1,
                'updated_by' => $actorId,
            ])->save();

            $moveRelations = [];
            if ($move !== null) {
                $source = $move['source'];
                $sourceRow = $move['source_row'];
                $sourceRow->forceFill(['state' => 'RETIRED', 'version' => (int) $sourceRow->version + 1])->save();
                $source->forceFill(['version' => (int) $source->version + 1, 'updated_by' => $actorId])->save();
                $moveRelations = $move['relations'];
                $moveRelations['source']['page_version'] = (int) $source->version;
                $moveRelations['target']['page_version'] = (int) $page->version;
            }

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: (string) ($data['reason'] ?? 'Replace page permissions '.$pageCode),
                diff: [
                    'action' => 'replace_permissions',
                    'page_code' => $pageCode,
                    'read_capability' => $readCapability,
                    'added_action_keys' => $added,
                    'removed_action_keys' => $removed,
                    'changed_action_keys' => $changed,
                    'shared_impact' => $sharedImpact,
                    'orphan_removal' => $orphanRemoval,
                    ...($moveRelations === [] ? [] : ['move' => $moveRelations]),
                ],
            );

            $after = $this->detail($page->fresh() ?? $page);
            $after['orphan_removal'] = $orphanRemoval;
            $after['shared_capabilities'] = $sharedImpact;
            $after['catalog_version'] = $catalogVersion;
            if ($moveRelations !== []) {
                $after['move'] = $moveRelations;
                $this->audit->record(
                    actorUserId: $actorId,
                    action: 'iam.page.permissions.changed',
                    aggregateType: 'iam_page',
                    aggregateId: (string) $source->page_code,
                    before: $sourceBefore,
                    after: $this->detail($source),
                    metadata: ['reason' => $data['reason'], 'catalog_version' => $catalogVersion, 'move' => $moveRelations],
                );
            }

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.permissions.changed',
                aggregateType: 'iam_page',
                aggregateId: $pageCode,
                before: $before,
                after: $after,
                metadata: [
                    'reason' => $data['reason'] ?? null,
                    'catalog_version' => $catalogVersion,
                    'added_action_keys' => $added,
                    'removed_action_keys' => $removed,
                    'changed_action_keys' => $changed,
                    'orphan_removal' => $orphanRemoval,
                    ...($moveRelations === [] ? [] : ['move' => $moveRelations]),
                ],
            );

            return $after;
        }));
    }

    /**
     * @param  list<string>  $pageCodes
     * @return Collection<int, IamPageAction>
     */
    private function moveRows(array $pageCodes, bool $lock): Collection
    {
        $query = IamPageAction::query()->whereIn('page_code', $pageCodes)
            ->orderBy('page_code')->orderBy('id');

        return ($lock ? $query->lockForUpdate() : $query)->get();
    }

    /**
     * @param  Collection<int, IamPageAction>  $rows
     * @param  array<string, array{capability_code: string, label_zh: string, sort_order: int, state: string, registry_ref: string}>  $requested
     * @param  array<string, mixed>  $move
     * @return array{source: IamPage, source_row: IamPageAction, relations: array<string, array<string, mixed>>, affected_roles: list<string>, affected_users: list<int>, blocker: array<string, mixed>|null}
     */
    private function prepareMove(IamPage $target, ?IamPage $source, Collection $rows, array $requested, array $move, bool $lockImpact = false): array
    {
        $sourceCode = (string) $move['page_code'];
        $targetCode = (string) $target->page_code;
        $sourceKey = (string) $move['action_key'];
        $targetKey = (string) $move['target_action_key'];
        if ($sourceCode === $targetCode) {
            throw $this->invalidMove('PAGE_ACTION_MOVE_SAME_PAGE', 'Choose a different target page.');
        }
        if ($source === null) {
            throw new ConflictException('The source page is unavailable.', [
                'reason' => 'PAGE_ACTION_MOVE_PAGE_NOT_PUBLISHED', 'page_code' => $sourceCode,
            ]);
        }
        $this->assertPageVersion($source, (int) $move['expected_version']);
        $this->relationResource($source, (string) $source->required_read_code);

        $published = array_fill_keys(array_column($this->pageCatalog->publishedPages(), 'page_code'), true);
        foreach ([$sourceCode, $targetCode] as $pageCode) {
            if (! isset($published[$pageCode])) {
                throw new ConflictException('Both pages must have active publication chains.', [
                    'reason' => 'PAGE_ACTION_MOVE_PAGE_NOT_PUBLISHED', 'page_code' => $pageCode,
                ]);
            }
        }

        $sourceRow = $rows->where('page_code', $sourceCode)->firstWhere('action_key', $sourceKey);
        $targetRow = $rows->where('page_code', $targetCode)->firstWhere('action_key', $targetKey);
        if ($sourceRow === null || $sourceRow->state !== 'ACTIVE') {
            throw new ConflictException('The source action relation is no longer active.', [
                'reason' => 'PAGE_ACTION_MOVE_SOURCE_NOT_ACTIVE', 'page_code' => $sourceCode, 'action_key' => $sourceKey,
            ]);
        }

        $sourceCompiled = collect($this->registered->actionsFor($sourceCode))->firstWhere('action_key', $sourceKey);
        $targetCompiled = collect($this->registered->actionsFor($targetCode))->firstWhere('action_key', $targetKey);
        $capability = (string) $sourceRow->capability_code;
        $api = (string) ($sourceCompiled['api'] ?? '');
        if ($api === ''
            || $api !== ($targetCompiled['api'] ?? null)
            || $capability !== ($sourceCompiled['capability_code'] ?? null)
            || $capability !== ($targetCompiled['capability_code'] ?? null)) {
            throw $this->invalidMove('PAGE_ACTION_MOVE_IDENTITY_MISMATCH', 'Both actions must be registered for the same API and capability.');
        }
        if (($requested[$targetKey]['state'] ?? null) !== 'ACTIVE') {
            throw $this->invalidMove('PAGE_ACTION_MOVE_TARGET_REQUIRED', 'Include the target action as active in the proposed actions.');
        }

        $relations = [
            'source' => [
                'page_code' => $sourceCode,
                'action_key' => $sourceKey,
                'capability_code' => $capability,
                'api' => $api,
                'page_version' => (int) $source->version,
                'from_state' => 'ACTIVE',
                'to_state' => 'RETIRED',
            ],
            'target' => [
                'page_code' => $targetCode,
                'action_key' => $targetKey,
                'capability_code' => $capability,
                'api' => $api,
                'page_version' => (int) $target->version,
                'from_state' => $targetRow?->state,
                'to_state' => 'ACTIVE',
            ],
        ];

        return [
            'source' => $source,
            'source_row' => $sourceRow,
            'relations' => $relations,
            ...$this->moveRoleImpact($relations['source'], $targetCode, $requested, $published, $lockImpact),
        ];
    }

    /**
     * @param  array<string, mixed>  $source
     * @param  array<string, array{capability_code: string, label_zh: string, sort_order: int, state: string, registry_ref: string}>  $requested
     * @param  array<string, true>  $published
     * @return array{affected_roles: list<string>, affected_users: list<int>, blocker: array<string, mixed>|null}
     */
    private function moveRoleImpact(array $source, string $targetCode, array $requested, array $published, bool $lockImpact): array
    {
        $activeRows = IamPageAction::query()->whereIn('page_code', array_keys($published))
            ->where('state', 'ACTIVE')->get()->groupBy('page_code');
        $before = [];
        $after = [];
        foreach ($this->registered->pages() as $page) {
            $pageCode = $page['page_code'];
            if (! isset($published[$pageCode])) {
                continue;
            }
            $rows = $activeRows->get($pageCode)?->keyBy('action_key');
            foreach ($page['actions'] as $action) {
                $key = $action['action_key'];
                $capability = $action['capability_code'];
                $api = $action['api'];
                $active = $rows?->get($key)?->capability_code === $capability;
                if ($active) {
                    $before[$capability][$api][$pageCode] = true;
                }

                $activeAfter = match ($pageCode) {
                    $targetCode => ($requested[$key]['state'] ?? null) === 'ACTIVE',
                    $source['page_code'] => $active && $key !== $source['action_key'],
                    default => $active,
                };
                if ($activeAfter) {
                    $after[$capability][$api][$pageCode] = true;
                }
            }
        }

        $affectedRoles = [];
        $orphanedRoles = [];
        $orphanedCapabilities = [];
        foreach (array_unique([...array_keys($before), ...array_keys($after)]) as $capability) {
            $beforeApis = $before[$capability] ?? [];
            $afterApis = $after[$capability] ?? [];
            $changedApis = array_filter(array_unique([...array_keys($beforeApis), ...array_keys($afterApis)]),
                static fn (string $api): bool => ($beforeApis[$api] ?? []) !== ($afterApis[$api] ?? []));
            if ($changedApis === []) {
                continue;
            }

            $roleGrants = RoleCapability::query()->where('capability_code', $capability)->orderBy('role_code');
            // The idempotency lookup can establish a snapshot before acquisition of the publication lock.
            $roleCodes = ($lockImpact ? $roleGrants->lockForUpdate() : $roleGrants)->pluck('role_code')->unique();
            $pagesByRole = RolePage::query()->whereIn('role_code', $roleCodes)->orderBy('role_code')->orderBy('page_code');
            $rolePages = ($lockImpact ? $pagesByRole->lockForUpdate() : $pagesByRole)->get()->groupBy('role_code');

            foreach ($changedApis as $api) {
                $apiParts = preg_split('/\s+/', $api, 2);
                $serviceOwnsApi = is_array($apiParts) && count($apiParts) === 2
                    && $this->registered->ownershipFor($apiParts[0], $apiParts[1], $capability)['service_only'];
                foreach ($rolePages as $roleCode => $pages) {
                    $granted = array_fill_keys($pages->pluck('page_code')->all(), true);
                    $oldOwners = array_intersect_key($beforeApis[$api] ?? [], $granted);
                    $newOwners = array_intersect_key($afterApis[$api] ?? [], $granted);
                    if ($oldOwners !== $newOwners) {
                        $affectedRoles[$roleCode] = true;
                    }
                    if ($oldOwners !== [] && $newOwners === [] && ! $serviceOwnsApi) {
                        $orphanedRoles[$roleCode] = true;
                        $orphanedCapabilities[$capability] = true;
                    }
                }
            }
        }

        $affected = array_keys($affectedRoles);
        $orphaned = array_keys($orphanedRoles);
        $capabilities = array_keys($orphanedCapabilities);
        sort($affected);
        sort($orphaned);
        sort($capabilities);

        return [
            'affected_roles' => $affected,
            'affected_users' => $this->activeUserIdsForRoles($affected),
            'blocker' => $orphaned === [] ? null : [
                'reason' => 'PAGE_ACTION_MOVE_ORPHANS_ROLE',
                'message' => 'Update the affected role grants before moving these relations.',
                'orphaned_capabilities' => $capabilities,
                'affected_roles' => $orphaned,
                'affected_users' => $this->activeUserIdsForRoles($orphaned),
            ],
        ];
    }

    private function invalidMove(string $reason, string $message): ValidationException
    {
        return new ValidationException(['move_from' => [$message]], $message, ['reason' => $reason]);
    }

    /**
     * @param  Collection<string, IamPageAction>  $existing
     * @param  array<string, array{capability_code: string, label_zh: string, sort_order: int, state: string, registry_ref: string}>  $requested
     * @param  list<string>  $compiledActionKeys
     * @return array{actions_added: list<string>, actions_removed: list<string>, actions_changed: list<string>}
     */
    private function actionDiff(Collection $existing, array $requested, array $compiledActionKeys): array
    {
        $removed = [];
        $changed = [];
        foreach ($existing as $key => $action) {
            if (! isset($requested[$key])) {
                if ($action->state !== 'RETIRED' || in_array($key, $compiledActionKeys, true)) {
                    $removed[] = (string) $key;
                }
            } elseif ($this->relationChanged($action, $requested[$key])) {
                $changed[] = (string) $key;
            }
        }

        return [
            'actions_added' => array_values(array_diff(array_keys($requested), $existing->keys()->all())),
            'actions_removed' => $removed,
            'actions_changed' => $changed,
        ];
    }

    /** @return array<string, mixed> */
    private function relationResource(IamPage $page, string $readCapability): array
    {
        $pageCode = (string) $page->page_code;
        $resource = $this->registered->find($pageCode);

        if ($resource === null) {
            throw new ConflictException(
                'The page is no longer present in the compiled resource contract.',
                ['reason' => 'PAGE_RESOURCE_UNREGISTERED', 'page_code' => $pageCode],
            );
        }

        if ((string) $page->node_type === 'DIRECTORY') {
            throw new ValidationException(
                ['page_code' => ['Directory nodes do not own page read or action permissions.']],
                'The given data was invalid.',
                ['reason' => 'PAGE_PERMISSIONS_NOT_APPLICABLE'],
            );
        }

        if ($readCapability !== (string) $page->required_read_code) {
            throw new ValidationException(
                ['read_capability' => ['The compiled page read capability is immutable.']],
                'The given data was invalid.',
                [
                    'reason' => 'PAGE_READ_CAPABILITY_IMMUTABLE',
                    'expected_read_capability' => $page->required_read_code,
                ],
            );
        }

        if ($readCapability !== 'public'
            && $readCapability !== ''
            && ! $this->availability->isActive($readCapability)) {
            throw new ConflictException(
                'The compiled page read capability is not active.',
                [
                    'reason' => 'PAGE_READ_CAPABILITY_NOT_ACTIVE',
                    'capability' => $readCapability,
                ],
            );
        }

        return $resource;
    }

    /**
     * @return array<string, mixed>
     */
    private function detail(IamPage $page): array
    {
        $pageCode = (string) $page->page_code;
        $resource = $this->registered->find($pageCode);
        $compiled = [];

        if ($resource !== null) {
            foreach ($resource['actions'] as $action) {
                $compiled[(string) $action['action_key']] = $action;
            }
        }

        $rows = IamPageAction::query()
            ->where('page_code', $pageCode)
            ->orderBy('sort_order')
            ->orderBy('action_key')
            ->get();
        $selected = [];
        $actions = [];

        foreach ($rows as $row) {
            $selected[(string) $row->action_key] = true;
            $actions[] = $this->actionRow($row, $compiled[(string) $row->action_key] ?? null);
        }

        $available = [];
        foreach ($compiled as $actionKey => $action) {
            $capability = $this->capabilitySummary((string) $action['capability_code']);
            $available[] = [
                'action_key' => (string) $actionKey,
                'capability_code' => (string) $action['capability_code'],
                'label' => (string) ($action['label'] ?? ''),
                'api' => (string) ($action['api'] ?? ''),
                'selected' => isset($selected[(string) $actionKey]),
                'allowed' => ($capability['state'] ?? null) === 'ACTIVE',
                'capability' => $capability,
            ];
        }

        $impact = $this->pageImpact($page);

        return [
            'page' => $this->pageSummary($page),
            'read_capability' => $this->capabilitySummary((string) ($page->required_read_code ?? '')),
            'actions' => $actions,
            'available_actions' => $available,
            'impact' => $impact,
            'shared_page_count' => $impact['shared_page_count'],
            'shared_capabilities' => $impact['shared_capabilities'],
            'catalog_version' => $this->catalogVersion(),
            'version' => (int) $page->version,
        ];
    }

    /**
     * @param  array<string, mixed>  $resource
     * @param  array<int|string, mixed>  $rawActions
     * @return array<string, array{capability_code: string, label_zh: string, sort_order: int, state: string, registry_ref: string}>
     */
    private function validateActions(array $rawActions, array $resource): array
    {
        $compiled = [];
        foreach ($resource['actions'] as $action) {
            $compiled[(string) $action['action_key']] = $action;
        }

        $requested = [];
        foreach (array_values($rawActions) as $index => $row) {
            if (! is_array($row)) {
                throw new ValidationException(
                    ["actions.{$index}" => ['Each page action must be an object.']],
                    'The given data was invalid.',
                    ['reason' => 'PAGE_ACTION_INVALID'],
                );
            }

            foreach (array_keys($row) as $field) {
                if (! in_array((string) $field, self::ACTION_FIELDS, true)) {
                    throw new ValidationException(
                        ["actions.{$index}.{$field}" => ['Page action API, method, route and label are code-owned.']],
                        'The given data was invalid.',
                        ['reason' => 'ACTION_IDENTITY_IMMUTABLE', 'field' => (string) $field],
                    );
                }
            }

            $actionKey = trim((string) ($row['action_key'] ?? ''));
            if ($actionKey === '' || ! isset($compiled[$actionKey])) {
                throw new ValidationException(
                    ["actions.{$index}.action_key" => ['The action key is not present in the compiled page contract.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_PAGE_ACTION', 'action_key' => $actionKey],
                );
            }
            if (isset($requested[$actionKey])) {
                throw new ValidationException(
                    ["actions.{$index}.action_key" => ['The same page action may appear only once.']],
                    'The given data was invalid.',
                    ['reason' => 'DUPLICATE_PAGE_ACTION', 'action_key' => $actionKey],
                );
            }

            $compiledAction = $compiled[$actionKey];
            $capabilityCode = (string) ($row['capability_code'] ?? '');
            $expectedCapability = (string) ($compiledAction['capability_code'] ?? '');
            if ($capabilityCode !== $expectedCapability) {
                throw new ValidationException(
                    ["actions.{$index}.capability_code" => ['The capability is not the compiled capability for this action.']],
                    'The given data was invalid.',
                    [
                        'reason' => 'ACTION_CAPABILITY_NOT_ALLOWED',
                        'action_key' => $actionKey,
                        'expected_capability' => $expectedCapability,
                    ],
                );
            }

            $state = strtoupper(trim((string) ($row['state'] ?? 'ACTIVE')));
            if (! in_array($state, self::ACTION_STATES, true)) {
                throw new ValidationException(
                    ["actions.{$index}.state" => ['Action relation state must be ACTIVE or RETIRED.']],
                    'The given data was invalid.',
                    ['reason' => 'PAGE_ACTION_STATE_INVALID'],
                );
            }

            if ($state === 'ACTIVE' && ! $this->availability->isActive($expectedCapability)) {
                throw new ValidationException(
                    ["actions.{$index}.capability_code" => ['The compiled action capability is not active.']],
                    'The given data was invalid.',
                    ['reason' => 'PAGE_ACTION_CAPABILITY_NOT_ACTIVE', 'capability' => $expectedCapability],
                );
            }

            $sortOrder = array_key_exists('sort_order', $row)
                ? (int) $row['sort_order']
                : ($index + 1) * 10;

            if ($sortOrder < 0 || $sortOrder > 100000) {
                throw new ValidationException(
                    ["actions.{$index}.sort_order" => ['Sort order must be between 0 and 100000.']],
                    'The given data was invalid.',
                    ['reason' => 'PAGE_ACTION_SORT_INVALID'],
                );
            }

            $requested[$actionKey] = [
                'capability_code' => $expectedCapability,
                'label_zh' => (string) ($compiledAction['label'] ?? $actionKey),
                'sort_order' => $sortOrder,
                'state' => $state,
                'registry_ref' => (string) $resource['page_code'].'@'.$actionKey,
            ];
        }

        return $requested;
    }

    /**
     * @param  array<string, array{capability_code: string, label_zh: string, sort_order: int, state: string, registry_ref: string}>  $requested
     * @return array{0: list<string>, 1: list<array<string, mixed>>, 2: list<string>, 3: list<int>}
     */
    private function removalImpact(IamPage $page, mixed $existing, array $requested, string $readCapability): array
    {
        $remaining = [];
        foreach ($requested as $row) {
            if ((string) $row['state'] === 'ACTIVE') {
                $remaining[(string) $row['capability_code']] = true;
            }
        }

        $candidates = [];
        foreach ($existing as $row) {
            $capability = (string) $row->capability_code;
            if ((string) $row->state === 'ACTIVE' && ! isset($remaining[$capability])) {
                $candidates[$capability] = true;
            }
        }

        $serviceOwned = $this->serviceOwnedCapabilities();
        $pageOwned = $this->pageOwnedCapabilities();
        $orphanCapabilities = [];
        $sharedImpact = [];

        foreach (array_keys($candidates) as $capability) {
            $otherPages = IamPageAction::query()
                ->where('capability_code', $capability)
                ->where('page_code', '!=', (string) $page->page_code)
                ->where('state', 'ACTIVE')
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $value): string => (string) $value)
                ->all();
            $readPages = IamPage::query()
                ->where('required_read_code', $capability)
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $value): string => (string) $value)
                ->all();
            $readUse = in_array($readCapability, [$capability], true) || $readPages !== [];
            $isServiceOwned = isset($serviceOwned[$capability]);
            $usedElsewhere = $otherPages !== [] || $readUse || $isServiceOwned;

            $sharedImpact[] = [
                'capability_code' => $capability,
                'page_codes' => $otherPages,
                'read_use' => $readUse,
                'service_owned' => $isServiceOwned,
                'orphan' => ! $usedElsewhere,
            ];

            if (! $usedElsewhere) {
                $orphanCapabilities[] = $capability;
            }
        }

        sort($orphanCapabilities);
        $roleCodes = $orphanCapabilities === []
            ? []
            : RoleCapability::query()
                ->whereIn('capability_code', $orphanCapabilities)
                ->distinct()
                ->orderBy('role_code')
                ->pluck('role_code')
                ->map(static fn (mixed $value): string => (string) $value)
                ->all();

        return [$orphanCapabilities, $sharedImpact, $roleCodes, $this->activeUserIdsForRoles($roleCodes)];
    }

    /** @param list<string> $roleCodes
     * @return list<int>
     */
    private function activeUserIdsForRoles(array $roleCodes): array
    {
        $utcDate = $this->clock->now()->utc()->toDateString();

        return $roleCodes === []
            ? []
            : BindingValidity::whereActiveOn(
                UserRole::query()
                    ->whereIn('role_code', $roleCodes)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->whereHas('user', static fn ($query) => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                    ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                        $query->where('status', 'ACTIVE'),
                        $utcDate,
                    )),
                $utcDate,
            )
                ->distinct()
                ->orderBy('user_id')
                ->pluck('user_id')
                ->map(static fn (mixed $value): int => (int) $value)
                ->all();

    }

    /**
     * @param  list<string>  $capabilities
     * @param  list<string>  $roleCodes
     * @param  list<int>  $userIds
     * @return array<string, mixed>
     */
    private function removeOrphans(array $capabilities, array $roleCodes, array $userIds, bool $confirmed): array
    {
        $result = [
            'capabilities' => $capabilities,
            'role_count' => count($roleCodes),
            'role_codes' => $roleCodes,
            'user_count' => count($userIds),
            'user_ids' => $userIds,
            'role_grants_deleted' => 0,
            'authority_bindings_deleted' => 0,
            'users_rebuilt' => 0,
            'confirmed' => $confirmed,
        ];

        if (! $confirmed || $capabilities === [] || $roleCodes === []) {
            return $result;
        }

        // Role lifecycle commands lock the role before touching its grants.
        $affectedRoles = Role::query()
            ->whereIn('code', $roleCodes)
            ->orderBy('code')
            ->lockForUpdate()
            ->get()
            ->keyBy('code');

        $deletedGrants = RoleCapability::query()
            ->whereIn('capability_code', $capabilities)
            ->whereIn('role_code', $roleCodes)
            ->orderBy('role_code')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        if ($deletedGrants->isEmpty()) {
            return $result;
        }

        $deletedRoleCodes = $deletedGrants
            ->pluck('role_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->unique()
            ->sort()
            ->values()
            ->all();
        foreach ($affectedRoles->only($deletedRoleCodes) as $role) {
            $role->forceFill([
                'version' => (int) $role->version + 1,
                'updated_at' => $this->clock->now(),
            ])->save();
        }

        $result['role_count'] = count($deletedRoleCodes);
        $result['role_codes'] = $deletedRoleCodes;
        $result['role_grants_deleted'] = RoleCapability::query()
            ->whereKey($deletedGrants->modelKeys())
            ->delete();

        // Role-derived authority is owned by AuthorizationMaterializer. Rebuild
        // only currently effective users from current role definitions so a
        // capability still granted by another role survives this cleanup.
        foreach ($userIds as $userId) {
            $user = User::query()->whereKey($userId)->first();

            if ($user instanceof User) {
                $this->materializer->rebuildForUser($user, 'iam.page.permissions.orphans.removed');
                $result['users_rebuilt']++;
            }
        }

        return $result;
    }

    /**
     * @param  array<string, mixed>  $changes
     */
    private function relationChanged(IamPageAction $row, array $changes): bool
    {
        foreach ($changes as $field => $value) {
            if ((string) $row->getAttribute($field) !== (string) $value) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>|null  $compiled
     * @return array<string, mixed>
     */
    private function actionRow(IamPageAction $row, ?array $compiled): array
    {
        $capability = $this->capabilitySummary((string) $row->capability_code);
        $otherPages = IamPageAction::query()
            ->where('capability_code', (string) $row->capability_code)
            ->where('page_code', '!=', (string) $row->page_code)
            ->where('state', 'ACTIVE')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();

        return [
            'action_key' => (string) $row->action_key,
            'capability_code' => (string) $row->capability_code,
            'label_zh' => (string) $row->label_zh,
            'label' => (string) $row->label_zh,
            'api' => $compiled !== null ? (string) ($compiled['api'] ?? '') : '',
            'sort_order' => (int) $row->sort_order,
            'state' => (string) $row->state,
            'registry_ref' => (string) $row->registry_ref,
            'version' => (int) $row->version,
            'capability' => $capability,
            'shared_page_codes' => $otherPages,
            'shared_page_count' => count($otherPages),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function capabilitySummary(string $code): array
    {
        $capability = $code === '' ? null : Capability::query()->whereKey($code)->first();
        $definition = $code === '' ? null : $this->catalog->find($code);

        $nameZh = $capability instanceof Capability ? $capability->name_zh : null;
        if ($nameZh === null || $nameZh === '') {
            $nameZh = $definition instanceof CapabilityDefinition && $definition->nameZh !== null
                ? $definition->nameZh
                : $code;
        }
        $risk = $capability instanceof Capability
            ? $capability->risk
            : ($definition instanceof CapabilityDefinition ? $definition->risk : null);
        $fieldProfileMax = $capability instanceof Capability
            ? $capability->field_profile_max
            : ($definition instanceof CapabilityDefinition ? $definition->fieldProfileMax->value : null);

        return [
            'code' => $code,
            'name_zh' => $nameZh,
            'exists' => $capability instanceof Capability,
            'state' => $capability instanceof Capability ? (string) $capability->state : 'UNKNOWN',
            'risk' => $risk,
            'field_profile_max' => $fieldProfileMax,
            'protected' => (bool) ($capability instanceof Capability
                ? $capability->protected
                : ($definition instanceof CapabilityDefinition && $definition->protected)),
            'implemented' => $definition instanceof CapabilityDefinition,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function pageSummary(IamPage $page): array
    {
        $resource = $this->registered->find((string) $page->page_code);

        return [
            'id' => (int) $page->id,
            'page_code' => (string) $page->page_code,
            'name_zh' => (string) $page->name_zh,
            'node_type' => (string) $page->node_type,
            'route_key' => $page->route_key,
            'path' => $resource !== null ? (string) $resource['path'] : null,
            'component_key' => $page->component_key,
            'required_read_code' => $page->required_read_code,
            'state' => (string) $page->state,
            'protected' => (bool) $page->protected,
            'version' => (int) $page->version,
            'catalog_version' => $this->catalogVersion(),
            'updated_by' => $page->updated_by === null ? null : (int) $page->updated_by,
            'updated_at' => $page->updated_at?->utc()->toIso8601ZuluString(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function pageImpact(IamPage $page): array
    {
        $pageCode = (string) $page->page_code;
        $roleCodes = RolePage::query()
            ->where('page_code', $pageCode)
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $utcDate = $this->clock->now()->utc()->toDateString();
        $userIds = $roleCodes === []
            ? []
            : BindingValidity::whereActiveOn(
                UserRole::query()
                    ->whereIn('role_code', $roleCodes)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->whereHas('user', static fn ($query) => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                    ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                        $query->where('status', 'ACTIVE'),
                        $utcDate,
                    )),
                $utcDate,
            )
                ->distinct()
                ->orderBy('user_id')
                ->pluck('user_id')
                ->map(static fn (mixed $value): int => (int) $value)
                ->all();

        $capabilities = IamPageAction::query()
            ->where('page_code', $pageCode)
            ->where('state', 'ACTIVE')
            ->distinct()
            ->orderBy('capability_code')
            ->pluck('capability_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $serviceOwned = $this->serviceOwnedCapabilities();
        $sharedCapabilities = [];
        $sharedPages = [];

        foreach ($capabilities as $capability) {
            $otherPages = IamPageAction::query()
                ->where('capability_code', $capability)
                ->where('page_code', '!=', $pageCode)
                ->where('state', 'ACTIVE')
                ->orderBy('page_code')
                ->pluck('page_code')
                ->map(static fn (mixed $value): string => (string) $value)
                ->all();
            $isServiceOwned = isset($serviceOwned[$capability]);

            if ($otherPages === [] && ! $isServiceOwned) {
                continue;
            }

            foreach ($otherPages as $otherPage) {
                $sharedPages[$otherPage] = true;
            }

            $sharedCapabilities[] = [
                'capability_code' => $capability,
                'page_codes' => $otherPages,
                'service_owned' => $isServiceOwned,
                'shared_page_count' => count($otherPages),
            ];
        }

        $compiledKeys = [];
        $resource = $this->registered->find($pageCode);
        foreach ($resource['actions'] ?? [] as $action) {
            $compiledKeys[(string) $action['action_key']] = true;
        }
        $missingCompiledActions = [];
        foreach (IamPageAction::query()->where('page_code', $pageCode)->get() as $action) {
            if (! isset($compiledKeys[(string) $action->action_key])) {
                $missingCompiledActions[] = (string) $action->action_key;
            }
        }

        return [
            'role_count' => count($roleCodes),
            'role_codes' => $roleCodes,
            'user_count' => count($userIds),
            'user_ids' => $userIds,
            'shared_page_count' => count($sharedPages),
            'shared_page_codes' => array_keys($sharedPages),
            'shared_capabilities' => $sharedCapabilities,
            'dependency_count' => count($missingCompiledActions),
            'unregistered_action_keys' => $missingCompiledActions,
            'role_pages_retained' => true,
        ];
    }

    /**
     * Capabilities that are used by compiled page actions or page reads.
     *
     * @return array<string, true>
     */
    private function pageOwnedCapabilities(): array
    {
        $owned = [];

        foreach ($this->registered->pages() as $page) {
            $read = (string) ($page['required_read_code'] ?? '');
            if ($read !== '' && $read !== 'public') {
                $owned[$read] = true;
            }

            foreach ($page['actions'] as $action) {
                $capability = (string) ($action['capability_code'] ?? '');
                if ($capability !== '') {
                    $owned[$capability] = true;
                }
            }
        }

        return $owned;
    }

    /**
     * Capabilities with a real service-only operation in the compiled contract.
     *
     * @return array<string, true>
     */
    private function serviceOwnedCapabilities(): array
    {
        $owned = [];

        foreach ($this->registered->serviceActions() as $action) {
            foreach (preg_split('/\s*,\s*/', (string) ($action['capability_code'] ?? '')) ?: [] as $capability) {
                if ($capability !== '') {
                    $owned[$capability] = true;
                }
            }
        }

        foreach ($this->registered->serviceApis() as $api) {
            foreach ($api['capability_codes'] as $capability) {
                $owned[(string) $capability] = true;
            }
        }

        return $owned;
    }

    private function assertPageVersion(IamPage $page, int $expectedVersion): void
    {
        if ((int) $page->version !== $expectedVersion) {
            throw new ConflictException(
                'The page changed since it was loaded.',
                [
                    'reason' => 'PAGE_VERSION_CONFLICT',
                    'page_code' => (string) $page->page_code,
                    'expected_version' => $expectedVersion,
                    'current_version' => (int) $page->version,
                ],
            );
        }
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
            throw new ConflictException(
                'The IAM catalog changed since it was loaded.',
                [
                    'reason' => 'CATALOG_VERSION_CONFLICT',
                    'expected_catalog_version' => $expected,
                    'current_catalog_version' => $current,
                ],
            );
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function expectedCatalogVersion(array $data): ?int
    {
        return array_key_exists('catalog_version', $data) ? (int) $data['catalog_version'] : null;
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

        try {
            IamCatalogRevision::query()->create([
                'version' => $version,
                'registry_digest' => $registryDigest,
                'status' => 'PUBLISHED',
                'actor_user_id' => $actorId,
                'diff_json' => $diff,
                'reason' => mb_substr(trim($reason), 0, 255),
                'published_at' => $now,
            ]);
        } catch (QueryException $exception) {
            if (str_contains($exception->getMessage(), 'iam_catalog_revisions_version_unique')
                || str_contains($exception->getMessage(), 'UNIQUE constraint failed: iam_catalog_revisions.version')) {
                throw new ConflictException(
                    'The IAM catalog changed since it was loaded.',
                    ['reason' => 'CATALOG_VERSION_CONFLICT', 'current_catalog_version' => $this->catalogVersion()],
                );
            }

            throw $exception;
        }

        return $version;
    }
}
