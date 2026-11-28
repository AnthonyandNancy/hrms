<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\Engagement\Contracts\NoticeWorkspaceDirectory;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\ManagementShortcutCatalog;
use App\Modules\IAM\Authorization\PermissionProjection;
use App\Shared\ApiResponse;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Http\JsonResponse;

/**
 * Management workspace projection.
 *
 * This is deliberately not an employee self-service portal. It requires no
 * employment link, never projects personal attendance/leave/payslips and
 * composes only management shortcuts the caller is authorized to open.
 */
final class WorkspaceController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PermissionProjection $permissions,
        private readonly NoticeWorkspaceDirectory $notices,
        private readonly CompanyBusinessDate $businessDates,
        private readonly Clock $clock,
    ) {}

    public function show(): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $projection = $this->permissions->forUser($principal->userId(), $principal->authVersion());
        $actions = array_fill_keys($projection['action_codes'], true);
        $account = \App\Modules\IAM\Models\User::query()->whereKey($principal->userId())->first();

        return ApiResponse::ok([
            'employment_linked' => $principal->employmentId() !== null,
            'actor' => [
                'userId' => $principal->userId(),
                'username' => $account?->username,
                'roles' => $projection['roles'],
            ],
            'businessDate' => $this->businessDates->today()->value(),
            'shortcuts' => ManagementShortcutCatalog::forActions($actions),
            // Notice delivery remains owned by Engagement. The workspace only
            // asks for it when the account holds the notice-read capability,
            // so an account with no business grants cannot receive a
            // management notice feed through this shell endpoint.
            'notices' => isset($actions['engagement.notice.read'])
                ? $this->notices->forUser($principal->userId())
                : [],
            'freshness' => $this->clock->now()->toIso8601ZuluString(),
        ]);
    }
}
