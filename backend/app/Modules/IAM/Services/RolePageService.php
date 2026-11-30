<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

final class RolePageService
{
    public function __construct(
        private readonly PermissionResourceCatalog $catalog,
        private readonly AuthorizationMaterializer $materializer,
        private readonly Clock $clock,
    ) {}

    /**
     * @return array{role_code: string, pages: list<array<string, mixed>>, page_codes: list<string>}
     */
    public function show(string $roleCode): array
    {
        $role = $this->roleOrFail($roleCode);
        $assignablePageCodes = $this->catalog->assignablePageCodes();
        $assignable = array_fill_keys($assignablePageCodes, true);
        $pageCodes = RolePage::query()
            ->where('role_code', (string) $role->code)
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->filter(static fn (string $code): bool => isset($assignable[$code]))
            ->values()
            ->all();
        $set = array_fill_keys($pageCodes, true);

        $pages = array_values(array_filter(
            $this->catalog->assignablePages(),
            static fn (array $page): bool => isset($set[(string) $page['page_code']]),
        ));

        return ['role_code' => (string) $role->code, 'pages' => $pages, 'page_codes' => $pageCodes];
    }

    /**
     * Replace a single role's compatibility page grants. The authorization
     * materializer is the only path that rebuilds role-derived authority and
     * replays every affected user once in the same transaction.
     *
     * @param  list<string>  $pageCodes
     * @return array{role_code: string, pages: list<array<string, mixed>>, page_codes: list<string>}
     */
    public function replace(string $roleCode, array $pageCodes, bool $materialize = true): array
    {
        $role = $this->roleOrFail($roleCode);

        if ($role->isProtected()) {
            throw new ConflictException(
                'The protected SUPER_ADMIN role cannot be changed through this operation.',
                ['reason' => 'PROTECTED_ROLE_IMMUTABLE'],
            );
        }

        $known = $this->catalog->assignablePageCodes();
        $unknown = array_values(array_diff($pageCodes, $known));

        if ($unknown !== []) {
            throw new ValidationException(
                ['pages' => ['Unknown page code(s): '.implode(', ', $unknown)]],
                'The given data was invalid.',
                ['reason' => 'UNKNOWN_PAGE_CODE', 'unknown' => $unknown],
            );
        }

        $unique = array_values(array_unique(array_map(static fn (mixed $code): string => (string) $code, $pageCodes)));

        DB::transaction(function () use ($role, $unique, $materialize): void {
            RolePage::query()->where('role_code', (string) $role->code)->delete();

            foreach ($unique as $pageCode) {
                RolePage::query()->create([
                    'role_code' => (string) $role->code,
                    'page_code' => $pageCode,
                    'created_at' => $this->clock->now(),
                ]);
            }

            if ($materialize) {
                $this->materializer->rebuildForRole((string) $role->code, 'role.pages.changed', true);
            }
        });

        return $this->show((string) $role->code);
    }

    private function roleOrFail(string $roleCode): Role
    {
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        return $role;
    }
}
