<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Shared\Time\Clock;
use DateTimeInterface;

/**
 * Persists the code-owned UI permission candidates for one IAM page.
 *
 * The page administration and full catalog synchronization paths use this
 * writer so a published page always has stable, persisted UI identities.
 */
final class UiPermissionCatalogMaterializer
{
    public function __construct(
        private readonly PageCatalogRepository $pages,
        private readonly Clock $clock,
    ) {}

    /**
     * @return list<array{permission_key: string, operation_key: string}>
     */
    public function materializePage(
        IamPage $page,
        int $catalogVersion,
        bool $newCandidatesConfigured,
        ?DateTimeInterface $now = null,
    ): array {
        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $now ??= $this->clock->now();
        $definitions = $this->pages->uiPermissionDefinitionsForDirectories(
            (string) $page->node_type === 'DIRECTORY' ? [(string) $page->page_code] : [],
        );
        $definitions = array_values(array_filter(
            $definitions,
            static fn (array $definition): bool => (string) $definition['page_code'] === (string) $page->page_code,
        ));
        $existing = IamUiPermission::query()
            ->where('page_code', (string) $page->page_code)
            ->lockForUpdate()
            ->get()
            ->keyBy(fn (IamUiPermission $permission): string => $this->pairKey(
                (string) $permission->permission_key,
                (string) $permission->operation_key,
            ));
        $materialized = [];

        foreach ($definitions as $definition) {
            $pair = [
                'permission_key' => (string) $definition['permission_key'],
                'operation_key' => (string) $definition['operation_key'],
            ];
            $permission = $existing->get($this->pairKey($pair['permission_key'], $pair['operation_key']));
            $attributes = $this->sourceAttributes($definition, (string) $compiled['source_hash']);

            if ($permission instanceof IamUiPermission) {
                if (! $permission->source_present) {
                    $attributes['configured'] = false;
                    $attributes['state'] = 'RETIRED';
                }
                $permission->forceFill($attributes);
                if ($permission->isDirty()) {
                    $permission->forceFill([
                        'catalog_version' => $catalogVersion,
                        'updated_at' => $now,
                    ])->save();
                }
            } else {
                IamUiPermission::query()->create([
                    ...$attributes,
                    'permission_key' => $pair['permission_key'],
                    'operation_key' => $pair['operation_key'],
                    'configured' => $newCandidatesConfigured,
                    'state' => $newCandidatesConfigured ? 'ACTIVE' : 'RETIRED',
                    'catalog_version' => $catalogVersion,
                ]);
            }

            $materialized[] = $pair;
        }

        return $materialized;
    }

    /**
     * @param  array<string, mixed>  $row
     * @return array<string, mixed>
     */
    private function sourceAttributes(array $row, string $sourceHash): array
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

    private function pairKey(string $permissionKey, string $operationKey): string
    {
        return $permissionKey."\0".$operationKey;
    }
}
