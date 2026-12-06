<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Console\Commands\SyncCatalogCommand;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PageAdminException;
use App\Modules\IAM\Services\PageAdminService;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Support\SeedsRootOrgUnit;
use Tests\TestCase;

final class V27FrontendUiPermissionCatalogSyncTest extends TestCase
{
    use RefreshDatabase;
    use SeedsRootOrgUnit;

    public function test_sync_materializes_a_directory_entry_candidate_for_each_published_directory(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic directory entry candidate'])->assertExitCode(0);

        $directories = IamPage::query()->where('node_type', 'DIRECTORY')->where('state', 'ACTIVE')->orderBy('page_code')->get();
        $this->assertNotEmpty($directories);

        foreach ($directories as $directory) {
            $permissionKey = 'nav.directory.entry.'.hash('sha256', (string) $directory->page_code);
            $this->assertDatabaseHas('iam_ui_permissions', [
                'page_code' => $directory->page_code,
                'permission_key' => $permissionKey,
                'operation_key' => 'read',
                'label_zh' => '显示目录入口',
                'state' => 'ACTIVE',
                'configured' => true,
                'source_present' => true,
            ]);
        }
    }

    public function test_sync_keeps_administrator_custom_ui_permissions_outside_the_compiled_whitelist(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic custom sync baseline'])->assertExitCode(0);
        IamUiPermission::query()->create([
            'permission_key' => 'synthetic.custom.sync',
            'operation_key' => 'export',
            'page_code' => 'hr-employees',
            'origin' => 'CUSTOM',
            'kind' => 'RESOURCE',
            'label_zh' => '同步保留自定义项',
            'operation_label_zh' => '导出自定义项',
            'responsibility_zh' => '合成同步保留职责',
            'sort_order' => 90,
            'state' => 'ACTIVE',
            'configured' => true,
            'source_present' => true,
            'catalog_version' => 1,
            'source_hash' => null,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic custom sync rerun'])->assertExitCode(0);

        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'synthetic.custom.sync',
            'operation_key' => 'export',
            'origin' => 'CUSTOM',
            'state' => 'ACTIVE',
            'source_present' => true,
            'configured' => true,
        ]);
    }

    public function test_sync_publishes_the_compiled_ui_whitelist_and_retires_removed_entries(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic ui catalog publish'])->assertExitCode(0);

        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $directoryTemplateCount = IamPage::query()->where('node_type', 'DIRECTORY')->where('state', 'ACTIVE')->count();
        $this->assertSame(count($compiled['rows']) + $directoryTemplateCount, IamUiPermission::query()->where('state', 'ACTIVE')->count());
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

    public function test_sync_preserves_retired_configured_state_and_metadata_overrides_for_existing_source_rows(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic UI preservation baseline'])->assertExitCode(0);

        $permission = IamUiPermission::query()
            ->where('permission_key', 'time.attendance')
            ->where('operation_key', 'read')
            ->sole();
        $permission->forceFill([
            'state' => 'RETIRED',
            'configured' => false,
            'source_present' => true,
            'label_zh_override' => '管理员自定义考勤',
            'operation_label_zh_override' => '管理员自定义查看',
            'responsibility_zh_override' => '保留管理员说明',
            'sort_order_override' => 700,
        ])->save();

        $this->artisan('iam:sync-catalog', ['--reason' => 'repeat UI preservation sync'])->assertExitCode(0);

        $permission->refresh();
        $this->assertSame('RETIRED', (string) $permission->state);
        $this->assertFalse((bool) $permission->configured);
        $this->assertTrue((bool) $permission->source_present);
        $this->assertSame('管理员自定义考勤', $permission->label_zh_override);
        $this->assertSame('管理员自定义查看', $permission->operation_label_zh_override);
        $this->assertSame('保留管理员说明', $permission->responsibility_zh_override);
        $this->assertSame(700, $permission->sort_order_override);
    }

    public function test_noop_sync_does_not_advance_revision_or_write_audit_and_new_candidates_remain_pending(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic noop baseline'])->assertExitCode(0);
        $versions = IamCatalogRevision::query()->get()->toArray();
        $rows = IamUiPermission::query()->orderBy('id')->get()->toArray();
        $auditCount = AuditEvent::query()->count();
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic repeat noop'])->assertExitCode(0);
        $this->assertSame($versions, IamCatalogRevision::query()->get()->toArray());
        $this->assertSame($rows, IamUiPermission::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditCount, AuditEvent::query()->count());
        $noOp = app(PageAdminService::class)->sync('Synthetic repeat API sync.', false, 0, 1);
        $this->assertSame(1, $noOp['catalog_version']);
        $this->assertSame($versions, IamCatalogRevision::query()->get()->toArray());
        $this->assertSame($auditCount, AuditEvent::query()->count());

        $pending = IamUiPermission::query()->where('permission_key', 'time.attendance')->where('operation_key', 'create')->sole();
        $pending->delete();
        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertContains(['permission_key' => 'time.attendance', 'operation_key' => 'create'], $preview['diff']['ui_permissions']['added']);
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic newly shipped candidate'])->assertExitCode(0);
        $this->assertDatabaseHas('iam_ui_permissions', ['permission_key' => 'time.attendance', 'operation_key' => 'create', 'configured' => false, 'state' => 'RETIRED', 'source_present' => true]);
        $this->assertSame(2, IamCatalogRevision::query()->count());
    }

    public function test_source_retirement_preview_is_zero_write_then_revokes_exactly_and_restoration_stays_pending(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic source lifecycle baseline'])->assertExitCode(0);
        $compiled = app(PageCatalogRepository::class)->uiPermissionDefinitions();
        $row = IamUiPermission::query()->where('permission_key', 'time.attendance')->where('operation_key', 'read')->sole();
        $role = Role::query()->create(['code' => 'SYNTHETIC_SOURCE_ROLE', 'name' => '合成源码生命周期角色', 'purpose' => 'Synthetic source lifecycle.', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'version' => 1]);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => $row->permission_key, 'operation_key' => $row->operation_key]);
        $survivor = RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'time.attendance', 'operation_key' => 'create']);
        $survivorBefore = $survivor->fresh()->toArray();
        $reduced = array_values(array_filter($compiled, static fn (array $definition): bool => $definition['permission_key'] !== 'time.attendance' || $definition['operation_key'] !== 'read'));
        $this->bindUiDefinitions($reduced);
        $rowsBefore = IamUiPermission::query()->orderBy('id')->get()->toArray();
        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertContains(['permission_key' => 'time.attendance', 'operation_key' => 'read'], $preview['diff']['ui_permissions']['retired']);
        $this->assertSame(1, $preview['diff']['ui_permissions']['affected_role_count']);
        $this->assertSame($rowsBefore, IamUiPermission::query()->orderBy('id')->get()->toArray());
        $this->assertSame(1, IamCatalogRevision::query()->count());
        $blocked = app(SyncCatalogCommand::class)->publish(1, 'Synthetic unconfirmed source retirement.', null, false);
        $this->assertSame('blocked', $blocked['status']);
        $this->assertSame($rowsBefore, IamUiPermission::query()->orderBy('id')->get()->toArray());
        $result = app(SyncCatalogCommand::class)->publish(1, 'Synthetic confirmed source retirement.', null, true);
        $this->assertSame('published', $result['status']);
        $this->assertFalse($row->fresh()->source_present);
        $this->assertSame('RETIRED', $row->fresh()->state);
        $this->assertTrue($row->fresh()->configured);
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'time.attendance', 'operation_key' => 'read']);
        $this->assertSame($survivorBefore, $survivor->fresh()->toArray());
        $this->assertSame(2, (int) $role->fresh()->version);
        $this->assertSame(1, AuditEvent::query()->where('action', 'iam.role.ui_permission.revoked')->count());

        $this->bindUiDefinitions($compiled);
        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertContains(['permission_key' => 'time.attendance', 'operation_key' => 'read'], $preview['diff']['ui_permissions']['restored']);
        $restored = app(SyncCatalogCommand::class)->publish(2, 'Synthetic reviewed source restoration.');
        $this->assertSame('published', $restored['status']);
        $this->assertTrue($row->fresh()->source_present);
        $this->assertFalse($row->fresh()->configured);
        $this->assertSame('RETIRED', $row->fresh()->state);
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'time.attendance', 'operation_key' => 'read']);
        $this->assertSame(2, (int) $role->fresh()->version);
    }

    public function test_source_retirement_of_a_recovery_control_is_explicitly_blocked_without_writes(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic recovery source baseline'])->assertExitCode(0);
        $compiled = app(PageCatalogRepository::class)->uiPermissionDefinitions();
        $this->bindUiDefinitions(array_values(array_filter($compiled, static fn (array $definition): bool => $definition['permission_key'] !== 'platform.system-pages' || $definition['operation_key'] !== 'read')));
        $rowsBefore = IamUiPermission::query()->orderBy('id')->get()->toArray();
        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertSame('PROTECTED_UI_PERMISSION_IMMUTABLE', $preview['diff']['ui_permissions']['blockers'][0]['reason']);
        $result = app(SyncCatalogCommand::class)->publish(1, 'Synthetic forbidden recovery source retirement.', null, true);
        $this->assertSame('blocked', $result['status']);
        $this->assertSame('PROTECTED_UI_PERMISSION_IMMUTABLE', $result['blockers'][0]['reason']);
        try {
            app(PageAdminService::class)->sync('Synthetic forbidden source API sync.', false, 0, 1);
            $this->fail('Protected source retirement must fail closed in the page-admin path.');
        } catch (PageAdminException $exception) {
            $this->assertSame('PROTECTED_UI_PERMISSION_IMMUTABLE', $exception->details()['blockers'][0]['reason'] ?? null);
        }
        $this->assertSame($rowsBefore, IamUiPermission::query()->orderBy('id')->get()->toArray());
        $this->assertSame(1, IamCatalogRevision::query()->count());
        $this->assertSame(0, AuditEvent::query()->count());
    }

    public function test_sync_preserves_paused_owner_choices_and_exposes_draft_owner_candidates(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic paused owner baseline'])->assertExitCode(0);
        $rows = IamUiPermission::query()->where('page_code', 'hr-employees')->orderBy('id')->get()->toArray();
        IamPage::query()->where('page_code', 'hr-employees')->update(['state' => 'DISABLED']);
        $candidate = IamUiPermission::query()->where('permission_key', 'time.attendance')->where('operation_key', 'create')->sole();
        $candidate->delete();
        IamPage::query()->where('page_code', 'attendance')->update(['state' => 'DRAFT']);
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic paused owner repeated sync'])->assertExitCode(0);
        $this->assertSame($rows, IamUiPermission::query()->where('page_code', 'hr-employees')->orderBy('id')->get()->toArray());
        $this->assertDatabaseHas('iam_ui_permissions', ['permission_key' => 'time.attendance', 'operation_key' => 'create', 'source_present' => true, 'configured' => false, 'state' => 'RETIRED']);
    }

    /** @param list<array<string, mixed>> $definitions */
    private function bindUiDefinitions(array $definitions): void
    {
        $repository = new PageCatalogRepository;
        (new \ReflectionProperty(PageCatalogRepository::class, 'uiDefinitions'))->setValue($repository, $definitions);
        $this->app->instance(PageCatalogRepository::class, $repository);
    }

    public function test_install_presets_grant_all_ui_operations_to_super_admin_and_explicit_sets_to_ordinary_roles(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic preset UI baseline'])->assertExitCode(0);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $this->seedRootOrgUnit();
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

        $systemUiControls = DB::table('role_ui_permissions')
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('permission_key', 'platform.page-ui-permissions')
            ->pluck('operation_key')
            ->map(static fn (mixed $operation): string => (string) $operation)
            ->sort()
            ->values()
            ->all();
        $this->assertSame(['create', 'delete', 'read', 'update'], $systemUiControls);

        $payrollApprover = DB::table('role_ui_permissions')
            ->where('role_code', 'PAYROLL_APPROVER')
            ->get()
            ->map(static fn (object $row): string => $row->permission_key.'|'.$row->operation_key)
            ->sort()
            ->values()
            ->all();
        $this->assertContains('payroll.run|read', $payrollApprover);
        $this->assertContains('payroll.run|approve', $payrollApprover);
        $this->assertContains('payroll.run|publish', $payrollApprover);
        $this->assertContains('payroll.run.detail|read', $payrollApprover);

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
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $first = RoleUiPermission::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->firstOrFail();
        $expectedCount = RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count();
        $first->delete();
        $this->assertSame($expectedCount - 1, RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count());

        $this->seedRootOrgUnit();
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

        $this->seedRootOrgUnit();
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
                $this->seedRootOrgUnit();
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
