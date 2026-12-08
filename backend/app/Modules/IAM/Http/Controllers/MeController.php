<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\PermissionProjection;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\MfaPolicy;
use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Shared\ApiResponse;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Time\Clock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class MeController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly Clock $clock,
        private readonly PermissionProjection $permissions,
        private readonly PageActionCatalog $actions,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $user = User::query()->whereKey($principal->userId())->firstOrFail();
        $utcDate = $this->clock->now()->utc()->toDateString();

        return ApiResponse::ok([
            'id' => (int) $user->id,
            'username' => $user->username,
            'email' => $user->email,
            'employment_id' => $principal->employmentId(),
            'is_privileged' => $principal->isPrivileged(),
            'has_mfa' => $user->hasConfirmedMfa(),
            'mfa_verified' => $principal->hasMfa(),
            'auth_version' => $principal->authVersion(),
            'company_name' => $this->companyName(),
            'tenant_timezone' => app(CompanyProfileReader::class)->current()->timezone,
            // Project only the authorization generation this session is
            // bound to. Earlier versions are retained as history and must not
            // make a single current role appear twice.
            'roles' => BindingValidity::whereActiveOn(
                UserRole::query()
                    ->where('user_id', $principal->userId())
                    ->where('auth_version', $principal->authVersion())
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                        $query->where('status', 'ACTIVE'),
                        $utcDate,
                    )),
                $utcDate,
            )
                ->orderBy('role_code')
                ->pluck('role_code')
                ->unique()
                ->values()
                ->all(),
        ]);
    }

    public function capabilities(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $projection = $this->permissions->forUser(
            $principal->userId(),
            $principal->authVersion(),
        );

        return ApiResponse::ok([
            'capabilities' => $projection['grants'],
            'catalog_version' => $projection['catalog_version'],
            'auth_version' => $projection['auth_version'],
            'roles' => $projection['roles'],
            'wildcard' => $projection['wildcard'],
            'mfa_required' => $this->requiresMfa($principal->userId()),
            'mfa_verified' => $principal->hasMfa(),
        ]);
    }

    /**
     * Menu, action and field projection for the authenticated principal.
     *
     * Both this endpoint and the administrator preview consume the same
     * PermissionProjection, so visible pages, actions and denial reasons cannot
     * drift between the two surfaces.
     */
    public function permissions(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $projection = $this->permissions->forUser(
            $principal->userId(),
            $principal->authVersion(),
        );
        $visiblePageCodes = array_map(
            static fn (array $page): string => (string) $page['page_code'],
            $projection['accessible_pages'],
        );

        return ApiResponse::ok([
            'catalog_version' => $projection['catalog_version'],
            'menus' => $projection['menus'],
            'accessible_pages' => $projection['accessible_pages'],
            'ui_business_permissions' => $projection['ui_business_permissions'],
            'page_actions' => $projection['page_actions'],
            'grants' => $projection['grants'],
            'actions' => $projection['action_codes'],
            'action_codes' => $projection['action_codes'],
            'action_definitions' => $this->actions->forPageCodes($visiblePageCodes),
            'field_capabilities' => $projection['field_capabilities'],
            'scope_labels' => $projection['scope_labels'],
            'auth_version' => $projection['auth_version'],
            'roles' => $projection['roles'],
            'pages' => $projection['pages'],
            'denied' => $projection['denied'],
            'wildcard' => $projection['wildcard'],
        ]);
    }

    private function companyName(): string
    {
        return app(CompanyProfileReader::class)->current()->name;
    }

    private function requiresMfa(int $userId): bool
    {
        $user = User::query()
            ->whereKey($userId)
            ->first();

        return $user instanceof User
            && app(MfaPolicy::class)->challengeRequired($user);
    }
}
