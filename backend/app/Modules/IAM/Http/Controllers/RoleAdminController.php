<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\RoleAdminService;
use App\Modules\IAM\Services\RoleValidityLimitService;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class RoleAdminController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly RoleAdminService $roles,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly CommandRunner $commands,
        private readonly CatalogPublicationLock $catalogLock,
        private readonly UserRoleBindingService $roleBindings,
        private readonly RoleValidityLimitService $validityLimits,
        private readonly Clock $clock,
    ) {}

    public function show(string $id): JsonResponse
    {
        return ApiResponse::ok($this->roles->detail($id));
    }

    public function store(Request $request): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->storeWithCatalogLock($request));
    }

    private function storeWithCatalogLock(Request $request): JsonResponse
    {
        $this->assertStrictRawExpiryDate($request);
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'code' => ['required', 'string', 'max:64'],
            'name' => ['required', 'string', 'min:3', 'max:120'],
            'purpose' => ['required', 'string', 'min:8', 'max:255'],
            'kind' => ['sometimes', 'string', 'in:NORMAL,TEMPORARY'],
            'status' => ['sometimes', 'string', 'in:ACTIVE,DRAFT'],
            'expires_at' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
            'capabilities' => ['sometimes', 'array', 'max:64'],
            'capabilities.*.capability' => ['required_with:capabilities', 'string', 'max:120'],
            'capabilities.*.anchor_type' => ['required_with:capabilities', 'string', 'max:24'],
            'capabilities.*.anchor_mode' => ['sometimes', 'string', 'max:16'],
            'capabilities.*.anchor_key' => ['sometimes', 'string', 'max:64'],
            'capabilities.*.anchor_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'capabilities.*.field_profile' => ['required_with:capabilities', 'string', 'max:24'],
        ]);

        $payload = [
            'code' => (string) $data['code'],
            'name' => (string) $data['name'],
            'purpose' => (string) $data['purpose'],
            'owner' => $principal->userId(),
            'kind' => (string) ($data['kind'] ?? 'NORMAL'),
            'status' => (string) ($data['status'] ?? 'ACTIVE'),
            'expires_at' => isset($data['expires_at']) ? (string) $data['expires_at'] : null,
            'capabilities' => array_values((array) ($data['capabilities'] ?? [])),
            'reason' => isset($data['reason']) ? (string) $data['reason'] : null,
        ];
        $this->adminProtection->assertRoleGrantListAllowed((int) $principal->userId(), $payload['capabilities']);

        $result = $this->commands->run(
            definition: $this->definition('iam.role.create', 'iam.role.created', 'iam.role.create'),
            payload: $payload,
            operation: function () use ($payload): array {
                $role = $this->roles->create($payload);

                return [
                    'http_status' => 201,
                    'body' => $role,
                    'resource_type' => 'role',
                    'resource_id' => (string) $role['code'],
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: true);
    }

    private function assertStrictRawExpiryDate(Request $request): void
    {
        $payload = json_decode($request->getContent(), true);

        if (! is_array($payload) || ! array_key_exists('expires_at', $payload) || $payload['expires_at'] === null) {
            return;
        }

        $value = $payload['expires_at'];

        if (is_string($value) && $value !== trim($value)) {
            throw new ValidationException([
                'expires_at' => ['Role expiry must not contain surrounding whitespace.'],
            ]);
        }
    }

    public function copy(Request $request, string $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->copyWithCatalogLock($request, $id));
    }

    private function copyWithCatalogLock(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'code' => ['required', 'string', 'max:64'],
            'name' => ['required', 'string', 'min:3', 'max:120'],
            'purpose' => ['required', 'string', 'min:8', 'max:255'],
        ]);

        $payload = [
            'source_role' => $id,
            'code' => (string) $data['code'],
            'name' => (string) $data['name'],
            'purpose' => (string) $data['purpose'],
            'owner' => $principal->userId(),
        ];
        /** @var Role|null $source */
        $source = Role::query()->whereKey(strtoupper(trim($id)))->first();

        if ($source === null) {
            throw new NotFoundOrForbiddenException;
        }

        $sourceGrants = RoleCapability::query()
            ->where('role_code', (string) $source->code)
            ->orderBy('id')
            ->get()
            ->map(static fn (RoleCapability $grant): array => [
                'capability' => (string) $grant->capability_code,
                'anchor_type' => (string) $grant->anchor_type,
                'anchor_mode' => (string) $grant->anchor_mode,
                'anchor_key' => (string) $grant->anchor_key,
                'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                'field_profile' => (string) $grant->field_profile,
            ])->all();
        $this->adminProtection->assertRoleGrantListAllowed((int) $principal->userId(), $sourceGrants);

        $result = $this->commands->run(
            definition: $this->definition('iam.role.copy', 'iam.role.copied', 'iam.role.copy'),
            payload: $payload,
            operation: function () use ($payload, $id): array {
                $role = $this->roles->copy($id, $payload);

                return [
                    'http_status' => 201,
                    'body' => $role,
                    'resource_type' => 'role',
                    'resource_id' => (string) $role['code'],
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: true);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->updateWithCatalogLock($request, $id));
    }

    private function updateWithCatalogLock(Request $request, string $id): JsonResponse
    {
        $this->assertStrictRawExpiryDate($request);
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'min:3', 'max:120'],
            'purpose' => ['sometimes', 'nullable', 'string', 'min:8', 'max:255'],
            'kind' => ['sometimes', 'string', 'in:NORMAL,TEMPORARY'],
            'expires_at' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'status' => ['prohibited'],
        ]);

        $payload = ['role_code' => strtoupper($id), 'patch' => $data];

        $result = $this->commands->run(
            definition: $this->definition('iam.role.rename', 'iam.role.renamed', 'iam.role.update'),
            payload: $payload,
            operation: function () use ($id, $data): array {
                $role = $this->roles->rename($id, $data, (int) $this->context->requirePrincipal()->userId());

                return [
                    'http_status' => 200,
                    'body' => $role,
                    'resource_type' => 'role',
                    'resource_id' => (string) ($role['code'] ?? $id),
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => DB::transaction(function () use ($request, $id): JsonResponse {
            // Establish the command's consistent snapshot only after waiting
            // for writers that hold this role while publishing domain references.
            Role::query()->whereKey(strtoupper(trim($id)))->lockForUpdate()->first(['code']);

            return $this->destroyWithCatalogLock($request, $id);
        }));
    }

    private function destroyWithCatalogLock(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();

        $result = $this->commands->run(
            definition: $this->definition('iam.role.delete', 'iam.role.deleted', 'iam.role.delete'),
            payload: ['role_code' => $id],
            operation: function () use ($id): array {
                return [
                    'http_status' => 200,
                    'body' => $this->roles->delete($id),
                    'resource_type' => 'role',
                    'resource_id' => $id,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function disablePreview(string $id): JsonResponse
    {
        return ApiResponse::ok($this->roles->disablePreview($id));
    }

    public function disable(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate(['reason' => ['sometimes', 'nullable', 'string', 'max:255']]);
        $payload = ['role_code' => $id, 'reason' => $data['reason'] ?? null];
        $result = $this->commands->run(
            definition: $this->definition('iam.role.disable', 'iam.role.disabled', 'iam.role.update'),
            payload: $payload,
            operation: fn (): array => ['http_status' => 200,
                'body' => $this->roles->disable($id, (int) $principal->userId(), $payload['reason']),
                'resource_type' => 'role', 'resource_id' => strtoupper($id)],
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function activate(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $result = $this->commands->run(
            definition: $this->definition('iam.role.activate', 'iam.role.activated', 'iam.role.update'),
            payload: ['role_code' => $id],
            operation: fn (): array => ['http_status' => 200,
                'body' => $this->roles->activate($id, (int) $principal->userId()),
                'resource_type' => 'role', 'resource_id' => strtoupper($id)],
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function members(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'valid_from' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
        ]);
        $start = isset($data['valid_from'])
            ? (string) $data['valid_from']
            : $this->clock->now()->utc()->toDateString();
        $payload = $this->roleBindings->membersForRole($id);
        $payload['validity_limits'] = [
            $this->validityLimits->forRole(
                (int) $this->context->requirePrincipal()->userId(),
                (string) $payload['role_code'],
                $start,
            ),
        ];

        return ApiResponse::ok($payload);
    }

    public function memberChanges(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $this->assertStrictRawMemberDates($request);
        $data = $request->validate([
            'expected_role_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            'acknowledge_sod_risk' => ['sometimes', 'boolean'],
            'changes' => ['required', 'array', 'min:1', 'max:50'],
            'changes.*.user_id' => ['required', 'integer', 'min:1'],
            'changes.*.expected_user_version' => ['required', 'integer', 'min:1'],
            'changes.*.operation' => ['required', 'string', Rule::in(['UPSERT', 'REVOKE'])],
            'changes.*.binding_id' => ['sometimes', 'string', 'size:26'],
            'changes.*.parameters' => ['sometimes', 'array'],
            'changes.*.parameters.*' => ['array:key,anchor_type,anchor_id'],
            'changes.*.parameters.*.key' => ['required_with:changes.*.parameters', 'string', 'max:64'],
            'changes.*.parameters.*.anchor_type' => ['required_with:changes.*.parameters', 'string', Rule::in(['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'])],
            'changes.*.parameters.*.anchor_id' => ['present', 'nullable', 'integer', 'min:1'],
            'changes.*.valid_from' => ['required_if:changes.*.operation,UPSERT', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'changes.*.valid_to' => ['nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
        ]);

        return ApiResponse::ok($this->roleBindings->replaceMembers(
            roleCode: $id,
            expectedRoleVersion: (int) $data['expected_role_version'],
            catalogVersion: (int) $data['catalog_version'],
            changes: array_values((array) $data['changes']),
            reason: (string) $data['reason'],
            actorUserId: (int) $principal->userId(),
            request: $request,
            acknowledgeSodRisk: (bool) ($data['acknowledge_sod_risk'] ?? false),
        ));
    }

    public function capabilities(Request $request, string $id): JsonResponse
    {
        return ApiResponse::error(
            'LEGACY_WRITE_RETIRED',
            'The split role capability write is retired. Use the atomic role authorization endpoint.',
            410,
            [
                'reason' => 'LEGACY_WRITE_RETIRED',
                'replacement' => '/v1/roles/'.$id.'/authorization',
                'role_pages_written' => false,
                'role_capabilities_written' => false,
            ],
        );
    }

    private function assertStrictRawMemberDates(Request $request): void
    {
        $payload = json_decode($request->getContent(), true);
        $changes = is_array($payload) ? ($payload['changes'] ?? null) : null;
        if (! is_array($changes)) {
            return;
        }

        foreach ($changes as $index => $change) {
            if (! is_array($change)) {
                continue;
            }

            foreach (['valid_from', 'valid_to'] as $field) {
                $value = $change[$field] ?? null;
                if (is_string($value) && $value !== trim($value)) {
                    throw new ValidationException([
                        "changes.{$index}.{$field}" => ['Dates must not contain surrounding whitespace.'],
                    ]);
                }
            }
        }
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
}
