<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\Platform\Contracts\MenuOverrideReader;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\AuthorizationSnapshot;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;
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
        MenuOverrideReader $menuOverrides,
        Clock $clock,
        AuditRecorder $audit,
        AuthorizationSnapshot $snapshot,
    ): int {
        /** @var mixed $resources */
        $resources = require __DIR__.'/../../Authorization/registeredResources.generated.php';

        if (! is_array($resources)
            || ! is_array($resources['pages'] ?? null)
            || ! is_array($resources['service_actions'] ?? null)
            || ! is_string($resources['registry_digest'] ?? null)) {
            $this->error('The generated IAM resource contract is missing or malformed.');

            return self::FAILURE;
        }

        $definitions = [];

        foreach ($catalog->all() as $definition) {
            $definitions[$definition->code] = $definition;
        }

        $validationError = $this->validateResources($resources, $definitions);

        if ($validationError !== null) {
            $this->error($validationError);

            return self::FAILURE;
        }

        $dryRun = (bool) $this->option('dry-run');
        $acceptedReduction = (bool) $this->option('accept-security-reduction');
        $reason = trim((string) $this->option('reason'));

        if ($reason === '') {
            $reason = 'CLI iam:sync-catalog';
        }

        $now = $clock->now();
        $existingCapabilities = Capability::query()->get()->keyBy('code');
        $existingPages = IamPage::query()->get()->keyBy('page_code');
        $existingActions = IamPageAction::query()->get()->keyBy(
            static fn (IamPageAction $action): string => $action->page_code.'|'.$action->action_key,
        );
        $unknownReferenceError = $this->unknownReferenceError($definitions, $existingCapabilities);

        if ($unknownReferenceError !== null) {
            $this->error($unknownReferenceError);

            return self::FAILURE;
        }

        $capabilityPlan = $this->capabilityPlan($definitions, $existingCapabilities, $now);
        $pagePlan = $this->pagePlan($resources['pages'], $existingPages);
        $actionPlan = $this->actionPlan($resources['pages'], $existingActions);

        if ($dryRun) {
            $reduction = $this->currentSecurityReduction($definitions, $now, false);
            $this->printPlan($capabilityPlan, $pagePlan, $actionPlan, $reduction, (string) $resources['registry_digest'], true);
            $this->info('iam:sync-catalog dry run completed; zero database writes were made.');

            return self::SUCCESS;
        }

        $result = DB::transaction(function () use (
            $definitions,
            $resources,
            $existingCapabilities,
            $existingPages,
            $existingActions,
            $capabilityPlan,
            $pagePlan,
            $actionPlan,
            $acceptedReduction,
            $reason,
            $now,
            $menuOverrides,
            $audit,
            $snapshot,
        ): array {
            $reduction = $this->currentSecurityReduction($definitions, $now, true);

            if (($reduction['role_grants'] !== [] || $reduction['authority_bindings'] !== [])
                && ! $acceptedReduction) {
                return [
                    'blocked' => true,
                    'role_grants' => count($reduction['role_grants']),
                    'authority_bindings' => count($reduction['authority_bindings']),
                ];
            }

            $firstPublication = ! IamCatalogRevision::query()->where('status', 'PUBLISHED')->exists();
            $nextVersion = (int) (IamCatalogRevision::query()->max('version') ?? 0) + 1;
            $affects = [
                'role_codes' => $reduction['role_codes'],
                'user_ids' => $reduction['user_ids'],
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

            $overrides = [];

            if ($firstPublication) {
                foreach ($menuOverrides->overrides() as $override) {
                    $overrides[(string) $override['page_code']] = $override;
                }
            }

            $pageCodes = [];
            $pageIndex = 0;

            foreach ($resources['pages'] as $pageCode => $resource) {
                $pageCodes[] = (string) $pageCode;
                $page = $existingPages->get((string) $pageCode);
                $override = $overrides[(string) $pageCode] ?? null;
                $pageIndex++;

                if (! $page instanceof IamPage) {
                    IamPage::query()->create([
                        'page_code' => (string) $pageCode,
                        'node_type' => (string) $resource['kind'],
                        'parent_id' => null,
                        'route_key' => (string) $resource['route_key'],
                        'component_key' => (string) $resource['component_key'],
                        'name_zh' => is_array($override) && $override['label'] !== null
                            ? (string) $override['label']
                            : $this->pageDisplayName((string) $pageCode),
                        'icon_key' => null,
                        'sort_order' => is_array($override) ? (int) $override['sort_order'] : $pageIndex,
                        'menu_visible' => is_array($override) ? (bool) $override['visible'] : true,
                        'state' => $firstPublication ? 'ACTIVE' : 'DRAFT',
                        'required_read_code' => (string) $resource['required_read_code'],
                        'detail_of' => null,
                        'protected' => false,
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

                if (is_array($override)) {
                    if ($override['label'] !== null) {
                        $changes['name_zh'] = (string) $override['label'];
                    }
                    $changes['menu_visible'] = (bool) $override['visible'];
                    $changes['sort_order'] = (int) $override['sort_order'];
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

            foreach ($resources['pages'] as $pageCode => $resource) {
                foreach ($resource['actions'] as $actionIndex => $action) {
                    $key = (string) $pageCode.'|'.(string) $action['action_key'];
                    $existing = $existingActions->get($key);
                    $row = [
                        'page_code' => (string) $pageCode,
                        'action_key' => (string) $action['action_key'],
                        'capability_code' => (string) $action['capability_code'],
                        'label_zh' => (string) $action['label'],
                        'sort_order' => $actionIndex + 1,
                        'registry_ref' => (string) $pageCode.'@'.(string) $action['action_key'],
                    ];

                    if (! $existing instanceof IamPageAction) {
                        IamPageAction::query()->create([
                            ...$row,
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

            $replayed = $affects['user_ids'] !== []
                ? $snapshot->replayUsers($affects['user_ids'], 'iam.catalog.security_reduction')
                : 0;

            IamCatalogRevision::query()
                ->where('status', 'PUBLISHED')
                ->update([
                    'status' => 'SUPERSEDED',
                    'updated_at' => $now,
                ]);

            $diff = [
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
                'page_actions' => [
                    'added' => $actionPlan['added'],
                    'changed' => $actionPlan['changed'],
                    'retired' => $actionPlan['retire'],
                ],
                'security_reduction' => [
                    'role_grants' => count($reduction['role_grants']),
                    'authority_bindings' => count($reduction['authority_bindings']),
                    'role_codes' => $affects['role_codes'],
                    'user_ids' => $affects['user_ids'],
                    'replayed_users' => $replayed,
                ],
            ];

            $revision = IamCatalogRevision::query()->create([
                'version' => $nextVersion,
                'registry_digest' => (string) $resources['registry_digest'],
                'status' => 'PUBLISHED',
                'actor_user_id' => null,
                'diff_json' => $diff,
                'reason' => $reason,
                'published_at' => $now,
            ]);

            if ($diff['security_reduction']['role_grants'] > 0
                || $diff['security_reduction']['authority_bindings'] > 0) {
                $audit->record(
                    actorUserId: null,
                    action: 'iam.catalog.security_reduction',
                    aggregateType: 'iam_catalog',
                    aggregateId: (string) $revision->version,
                    metadata: [
                        'reason' => $reason,
                        'role_grants_trimmed' => $diff['security_reduction']['role_grants'],
                        'authority_bindings_trimmed' => $diff['security_reduction']['authority_bindings'],
                        'role_codes' => $affects['role_codes'],
                        'user_ids' => $affects['user_ids'],
                        'replayed_users' => $replayed,
                    ],
                );
            }

            return [
                'blocked' => false,
                'version' => (int) $revision->version,
                'capabilities' => count($definitions),
                'pages' => count($pageCodes),
                'actions' => array_sum(array_map(
                    static fn (array $page): int => count($page['actions']),
                    $resources['pages'],
                )),
                'replayed' => $replayed,
            ];
        });

        if (($result['blocked'] ?? false) === true) {
            $this->error(sprintf(
                'Refusing to publish a security reduction: %d role grant(s) and %d authority binding(s) exceed the new ceiling. Re-run with --accept-security-reduction after review.',
                $result['role_grants'],
                $result['authority_bindings'],
            ));

            return self::FAILURE;
        }

        $this->info(sprintf(
            'Published catalog version %d: %d capabilities, %d pages, %d actions; replayed %d affected user(s).',
            $result['version'],
            $result['capabilities'],
            $result['pages'],
            $result['actions'],
            $result['replayed'],
        ));

        return self::SUCCESS;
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
     * @param  \Illuminate\Support\Collection<string, Capability>  $existing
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
     * @param  \Illuminate\Support\Collection<string, Capability>  $existing
     * @return array{
     *     create: list<array<string, mixed>>,
     *     update: list<array<string, mixed>>,
     *     added: list<string>,
     *     changed: list<string>,
     *     retire: list<string>
     * }
     */
    private function capabilityPlan(array $definitions, $existing, \Carbon\CarbonImmutable $now): array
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
        ];
    }

    /**
     * @param  array<string, mixed>  $pages
     * @param  \Illuminate\Support\Collection<string, IamPage>  $existing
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

            if ($this->pageCodeOwnedFields($current) !== [
                'node_type' => (string) $page['kind'],
                'route_key' => (string) $page['route_key'],
                'component_key' => (string) $page['component_key'],
                'required_read_code' => (string) $page['required_read_code'],
            ]) {
                $changed[] = (string) $pageCode;
            }
        }

        $retire = [];

        foreach ($existing as $code => $page) {
            if (! array_key_exists((string) $code, $pages) && $page->state !== 'RETIRED') {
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
     * @param  \Illuminate\Support\Collection<string, IamPageAction>  $existing
     * @return array{added: list<string>, changed: list<string>, retire: list<string>}
     */
    private function actionPlan(array $pages, $existing): array
    {
        $generated = [];

        foreach ($pages as $pageCode => $page) {
            foreach ((array) $page['actions'] as $action) {
                $generated[(string) $pageCode.'|'.(string) $action['action_key']] = true;
            }
        }

        $added = [];
        $changed = [];

        foreach ($pages as $pageCode => $page) {
            foreach ((array) $page['actions'] as $index => $action) {
                $key = (string) $pageCode.'|'.(string) $action['action_key'];
                $current = $existing->get($key);

                if (! $current instanceof IamPageAction) {
                    $added[] = $key;

                    continue;
                }

                if ($this->pageActionCodeOwnedFields($current) !== [
                    'page_code' => (string) $pageCode,
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'label_zh' => (string) $action['label'],
                    'sort_order' => $index + 1,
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
     * Calculate reductions from current live authority only. Historical
     * snapshots, expired/revoked role assignments, disabled users and stale
     * bindings are never candidates for trimming.
     *
     * @param  array<string, CapabilityDefinition>  $definitions
     * @return array{
     *     role_grants: list<RoleCapability>,
     *     authority_bindings: list<AuthorityBinding>,
     *     role_codes: list<string>,
     *     user_ids: list<int>
     * }
     */
    private function currentSecurityReduction(array $definitions, \Carbon\CarbonImmutable $now, bool $lock): array
    {
        $roleGrants = [];
        $authorityBindings = [];
        $affectedRoleCodes = [];
        $affectedUserIds = [];
        /** @var array<string, array<int, true>> $roleUserIds */
        $roleUserIds = [];

        $users = User::query()
            ->where('status', User::STATUS_ACTIVE)
            ->orderBy('id')
            ->when($lock, static fn ($query) => $query->lockForUpdate())
            ->get();

        foreach ($users as $user) {
            $userId = (int) $user->id;
            $authVersion = (int) $user->auth_version;

            $userRoles = UserRole::query()
                ->where('user_id', $userId)
                ->where('auth_version', $authVersion)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->where('valid_from', '<=', $now)
                ->where(static fn ($query) => $query
                    ->whereNull('valid_to')
                    ->orWhere('valid_to', '>', $now))
                ->whereHas('role', static fn ($query) => $query
                    ->where('status', 'ACTIVE')
                    ->where(static fn ($roleQuery) => $roleQuery
                        ->whereNull('expires_at')
                        ->orWhere('expires_at', '>', $now)))
                ->orderBy('id')
                ->when($lock, static fn ($query) => $query->lockForUpdate())
                ->get();

            foreach ($userRoles as $userRole) {
                $roleUserIds[(string) $userRole->role_code][$userId] = true;
            }

            $bindings = BindingValidity::whereActiveOn(
                AuthorityBinding::query()
                    ->where('principal_id', $userId)
                    ->where('auth_version', $authVersion),
                $now->toDateString(),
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
            }
        }

        $liveRoleCodes = array_keys($roleUserIds);
        sort($liveRoleCodes);

        if ($liveRoleCodes !== []) {
            $grants = RoleCapability::query()
                ->whereIn('role_code', $liveRoleCodes)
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
            }
        }

        $roleCodes = array_keys($affectedRoleCodes);
        sort($roleCodes);
        $userIds = array_keys($affectedUserIds);
        sort($userIds);

        return [
            'role_grants' => $roleGrants,
            'authority_bindings' => $authorityBindings,
            'role_codes' => $roleCodes,
            'user_ids' => $userIds,
        ];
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

        if (! $anchor->requiresAnchorId()) {
            return $anchorId === null && $anchorKey === '0';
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
     * @return array{page_code: string, action_key: string, capability_code: string, label_zh: string, sort_order: int, registry_ref: string}
     */
    private function pageActionCodeOwnedFields(IamPageAction $action): array
    {
        return [
            'page_code' => (string) $action->page_code,
            'action_key' => (string) $action->action_key,
            'capability_code' => (string) $action->capability_code,
            'label_zh' => (string) $action->label_zh,
            'sort_order' => (int) $action->sort_order,
            'registry_ref' => (string) $action->registry_ref,
        ];
    }

    private function pageDisplayName(string $pageCode): string
    {
        return ucwords(str_replace(['-', '/'], ' ', $pageCode));
    }

    /**
     * @param  array{create: list<array<string, mixed>>, update: list<array<string, mixed>>, added: list<string>, changed: list<string>, retire: list<string>}  $capabilityPlan
     * @param  array{added: list<string>, changed: list<string>, retire: list<string>}  $pagePlan
     * @param  array{added: list<string>, changed: list<string>, retire: list<string>}  $actionPlan
     * @param  array{role_grants: list<RoleCapability>, authority_bindings: list<AuthorityBinding>, role_codes: list<string>, user_ids: list<int>}  $reduction
     */
    private function printPlan(array $capabilityPlan, array $pagePlan, array $actionPlan, array $reduction, string $digest, bool $dryRun): void
    {
        $this->line(sprintf(
            ($dryRun ? 'dry run: ' : 'planned publication: ')
            .'capabilities added=%d changed=%d retired=%d; pages added=%d changed=%d retired=%d; actions added=%d changed=%d retired=%d; digest=%s',
            count($capabilityPlan['added']),
            count($capabilityPlan['changed']),
            count($capabilityPlan['retire']),
            count($pagePlan['added']),
            count($pagePlan['changed']),
            count($pagePlan['retire']),
            count($actionPlan['added']),
            count($actionPlan['changed']),
            count($actionPlan['retire']),
            $digest,
        ));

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
                'security reduction: %d role grant(s) and %d authority binding(s) exceed the compiled ceiling; affected roles=%s users=%s',
                count($reduction['role_grants']),
                count($reduction['authority_bindings']),
                $reduction['role_codes'] === [] ? '(none)' : implode(', ', $reduction['role_codes']),
                $reduction['user_ids'] === [] ? '(none)' : implode(', ', array_map('strval', $reduction['user_ids'])),
            ));
        }
    }
}
