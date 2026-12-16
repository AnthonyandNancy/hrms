<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Code-owned capability semantics with database-published presentation and
 * lifecycle state. The service can never invent a capability, API, action,
 * anchor or field ceiling; it only selects and annotates compiled definitions.
 */
final class PermissionAdminService
{
    /** @var list<string> */
    public const STATES = ['DRAFT', 'ACTIVE', 'DISABLED', 'RETIRED'];

    /** @var list<string> */
    public const RISKS = ['low', 'medium', 'high', 'critical'];

    /** @var list<string> */
    private const IDENTITY_FIELDS = [
        'code',
        'resource',
        'actions',
        'actions_json',
        'anchor_types',
        'anchor_types_json',
        'field_profile_max',
        'risk',
        'sod_group',
        'description',
        'registry_ref',
        'api',
        'apis',
        'method',
        'path',
        'route',
        'protected',
        'version',
    ];

    /** @var list<string> */
    private const CREATE_IDENTITY_FIELDS = [
        'resource',
        'actions',
        'actions_json',
        'anchor_types',
        'anchor_types_json',
        'field_profile_max',
        'risk',
        'sod_group',
        'description',
        'registry_ref',
        'api',
        'apis',
        'method',
        'path',
        'route',
        'protected',
        'version',
    ];

    /** @var array<string, string> */
    public const SORT_FIELDS = [
        'code' => 'code',
        'name' => 'name_zh',
        'name_zh' => 'name_zh',
        'module' => 'module_code',
        'module_code' => 'module_code',
        'state' => 'state',
        'status' => 'state',
        'risk' => 'risk',
        'role_count' => 'role_count',
        'user_count' => 'user_count',
        'version' => 'version',
    ];

    public function __construct(
        private readonly CapabilityCatalog $catalog,
        private readonly RegisteredResourceCatalog $registered,
        private readonly AuditRecorder $audit,
        private readonly Clock $clock,
        private readonly CatalogPublicationLock $publicationLock,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{
     *     items: list<array<string, mixed>>,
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
        $catalogVersion = $this->catalogVersion();
        $capabilities = Capability::query()->orderBy('code')->get();
        $context = $this->context();
        $rows = $capabilities
            ->map(fn (Capability $capability): array => $this->row($capability, $context, $catalogVersion))
            ->all();

        $filtered = array_values(array_filter(
            $rows,
            fn (array $row): bool => $this->matchesFilters($row, $filters),
        ));
        $sort = isset(self::SORT_FIELDS[(string) ($filters['sort'] ?? '')])
            ? (string) $filters['sort']
            : 'code';
        $direction = strtolower((string) ($filters['direction'] ?? 'asc')) === 'desc' ? 'desc' : 'asc';
        $this->sortRows($filtered, self::SORT_FIELDS[$sort], $direction);

        $page = max(1, (int) ($filters['page'] ?? 1));
        $pageSize = max(1, min(100, (int) ($filters['page_size'] ?? 20)));
        $total = count($filtered);
        $items = array_slice($filtered, ($page - 1) * $pageSize, $pageSize);

        return [
            'items' => array_values($items),
            'page' => $page,
            'page_size' => $pageSize,
            'total' => $total,
            'catalog_version' => $catalogVersion,
            'sort' => $sort,
            'direction' => $direction,
            'source_hash' => hash('sha256', json_encode($filtered, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function show(string $code, bool $includePageOptions = false): array
    {
        $capability = Capability::query()->whereKey($code)->first();

        if (! $capability instanceof Capability) {
            throw new NotFoundOrForbiddenException;
        }

        $context = $this->context();
        $payload = $this->row($capability, $context, $this->catalogVersion());

        if ($includePageOptions) {
            $payload['page_options'] = $this->pageOptions($code);
        }

        return $payload;
    }

    /**
     * Compatibility view for /v1/capabilities. Only ACTIVE rows are published
     * as authorizable options; DRAFT/RETIRED definitions remain visible in the
     * management list but never become role-editor choices.
     *
     * @return list<array<string, mixed>>
     */
    public function publishedCatalog(): array
    {
        $catalogVersion = $this->catalogVersion();
        $context = $this->context();

        return Capability::query()
            ->where('state', 'ACTIVE')
            ->orderBy('code')
            ->get()
            ->map(fn (Capability $capability): array => $this->row($capability, $context, $catalogVersion))
            ->all();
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
            $code = trim((string) ($data['code'] ?? ''));

            if ($code === '') {
                throw new ValidationException(['code' => ['A compiled capability code is required.']], 'The given data was invalid.', ['reason' => 'CAPABILITY_CODE_REQUIRED']);
            }

            $definition = $this->catalog->find($code);

            if (! $definition instanceof CapabilityDefinition) {
                throw new ValidationException(
                    ['code' => ['The capability code is not owned by the compiled CapabilityCatalog.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_CAPABILITY_CODE', 'code' => $code],
                );
            }

            if (Capability::query()->whereKey($code)->exists()) {
                throw new ConflictException('This capability already exists in the published catalog.', ['reason' => 'CAPABILITY_CODE_EXISTS', 'code' => $code]);
            }

            $this->assertNoIdentityMutation($data, self::CREATE_IDENTITY_FIELDS);
            $now = $this->clock->now();
            $row = $definition->toCatalogRow();
            $row['name_zh'] = $this->metadataString($data, 'name_zh', $definition->nameZh ?? $definition->code);
            $row['module_code'] = $this->metadataNullableString($data, 'module_code', $definition->moduleCode);
            $row['description_zh'] = $this->metadataNullableString($data, 'description_zh', null);
            $requestedState = strtoupper(trim((string) ($data['state'] ?? 'DRAFT')));
            if (! in_array($requestedState, ['DRAFT', 'ACTIVE'], true)) {
                throw new ValidationException(
                    ['state' => ['A new permission may only start as DRAFT or ACTIVE.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_CREATE_STATE_INVALID'],
                );
            }
            $implementation = $this->implementation($code);
            if ($requestedState === 'ACTIVE' && ! $implementation['implemented']) {
                throw new ValidationException(
                    ['state' => ['An unimplemented compiled capability can only be created as DRAFT.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_NOT_IMPLEMENTED'],
                );
            }
            $row['state'] = $requestedState;
            $row['protected'] = $definition->protected;
            $row['version'] = 1;
            $row['synced_at'] = $now;
            $row['registry_ref'] = $definition->registryRef ?? $definition->code;

            /** @var Capability $capability */
            $capability = Capability::query()->create($row);
            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: (string) ($data['reason'] ?? 'Create permission '.$code),
                diff: ['action' => 'create', 'code' => $code, 'state' => $requestedState],
            );
            $after = $this->row($capability->fresh() ?? $capability, $this->context(), $catalogVersion);

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.permission.created',
                aggregateType: 'capability',
                aggregateId: $code,
                after: $after,
                metadata: ['catalog_version' => $catalogVersion],
            );

            return $after;
        }));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function update(string $code, array $data, int $expectedVersion, int $actorId): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($code, $data, $expectedVersion, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($this->expectedCatalogVersion($data), true);
            $capability = $this->lockCapability($code);
            $this->assertVersion($capability, $expectedVersion);
            $this->assertNoIdentityMutation($data);

            if (array_key_exists('state', $data)) {
                throw new ValidationException(
                    ['state' => ['Use the activate or retire endpoint to change capability lifecycle state.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_STATE_ACTION_REQUIRED'],
                );
            }

            $before = $this->row($capability, $this->context(), $this->catalogVersion());
            $changes = [];

            if (array_key_exists('name_zh', $data)) {
                $name = trim((string) $data['name_zh']);

                if ($name === '') {
                    throw new ValidationException(['name_zh' => ['A Chinese capability name is required.']], 'The given data was invalid.', ['reason' => 'CAPABILITY_NAME_REQUIRED']);
                }

                $changes['name_zh'] = $name;
            }

            if (array_key_exists('module_code', $data)) {
                $changes['module_code'] = $this->nullableString($data['module_code']);
            }

            if (array_key_exists('description_zh', $data)) {
                $changes['description_zh'] = $this->nullableString($data['description_zh']);
            }

            if ($changes === []) {
                return $this->row($capability, $this->context(), $this->catalogVersion());
            }

            $changes['version'] = (int) $capability->version + 1;
            $changes['synced_at'] = $this->clock->now();
            $capability->forceFill($changes)->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: (string) ($data['reason'] ?? 'Update permission '.$code),
                diff: [
                    'action' => 'update',
                    'code' => $code,
                    'before' => $before,
                    'after' => $changes,
                ],
            );
            $after = $this->row($capability->fresh() ?? $capability, $this->context(), $catalogVersion);

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.permission.updated',
                aggregateType: 'capability',
                aggregateId: $code,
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
    public function activate(string $code, int $expectedVersion, int $actorId, ?int $expectedCatalogVersion = null, ?string $reason = null): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($code, $expectedVersion, $actorId, $expectedCatalogVersion, $reason): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $capability = $this->lockCapability($code);
            $this->assertVersion($capability, $expectedVersion);

            if ((string) $capability->state === 'ACTIVE') {
                throw new ConflictException('The capability is already active.', ['reason' => 'CAPABILITY_ALREADY_ACTIVE']);
            }

            $definition = $this->catalog->find($code);

            if (! $definition instanceof CapabilityDefinition) {
                throw new ConflictException(
                    'The capability is no longer present in the compiled catalog.',
                    ['reason' => 'CAPABILITY_UNREGISTERED'],
                );
            }

            $implementation = $this->implementation($code);

            if (! $implementation['implemented']) {
                throw new ConflictException(
                    'The capability has no registered real API implementation and cannot be activated.',
                    ['reason' => 'CAPABILITY_NOT_IMPLEMENTED', 'code' => $code],
                );
            }

            $before = $this->row($capability, $this->context(), $this->catalogVersion());
            $capability->forceFill([
                'state' => 'ACTIVE',
                'version' => (int) $capability->version + 1,
                'synced_at' => $this->clock->now(),
            ])->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: $reason ?? 'Activate permission '.$code,
                diff: ['action' => 'activate', 'code' => $code, 'before_state' => $before['state'], 'state' => 'ACTIVE'],
            );
            $after = $this->row(
                $capability->fresh() ?? $capability,
                $this->context(),
                $catalogVersion,
            );
            $after['restored_role_grants'] = false;

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.permission.activated',
                aggregateType: 'capability',
                aggregateId: $code,
                before: $before,
                after: $after,
                metadata: [
                    'catalog_version' => $catalogVersion,
                    'reason' => $reason,
                    'role_grants_restored' => false,
                ],
            );

            return $after;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    public function retire(string $code, int $expectedVersion, string $reason, int $actorId, ?int $expectedCatalogVersion = null): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($code, $expectedVersion, $reason, $actorId, $expectedCatalogVersion): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $capability = $this->lockCapability($code);
            $this->assertVersion($capability, $expectedVersion);

            if ((bool) $capability->protected) {
                throw new ConflictException(
                    'A protected recovery-governance capability cannot be retired.',
                    ['reason' => 'PROTECTED_CAPABILITY_IMMUTABLE', 'code' => $code],
                );
            }

            if ((string) $capability->state === 'RETIRED') {
                throw new ConflictException('The capability is already retired.', ['reason' => 'CAPABILITY_ALREADY_RETIRED']);
            }

            $impact = $this->impact($capability);
            $before = $this->row($capability, $this->context(), $this->catalogVersion());
            $capability->forceFill([
                'state' => 'RETIRED',
                'version' => (int) $capability->version + 1,
                'synced_at' => $this->clock->now(),
            ])->save();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: $reason,
                diff: [
                    'action' => 'retire',
                    'code' => $code,
                    'before_state' => $before['state'],
                    'state' => 'RETIRED',
                    'impact' => $impact,
                ],
            );
            $after = $this->row(
                $capability->fresh() ?? $capability,
                $this->context(),
                $catalogVersion,
            );
            $after['impact'] = $impact;

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.permission.retired',
                aggregateType: 'capability',
                aggregateId: $code,
                before: $before,
                after: $after,
                metadata: [
                    'reason' => $reason,
                    'catalog_version' => $catalogVersion,
                    'impact' => $impact,
                    'role_grants_retained' => true,
                ],
            );

            return $after;
        }));
    }

    /**
     * @return array<string, mixed>
     */
    public function delete(string $code, int $expectedVersion, int $actorId, ?int $expectedCatalogVersion = null): array
    {
        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($code, $expectedVersion, $actorId, $expectedCatalogVersion): array {
            $this->publicationLock->lockRevisionWriter();
            $this->assertCatalogVersion($expectedCatalogVersion, true);
            $capability = $this->lockCapability($code);
            $this->assertVersion($capability, $expectedVersion);

            if ((bool) $capability->protected) {
                throw new ConflictException(
                    'A protected recovery-governance capability cannot be deleted.',
                    ['reason' => 'PROTECTED_CAPABILITY_IMMUTABLE', 'code' => $code],
                );
            }

            if ((string) $capability->state !== 'DRAFT') {
                throw new ConflictException(
                    'Only an unreferenced DRAFT capability may be physically deleted.',
                    ['reason' => 'CAPABILITY_NOT_DRAFT', 'state' => (string) $capability->state],
                );
            }

            $references = $this->databaseReferences($capability);
            if ($references['total'] > 0) {
                throw new ConflictException(
                    'The draft capability is still referenced by authorization or page relations.',
                    ['reason' => 'CAPABILITY_IN_USE', ...$references],
                );
            }

            $before = $this->row($capability, $this->context(), $this->catalogVersion());
            $version = (int) $capability->version;
            $capability->delete();

            $catalogVersion = $this->appendRevision(
                actorId: $actorId,
                reason: 'Delete draft permission '.$code,
                diff: ['action' => 'delete_draft', 'code' => $code, 'physical_delete' => true],
            );

            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.permission.deleted',
                aggregateType: 'capability',
                aggregateId: $code,
                before: $before,
                metadata: ['catalog_version' => $catalogVersion, 'physical_delete' => true],
            );

            return [
                'code' => $code,
                'deleted' => true,
                'state' => null,
                'version' => $version,
                'catalog_version' => $catalogVersion,
            ];
        }));
    }

    /**
     * Read-only impact used by retirement and authorization previews.
     *
     * @return array<string, mixed>
     */
    public function impact(Capability $capability): array
    {
        $code = (string) $capability->code;
        $roleCodes = RoleCapability::query()
            ->where('capability_code', $code)
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $utcDate = $this->clock->now()->utc()->toDateString();
        $roleUsers = $roleCodes === []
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
        $bindingUsers = BindingValidity::whereActiveOn(
            AuthorityBinding::query()->where('capability_code', $code),
            $utcDate,
        )
            ->distinct()
            ->orderBy('principal_id')
            ->pluck('principal_id')
            ->map(static fn (mixed $value): int => (int) $value)
            ->all();
        $userIds = array_values(array_unique([...$roleUsers, ...$bindingUsers]));
        sort($userIds);

        $actionPageCodes = IamPageAction::query()
            ->where('capability_code', $code)
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $readPageCodes = IamPage::query()
            ->where('required_read_code', $code)
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $pageCodes = array_values(array_unique([...$actionPageCodes, ...$readPageCodes]));
        sort($pageCodes);

        return [
            'role_count' => count($roleCodes),
            'role_codes' => $roleCodes,
            'user_count' => count($userIds),
            'user_ids' => $userIds,
            'page_count' => count($pageCodes),
            'page_codes' => $pageCodes,
            'action_count' => IamPageAction::query()->where('capability_code', $code)->count(),
            'direct_binding_count' => AuthorityBinding::query()->where('capability_code', $code)->count(),
        ];
    }

    private function lockCapability(string $code): Capability
    {
        $capability = Capability::query()->whereKey($code)->lockForUpdate()->first();

        if (! $capability instanceof Capability) {
            throw new NotFoundOrForbiddenException;
        }

        $definition = $this->catalog->find($code);

        if ($definition instanceof CapabilityDefinition && $definition->protected && ! (bool) $capability->protected) {
            // Protection is compiled authority, not a DB-only toggle.
            $capability->forceFill(['protected' => true])->save();
            $capability->setAttribute('protected', true);
        }

        return $capability;
    }

    /**
     * Return code-owned fields present in a proposed update. Preview and
     * update both consume this list so the read-only contract cannot drift.
     *
     * @param  array<string, mixed>  $changes
     * @return list<string>
     */
    public function identityMutationFields(array $changes): array
    {
        return array_values(array_filter(
            self::IDENTITY_FIELDS,
            static fn (string $field): bool => array_key_exists($field, $changes),
        ));
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  list<string>  $fields
     */
    private function assertNoIdentityMutation(array $data, ?array $fields = null): void
    {
        foreach ($fields ?? self::IDENTITY_FIELDS as $field) {
            if (! array_key_exists($field, $data)) {
                continue;
            }

            throw new ValidationException(
                [$field => ['Capability identity, executable API, actions, anchors and field ceiling are code-owned.']],
                'The given data was invalid.',
                ['reason' => 'CAPABILITY_IDENTITY_IMMUTABLE', 'field' => $field],
            );
        }
    }

    private function assertVersion(Capability $capability, int $expectedVersion): void
    {
        if ((int) $capability->version !== $expectedVersion) {
            throw new ConflictException(
                'The capability changed since it was loaded.',
                [
                    'reason' => 'CAPABILITY_VERSION_CONFLICT',
                    'expected_version' => $expectedVersion,
                    'current_version' => (int) $capability->version,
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

    /**
     * @return array<string, mixed>
     */
    private function context(): array
    {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $roleGrants = RoleCapability::query()->orderBy('role_code')->get();
        $roleCodesByCapability = [];

        foreach ($roleGrants as $grant) {
            $roleCodesByCapability[(string) $grant->capability_code][] = (string) $grant->role_code;
        }
        foreach ($roleCodesByCapability as &$roleCodes) {
            $roleCodes = array_values(array_unique($roleCodes));
            sort($roleCodes);
        }
        unset($roleCodes);

        $allRoleCodes = array_values(array_unique(array_map(
            static fn (RoleCapability $grant): string => (string) $grant->role_code,
            $roleGrants->all(),
        )));
        $roleUsersByRole = [];
        $userIdsByCapability = [];

        if ($allRoleCodes !== []) {
            $assignments = BindingValidity::whereActiveOn(
                UserRole::query()
                    ->whereIn('role_code', $allRoleCodes)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->whereHas('user', static fn ($query) => $query->whereColumn('users.auth_version', 'user_roles.auth_version'))
                    ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                        $query->where('status', 'ACTIVE'),
                        $utcDate,
                    )),
                $utcDate,
            )
                ->orderBy('user_id')
                ->get();

            foreach ($assignments as $assignment) {
                $roleUsersByRole[(string) $assignment->role_code][(int) $assignment->user_id] = true;
            }
        }

        foreach ($roleCodesByCapability as $capability => $roleCodes) {
            foreach ($roleCodes as $roleCode) {
                foreach (array_keys($roleUsersByRole[$roleCode] ?? []) as $userId) {
                    $userIdsByCapability[$capability][(int) $userId] = true;
                }
            }
        }

        $directBindings = BindingValidity::whereActiveOn(
            AuthorityBinding::query(),
            $utcDate,
        )
            ->orderBy('principal_id')
            ->get(['capability_code', 'principal_id']);

        foreach ($directBindings as $binding) {
            $userIdsByCapability[(string) $binding->capability_code][(int) $binding->principal_id] = true;
        }

        $normalisedUserIds = [];
        foreach ($userIdsByCapability as $capability => $userIds) {
            $normalisedUserIds[$capability] = array_map('intval', array_keys($userIds));
            sort($normalisedUserIds[$capability]);
        }

        $databasePages = IamPage::query()->get()->keyBy('page_code');

        return [
            'role_codes' => $roleCodesByCapability,
            'user_ids' => $normalisedUserIds,
            'related_pages' => $this->relatedPagesByCapability($databasePages),
            'apis' => $this->apisByCapability(),
            'references' => $this->referenceCountsByCapability(),
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function pageOptions(string $capability): array
    {
        $databasePages = IamPage::query()->get()->keyBy('page_code');
        $published = array_fill_keys(array_column(app(PageCatalogRepository::class)->publishedPages(), 'page_code'), true);
        $relations = IamPageAction::query()->where('capability_code', $capability)
            ->get()->groupBy('page_code');
        $options = [];
        foreach ($this->registered->pages() as $resource) {
            if ($resource['required_read_code'] === 'public') {
                continue;
            }

            $code = (string) $resource['page_code'];
            $page = $databasePages->get($code);
            $states = $relations->get($code)?->pluck('state', 'action_key');
            $actions = [];

            foreach ($resource['actions'] as $action) {
                if ($action['capability_code'] !== $capability) {
                    continue;
                }

                $actions[] = [
                    'action_key' => $action['action_key'],
                    'api' => $action['api'],
                    'capability_code' => $capability,
                    'state' => $states?->get($action['action_key']),
                    'label' => $action['label'],
                ];
            }

            $options[] = [
                'page_code' => $code,
                'name_zh' => $this->pageName($code, $page),
                'read_capability' => $resource['required_read_code'],
                'version' => $page === null ? null : (int) $page->version,
                'state' => $page === null ? null : (string) $page->state,
                'published' => isset($published[$code]),
                'actions' => $actions,
            ];
        }

        return $options;
    }

    private function pageName(string $code, ?IamPage $page): string
    {
        return $page->name_zh ?? $this->registered->displayNameFor($code) ?? $code;
    }

    /**
     * @param  Collection<string, IamPage>  $databasePages
     * @return array<string, list<array<string, mixed>>>
     */
    private function relatedPagesByCapability(Collection $databasePages): array
    {
        $result = [];
        $databaseActions = IamPageAction::query()->get();
        $databaseActionMap = [];

        foreach ($databaseActions as $action) {
            $databaseActionMap[(string) $action->page_code][] = $action;
        }

        foreach ($this->registered->pages() as $resource) {
            $pageCode = (string) $resource['page_code'];
            $page = $databasePages->get($pageCode);
            /** @var IamPage|null $page */
            $read = $page instanceof IamPage ? (string) ($page->required_read_code ?? '') : (string) ($resource['required_read_code'] ?? '');
            $actionKeys = [];
            $relationTypes = [];

            if ($read !== '' && $read !== 'public') {
                $relationTypes[$read][] = 'READ';
            }

            if ($page instanceof IamPage) {
                foreach ($databaseActionMap[$pageCode] ?? [] as $databaseAction) {
                    if ((string) $databaseAction->state !== 'ACTIVE') {
                        continue;
                    }

                    $capability = (string) $databaseAction->capability_code;
                    $relationTypes[$capability][] = 'ACTION';
                    $actionKeys[$capability][] = (string) $databaseAction->action_key;
                }
            } else {
                foreach ($resource['actions'] as $action) {
                    $capability = (string) ($action['capability_code'] ?? '');
                    if ($capability === '') {
                        continue;
                    }

                    $relationTypes[$capability][] = 'ACTION';
                    $actionKeys[$capability][] = (string) ($action['action_key'] ?? '');
                }
            }

            foreach ($relationTypes as $capability => $types) {
                $types = array_values(array_unique($types));
                sort($types);
                $keys = array_values(array_unique($actionKeys[$capability] ?? []));
                sort($keys);
                $result[$capability][] = [
                    'page_code' => $pageCode,
                    'name_zh' => $this->pageName($pageCode, $page),
                    'state' => $page instanceof IamPage ? (string) $page->state : 'UNPUBLISHED',
                    'source' => $page instanceof IamPage ? 'PUBLISHED' : 'COMPILED',
                    'relations' => $types,
                    'read_capability' => in_array('READ', $types, true),
                    'action_keys' => $keys,
                    'action_count' => count($keys),
                ];
            }
        }

        /** @var array<string, array<string, array<string, mixed>>> $deduplicated */
        $deduplicated = [];
        foreach ($result as $capability => $pages) {
            foreach ($pages as $page) {
                $deduplicated[$capability][(string) $page['page_code']] = $page;
            }
        }

        $normalised = [];
        foreach ($deduplicated as $capability => $pages) {
            ksort($pages);
            $normalised[$capability] = array_values($pages);
        }

        return $normalised;
    }

    /**
     * @return array<string, list<string>>
     */
    private function apisByCapability(): array
    {
        $result = [];

        foreach ([...$this->registered->apiCapabilities(), ...$this->registered->serviceApis()] as $apiCapability) {
            $api = (string) $apiCapability['api'];

            foreach ($apiCapability['capability_codes'] as $capability) {
                $result[(string) $capability][$api] = true;
            }
        }

        $normalised = [];
        foreach ($result as $capability => $apis) {
            $values = array_keys($apis);
            sort($values);
            $normalised[$capability] = $values;
        }

        return $normalised;
    }

    /**
     * @return array<string, array{total: int, role_grants: int, page_actions: int, read_pages: int, authority_bindings: int}>
     */
    private function referenceCountsByCapability(): array
    {
        $counts = [];
        $ensure = static function (array &$counts, string $code): void {
            $counts[$code] ??= [
                'total' => 0,
                'role_grants' => 0,
                'page_actions' => 0,
                'read_pages' => 0,
                'authority_bindings' => 0,
            ];
        };

        foreach (RoleCapability::query()->get(['capability_code']) as $row) {
            $code = (string) $row->capability_code;
            $ensure($counts, $code);
            $counts[$code]['role_grants']++;
        }
        foreach (IamPageAction::query()->get(['capability_code']) as $row) {
            $code = (string) $row->capability_code;
            $ensure($counts, $code);
            $counts[$code]['page_actions']++;
        }
        foreach (IamPage::query()->whereNotNull('required_read_code')->get(['required_read_code']) as $row) {
            $code = (string) $row->required_read_code;
            $ensure($counts, $code);
            $counts[$code]['read_pages']++;
        }
        foreach (AuthorityBinding::query()->get(['capability_code']) as $row) {
            $code = (string) $row->capability_code;
            $ensure($counts, $code);
            $counts[$code]['authority_bindings']++;
        }

        foreach ($counts as &$row) {
            $row['total'] = $row['role_grants'] + $row['page_actions'] + $row['read_pages'] + $row['authority_bindings'];
        }
        unset($row);

        return $counts;
    }

    /**
     * @param  array<string, mixed>  $context
     * @return array<string, mixed>
     */
    private function row(Capability $capability, array $context, int $catalogVersion): array
    {
        $code = (string) $capability->code;
        $definition = $this->catalog->find($code);
        $actions = $definition instanceof CapabilityDefinition
            ? $definition->actions
            : (array) ($capability->actions_json ?? []);
        $roleCodes = $context['role_codes'][$code] ?? [];
        $userIds = $context['user_ids'][$code] ?? [];
        $relatedPages = $context['related_pages'][$code] ?? [];
        $relatedPageCodes = array_values(array_map(
            static fn (array $page): string => (string) $page['page_code'],
            $relatedPages,
        ));
        $apis = $context['apis'][$code] ?? [];
        $references = $context['references'][$code] ?? [
            'total' => 0,
            'role_grants' => 0,
            'page_actions' => 0,
            'read_pages' => 0,
            'authority_bindings' => 0,
        ];
        $implemented = $apis !== [];
        $state = (string) $capability->state;
        $nameZh = $capability->name_zh;
        if ($nameZh === null || $nameZh === '') {
            $nameZh = $definition instanceof CapabilityDefinition && $definition->nameZh !== null
                ? $definition->nameZh
                : $code;
        }
        $syncedAt = $capability->getAttribute('synced_at');
        $syncedAtIso = $syncedAt instanceof CarbonInterface
            ? $syncedAt->utc()->toIso8601ZuluString()
            : null;

        return [
            'code' => $code,
            'name_zh' => (string) $nameZh,
            'name' => (string) $nameZh,
            'module_code' => $capability->module_code,
            'module' => $capability->module_code,
            'description_zh' => $capability->description_zh,
            'description' => $capability->description_zh ?? $definition?->description,
            'resource' => (string) $capability->resource,
            'actions' => array_values($actions),
            'action_types' => array_values($actions),
            'anchor_types' => array_values((array) ($capability->anchor_types_json ?? [])),
            'field_profile_max' => (string) $capability->field_profile_max,
            'risk' => (string) $capability->risk,
            'sod_group' => $capability->sod_group,
            'state' => $state,
            'status' => $state,
            'protected' => (bool) $capability->protected,
            'version' => (int) $capability->version,
            'registry_ref' => $capability->registry_ref,
            'related_pages' => array_slice($relatedPages, 0, 2),
            'related_page_count' => count($relatedPages),
            'additional_page_count' => max(0, count($relatedPages) - 2),
            'related_page_codes' => $relatedPageCodes,
            'role_count' => count($roleCodes),
            'role_codes' => $roleCodes,
            'user_count' => count($userIds),
            'user_ids' => $userIds,
            'direct_binding_count' => (int) ($references['authority_bindings'] ?? 0),
            'references' => $references,
            'apis' => $apis,
            'api_details' => array_map(
                static function (string $api): array {
                    [$method, $path] = array_pad(preg_split('/\s+/', $api, 2) ?: [], 2, '');

                    return [
                        'api' => $api,
                        'method' => strtoupper($method),
                        'path' => $path,
                        'implemented' => true,
                    ];
                },
                $apis,
            ),
            'implemented' => $implemented,
            'implementation_state' => $implemented ? 'IMPLEMENTED' : 'UNIMPLEMENTED',
            'catalog_version' => $catalogVersion,
            'can_activate' => $state !== 'ACTIVE' && $implemented,
            'can_retire' => $state !== 'RETIRED' && ! (bool) $capability->protected,
            'can_delete' => $state === 'DRAFT' && (int) ($references['total'] ?? 0) === 0,
            'synced_at' => $syncedAtIso,
            'usage' => [
                'role_count' => count($roleCodes),
                'user_count' => count($userIds),
                'page_count' => count($relatedPages),
                'api_count' => count($apis),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $row
     * @param  array<string, mixed>  $filters
     */
    private function matchesFilters(array $row, array $filters): bool
    {
        $code = strtolower(trim((string) ($filters['code'] ?? '')));
        if ($code !== '' && ! str_contains(strtolower((string) $row['code']), $code)) {
            return false;
        }

        $name = trim((string) ($filters['name'] ?? ''));
        if ($name !== '') {
            $haystacks = [
                (string) $row['name_zh'],
                (string) $row['code'],
                (string) ($row['description_zh'] ?? ''),
            ];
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
        if ($module !== '' && strtolower((string) ($row['module_code'] ?? '')) !== $module) {
            return false;
        }

        $state = strtoupper(trim((string) ($filters['state'] ?? '')));
        if ($state !== '' && (string) $row['state'] !== $state) {
            return false;
        }

        $risk = strtolower(trim((string) ($filters['risk'] ?? '')));
        if ($risk !== '' && (string) $row['risk'] !== $risk) {
            return false;
        }

        $resource = strtolower(trim((string) ($filters['resource'] ?? '')));
        if ($resource !== '' && strtolower((string) $row['resource']) !== $resource) {
            return false;
        }

        $action = strtolower(trim((string) ($filters['action'] ?? '')));
        if ($action !== '' && ! in_array($action, array_map('strtolower', (array) $row['actions']), true)) {
            return false;
        }

        $page = trim((string) ($filters['related_page'] ?? $filters['page_code'] ?? ''));
        if ($page !== '' && ! in_array($page, (array) $row['related_page_codes'], true)) {
            return false;
        }

        $role = strtoupper(trim((string) ($filters['role'] ?? '')));
        if ($role !== '' && ! in_array($role, (array) $row['role_codes'], true)) {
            return false;
        }

        if (array_key_exists('implemented', $filters) && $filters['implemented'] !== null
            && (bool) $row['implemented'] !== filter_var($filters['implemented'], FILTER_VALIDATE_BOOLEAN)) {
            return false;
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
                $comparison = (string) $left['code'] <=> (string) $right['code'];
            }

            return $direction === 'desc' ? -$comparison : $comparison;
        });
    }

    /**
     * @return array{implemented: bool, apis: list<string>}
     */
    private function implementation(string $code): array
    {
        $apis = $this->apisByCapability()[$code] ?? [];

        return ['implemented' => $apis !== [], 'apis' => $apis];
    }

    /**
     * @return array{total: int, role_grants: int, page_actions: int, read_pages: int, authority_bindings: int}
     */
    private function databaseReferences(Capability $capability): array
    {
        $code = (string) $capability->code;
        $roleGrants = RoleCapability::query()->where('capability_code', $code)->count();
        $pageActions = IamPageAction::query()->where('capability_code', $code)->count();
        $readPages = IamPage::query()->where('required_read_code', $code)->count();
        $bindings = AuthorityBinding::query()->where('capability_code', $code)->count();

        return [
            'total' => $roleGrants + $pageActions + $readPages + $bindings,
            'role_grants' => $roleGrants,
            'page_actions' => $pageActions,
            'read_pages' => $readPages,
            'authority_bindings' => $bindings,
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function metadataString(array $data, string $field, string $default): string
    {
        if (! array_key_exists($field, $data) || $data[$field] === null) {
            return $default;
        }

        $value = trim((string) $data[$field]);

        return $value === '' ? $default : $value;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function metadataNullableString(array $data, string $field, ?string $default): ?string
    {
        if (! array_key_exists($field, $data)) {
            return $default;
        }

        return $this->nullableString($data[$field]);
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
