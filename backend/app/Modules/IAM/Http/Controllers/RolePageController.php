<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\RolePageService;
use App\Shared\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class RolePageController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly RolePageService $rolePages,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly PermissionResourceCatalog $catalog,
        private readonly PageActionCatalog $actions,
    ) {}

    /**
     * Full code-owned page catalogue for the authorization matrix. This is
     * intentionally separate from /me/permissions, which only returns pages
     * granted to the caller and therefore cannot populate an editor.
     */
    public function catalog(): JsonResponse
    {
        return ApiResponse::ok([
            'pages' => $this->catalog->pages(),
            'action_definitions' => $this->actions->forPageCodes($this->catalog->pageCodes()),
            'read_only' => true,
        ]);
    }

    public function index(string $id): JsonResponse
    {
        return ApiResponse::ok($this->rolePages->show($id));
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $data = $request->validate([
            'pages' => ['required', 'array', 'max:160'],
            'pages.*' => ['required', 'string', 'max:120'],
        ]);

        /** @var Role|null $role */
        $role = Role::query()->whereKey(strtoupper(trim($id)))->first();

        if ($role instanceof Role && ! $role->isProtected()) {
            $grants = RoleCapability::query()
                ->where('role_code', (string) $role->code)
                ->orderBy('id')
                ->get()
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])
                ->all();
            $this->adminProtection->assertRoleGrantListAllowed((int) $principal->userId(), $grants);
        }

        return ApiResponse::ok($this->rolePages->replace($id, array_values((array) $data['pages'])));
    }
}
