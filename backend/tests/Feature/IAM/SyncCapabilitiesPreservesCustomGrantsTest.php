<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class SyncCapabilitiesPreservesCustomGrantsTest extends TestCase
{
    use RefreshDatabase;

    public function test_deprecated_alias_publishes_the_catalog_without_overwriting_ordinary_roles(): void
    {
        Role::query()->create([
            'code' => 'CUSTOM_COMPLIANCE',
            'name' => '自定义合规角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => 1,
            'purpose' => 'Synthetic custom role used to prove catalogue sync is non-destructive.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
        RolePage::query()->create([
            'role_code' => 'CUSTOM_COMPLIANCE',
            'page_code' => 'workspace',
            'created_at' => now('UTC'),
        ]);
        RoleCapability::query()->create([
            'role_code' => 'CUSTOM_COMPLIANCE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);

        $this->artisan('iam:sync-capabilities')
            ->expectsOutputToContain('deprecated')
            ->assertExitCode(0);

        $this->assertDatabaseHas('roles', [
            'code' => 'CUSTOM_COMPLIANCE',
            'name' => '自定义合规角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'purpose' => 'Synthetic custom role used to prove catalogue sync is non-destructive.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
        $this->assertSame(1, RolePage::query()->where('role_code', 'CUSTOM_COMPLIANCE')->count());
        $this->assertDatabaseHas('role_pages', [
            'role_code' => 'CUSTOM_COMPLIANCE',
            'page_code' => 'workspace',
        ]);
        $this->assertSame(1, RoleCapability::query()->where('role_code', 'CUSTOM_COMPLIANCE')->count());
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'CUSTOM_COMPLIANCE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => 'P1_INTERNAL',
        ]);
        $this->assertSame(1, Role::query()->count(), 'The deprecated alias must not seed role presets.');
        $resources = require base_path('app/Modules/IAM/Authorization/registeredResources.generated.php');
        $permissionPages = [];

        foreach ((new PermissionResourceCatalog)->pages() as $permissionPage) {
            $permissionPages[(string) $permissionPage['page_code']] = $permissionPage;
        }

        $menuGroups = [];

        foreach ($resources['pages'] as $pageCode => $resource) {
            if (in_array((string) $resource['kind'], ['base', 'detail'], true)) {
                continue;
            }

            $menuGroups[(string) $permissionPages[(string) $pageCode]['menu_group']] = true;
        }

        $directoryCount = count($menuGroups);

        $this->assertSame(
            count(app(\App\Modules\IAM\Authorization\CapabilityCatalog::class)->codes()),
            Capability::query()->count(),
        );
        $this->assertSame(38, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->count());
        $this->assertSame($directoryCount, IamPage::query()->where('node_type', 'DIRECTORY')->count());
        $resources = require base_path('app/Modules/IAM/Authorization/registeredResources.generated.php');
        $expectedActions = array_sum(array_map(static fn (array $page): int => count($page['actions']), $resources['pages']));
        $this->assertSame($expectedActions, IamPageAction::query()->count());
        $revision = IamCatalogRevision::query()->sole();
        $this->assertSame('PUBLISHED', (string) $revision->status);
        $this->assertSame(1, (int) $revision->version);
        $this->assertSame('legacy iam:sync-capabilities alias', (string) $revision->reason);
    }
}
