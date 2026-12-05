<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\RoleAuthorizationService;
use App\Modules\IAM\Services\RolePageService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Atomic role authorization save (ADR-0035 / ADR-0036).
 *
 * The controller only validates transport shape and delegates the role lock,
 * catalog check, page/action rules, one transactional replacement, replay and
 * audit to RoleAuthorizationService.
 */
final class RoleAuthorizationController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly RoleAuthorizationService $authorizations,
        private readonly CommandRunner $commands,
        private readonly RolePageService $rolePages,
        private readonly CatalogPublicationLock $catalogLock,
    ) {}

    public function show(string $id): JsonResponse
    {
        return ApiResponse::ok($this->rolePages->authorization($id));
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->updateWithCatalogLock($request, $id));
    }

    private function updateWithCatalogLock(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();

        $data = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'pages' => ['present', 'array', 'max:160'],
            'pages.*' => ['required', 'string', 'max:120'],
            'capabilities' => ['sometimes', 'array', 'max:512'],
            'capabilities.*.capability' => ['required', 'string', 'max:120'],
            'capabilities.*.anchor_type' => ['required', 'string', 'max:24'],
            'capabilities.*.anchor_mode' => ['sometimes', 'string', 'in:FIXED,BINDING'],
            'capabilities.*.anchor_key' => ['sometimes', 'string', 'max:64'],
            'capabilities.*.anchor_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'capabilities.*.field_profile' => ['required', 'string', 'max:24'],
            'ui_permissions' => ['sometimes', 'array', 'max:256'],
            'ui_permissions.*.permission_key' => ['required', 'string', 'max:120'],
            'ui_permissions.*.operations' => ['required', 'array', 'max:64'],
            'ui_permissions.*.operations.*' => ['required', 'string', 'max:64'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);

        $expectedVersion = (int) $data['expected_version'];
        $catalogVersion = (int) $data['catalog_version'];
        $pageCodes = array_values(array_unique(array_map(
            static fn (mixed $code): string => (string) $code,
            (array) $data['pages'],
        )));
        $capabilities = array_key_exists('capabilities', $data) ? array_values((array) $data['capabilities']) : null;
        $uiPermissions = array_key_exists('ui_permissions', $data) ? array_values((array) $data['ui_permissions']) : null;
        $reason = isset($data['reason']) ? (string) $data['reason'] : null;
        $payload = [
            'role_code' => $id,
            'expected_version' => $expectedVersion,
            'catalog_version' => $catalogVersion,
            'pages' => $pageCodes,
            'capabilities' => $capabilities,
            'ui_permissions' => $uiPermissions,
            'reason' => $reason,
        ];

        $result = $this->commands->run(
            definition: new CommandDefinition(
                name: 'iam.role.authorization.replace',
                capability: 'iam.role.authorize',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: RoleAuthorizationService::AUDIT_ACTION,
            ),
            payload: $payload,
            operation: function () use (
                $id,
                $expectedVersion,
                $catalogVersion,
                $pageCodes,
                $capabilities,
                $uiPermissions,
                $principal,
                $reason,
            ): array {
                $body = $this->authorizations->replace(
                    roleCode: $id,
                    expectedVersion: $expectedVersion,
                    catalogVersion: $catalogVersion,
                    pages: $pageCodes,
                    grants: $capabilities ?? [],
                    uiPermissions: $uiPermissions,
                    replaceCapabilities: $capabilities !== null,
                    actorUserId: (int) $principal->userId(),
                    reason: $reason,
                );

                return [
                    'http_status' => 200,
                    'body' => $body,
                    'resource_type' => 'role',
                    'resource_id' => (string) ($body['role']['code'] ?? $id),
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result);
    }

    private function respond(CommandResult $result): JsonResponse
    {
        $response = ApiResponse::ok($result->body);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }
}
