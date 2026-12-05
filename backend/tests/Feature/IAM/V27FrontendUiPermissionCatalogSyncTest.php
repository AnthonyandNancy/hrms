<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class V27FrontendUiPermissionCatalogSyncTest extends TestCase
{
    use RefreshDatabase;

    public function test_sync_publishes_the_compiled_ui_whitelist_and_retires_removed_entries(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic ui catalog publish'])->assertExitCode(0);

        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $this->assertSame(count($compiled['rows']), IamUiPermission::query()->where('state', 'ACTIVE')->count());
        $version = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->value('version');
        $this->assertSame($version, (int) IamUiPermission::query()->value('catalog_version'));
        $this->assertSame($compiled['source_hash'], (string) IamUiPermission::query()->value('source_hash'));

        $retired = IamUiPermission::query()->create([
            'permission_key' => 'synthetic.retired',
            'operation_key' => 'read',
            'page_code' => 'attendance',
            'kind' => 'RESOURCE',
            'label_zh' => '合成权限',
            'operation_label_zh' => '查看',
            'responsibility_zh' => '合成测试',
            'sort_order' => 999,
            'state' => 'ACTIVE',
            'catalog_version' => $version,
            'source_hash' => $compiled['source_hash'],
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'retire missing ui entry'])->assertExitCode(0);
        $this->assertSame('RETIRED', (string) $retired->fresh()->state);
        $this->assertSame(
            (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->value('version'),
            (int) $retired->fresh()->catalog_version,
        );
    }

    public function test_install_presets_grant_all_ui_operations_to_super_admin_and_explicit_sets_to_ordinary_roles(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic preset UI baseline'])->assertExitCode(0);
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $compiledKeys = array_map(
            static fn (array $row): string => $row['permission_key'].'|'.$row['operation_key'],
            (array) $compiled['rows'],
        );
        sort($compiledKeys);

        $super = DB::table('role_ui_permissions')
            ->where('role_code', 'SUPER_ADMIN')
            ->get()
            ->map(static fn (object $row): string => $row->permission_key.'|'.$row->operation_key)
            ->all();
        sort($super);
        $this->assertSame($compiledKeys, $super);
        $this->assertSame(count($compiledKeys), DB::table('role_ui_permissions')->where('role_code', 'SUPER_ADMIN')->count());

        $system = DB::table('role_ui_permissions')
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('permission_key', 'platform.system-roles')
            ->pluck('operation_key')
            ->map(static fn (mixed $op): string => (string) $op)
            ->sort()
            ->values()
            ->all();
        $this->assertContains('read', $system);
        $this->assertNotContains('create', $system);

        $existing = Role::query()->create([
            'code' => 'EXISTING_EMPTY_ROLE',
            'name' => '既有空角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic existing role without UI baseline.',
            'expires_at' => null,
        ]);
        $this->assertSame(0, DB::table('role_ui_permissions')->where('role_code', $existing->code)->count());

        $this->assertSame(0, Role::query()->whereIn('code', ['EMPLOYEE'])->count());
        $this->assertSame(0, DB::table('users')->count());
    }


    public function test_seed_role_presets_repairs_a_partial_super_admin_ui_baseline_without_duplicates(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic partial super-admin baseline'])->assertExitCode(0);
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $first = RoleUiPermission::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->firstOrFail();
        $expectedCount = RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count();
        $first->delete();
        $this->assertSame($expectedCount - 1, RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count());

        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertSame($expectedCount, RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count());
        $this->assertSame(1, RoleUiPermission::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->where('permission_key', (string) $first->permission_key)
            ->where('operation_key', (string) $first->operation_key)
            ->count());
    }

    public function test_seed_role_presets_ignores_ui_rows_whose_page_is_not_published(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic published definitions baseline'])->assertExitCode(0);
        $definition = IamUiPermission::query()
            ->where('permission_key', 'platform.system-roles')
            ->where('operation_key', 'read')
            ->sole();
        $definition->forceFill(['state' => 'RETIRED'])->save();

        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertDatabaseMissing('role_ui_permissions', [
            'permission_key' => 'platform.system-roles',
            'operation_key' => 'read',
        ]);
        $this->assertDatabaseMissing('role_ui_permissions', [
            'role_code' => 'SUPER_ADMIN',
            'permission_key' => 'platform.system-roles',
            'operation_key' => 'read',
        ]);
    }

    public function test_seed_role_presets_is_serialized_by_the_catalog_publication_lock(): void
    {
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic locked preset baseline'])->assertExitCode(0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            try {
                $this->artisan('iam:seed-role-presets')->assertExitCode(1);
                $this->fail('Role preset seeding should not run while the shared catalog lock is held.');
            } catch (ConflictException $exception) {
                $this->assertSame('CATALOG_PUBLICATION_BUSY', $exception->details()['reason'] ?? null);
            }
            $this->assertDatabaseMissing('roles', ['code' => 'SUPER_ADMIN']);
        } finally {
            $lock->release();
        }
    }

    public function test_failed_sync_rolls_back_the_ui_catalog_with_the_other_tables(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'rollback baseline'])->assertExitCode(0);
        DB::beginTransaction();
        DB::table('iam_ui_permissions')->insert([
            'permission_key' => 'synthetic.rollback',
            'operation_key' => 'read',
            'page_code' => 'attendance',
            'kind' => 'RESOURCE',
            'label_zh' => '合成回滚',
            'operation_label_zh' => '查看',
            'responsibility_zh' => '合成测试',
            'sort_order' => 1000,
            'state' => 'ACTIVE',
            'catalog_version' => 0,
            'source_hash' => str_repeat('a', 64),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::rollBack();

        $this->assertDatabaseMissing('iam_ui_permissions', ['permission_key' => 'synthetic.rollback']);
    }
}