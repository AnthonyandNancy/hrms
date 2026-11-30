<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Services\PageAdminService;
use App\Shared\ApiResponse;
use Illuminate\Http\JsonResponse;

/**
 * Read-only compiled registry used by page administration to choose a real
 * route/component/read/action tuple. It never exposes runtime disk paths and
 * never allows the caller to supply a new executable identity.
 */
final class RegisteredResourceController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PageAdminService $pages,
    ) {}

    public function index(): JsonResponse
    {
        $this->context->requirePrincipal();

        return ApiResponse::ok($this->pages->registeredResources());
    }
}
