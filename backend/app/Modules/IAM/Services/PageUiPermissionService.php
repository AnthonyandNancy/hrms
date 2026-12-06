<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

final class PageUiPermissionService
{
    /** @var array<string, list<string>> */
    private const RECOVERY_OPERATIONS = [
        'platform.system-pages' => ['read'],
        'platform.page-ui-permissions' => ['read', 'create', 'update', 'delete'],
        'platform.system-roles' => ['read', 'update'],
    ];

    public function __construct(
        private readonly PageCatalogRepository $pages,
        private readonly CatalogPublicationLock $publicationLock,
        private readonly RolePageService $roles,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
    ) {}

    /** @return array<string, mixed> */
    public function show(string $pageCode): array
    {
        return DB::transaction(fn (): array => $this->detail($this->node($pageCode)));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function preview(string $pageCode, array $data, int $catalogVersion, bool $includeRoleNames = false): array
    {
        return DB::transaction(function () use ($pageCode, $data, $catalogVersion, $includeRoleNames): array {
            $this->assertCatalogVersion($catalogVersion, $catalogVersion);
            $node = $this->node($pageCode);
            $this->assertEditable($node);
            $rows = $this->rows($pageCode);
            $changes = $this->requestedChanges($rows, $data, $pageCode);
            $removed = $this->removedPairs($rows, $changes);
            $roleImpact = $this->roles->uiPermissionImpact($removed, $includeRoleNames);
            $blockers = $this->recoveryBlockers($removed);

            return [
                'target' => ['page_code' => $pageCode, 'name_zh' => (string) $node->name_zh],
                'diff' => ['removed_operations' => $this->operationDetails($rows, $removed)],
                'removed_operations' => $this->operationDetails($rows, $removed),
                'impact_hash' => $this->impactHash($pageCode, $catalogVersion, $changes, $roleImpact['impact_hash']),
                'affected_role_count' => count($roleImpact['role_codes']),
                'affected_roles' => $roleImpact['role_codes'],
                'affected_role_details' => $includeRoleNames ? $roleImpact['role_details'] : [],
                'affected_user_count' => 0,
                'affected_users' => [],
                'scope_delta' => [],
                'field_delta' => [],
                'blockers' => $blockers,
                'allowed' => $blockers === [],
            ];
        });
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function replace(string $pageCode, array $data, int $expectedVersion, ?int $actorId): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $data, $expectedVersion, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $currentVersion = $this->assertCatalogVersion($expectedVersion, (int) ($data['catalog_version'] ?? -1), true);
            $node = $this->node($pageCode, true);
            $this->assertEditable($node);
            $rows = $this->rows($pageCode, true);
            $changes = $this->requestedChanges($rows, $data, $pageCode);
            $removed = $this->removedPairs($rows, $changes);
            $blockers = $this->recoveryBlockers($removed);
            if ($blockers !== []) {
                throw new ConflictException('Recovery administration controls cannot be removed.', [
                    'reason' => 'PROTECTED_UI_PERMISSION_IMMUTABLE', 'blockers' => $blockers,
                ]);
            }

            $roleImpact = $this->roles->uiPermissionImpact($removed, false, true);
            $impactHash = $this->impactHash($pageCode, $currentVersion, $changes, $roleImpact['impact_hash']);
            if (isset($data['impact_hash']) && ! hash_equals($impactHash, (string) $data['impact_hash'])) {
                throw new ConflictException('The UI permission impact changed since it was previewed.', [
                    'reason' => 'UI_PERMISSION_IMPACT_STALE', 'current_impact_hash' => $impactHash,
                ]);
            }
            if ($roleImpact['rows'] !== [] && ! isset($data['impact_hash'])) {
                throw new ConflictException('Removing granted operations requires a fresh impact confirmation.', [
                    'reason' => 'UI_PERMISSION_IMPACT_CONFIRMATION_REQUIRED', 'impact_hash' => $impactHash,
                ]);
            }

            $before = $this->detail($node);
            $changedRows = $rows->filter(fn (IamUiPermission $row): bool => $this->rowChanged($row, $changes[$this->pairKey($row->permission_key, $row->operation_key)]));
            $newRows = array_filter($changes, static fn (array $change): bool => ($change['_create'] ?? false) === true);
            if ($changedRows->isEmpty() && $newRows === []) {
                return [...$before, 'impact_hash' => $impactHash, 'removed_operations' => [], 'revoked_role_count' => 0, 'affected_roles' => []];
            }

            $revocation = $this->roles->revokeUiPermissionPairs($removed, $roleImpact['impact_hash'], $actorId, (string) $data['reason']);
            $version = $this->appendRevision($pageCode, $actorId, (string) $data['reason'], $removed);
            foreach ($newRows as $change) {
                unset($change['_create']);
                IamUiPermission::query()->create([
                    ...$change,
                    'catalog_version' => $version,
                    'updated_at' => $this->clock->now(),
                    'created_at' => $this->clock->now(),
                ]);
            }
            foreach ($changedRows as $row) {
                $row->forceFill([
                    ...$changes[$this->pairKey($row->permission_key, $row->operation_key)],
                    'catalog_version' => $version,
                ])->save();
            }

            $after = $this->detail($node);
            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.ui_permissions.changed',
                aggregateType: 'iam_page',
                aggregateId: $pageCode,
                before: $before,
                after: $after,
                metadata: ['reason' => $data['reason'], 'catalog_version' => $version, 'removed_operations' => $removed, 'impact_hash' => $impactHash],
            );

            return [...$after, 'impact_hash' => $impactHash, 'removed_operations' => $this->operationDetails($rows, $removed),
                'revoked_role_count' => $revocation['revoked_role_count'], 'affected_roles' => $revocation['affected_roles']];
        }));
    }

    /** @return array<string, mixed> */
    public static function snapshotRules(): array
    {
        return [
            'permissions' => ['sometimes', 'array', 'max:256'],
            'permissions.*' => ['required', 'array:permission_key,label,responsibility,sort_order,operations'],
            'permissions.*.permission_key' => ['required', 'string', 'max:120'],
            'permissions.*.label' => ['present', 'nullable', 'string', 'max:160'],
            'permissions.*.responsibility' => ['present', 'nullable', 'string', 'max:255'],
            'permissions.*.sort_order' => ['required', 'integer', 'min:0', 'max:100000'],
            'permissions.*.operations' => ['required', 'array', 'min:1', 'max:256'],
            'permissions.*.operations.*' => ['required', 'array:operation_key,label'],
            'permissions.*.operations.*.operation_key' => ['required', 'string', 'max:64'],
            'permissions.*.operations.*.label' => ['present', 'nullable', 'string', 'max:160'],
            'operations' => ['sometimes', 'array', 'max:256'],
            'operations.*' => ['required', 'array:permission_key,operation_key'],
            'operations.*.permission_key' => ['required', 'string', 'max:120'],
            'operations.*.operation_key' => ['required', 'string', 'max:64'],
        ];
    }

    private function node(string $pageCode, bool $lock = false): IamPage
    {
        $query = IamPage::query()->where('page_code', $pageCode);
        if ($lock) {
            $query->lockForUpdate();
        }
        $node = $query->first();
        if (! $node instanceof IamPage) {
            throw new NotFoundOrForbiddenException;
        }

        return $node;
    }

    private function assertEditable(IamPage $node): void
    {
        if ((string) $node->state === 'RETIRED') {
            throw new ConflictException('Retired nodes are read-only.', ['reason' => 'UI_PERMISSION_NODE_RETIRED']);
        }
    }

    /** @return Collection<int, IamUiPermission> */
    private function rows(string $pageCode, bool $lock = false): Collection
    {
        $query = IamUiPermission::query()->where('page_code', $pageCode)->orderBy('permission_key')->orderBy('operation_key');
        if ($lock) {
            $query->lockForUpdate();
        }

        return $query->get();
    }

    /**
     * @param  Collection<int, IamUiPermission>  $rows
     * @param  array<string, mixed>  $data
     * @return array<string, array<string, mixed>>
     */
    private function requestedChanges(Collection $rows, array $data, string $pageCode): array
    {
        if (array_key_exists('permissions', $data) === array_key_exists('operations', $data)) {
            throw new ValidationException(['permissions' => ['Exactly one complete snapshot is required.']]);
        }
        Validator::make($data, self::snapshotRules())->validate();
        $compiled = [];
        foreach ($this->pages->uiPermissionDefinitions() as $definition) {
            $compiled[$this->pairKey((string) $definition['permission_key'], (string) $definition['operation_key'])] = (string) $definition['page_code'];
        }
        $byPair = $rows->keyBy(fn (IamUiPermission $row): string => $this->pairKey($row->permission_key, $row->operation_key));
        $rowsByPermission = $rows->groupBy(static fn (IamUiPermission $row): string => (string) $row->permission_key);
        $selected = [];
        $metadata = [];
        $customRows = [];
        if (array_key_exists('permissions', $data)) {
            foreach ($data['permissions'] as $index => $permission) {
                $key = trim($permission['permission_key']);
                if (isset($metadata[$key])) {
                    throw new ValidationException(["permissions.{$index}" => ['Duplicate UI permission.']], details: ['reason' => 'DUPLICATE_UI_PERMISSION']);
                }
                $existingForKey = $rowsByPermission->get($key, collect());
                $customPermission = $existingForKey->isNotEmpty()
                    ? $existingForKey->every(static fn (IamUiPermission $row): bool => (string) $row->origin === 'CUSTOM')
                    : $this->isCustomCandidate($key, $compiled, $pageCode, $index);
                if (! $customPermission && ! $rows->contains(fn (IamUiPermission $row): bool => $row->permission_key === $key && isset($compiled[$this->pairKey($row->permission_key, $row->operation_key)]))) {
                    throw new ValidationException(["permissions.{$index}.permission_key" => ['Unknown UI permission for this node.']], details: ['reason' => 'UNKNOWN_UI_PERMISSION']);
                }
                $metadata[$key] = [
                    'label_zh_override' => $permission['label'] === null ? null : trim($permission['label']),
                    'responsibility_zh_override' => $permission['responsibility'] === null ? null : trim($permission['responsibility']),
                    'sort_order_override' => (int) $permission['sort_order'],
                ];
                foreach ($permission['operations'] as $operationIndex => $operation) {
                    $operationKey = trim($operation['operation_key']);
                    $pair = $this->pairKey($key, $operationKey);
                    if ($customPermission) {
                        $this->assertCustomOperation($operationKey, $customRows, $selected, $pair, "permissions.{$index}.operations.{$operationIndex}");
                        if ($byPair->get($pair) === null) {
                            $customRows[$pair] = [
                                'permission_key' => $key,
                                'operation_key' => $operationKey,
                                'page_code' => $pageCode,
                                'origin' => 'CUSTOM',
                                'kind' => 'RESOURCE',
                                'label_zh' => $metadata[$key]['label_zh_override'] ?? $key,
                                'operation_label_zh' => $operation['label'] === null ? $operationKey : trim($operation['label']),
                                'responsibility_zh' => $metadata[$key]['responsibility_zh_override'] ?? '自定义页面业务权限',
                                'sort_order' => (int) $permission['sort_order'],
                                'configured' => true,
                                'source_present' => true,
                                'source_hash' => null,
                            ];
                        }
                        $selected[$pair] = ['operation_label_zh_override' => $operation['label'] === null ? null : trim($operation['label'])];

                        continue;
                    }
                    $this->assertCandidate($pair, $byPair->get($pair), $compiled, $selected, "permissions.{$index}.operations.{$operationIndex}");
                    $selected[$pair] = ['operation_label_zh_override' => $operation['label'] === null ? null : trim($operation['label'])];
                }
            }
        } else {
            foreach ($data['operations'] as $index => $operation) {
                $pair = $this->pairKey(trim($operation['permission_key']), trim($operation['operation_key']));
                $this->assertCandidate($pair, $byPair->get($pair), $compiled, $selected, "operations.{$index}");
                $selected[$pair] = [];
            }
        }
        $changes = [];
        foreach ($customRows as $pair => $row) {
            $changes[$pair] = [...$row, '_create' => true, 'state' => 'ACTIVE'];
        }
        foreach ($rows as $row) {
            $pair = $this->pairKey($row->permission_key, $row->operation_key);
            $configured = isset($selected[$pair]);
            $changes[$pair] = [
                'configured' => $configured,
                'state' => $configured ? 'ACTIVE' : 'RETIRED',
            ];
            if (array_key_exists('permissions', $data)) {
                $changes[$pair] = [...$changes[$pair],
                    'label_zh_override' => $metadata[$row->permission_key]['label_zh_override'] ?? $row->label_zh_override,
                    'responsibility_zh_override' => $metadata[$row->permission_key]['responsibility_zh_override'] ?? $row->responsibility_zh_override,
                    'sort_order_override' => $metadata[$row->permission_key]['sort_order_override'] ?? $row->sort_order_override,
                    'operation_label_zh_override' => $configured ? $selected[$pair]['operation_label_zh_override'] : $row->operation_label_zh_override,
                ];
                if (isset($metadata[$row->permission_key])) {
                    $changes[$pair] = [...$changes[$pair], ...$metadata[$row->permission_key]];
                }
            }
        }

        return $changes;
    }

    /** @param array<string, string> $compiled */
    private function isCustomCandidate(string $key, array $compiled, string $pageCode, int $index): bool
    {
        if (! preg_match('/^[a-z][a-z0-9_.]{2,119}$/', $key) || isset($compiled[$key."\0".'read'])) {
            return false;
        }
        foreach (array_keys($compiled) as $pair) {
            if (str_starts_with($pair, $key."\0")) {
                return false;
            }
        }
        $conflict = IamUiPermission::query()
            ->where('permission_key', $key)
            ->where('page_code', '!=', $pageCode)
            ->exists();
        if ($conflict) {
            throw new ValidationException(["permissions.{$index}.permission_key" => ['Custom permission key already belongs to another node.']], details: ['reason' => 'CUSTOM_PERMISSION_KEY_CONFLICT', 'permission_key' => $key]);
        }

        return true;
    }

    /**
     * @param  array<string, array<string, mixed>>  $customRows
     * @param  array<string, array<string, mixed>>  $selected
     */
    private function assertCustomOperation(string $operationKey, array $customRows, array $selected, string $pair, string $field): void
    {
        if (! preg_match('/^[a-z][a-z0-9_.-]{1,63}$/', $operationKey)) {
            throw new ValidationException([$field.'.operation_key' => ['Custom operation key is invalid.']], details: ['reason' => 'CUSTOM_OPERATION_KEY_REQUIRED', 'operation_key' => $operationKey]);
        }
        if (isset($selected[$pair]) || isset($customRows[$pair])) {
            throw new ValidationException([$field => ['Duplicate UI operation.']], details: ['reason' => 'DUPLICATE_UI_OPERATION']);
        }
    }

    /**
     * @param  array<string, string>  $compiled
     * @param  array<string, array<string, mixed>>  $selected
     */
    private function assertCandidate(string $pair, ?IamUiPermission $row, array $compiled, array $selected, string $field): void
    {
        if (isset($selected[$pair])) {
            throw new ValidationException([$field => ['Duplicate UI operation.']], details: ['reason' => 'DUPLICATE_UI_OPERATION']);
        }
        if ($row === null || ! $row->source_present || ! isset($compiled[$pair]) || $compiled[$pair] !== $row->page_code) {
            throw new ValidationException([$field => ['Unknown or source-retired UI operation.']], details: ['reason' => 'UNKNOWN_UI_OPERATION']);
        }
    }

    /**
     * @param  Collection<int, IamUiPermission>  $rows
     * @param  array<string, array<string, mixed>>  $changes
     * @return list<array{permission_key: string, operation_key: string}>
     */
    private function removedPairs(Collection $rows, array $changes): array
    {
        return $rows->filter(fn (IamUiPermission $row): bool => ($row->configured || $row->state === 'ACTIVE')
            && ! $changes[$this->pairKey($row->permission_key, $row->operation_key)]['configured'])
            ->map(static fn (IamUiPermission $row): array => ['permission_key' => $row->permission_key, 'operation_key' => $row->operation_key])->values()->all();
    }

    /** @param list<array{permission_key: string, operation_key: string}> $pairs
     * @return list<array<string, mixed>>
     */
    public function recoveryBlockers(array $pairs): array
    {
        $blockers = [];
        foreach ($pairs as $pair) {
            if (in_array($pair['operation_key'], self::RECOVERY_OPERATIONS[$pair['permission_key']] ?? [], true)) {
                $blockers[] = ['reason' => 'PROTECTED_UI_PERMISSION_IMMUTABLE', ...$pair];
            }
        }

        return $blockers;
    }

    /** @param array<string, array<string, mixed>> $changes */
    private function impactHash(string $pageCode, int $version, array $changes, string $roleHash): string
    {
        $selected = array_keys(array_filter($changes, static fn (array $change): bool => $change['configured']));
        sort($selected);

        return hash('sha256', json_encode([$pageCode, $version, $selected, $roleHash], JSON_THROW_ON_ERROR));
    }

    /** @param array<string, mixed> $changes */
    private function rowChanged(IamUiPermission $row, array $changes): bool
    {
        foreach ($changes as $field => $value) {
            if ($field === '_create') {
                continue;
            }
            if ($row->getAttribute($field) !== $value) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  Collection<int, IamUiPermission>  $rows
     * @param  list<array{permission_key: string, operation_key: string}>  $pairs
     * @return list<array<string, mixed>>
     */
    private function operationDetails(Collection $rows, array $pairs): array
    {
        $set = array_fill_keys(array_map(fn (array $pair): string => $this->pairKey($pair['permission_key'], $pair['operation_key']), $pairs), true);

        return $rows->filter(fn (IamUiPermission $row): bool => isset($set[$this->pairKey($row->permission_key, $row->operation_key)]))
            ->map(static fn (IamUiPermission $row): array => [
                'permission_key' => $row->permission_key, 'operation_key' => $row->operation_key,
                'label' => $row->label_zh_override ?? $row->label_zh,
                'operation_label' => $row->operation_label_zh_override ?? $row->operation_label_zh,
            ])->values()->all();
    }

    /** @return array<string, mixed> */
    private function detail(IamPage $node): array
    {
        $rows = $this->rows((string) $node->page_code)->sortBy(fn (IamUiPermission $row): string => sprintf('%06d', $row->sort_order_override ?? $row->sort_order).'|'.$row->permission_key.'|'.(($row->state === 'ACTIVE' && $row->configured) ? '0' : '1').'|'.$row->operation_key);
        $usage = RoleUiPermission::query()->whereIn('permission_key', $rows->pluck('permission_key')->unique()->all())->get()
            ->groupBy(fn (RoleUiPermission $row): string => $this->pairKey($row->permission_key, $row->operation_key))
            ->map(static fn ($grants): int => $grants->pluck('role_code')->unique()->count());
        $permissions = [];
        foreach ($rows as $row) {
            $key = $row->permission_key;
            if (! isset($permissions[$key])) {
                $permissions[$key] = ['permission_key' => $key, 'label' => $row->label_zh_override ?? $row->label_zh,
                    'kind' => $row->kind, 'origin' => (string) $row->origin,
                    'responsibility' => $row->responsibility_zh_override ?? $row->responsibility_zh,
                    'sort_order' => $row->sort_order_override ?? $row->sort_order, 'configured' => false, 'operations' => []];
            }
            $permissions[$key]['configured'] = $permissions[$key]['configured'] || (bool) $row->configured;
            $permissions[$key]['operations'][] = ['operation_key' => $row->operation_key, 'label' => $row->operation_label_zh_override ?? $row->operation_label_zh,
                'configured' => (bool) $row->configured, 'publication_state' => $row->state,
                'role_usage_count' => (int) ($usage->get($this->pairKey($key, $row->operation_key)) ?? 0)];
        }
        $type = strtoupper((string) $node->node_type);
        if (! in_array($type, ['DIRECTORY', 'PAGE', 'DETAIL', 'SYSTEM'], true)) {
            $type = $node->detail_of !== null ? 'DETAIL' : ($node->protected ? 'SYSTEM' : 'PAGE');
        }

        return ['page_code' => (string) $node->page_code, 'name_zh' => (string) $node->name_zh, 'node_type' => $type,
            'node_state' => (string) $node->state, 'catalog_version' => $this->pages->catalogVersion(), 'permissions' => array_values($permissions)];
    }

    private function pairKey(string $permissionKey, string $operationKey): string
    {
        return $permissionKey."\0".$operationKey;
    }

    private function assertCatalogVersion(int $expectedVersion, int $catalogVersion, bool $lock = false): int
    {
        $query = IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version');
        if ($lock) {
            $query->lockForUpdate();
        }
        $current = (int) ($query->value('version') ?? 0);
        if ($expectedVersion !== $current || $catalogVersion !== $current) {
            throw new ConflictException('The UI permission catalog changed since it was loaded.', [
                'reason' => 'CATALOG_VERSION_CONFLICT',
                'expected_catalog_version' => $expectedVersion,
                'current_catalog_version' => $current,
            ]);
        }

        return $current;
    }

    /** @param list<array{permission_key: string, operation_key: string}> $removed */
    private function appendRevision(string $pageCode, ?int $actorId, string $reason, array $removed): int
    {
        $now = $this->clock->now();
        $digest = (string) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->orderByDesc('version')->lockForUpdate()->value('registry_digest') ?? '');
        $version = (int) (IamCatalogRevision::query()->orderByDesc('version')->lockForUpdate()->value('version') ?? 0) + 1;
        IamCatalogRevision::query()->where('status', 'PUBLISHED')->update(['status' => 'SUPERSEDED', 'updated_at' => $now]);
        IamCatalogRevision::query()->create(['version' => $version, 'registry_digest' => $digest, 'status' => 'PUBLISHED',
            'actor_user_id' => $actorId, 'diff_json' => ['ui_permissions' => ['page_code' => $pageCode, 'removed_operations' => $removed]],
            'reason' => $reason, 'published_at' => $now]);

        return $version;
    }
}
