<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Services\PageAdminService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Capability-guarded administration of DB-published IAM pages.
 *
 * Route middleware owns capability/anchor enforcement. This controller owns
 * request whitelisting, optimistic concurrency, idempotency and stable API
 * envelopes; PageAdminService owns the transactional writes and audit.
 */
final class PageAdminController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PageAdminService $pages,
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
        private readonly CompanyBusinessDate $businessDates,
        private readonly PermissionResourceCatalog $catalog,
        private readonly PageActionCatalog $actions,
        private readonly PageCatalogRepository $publishedPages,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->context->requirePrincipal();
        $validated = $request->validate([
            'name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'module' => ['sometimes', 'nullable', 'string', 'max:64'],
            'read_code' => ['sometimes', 'nullable', 'string', 'max:120'],
            'type' => ['sometimes', 'nullable', Rule::in([
                PageAdminService::TYPE_DIRECTORY,
                PageAdminService::TYPE_PAGE,
                PageAdminService::TYPE_DETAIL,
                PageAdminService::TYPE_SYSTEM,
            ])],
            'state' => ['sometimes', 'nullable', Rule::in(PageAdminService::STATES)],
            'menu_visible' => ['sometimes', Rule::in(['true', 'false', '1', '0', 1, 0, true, false])],
            'parent' => ['sometimes', 'nullable', 'string', 'max:160'],
            'sort' => ['sometimes', 'string', Rule::in(array_keys(PageAdminService::SORT_FIELDS))],
            'direction' => ['sometimes', 'string', Rule::in(['asc', 'desc'])],
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $result = $this->pages->list($validated);

        return $this->projections->ok(new ProjectionResult(
            items: $result['items'],
            page: $result['page'],
            pageSize: $result['page_size'],
            total: $result['total'],
            asOf: $this->businessDates->today()->value(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: $result['source_hash'],
            partial: false,
            partialReason: null,
            drilldown: ['resource' => 'iam_pages'],
        ), [
            'tree' => $result['tree'],
            'catalog_version' => $result['catalog_version'],
            'sort' => $result['sort'],
            'direction' => $result['direction'],
        ]);
    }

    public function show(string $pageCode): JsonResponse
    {
        $this->context->requirePrincipal();

        return ApiResponse::ok($this->pages->show($pageCode));
    }

    public function store(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'type' => ['required', Rule::in([
                PageAdminService::TYPE_DIRECTORY,
                PageAdminService::TYPE_PAGE,
                PageAdminService::TYPE_DETAIL,
                PageAdminService::TYPE_SYSTEM,
            ])],
            'page_code' => ['sometimes', 'nullable', 'string', 'max:160'],
            'route_key' => ['sometimes', 'nullable', 'string', 'max:160'],
            'component_key' => ['sometimes', 'nullable', 'string', 'max:160'],
            'required_read_code' => ['sometimes', 'nullable', 'string', 'max:120'],
            'name_zh' => ['sometimes', 'string', 'max:160', 'required_if:type,DIRECTORY'],
            'parent_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'icon_key' => ['sometimes', 'nullable', 'string', 'max:64'],
            'menu_visible' => ['sometimes', 'boolean'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->singleCompanyRules([
                'type', 'page_code', 'route_key', 'component_key', 'required_read_code',
                'name_zh', 'parent_id', 'sort_order', 'icon_key', 'menu_visible',
                'description', 'catalog_version', 'reason',
            ]),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.create', 'iam.page.created', 'iam.page.create'),
            payload: $data,
            operation: function () use ($data, $principal): array {
                $page = $this->pages->create($data, (int) $principal->userId());

                return [
                    'http_status' => 201,
                    'body' => $page,
                    'resource_type' => 'iam_page',
                    'resource_id' => (string) $page['page_code'],
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: true);
    }

    public function update(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'name_zh' => ['sometimes', 'string', 'max:160'],
            'parent_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'icon_key' => ['sometimes', 'nullable', 'string', 'max:64'],
            'menu_visible' => ['sometimes', 'boolean'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            // Identity/state fields are intentionally accepted by the HTTP
            // shape so the service can return the precise immutable-field
            // reason instead of a generic unknown-field failure.
            'page_code' => ['sometimes'],
            'route_key' => ['sometimes'],
            'component_key' => ['sometimes'],
            'required_read_code' => ['sometimes'],
            'node_type' => ['sometimes'],
            'type' => ['sometimes'],
            'protected' => ['sometimes'],
            'detail_of' => ['sometimes'],
            'state' => ['sometimes'],
            ...$this->singleCompanyRules([
                'expected_version', 'catalog_version', 'name_zh', 'parent_id', 'sort_order',
                'icon_key', 'menu_visible', 'description', 'reason', 'page_code',
                'route_key', 'component_key', 'required_read_code', 'node_type', 'type',
                'protected', 'detail_of', 'state',
            ]),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.update', 'iam.page.updated', 'iam.page.update'),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $page = $this->pages->update(
                    $pageCode,
                    $data,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                );

                return [
                    'http_status' => 200,
                    'body' => $page,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function publish(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.publish', 'iam.page.published', 'iam.page.publish'),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $page = $this->pages->publish(
                    $pageCode,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                    $data['reason'] ?? null,
                );

                return [
                    'http_status' => 200,
                    'body' => $page,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function disable(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.disable', 'iam.page.disabled', 'iam.page.disable'),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $page = $this->pages->disable(
                    $pageCode,
                    (int) $data['expected_version'],
                    (string) $data['reason'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                );

                return [
                    'http_status' => 200,
                    'body' => $page,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function destroy(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.delete', 'iam.page.deleted', 'iam.page.delete'),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $deleted = $this->pages->delete(
                    $pageCode,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                );

                return [
                    'http_status' => 200,
                    'body' => $deleted,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function sync(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            'dry_run' => ['sometimes', 'boolean'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            ...$this->singleCompanyRules(['reason', 'dry_run', 'catalog_version']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.page.sync', 'iam.page.catalog.synced', 'iam.page.sync'),
            payload: $data,
            operation: function () use ($data, $principal): array {
                $body = $this->pages->sync(
                    (string) $data['reason'],
                    (bool) ($data['dry_run'] ?? false),
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                );

                return [
                    'http_status' => 200,
                    'body' => $body,
                    'resource_type' => 'iam_catalog',
                    'resource_id' => (string) $body['catalog_version'],
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    /**
     * Compatibility read used by the existing role-authorization matrix. It
     * resolves the same database-published page state as /me/permissions and
     * never falls back to an independently managed page list.
     */
    public function catalog(): JsonResponse
    {
        $this->context->requirePrincipal();
        $pageCodes = $this->catalog->pageCodes();
        $directories = [];

        foreach ($this->publishedPages->publishedPages() as $page) {
            if ($page['node_type'] === PageAdminService::TYPE_DIRECTORY) {
                $directories[] = [
                    'page_code' => $page['page_code'],
                    'parent_code' => $page['parent_code'],
                    'name_zh' => $page['name_zh'],
                    'sort_order' => $page['sort_order'],
                ];
            }
        }

        return ApiResponse::ok([
            'pages' => $this->catalog->pages(),
            'action_definitions' => $this->actions->forPageCodes($pageCodes),
            'read_only' => true,
            'catalog_version' => $this->publishedPages->catalogVersion(),
            'directories' => $directories,
            'ui_nodes' => $this->publishedPages->uiNodes(),
            'assignable_page_codes' => $this->catalog->assignablePageCodes(),
        ]);
    }

    private function definition(string $name, string $auditAction, string $capability): CommandDefinition
    {
        return new CommandDefinition(
            name: $name,
            capability: $capability,
            anchor: AnchorType::COMPANY,
            idempotent: true,
            invariants: [],
            effect: null,
            auditAction: $auditAction,
        );
    }

    private function respond(CommandResult $result, bool $created): JsonResponse
    {
        $response = $created && ! $result->replayed
            ? ApiResponse::created($result->body)
            : ApiResponse::ok($result->body);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    /**
     * Single-company request-body whitelist. Query params are declared
     * explicitly by each read endpoint and never fed into a generic filter.
     *
     * @param  list<string>  $allowed
     * @return array<string, list<string>>
     */
    private function singleCompanyRules(array $allowed): array
    {
        $rules = [];
        foreach (array_keys(request()->request->all()) as $field) {
            if (! in_array($field, $allowed, true)) {
                $rules[(string) $field] = ['prohibited'];
            }
        }

        return $rules;
    }
}
