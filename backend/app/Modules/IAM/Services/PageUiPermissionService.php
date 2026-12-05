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
use Illuminate\Support\Facades\DB;

final class PageUiPermissionService
{
    public function __construct(
        private readonly PageCatalogRepository $pages,
        private readonly Clock $clock,
        private readonly CatalogPublicationLock $publicationLock,
        private readonly AuditRecorder $audit,
    ) {}

    /** @return array{page_code: string, catalog_version: int, permissions: list<array<string, mixed>>} */
    public function show(string $pageCode): array
    {
        if (! IamPage::query()->where('page_code', $pageCode)->where('state', 'ACTIVE')->exists()) {
            throw new NotFoundOrForbiddenException;
        }

        return $this->detail($pageCode);
    }

    /**
     * @param array<string, mixed> $data
     * @return array{page_code: string, catalog_version: int, permissions: list<array<string, mixed>>}
     */
    public function replace(string $pageCode, array $data, int $expectedVersion, ?int $actorId): array
    {
        if (! collect($this->pages->publishedPages())->contains(static fn (array $page): bool => (string) ($page['page_code'] ?? '') === $pageCode)) {
            throw new NotFoundOrForbiddenException;
        }

        return $this->publicationLock->run(fn (): array => DB::transaction(function () use ($pageCode, $data, $expectedVersion, $actorId): array {
            $this->publicationLock->lockRevisionWriter();
            $currentVersion = $this->catalogVersion();
            if ($expectedVersion !== $currentVersion) {
                throw new ConflictException('The UI permission catalog changed since it was loaded.', [
                    'reason' => 'CATALOG_VERSION_CONFLICT',
                    'expected_catalog_version' => $expectedVersion,
                    'current_catalog_version' => $currentVersion,
                ]);
            }

            $operations = is_array($data['operations'] ?? null) ? $data['operations'] : [];
            $rows = IamUiPermission::query()
                ->where('page_code', $pageCode)
                ->where('catalog_version', $currentVersion)
                ->lockForUpdate()
                ->get()
                ->keyBy(fn (IamUiPermission $row): string => $row->permission_key.'.'.$row->operation_key);
            $before = $this->detail($pageCode);
            $selected = [];

            foreach ($operations as $index => $operation) {
                $key = (string) ($operation['permission_key'] ?? '');
                $operationKey = (string) ($operation['operation_key'] ?? '');
                $row = $rows->get($key.'.'.$operationKey);
                if (! $row instanceof IamUiPermission) {
                    throw new ValidationException(
                        ["operations.{$index}.operation_key" => ['Unknown UI operation for this page.']],
                        'The given data was invalid.',
                        ['reason' => 'UNKNOWN_UI_OPERATION', 'permission_key' => $key, 'operation_key' => $operationKey],
                    );
                }
                $selected[$key.'|'.$operationKey] = $row;
            }

            $compiled = IamUiPermission::query()
                ->where('page_code', $pageCode)
                ->where('catalog_version', $currentVersion)
                ->orderBy('sort_order')
                ->orderBy('permission_key')
                ->orderBy('operation_key')
                ->get();
            $selectedKeys = array_fill_keys(array_keys($selected), true);
            foreach ($compiled as $row) {
                $selectedKeys[$row->permission_key.'|'.$row->operation_key] = isset($selectedKeys[$row->permission_key.'|'.$row->operation_key]);
            }
            $effective = array_values(array_filter($compiled->all(), static fn (IamUiPermission $row): bool => $selectedKeys[$row->permission_key.'|'.$row->operation_key]));
            $effectiveKeys = array_fill_keys(array_map(static fn (IamUiPermission $row): string => $row->permission_key.'|'.$row->operation_key, $effective), true);

            foreach ($compiled as $row) {
                $state = isset($effectiveKeys[$row->permission_key.'|'.$row->operation_key]) ? 'ACTIVE' : 'RETIRED';
                if ($row->state !== $state) {
                    $row->forceFill([
                        'state' => $state,
                        'catalog_version' => $currentVersion,
                    ])->save();
                }
            }

            $after = $this->detail($pageCode);
            $this->audit->record(
                actorUserId: $actorId,
                action: 'iam.page.ui_permissions.changed',
                aggregateType: 'iam_page',
                aggregateId: $pageCode,
                before: $before,
                after: $after,
                metadata: [
                    'reason' => $data['reason'] ?? null,
                    'catalog_version' => $currentVersion,
                    'selected_operations' => array_keys($effectiveKeys),
                ],
            );

            return $after;
        }));
    }

    /** @return array{page_code: string, catalog_version: int, permissions: list<array<string, mixed>>} */
    private function detail(string $pageCode): array
    {
        $rows = IamUiPermission::query()
            ->where('page_code', $pageCode)
            ->orderBy('sort_order')
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get();
        $roleUsage = RoleUiPermission::query()
            ->whereIn(
                'permission_key',
                $rows->pluck('permission_key')->unique()->values()->all(),
            )
            ->get()
            ->groupBy(static fn (RoleUiPermission $grant): string => (string) $grant->permission_key."\0".(string) $grant->operation_key)
            ->map(static fn ($grants): int => $grants->pluck('role_code')->unique()->count());

        $permissions = [];
        foreach ($rows as $row) {
            $key = $row->permission_key;
            if (! isset($permissions[$key])) {
                $permissions[$key] = [
                    'permission_key' => $key,
                    'label' => $row->label_zh,
                    'kind' => $row->kind,
                    'responsibility' => $row->responsibility_zh,
                    'operations' => [],
                ];
            }
            $permissions[$key]['operations'][] = [
                'operation_key' => $row->operation_key,
                'label' => $row->operation_label_zh,
                'publication_state' => $row->state,
                'role_usage_count' => (int) ($roleUsage->get($row->permission_key."\0".$row->operation_key) ?? 0),
            ];
        }

        return [
            'page_code' => $pageCode,
            'catalog_version' => $this->catalogVersion(),
            'permissions' => array_values($permissions),
        ];
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version') ?? 0);
    }
}
