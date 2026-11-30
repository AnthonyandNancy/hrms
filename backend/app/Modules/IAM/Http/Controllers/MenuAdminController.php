<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Shared\ApiResponse;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Legacy menu compatibility surface.
 *
 * Reads are projected from the DB-published iam_pages catalog. Every old write
 * is permanently retired with 410; menu_overrides is never a second write
 * truth. Clients must use /v1/system/pages instead.
 */
final class MenuAdminController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PageCatalogRepository $catalog,
        private readonly ProjectionResponder $projections,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->context->requirePrincipal();
        $data = $request->validate([
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'page_code' => ['sometimes', 'nullable', 'string', 'max:160'],
        ]);

        $rows = [];

        foreach ($this->catalog->publishedPages() as $page) {
            if (isset($data['page_code']) && (string) $page['page_code'] !== (string) $data['page_code']) {
                continue;
            }

            $rows[] = [
                'page_code' => (string) $page['page_code'],
                'label' => (string) ($page['menu_label'] ?? $page['name_zh'] ?? $page['page_code']),
                'visible' => (bool) $page['menu_visible'],
                'menu_visible' => (bool) $page['menu_visible'],
                'sort_order' => (int) $page['sort_order'],
                'menu_group' => $page['menu_group'] ?? null,
                'icon' => $page['icon'] ?? null,
                'path' => (string) $page['path'],
                'type' => $this->publicType((string) $page['node_type']),
                'state' => (string) $page['state'],
                'version' => (int) $page['version'],
            ];
        }

        usort($rows, static fn (array $left, array $right): int => [
            (int) $left['sort_order'],
            (string) $left['page_code'],
        ] <=> [
            (int) $right['sort_order'],
            (string) $right['page_code'],
        ]);

        $page = (int) ($data['page'] ?? 1);
        $pageSize = (int) ($data['page_size'] ?? 20);
        $total = count($rows);
        $items = array_slice($rows, ($page - 1) * $pageSize, $pageSize);

        return $this->projections->ok(new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $this->businessDates->today()->value(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: ['resource' => 'iam_pages'],
        ), [
            'catalog_version' => $this->catalog->catalogVersion(),
            'read_only' => true,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        return $this->retired('/v1/system/pages');
    }

    public function update(Request $request, string $pageCode): JsonResponse
    {
        return $this->retired('/v1/system/pages/'.$pageCode);
    }

    public function destroy(Request $request, string $pageCode): JsonResponse
    {
        return $this->retired('/v1/system/pages/'.$pageCode);
    }

    private function retired(string $replacement): JsonResponse
    {
        return ApiResponse::error(
            'LEGACY_WRITE_RETIRED',
            'Writing menu overrides is retired. Use database-published page administration.',
            410,
            [
                'reason' => 'LEGACY_WRITE_RETIRED',
                'replacement' => $replacement,
                'menu_overrides_written' => false,
            ],
        );
    }

    private function publicType(string $nodeType): string
    {
        return match ($nodeType) {
            'DIRECTORY' => 'DIRECTORY',
            'detail' => 'DETAIL',
            'base' => 'SYSTEM',
            default => 'PAGE',
        };
    }
}
