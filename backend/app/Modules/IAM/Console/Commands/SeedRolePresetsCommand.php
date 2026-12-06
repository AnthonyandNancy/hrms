<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Modules\IAM\Authorization\DynamicAnchorCatalog;
use App\Modules\IAM\Authorization\RolePageAssignmentCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\RolePageService;
use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Create missing code-owned role presets exactly once. Existing ordinary
 * presets are skipped wholesale so operator edits, grants and members survive
 * every reinstall and every catalog publication.
 */
final class SeedRolePresetsCommand extends Command
{
    protected $signature = 'iam:seed-role-presets';

    protected $description = 'Create missing ordinary role presets and the single protected SUPER_ADMIN (idempotent)';

    public function handle(Clock $clock, RolePageService $rolePages): int
    {
        $now = $clock->now();
        $activePageCodes = IamPage::query()
            ->where('state', 'ACTIVE')
            ->where('node_type', '!=', 'DIRECTORY')
            ->orderBy('sort_order')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $activePageSet = array_fill_keys($activePageCodes, true);
        $roleAssignments = new RolePageAssignmentCatalog;

        $created = 0;
        $skipped = 0;
        $pageGrants = 0;
        $uiGrants = 0;

        $defaultOrgUnitId = $this->rootOrgUnitId($clock);
        $publicationLock = app(CatalogPublicationLock::class);

        $publicationLock->run(fn (): mixed => DB::transaction(function () use (
            $publicationLock,
            $now,
            $activePageCodes,
            $activePageSet,
            $roleAssignments,
            $rolePages,
            $defaultOrgUnitId,
            &$created,
            &$skipped,
            &$pageGrants,
            &$uiGrants,
        ): int {
            $publicationLock->lockRevisionWriter();
            foreach (RoleTemplateCatalog::templates() as $template) {
                if ($template->code === 'EMPLOYEE') {
                    continue;
                }

                $role = Role::query()->whereKey($template->code)->lockForUpdate()->first();

                if ($template->code === 'SUPER_ADMIN') {
                    if (! $role instanceof Role) {
                        $role = Role::query()->create([
                            'code' => $template->code,
                            'name' => $template->name,
                            'kind' => 'PROTECTED',
                            'status' => 'ACTIVE',
                            'owner' => null,
                            'purpose' => $template->purpose,
                            'expires_at' => null,
                            'version' => 1,
                        ]);
                        $created++;
                    } else {
                        $role->forceFill([
                            'kind' => 'PROTECTED',
                            'status' => 'ACTIVE',
                            'expires_at' => null,
                        ])->save();
                    }

                    $wildcard = RoleCapability::query()
                        ->where('role_code', $template->code)
                        ->where('capability_code', CapabilityWildcard::WILDCARD)
                        ->where('anchor_type', AnchorType::COMPANY->value)
                        ->whereNull('anchor_id')
                        ->exists();

                    if (! $wildcard) {
                        RoleCapability::query()->create([
                            'role_code' => $template->code,
                            'capability_code' => CapabilityWildcard::WILDCARD,
                            'anchor_type' => AnchorType::COMPANY->value,
                            'anchor_id' => null,
                            'field_profile' => FieldProfile::P3_RESTRICTED->value,
                        ]);
                    }

                    foreach ($activePageCodes as $pageCode) {
                        $pageGrant = RolePage::query()->firstOrCreate([
                            'role_code' => $template->code,
                            'page_code' => $pageCode,
                        ], [
                            'created_at' => $now,
                        ]);

                        if ($pageGrant->wasRecentlyCreated) {
                            $pageGrants++;
                        }
                    }

                    $uiGrants += $this->ensureUiPreset($roleAssignments->uiPermissionsForRole($template->code), $template->code, $now);

                    continue;
                }

                if ($role instanceof Role) {
                    if ($template->code === 'SYSTEM_ADMIN' && $rolePages->ensureSystemAdminPermissionsPageGrant()) {
                        $pageGrants++;
                    }
                    if (! RoleUiPermission::query()->where('role_code', $template->code)->exists()) {
                        $uiGrants += $this->ensureUiPreset($roleAssignments->uiPermissionsForRole($template->code), $template->code, $now);
                    }
                    $skipped++;

                    continue;
                }

                Role::query()->create([
                    'code' => $template->code,
                    'name' => $template->name,
                    'kind' => 'NORMAL',
                    'status' => 'ACTIVE',
                    'owner' => null,
                    'purpose' => $template->purpose,
                    'expires_at' => null,
                    'version' => 1,
                ]);
                $created++;

                foreach ($template->grants as $grant) {
                    [$mode, $anchorId, $anchorKey] = $this->templateAnchor($grant->anchorType, $defaultOrgUnitId);

                    RoleCapability::query()->create([
                        'role_code' => $grant->roleCode,
                        'capability_code' => $grant->capabilityCode,
                        'anchor_type' => $grant->anchorType->value,
                        'anchor_mode' => $mode,
                        'anchor_id' => $anchorId,
                        'anchor_key' => $anchorKey,
                        'field_profile' => $grant->fieldProfile->value,
                    ]);
                }

                foreach ($roleAssignments->pagesForRole($template->code) as $page) {
                    $pageCode = (string) $page['page_code'];

                    if (! isset($activePageSet[$pageCode])) {
                        continue;
                    }

                    RolePage::query()->firstOrCreate([
                        'role_code' => $template->code,
                        'page_code' => $pageCode,
                    ], [
                        'created_at' => $now,
                    ]);
                    $pageGrants++;
                }

                $uiGrants += $this->ensureUiPreset($roleAssignments->uiPermissionsForRole($template->code), $template->code, $now);
            }

            return self::SUCCESS;
        }));

        $this->info(sprintf(
            'Role presets seeded: created=%d skipped=%d page_grants=%d ui_grants=%d.',
            $created,
            $skipped,
            $pageGrants,
            $uiGrants,
        ));
        $this->line('EMPLOYEE is not auto-created; existing ordinary presets were not reset.');

        return self::SUCCESS;
    }

    /**
     * @param  list<array{permission_key: string, operations: list<string>}>  $permissions
     */
    private function ensureUiPreset(array $permissions, string $roleCode, \DateTimeInterface $now): int
    {
        $created = 0;
        foreach ($permissions as $permission) {
            foreach ($permission['operations'] as $operation) {
                $row = RoleUiPermission::query()->firstOrCreate([
                    'role_code' => $roleCode,
                    'permission_key' => $permission['permission_key'],
                    'operation_key' => $operation,
                ], [
                    'created_at' => $now,
                ]);
                if ($row->wasRecentlyCreated) {
                    $created++;
                }
            }
        }

        return $created;
    }

    /**
     * A template grant is either a concrete anchor or a dynamic resolver. The
     * seed never writes a scope-less fixed grant: a role without a resolvable
     * anchor would silently authorize nothing.
     *
     * @return array{0: string, 1: int|null, 2: string}
     */
    private function templateAnchor(AnchorType $anchorType, ?int $defaultOrgUnitId): array
    {
        if ($anchorType === AnchorType::CASE) {
            return ['DYNAMIC', null, DynamicAnchorCatalog::ASSIGNED_CASE];
        }

        if ($anchorType === AnchorType::PAYROLL_RUN) {
            return ['DYNAMIC', null, DynamicAnchorCatalog::ASSIGNED_RUN];
        }

        if (! $anchorType->requiresAnchorId()) {
            return ['FIXED', null, '0'];
        }

        $anchorId = match ($anchorType) {
            AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE => $defaultOrgUnitId,
            default => null,
        };

        if ($anchorId === null) {
            throw new ValidationException(
                ['anchor_id' => ['No default anchor is available for '.$anchorType->value.'.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_TEMPLATE_ANCHOR_UNRESOLVED', 'anchor_type' => $anchorType->value],
            );
        }

        return ['FIXED', $anchorId, (string) $anchorId];
    }

    /**
     * The company root organization is the default scope for organization-wide
     * template grants. Without it a fixed ORG anchor cannot be resolved.
     *
     * Read through the Organization contract: IAM names the port and never
     * touches another module's tables.
     */
    private function rootOrgUnitId(Clock $clock): ?int
    {
        $tree = app(OrganizationDirectory::class)->tree($clock->now()->utc()->toDateString());

        foreach ($tree as $unit) {
            if ($unit['parent_id'] === null) {
                return (int) $unit['id'];
            }
        }

        return null;
    }
}
