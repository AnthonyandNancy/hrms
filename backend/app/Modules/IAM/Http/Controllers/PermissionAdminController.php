<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PagePermissionService;
use App\Modules\IAM\Services\PageUiPermissionService;
use App\Modules\IAM\Services\PermissionAdminService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Capability-guarded administration of the database-published permission
 * catalogue. Executable capability semantics remain code-owned; this
 * controller only exposes whitelisted metadata, lifecycle and versioned
 * optimistic concurrency.
 */
final class PermissionAdminController
{
    public const MOVE_RULES = [
        'move_from' => ['sometimes', 'required', 'array:page_code,action_key,expected_version,target_action_key'],
        'move_from.page_code' => ['required_with:move_from', 'string', 'max:160'],
        'move_from.action_key' => ['required_with:move_from', 'string', 'max:120'],
        'move_from.expected_version' => ['required_with:move_from', 'integer', 'min:1'],
        'move_from.target_action_key' => ['required_with:move_from', 'string', 'max:120'],
    ];

    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PermissionAdminService $permissions,
        private readonly PagePermissionService $pagePermissions,
        private readonly PageUiPermissionService $pageUiPermissions,
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
        private readonly CompanyBusinessDate $businessDates,
        private readonly CatalogPublicationLock $catalogLock,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->context->requirePrincipal();
        $validated = $request->validate([
            'code' => ['sometimes', 'nullable', 'string', 'max:120'],
            'name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'module' => ['sometimes', 'nullable', 'string', 'max:64'],
            'state' => ['sometimes', 'nullable', Rule::in(PermissionAdminService::STATES)],
            'risk' => ['sometimes', 'nullable', Rule::in(PermissionAdminService::RISKS)],
            'resource' => ['sometimes', 'nullable', 'string', 'max:120'],
            'action' => ['sometimes', 'nullable', 'string', 'max:120'],
            'related_page' => ['sometimes', 'nullable', 'string', 'max:160'],
            'page_code' => ['sometimes', 'nullable', 'string', 'max:160'],
            'role' => ['sometimes', 'nullable', 'string', 'max:64'],
            'implemented' => ['sometimes', Rule::in(['true', 'false', '1', '0', 1, 0, true, false])],
            'sort' => ['sometimes', 'string', Rule::in(array_keys(PermissionAdminService::SORT_FIELDS))],
            'direction' => ['sometimes', 'string', Rule::in(['asc', 'desc'])],
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $result = $this->permissions->list($validated);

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
            drilldown: ['resource' => 'capabilities'],
        ), [
            'catalog_version' => $result['catalog_version'],
            'sort' => $result['sort'],
            'direction' => $result['direction'],
        ]);
    }

    public function show(Request $request, string $code): JsonResponse
    {
        $this->context->requirePrincipal();

        $includePageOptions = $request->query('include') === 'page_options';

        return ApiResponse::ok($this->permissions->show($code, $includePageOptions));
    }

    public function store(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'code' => ['required', 'string', 'max:120'],
            'name_zh' => ['sometimes', 'nullable', 'string', 'max:160'],
            'module_code' => ['sometimes', 'nullable', 'string', 'max:64'],
            'description_zh' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->identityRules(),
            ...$this->singleCompanyRules([
                'code', 'name_zh', 'module_code', 'description_zh', 'catalog_version', 'reason',
                'resource', 'actions', 'actions_json', 'anchor_types', 'anchor_types_json',
                'field_profile_max', 'risk', 'sod_group', 'description', 'registry_ref',
                'api', 'apis', 'method', 'path', 'route', 'protected', 'version', 'state',
            ]),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.permission.create', 'iam.permission.created', 'iam.permission.create'),
            payload: $data,
            operation: function () use ($data, $principal): array {
                $permission = $this->permissions->create($data, (int) $principal->userId());

                return [
                    'http_status' => 201,
                    'body' => $permission,
                    'resource_type' => 'capability',
                    'resource_id' => (string) $permission['code'],
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: true);
    }

    public function update(Request $request, string $code): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'name_zh' => ['sometimes', 'string', 'max:160'],
            'module_code' => ['sometimes', 'nullable', 'string', 'max:64'],
            'description_zh' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->identityRules(),
            ...$this->singleCompanyRules([
                'expected_version', 'catalog_version', 'name_zh', 'module_code', 'description_zh', 'reason',
                'code', 'resource', 'actions', 'actions_json', 'anchor_types', 'anchor_types_json',
                'field_profile_max', 'risk', 'sod_group', 'description', 'registry_ref',
                'api', 'apis', 'method', 'path', 'route', 'protected', 'version', 'state',
            ]),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.permission.update', 'iam.permission.updated', 'iam.permission.update'),
            payload: ['code' => $code, ...$data],
            operation: function () use ($code, $data, $principal): array {
                $permission = $this->permissions->update(
                    $code,
                    $data,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                );

                return [
                    'http_status' => 200,
                    'body' => $permission,
                    'resource_type' => 'capability',
                    'resource_id' => $code,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function activate(Request $request, string $code): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.permission.activate', 'iam.permission.activated', 'iam.permission.activate'),
            payload: ['code' => $code, ...$data],
            operation: function () use ($code, $data, $principal): array {
                $permission = $this->permissions->activate(
                    $code,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                    isset($data['reason']) ? (string) $data['reason'] : null,
                );

                return [
                    'http_status' => 200,
                    'body' => $permission,
                    'resource_type' => 'capability',
                    'resource_id' => $code,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function retire(Request $request, string $code): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.permission.retire', 'iam.permission.retired', 'iam.permission.retire'),
            payload: ['code' => $code, ...$data],
            operation: function () use ($code, $data, $principal): array {
                $permission = $this->permissions->retire(
                    $code,
                    (int) $data['expected_version'],
                    (string) $data['reason'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                );

                return [
                    'http_status' => 200,
                    'body' => $permission,
                    'resource_type' => 'capability',
                    'resource_id' => $code,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function destroy(Request $request, string $code): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition('iam.permission.delete', 'iam.permission.deleted', 'iam.permission.retire'),
            payload: ['code' => $code, ...$data],
            operation: function () use ($code, $data, $principal): array {
                $deleted = $this->permissions->delete(
                    $code,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                    (int) $data['catalog_version'],
                );

                return [
                    'http_status' => 200,
                    'body' => $deleted,
                    'resource_type' => 'capability',
                    'resource_id' => $code,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function pageUiPermissions(string $pageCode): JsonResponse
    {
        $this->context->requirePrincipal();

        return ApiResponse::ok($this->pageUiPermissions->show($pageCode));
    }

    public function replacePageUiPermissions(Request $request, string $pageCode): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->replacePageUiPermissionsWithLock($request, $pageCode));
    }

    private function replacePageUiPermissionsWithLock(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:0'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            ...PageUiPermissionService::snapshotRules(),
            'impact_hash' => ['sometimes', 'string', 'max:64'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            ...$this->singleCompanyRules(['expected_version', 'catalog_version', 'operations', 'permissions', 'impact_hash', 'reason']),
        ]);

        $result = $this->commands->run(
            definition: $this->definition(
                'iam.page.ui_permissions.replace',
                'iam.page.ui_permissions.changed',
                'iam.page.bind-permission',
            ),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $detail = $this->pageUiPermissions->replace(
                    $pageCode,
                    $data,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                );

                return [
                    'http_status' => 200,
                    'body' => $detail,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function pagePermissions(string $pageCode): JsonResponse
    {
        $this->context->requirePrincipal();

        return ApiResponse::ok($this->pagePermissions->show($pageCode));
    }

    public function replacePagePermissions(Request $request, string $pageCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $this->assertNoArbitraryActionFields($request);
        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'read_capability' => ['required', 'string', 'max:120'],
            'actions' => ['present', 'array', 'max:160'],
            'actions.*.action_key' => ['required', 'string', 'max:120'],
            'actions.*.capability_code' => ['required', 'string', 'max:120'],
            'actions.*.sort_order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'actions.*.state' => ['sometimes', 'string', Rule::in(['ACTIVE', 'RETIRED'])],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            'confirm_remove_orphans' => ['sometimes', 'boolean'],
            'confirm_move' => ['sometimes', 'boolean'],
            ...self::MOVE_RULES,
            ...$this->singleCompanyRules([
                'expected_version', 'catalog_version', 'read_capability', 'actions',
                'reason', 'confirm_remove_orphans', 'move_from', 'confirm_move',
            ]),
        ]);

        if (isset($data['move_from']) && ! $this->pagePermissions->canBindPagePermissions($principal)) {
            throw new AuthorizationException;
        }

        $result = $this->commands->run(
            definition: $this->definition(
                'iam.page.permissions.replace',
                'iam.page.permissions.changed',
                'iam.page.bind-permission',
            ),
            payload: ['page_code' => $pageCode, ...$data],
            operation: function () use ($pageCode, $data, $principal): array {
                $detail = $this->pagePermissions->replace(
                    $pageCode,
                    $data,
                    (int) $data['expected_version'],
                    (int) $principal->userId(),
                );

                return [
                    'http_status' => 200,
                    'body' => $detail,
                    'resource_type' => 'iam_page',
                    'resource_id' => $pageCode,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    private function definition(
        string $name,
        string $auditAction,
        string $capability = 'iam.permission.update',
    ): CommandDefinition {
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
     * Laravel validation returns only declared fields, so nested API/method
     * fields would otherwise disappear before the service can reject them.
     * Inspect the raw action rows to preserve the stable immutability error.
     */
    private function assertNoArbitraryActionFields(Request $request): void
    {
        $raw = $request->input('actions');
        if (! is_array($raw)) {
            return;
        }

        $allowed = ['action_key', 'capability_code', 'sort_order', 'state'];
        foreach (array_values($raw) as $index => $row) {
            if (! is_array($row)) {
                continue;
            }

            foreach (array_keys($row) as $field) {
                if (! in_array((string) $field, $allowed, true)) {
                    throw new ValidationException(
                        ["actions.{$index}.{$field}" => ['Page action API, method, route and label are code-owned.']],
                        'The given data was invalid.',
                        ['reason' => 'ACTION_IDENTITY_IMMUTABLE', 'field' => (string) $field],
                    );
                }
            }
        }
    }

    /**
     * Identity fields are accepted by HTTP validation so the service can return
     * a stable CAPABILITY_IDENTITY_IMMUTABLE reason instead of a generic
     * unknown-field failure.
     *
     * @return array<string, list<string>>
     */
    private function identityRules(): array
    {
        $rules = [];
        foreach ([
            'resource', 'actions', 'actions_json', 'anchor_types', 'anchor_types_json',
            'field_profile_max', 'risk', 'sod_group', 'description', 'registry_ref',
            'api', 'apis', 'method', 'path', 'route', 'protected', 'version', 'state',
        ] as $field) {
            $rules[$field] = ['sometimes'];
        }

        return $rules;
    }

    /**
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
