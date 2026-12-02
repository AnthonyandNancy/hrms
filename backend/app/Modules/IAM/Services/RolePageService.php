<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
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
        private readonly PageCatalogRepository $publishedPages,
        private readonly AuthorizationMaterializer $materializer,
        private readonly Clock $clock,
    ) {}

    /**
     * Compatibility read for the role-authorization workbench. It returns the
     * same selected page/action/scope/field union as the atomic write so old
     * GET /roles/{id}/pages clients do not need a second authority source.
     *
     * @return array{role_code: string, version: int, pages: list<array<string, mixed>>, page_codes: list<string>, capabilities: list<array<string, mixed>>}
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

        return [
            'role_code' => (string) $role->code,
            'version' => (int) $role->version,
            'pages' => $pages,
            'page_codes' => $pageCodes,
            'capabilities' => RoleCapability::query()
                ->where('role_code', (string) $role->code)
                ->orderBy('capability_code')
                ->orderBy('anchor_type')
                ->orderBy('anchor_key')
                ->get()
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])
                ->values()
                ->all(),
        ];
    }

    /**
     * Canonical authorization read. Grants remain one row per stable anchor identity.
     *
     * @return array{role_code: string, version: int, pages: list<array<string, mixed>>, page_codes: list<string>, grants: list<array<string, mixed>>}
     */
    public function authorization(string $roleCode): array
    {
        $projection = $this->show($roleCode);

        return [
            'role_code' => $projection['role_code'],
            'version' => $projection['version'],
            'pages' => $projection['pages'],
            'page_codes' => $projection['page_codes'],
            'grants' => $projection['capabilities'],
        ];
    }

    /**
     * Validate the page half of an atomic role authorization. A page must be
     * both an assignable business page and currently published/active. The
     * returned details feed the caller's missing-read and action-page checks.
     *
     * @param  list<mixed>  $pageCodes
     * @return array{page_codes: list<string>, pages: array<string, array<string, mixed>>}
     */
    public function validateAuthorizationPages(array $pageCodes): array
    {
        $assignable = array_fill_keys($this->catalog->assignablePageCodes(), true);
        $unique = [];
        $pages = [];

        foreach ($pageCodes as $index => $rawPageCode) {
            $pageCode = trim((string) $rawPageCode);

            if (isset($unique[$pageCode])) {
                continue;
            }

            $published = $this->publishedPages->findActive($pageCode);

            if ($pageCode === '' || ! isset($assignable[$pageCode]) || $published === null) {
                throw new ValidationException(
                    ["pages.{$index}" => ['Unknown or unpublished page code.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_PAGE_CODE', 'unknown' => [$pageCode]],
                );
            }

            $unique[$pageCode] = true;
            $pages[$pageCode] = $published;
        }

        return ['page_codes' => array_keys($unique), 'pages' => $pages];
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

        $validated = $this->validateAuthorizationPages($pageCodes);
        $unique = $validated['page_codes'];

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
