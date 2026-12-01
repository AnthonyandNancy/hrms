<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

final class RolePageService
{
    public function __construct(
        private readonly PermissionResourceCatalog $catalog,
        private readonly PageCatalogRepository $publishedPages,
        private readonly RegisteredResourceCatalog $registered,
        private readonly AuthorizationMaterializer $materializer,
        private readonly AuditRecorder $audit,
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
     * Add the compiled system-permissions page to an existing eligible
     * SYSTEM_ADMIN without replacing any operator-managed grants.
     */
    public function ensureSystemAdminPermissionsPageGrant(): bool
    {
        return DB::transaction(function (): bool {
            $role = Role::query()->whereKey('SYSTEM_ADMIN')->lockForUpdate()->first();

            if (! $role instanceof Role || (string) $role->kind !== 'NORMAL' || (string) $role->status !== 'ACTIVE') {
                return false;
            }

            $resource = $this->registered->find('system-permissions');
            $page = $this->publishedPages->findActive('system-permissions');
            if ($resource === null || $page === null || (string) $page['page_code'] !== 'system-permissions') {
                return false;
            }

            $assignment = RolePage::query()->firstOrCreate([
                'role_code' => 'SYSTEM_ADMIN',
                'page_code' => 'system-permissions',
            ], [
                'created_at' => $this->clock->now(),
            ]);

            if (! $assignment->wasRecentlyCreated) {
                return false;
            }

            $role->forceFill([
                'version' => (int) $role->version + 1,
                'updated_at' => $this->clock->now(),
            ])->save();

            $this->materializer->rebuildForRole('SYSTEM_ADMIN', 'iam.role.page_grant.repaired', true);
            $this->audit->record(
                actorUserId: null,
                action: 'iam.role.page_grant.repaired',
                aggregateType: 'role',
                aggregateId: 'SYSTEM_ADMIN',
                before: ['page_grant_exists' => false],
                after: ['page_grant_exists' => true, 'page_code' => 'system-permissions'],
                metadata: ['reason' => 'repair system-permissions page grant'],
            );

            return true;
        });
    }

    /**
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
