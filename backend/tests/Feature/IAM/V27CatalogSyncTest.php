<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Console\Commands\SyncCatalogCommand;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PagePermissionService;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Platform\Models\MenuOverride;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\Support\SeedsRootOrgUnit;
use Tests\TestCase;

final class V27CatalogSyncTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;
    use SeedsCapabilityStates;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-30T10:00:00Z'));
    }

    public function test_detail_page_display_migration_updates_only_historical_defaults(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic page localization upgrade'])->assertSuccessful();
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'employee-detail', 'name_zh' => '员工档案详情']);
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'workspace', 'name_zh' => '工作台']);

        DB::table('iam_pages')->where('page_code', 'employee-detail')->update(['name_zh' => 'Employee Detail']);
        DB::table('iam_pages')->where('page_code', 'workspace')->update(['name_zh' => 'workspace']);
        DB::table('iam_pages')->where('page_code', 'workflow-case-detail')->update(['name_zh' => '运营审批详情']);
        DB::table('iam_pages')->where('page_code', 'performance-cycle-detail')->update(['name_zh' => 'PERFORMANCE CYCLE DETAIL']);

        $before = DB::table('iam_pages')->orderBy('id')->get()->map(fn ($page): array => (array) $page)->all();
        $actions = DB::table('iam_page_actions')->orderBy('id')->get()->all();
        $revision = DB::table('iam_catalog_revisions')->orderBy('id')->get()->all();
        $migration = require database_path('migrations/2026_12_04_000300_localize_v27_detail_page_names.php');
        $migration->up();
        $migration->up();

        $expected = array_map(static fn (array $page): array => match ($page['page_code']) {
            'employee-detail' => array_replace($page, ['name_zh' => '员工档案详情']),
            'workspace' => array_replace($page, ['name_zh' => '工作台']),
            default => $page,
        }, $before);
        $this->assertSame($expected, DB::table('iam_pages')->orderBy('id')->get()->map(fn ($page): array => (array) $page)->all());
        $this->assertEquals($actions, DB::table('iam_page_actions')->orderBy('id')->get()->all());
        $this->assertEquals($revision, DB::table('iam_catalog_revisions')->orderBy('id')->get()->all());
    }

    public function test_dry_run_makes_zero_writes_and_reports_the_pending_publication(): void
    {
        $this->artisan('iam:sync-catalog', [
            '--dry-run' => true,
            '--reason' => 'Synthetic v27 dry run',
        ])
            ->expectsOutputToContain('dry run')
            ->assertExitCode(0);

        foreach ([
            'capabilities',
            'iam_pages',
            'iam_page_actions',
            'iam_catalog_revisions',
            'roles',
            'role_capabilities',
            'role_pages',
            'authority_bindings',
            'audit_events',
        ] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
    }

    public function test_public_structured_preview_matches_dry_run_and_applied_revision(): void
    {
        $preview = app(SyncCatalogCommand::class)->preview();

        $this->assertArrayNotHasKey('error', $preview);
        $this->assertSame(0, (int) $preview['catalog_version']);
        $this->assertSame(38, (int) $preview['node_counts']['pages']);
        $this->assertGreaterThan(0, (int) $preview['node_counts']['directories']);
        $this->assertSame([], $preview['diff']['security_reduction']['role_codes']);
        $this->assertArrayHasKey('capabilities', $preview['diff']);
        $this->assertArrayHasKey('pages', $preview['diff']);
        $this->assertArrayHasKey('directories', $preview['diff']);
        $this->assertArrayHasKey('actions', $preview['diff']);

        $this->artisan('iam:sync-catalog', [
            '--dry-run' => true,
            '--reason' => 'Synthetic structured preview dry run',
        ])
            ->expectsOutputToContain('dry-run preview=')
            ->assertExitCode(0);

        $this->assertDatabaseCount('iam_pages', 0);

        $this->artisan('iam:sync-catalog', ['--reason' => 'structured preview apply'])->assertExitCode(0);

        $revision = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $this->assertSame($preview['diff'], $revision->diff_json);
        $this->assertSame($preview['node_counts'], $revision->diff_json['node_counts']);
        $this->assertSame($preview['menu'], $revision->diff_json['menu']);
    }

    public function test_publish_rechecks_expected_catalog_version_inside_transaction_and_writes_nothing_on_stale_preview(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'atomic apply baseline'])->assertExitCode(0);
        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertSame(1, (int) $preview['catalog_version']);

        $published = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $published->forceFill(['status' => 'SUPERSEDED'])->save();
        IamCatalogRevision::query()->create([
            'version' => 2,
            'registry_digest' => str_repeat('b', 64),
            'status' => 'PUBLISHED',
            'diff_json' => ['concurrent' => true],
            'reason' => 'Synthetic concurrent catalog publication',
            'published_at' => now(),
        ]);
        IamPage::query()->create([
            'page_code' => 'concurrent-manual-directory',
            'node_type' => 'DIRECTORY',
            'parent_id' => null,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => 'Synthetic concurrent directory',
            'icon_key' => 'Menu',
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_MANUAL,
            'version' => 1,
        ]);

        $pageCount = IamPage::query()->count();
        $revisionCount = IamCatalogRevision::query()->count();
        $auditCount = DB::table('audit_events')->count();

        $result = app(SyncCatalogCommand::class)->publish(
            1,
            'stale atomic apply after preview',
            null,
        );

        $this->assertSame('version_conflict', $result['status']);
        $this->assertSame(1, (int) $result['expected_catalog_version']);
        $this->assertSame(2, (int) $result['current_catalog_version']);
        $this->assertSame($pageCount, IamPage::query()->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, DB::table('audit_events')->count());
    }

    public function test_sync_refuses_to_retire_a_removed_compiled_protected_page(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'protected retirement baseline'])->assertExitCode(0);

        $resources = (new RegisteredResourceCatalog)->resources();
        unset($resources['pages']['system-pages']);
        $this->bindRegisteredResources($resources);

        $pageCount = IamPage::query()->count();
        $revisionCount = IamCatalogRevision::query()->count();

        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertArrayHasKey('error', $preview);
        $this->assertStringContainsString('protected', (string) $preview['error']);

        $result = app(SyncCatalogCommand::class)->publish(
            1,
            'attempted protected page removal',
            null,
        );

        $this->assertSame('invalid', $result['status']);
        $this->assertSame($pageCount, IamPage::query()->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertSame('ACTIVE', (string) IamPage::query()->where('page_code', 'system-pages')->sole()->state);
    }

    public function test_menu_key_change_reparents_protected_page_to_an_active_new_directory(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'menu key change baseline'])->assertExitCode(0);

        $resources = (new RegisteredResourceCatalog)->resources();
        $oldMenuKey = (string) $resources['pages']['system-pages']['menu_key'];
        $newMenuKey = 'menu-group-synthetic-system-review';
        $newLabel = '合成系统管理评审';
        $newMenu = $resources['menus'][$oldMenuKey];
        $newMenu['menu_key'] = $newMenuKey;
        $newMenu['label'] = $newLabel;

        foreach ($resources['pages'] as $pageCode => $page) {
            if ((string) ($page['menu_key'] ?? '') !== $oldMenuKey) {
                continue;
            }

            $resources['pages'][$pageCode]['menu_key'] = $newMenuKey;
            $resources['pages'][$pageCode]['menu']['key'] = $newMenuKey;
            $resources['pages'][$pageCode]['menu']['group'] = $newLabel;
        }

        unset($resources['menus'][$oldMenuKey]);
        $resources['menus'][$newMenuKey] = $newMenu;
        $this->bindRegisteredResources($resources);

        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertArrayNotHasKey('error', $preview);
        $this->assertContains($newMenuKey, $preview['diff']['directories']['added']);
        $this->assertContains($oldMenuKey, $preview['diff']['directories']['retired']);

        $result = app(SyncCatalogCommand::class)->publish(
            1,
            'menu key change',
            null,
        );
        $this->assertSame('published', $result['status']);

        $systemPages = IamPage::query()->where('page_code', 'system-pages')->sole();
        $newDirectory = IamPage::query()->where('page_code', $newMenuKey)->sole();
        $oldDirectory = IamPage::query()->where('page_code', $oldMenuKey)->sole();
        $this->assertSame((int) $newDirectory->id, (int) $systemPages->parent_id);
        $this->assertSame('ACTIVE', (string) $newDirectory->state);
        $this->assertSame('RETIRED', (string) $oldDirectory->state);
        $this->assertSame('ACTIVE', (string) $systemPages->state);
        $this->assertSame(2, (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole()->version);
    }

    public function test_menu_key_change_promotes_a_manual_repair_target_without_rewriting_presentation(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'manual target baseline'])->assertExitCode(0);

        $resources = (new RegisteredResourceCatalog)->resources();
        $oldMenuKey = (string) $resources['pages']['system-pages']['menu_key'];
        $newMenuKey = 'menu-group-manual-system-review';
        $newLabel = '合成手工系统评审';
        $newMenu = $resources['menus'][$oldMenuKey];
        $newMenu['menu_key'] = $newMenuKey;
        $newMenu['label'] = $newLabel;

        foreach ($resources['pages'] as $pageCode => $page) {
            if ((string) ($page['menu_key'] ?? '') !== $oldMenuKey) {
                continue;
            }

            $resources['pages'][$pageCode]['menu_key'] = $newMenuKey;
            $resources['pages'][$pageCode]['menu']['key'] = $newMenuKey;
            $resources['pages'][$pageCode]['menu']['group'] = $newLabel;
        }

        unset($resources['menus'][$oldMenuKey]);
        $resources['menus'][$newMenuKey] = $newMenu;

        $manualTarget = IamPage::query()->create([
            'page_code' => $newMenuKey,
            'node_type' => 'DIRECTORY',
            'parent_id' => null,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => 'Synthetic manual repair target',
            'icon_key' => 'Star',
            'sort_order' => 909,
            'menu_visible' => false,
            'state' => 'DRAFT',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_MANUAL,
            'version' => 1,
            'created_by' => 42,
            'updated_by' => 42,
        ]);
        $this->bindRegisteredResources($resources);

        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertArrayNotHasKey('error', $preview);
        $this->assertNotContains($newMenuKey, $preview['diff']['directories']['added']);
        $this->assertContains($newMenuKey, $preview['diff']['directories']['changed']);
        $this->assertContains('system-pages', $preview['diff']['directories']['reparented_pages']);

        $result = app(SyncCatalogCommand::class)->publish(
            1,
            'manual repair target',
            null,
        );
        $this->assertSame('published', $result['status']);

        $manualTarget->refresh();
        $systemPages = IamPage::query()->where('page_code', 'system-pages')->sole();
        $this->assertSame('ACTIVE', (string) $manualTarget->state);
        $this->assertSame('Synthetic manual repair target', (string) $manualTarget->name_zh);
        $this->assertSame('Star', (string) $manualTarget->icon_key);
        $this->assertSame(909, (int) $manualTarget->sort_order);
        $this->assertFalse((bool) $manualTarget->menu_visible);
        $this->assertSame(IamPage::ORIGIN_MANUAL, (string) $manualTarget->origin);
        $this->assertSame((int) $manualTarget->id, (int) $systemPages->parent_id);
        $this->assertSame('ACTIVE', (string) $systemPages->state);
    }

    public function test_catalog_publication_lock_is_not_reentrant_across_fibers(): void
    {
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = app(CatalogPublicationLock::class);
        $innerBypassed = false;
        $innerBusy = false;

        $lock->run(function () use ($lock, &$innerBypassed, &$innerBusy): void {
            $fiber = new \Fiber(function () use ($lock, &$innerBypassed, &$innerBusy): void {
                try {
                    $lock->run(function () use (&$innerBypassed): void {
                        $innerBypassed = true;
                    });
                } catch (ConflictException $exception) {
                    $innerBusy = ($exception->details()['reason'] ?? null) === 'CATALOG_PUBLICATION_BUSY';
                }
            });
            $fiber->start();
        });

        $this->assertFalse($innerBypassed, 'A concurrent fiber must not inherit another fiber’s reentrant lock depth.');
        $this->assertTrue($innerBusy, 'A concurrent fiber must contend for the process-wide cache lock.');
    }

    public function test_expired_catalog_lease_does_not_share_the_write_connection_across_fibers(): void
    {
        config()->set([
            'iam.catalog.lock_ttl_seconds' => 1,
            'iam.catalog.lock_wait_seconds' => 0,
        ]);
        $lock = app(CatalogPublicationLock::class);
        $busyReason = null;

        $this->freezeTime(function () use ($lock, &$busyReason): void {
            $lock->run(function () use ($lock, &$busyReason): void {
                $this->travel(2)->seconds();
                $fiber = new \Fiber(function () use ($lock, &$busyReason): void {
                    try {
                        $lock->run(static fn (): string => 'entered');
                    } catch (ConflictException $exception) {
                        $busyReason = $exception->details()['reason'] ?? null;
                    }
                });
                $fiber->start();

                $this->assertSame('nested', $lock->run(static fn (): string => 'nested'));
            });
        });

        $this->assertSame('CATALOG_PUBLICATION_BUSY', $busyReason);
    }

    public function test_catalog_publication_lock_releases_the_execution_after_an_exception(): void
    {
        $lock = app(CatalogPublicationLock::class);

        try {
            $lock->run(fn () => $lock->run(static fn () => throw new \LogicException('rollback')));
            $this->fail('The nested exception was not propagated.');
        } catch (\LogicException $exception) {
            $this->assertSame('rollback', $exception->getMessage());
        }

        $fiber = new \Fiber(fn () => $lock->run(static fn (): string => 'acquired'));
        $fiber->start();
        $this->assertSame('acquired', $fiber->getReturn());
    }

    public function test_publish_uses_the_shared_catalog_publication_lock(): void
    {
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            try {
                app(SyncCatalogCommand::class)->publish(0, 'lock contention', null);
                $this->fail('Catalog publish should not run while the shared lock is held.');
            } catch (ConflictException $exception) {
                $this->assertSame('CATALOG_PUBLICATION_BUSY', $exception->details()['reason'] ?? null);
            }

            $this->assertDatabaseCount('iam_pages', 0);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);
        } finally {
            $lock->release();
        }
    }

    public function test_first_publication_activates_the_complete_generated_baseline_and_records_one_revision(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'v27 baseline'])
            ->expectsOutputToContain('Published catalog version 1')
            ->assertExitCode(0);

        $resources = require base_path('app/Modules/IAM/Authorization/registeredResources.generated.php');
        $expectedActions = array_sum(array_map(
            static fn (array $page): int => count($page['actions']),
            $resources['pages'],
        ));
        $menuGroups = $this->expectedMenuGroups($resources['pages']);

        $this->assertSame(
            count(app(\App\Modules\IAM\Authorization\CapabilityCatalog::class)->codes()),
            Capability::query()->count(),
        );
        $this->assertSame(count($resources['pages']), IamPage::query()->where('node_type', '!=', 'DIRECTORY')->count());
        $this->assertSame(count($menuGroups), IamPage::query()->where('node_type', 'DIRECTORY')->count());
        $this->assertSame($expectedActions, IamPageAction::query()->where('state', 'ACTIVE')->count());
        $this->assertSame(
            count($resources['pages']),
            IamPage::query()->where('node_type', '!=', 'DIRECTORY')->where('state', 'ACTIVE')->count(),
        );
        $this->assertSame(0, Role::query()->count(), 'Catalog publication must not create role presets.');
        $this->assertSame(0, RoleCapability::query()->count(), 'Catalog publication must not grant capabilities.');
        $this->assertSame(0, RolePage::query()->count(), 'Catalog publication must not grant pages.');

        $revision = IamCatalogRevision::query()->sole();
        $this->assertSame(1, (int) $revision->version);
        $this->assertSame('PUBLISHED', (string) $revision->status);
        $this->assertSame($resources['registry_digest'], (string) $revision->registry_digest);
        $this->assertSame('v27 baseline', (string) $revision->reason);
        $this->assertNotNull($revision->published_at);
    }

    public function test_existing_capability_metadata_and_page_action_state_are_preserved(): void
    {
        $this->capabilityRow('iam.session.manage', FieldProfile::P0_PUBLIC, ['SELF']);
        $preservedCapability = Capability::query()->create([
            'code' => 'iam.page.read',
            'resource' => 'legacy_resource',
            'actions_json' => ['legacy'],
            'anchor_types_json' => ['COMPANY'],
            'field_profile_max' => FieldProfile::P3_RESTRICTED->value,
            'risk' => 'low',
            'sod_group' => null,
            'description' => 'Legacy semantic description.',
            'name_zh' => 'Synthetic retained capability name',
            'module_code' => 'LEGACY_MODULE',
            'description_zh' => 'Synthetic retained Chinese description',
            'state' => 'RETIRED',
            'protected' => true,
            'version' => 42,
            'registry_ref' => 'legacy.ref',
            'synced_at' => now(),
        ]);
        IamPage::query()->create([
            'page_code' => 'account',
            'node_type' => 'governance',
            'route_key' => 'account',
            'component_key' => 'legacy/account',
            'name_zh' => 'Account baseline',
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'iam.session.manage',
            'protected' => false,
            'version' => 1,
        ]);
        $preservedAction = IamPageAction::query()->create([
            'page_code' => 'account',
            'action_key' => 'account.mfa.enroll',
            'capability_code' => 'iam.session.manage',
            'label_zh' => 'Legacy disabled action',
            'sort_order' => 99,
            'state' => 'DISABLED',
            'registry_ref' => 'legacy.action',
            'version' => 7,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'metadata preservation'])->assertExitCode(0);

        $preservedCapability->refresh();
        $this->assertSame('RETIRED', (string) $preservedCapability->state);
        $this->assertSame('Synthetic retained capability name', (string) $preservedCapability->name_zh);
        $this->assertSame('LEGACY_MODULE', (string) $preservedCapability->module_code);
        $this->assertSame('Synthetic retained Chinese description', (string) $preservedCapability->description_zh);
        $this->assertTrue((bool) $preservedCapability->protected);
        $this->assertSame(42, (int) $preservedCapability->version);
        $this->assertSame('iam_page', (string) $preservedCapability->resource);
        $this->assertSame(['read'], $preservedCapability->actions_json);
        $this->assertSame('medium', (string) $preservedCapability->risk);
        $this->assertSame('iam.page.read', (string) $preservedCapability->registry_ref);

        $preservedAction->refresh();
        $this->assertSame('DISABLED', (string) $preservedAction->state);
        $this->assertSame('account@account.mfa.enroll', (string) $preservedAction->registry_ref);
        $this->assertNotSame('Legacy disabled action', (string) $preservedAction->label_zh);
        $this->assertSame(99, (int) $preservedAction->sort_order, 'DB-owned page action order must survive catalog sync.');
        $this->assertSame(7, (int) $preservedAction->version);

        $this->assertSame('ACTIVE', (string) Capability::query()->whereKey('iam.permission.create')->sole()->state);
        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'account',
            'action_key' => 'account.password.change',
        ]);
    }

    public function test_catalog_sync_does_not_restore_page_actions_removed_through_page_permissions(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'action-removal-baseline'])->assertExitCode(0);
        $page = IamPage::query()->where('page_code', 'attendance')->firstOrFail();
        $actor = User::factory()->create(['auth_version' => 1]);
        $catalogVersion = (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);

        app(PagePermissionService::class)->replace('attendance', [
            'catalog_version' => $catalogVersion,
            'read_capability' => 'time.attendance.read',
            'actions' => [],
            'reason' => '管理员显式移除页面动作，sync 不得恢复。',
            'confirm_remove_orphans' => false,
        ], (int) $page->version, (int) $actor->id);

        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'action-removal-resync'])->assertExitCode(0);

        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
        ]);
    }

    public function test_second_sync_preserves_db_owned_page_fields_and_ordinary_role_authority(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'baseline'])->assertExitCode(0);

        $page = IamPage::query()->where('page_code', 'attendance')->firstOrFail();
        $customParent = IamPage::query()->where('page_code', 'hr-employees')->firstOrFail();
        $page->forceFill([
            'route_key' => 'tampered-route',
            'component_key' => 'tampered-component',
            'required_read_code' => 'iam.session.manage',
            'name_zh' => 'Synthetic custom attendance',
            'icon_key' => 'Lock',
            'sort_order' => 909,
            'menu_visible' => false,
            'state' => 'DISABLED',
            'parent_id' => $customParent->id,
            'detail_of' => 'synthetic-preserved-parent',
            'protected' => true,
        ])->save();

        $role = Role::query()->create([
            'code' => 'CUSTOM_PRESERVED',
            'name' => 'Synthetic preserved role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role retained across catalog publication.',
            'expires_at' => null,
        ]);
        RolePage::query()->create([
            'role_code' => $role->code,
            'page_code' => 'attendance',
            'created_at' => now(),
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'second publication'])->assertExitCode(0);

        $page->refresh();
        $this->assertSame('attendance', (string) $page->route_key);
        $this->assertSame('attendance/index', (string) $page->component_key);
        $this->assertSame('time.attendance.read', (string) $page->required_read_code);
        $this->assertSame('Synthetic custom attendance', (string) $page->name_zh);
        $this->assertSame('Lock', (string) $page->icon_key);
        $this->assertSame(909, (int) $page->sort_order);
        $this->assertFalse((bool) $page->menu_visible);
        $this->assertSame('DISABLED', (string) $page->state);
        $this->assertSame((int) $customParent->id, (int) $page->parent_id);
        $this->assertSame('synthetic-preserved-parent', (string) $page->detail_of);
        $this->assertTrue((bool) $page->protected);

        $role->refresh();
        $this->assertSame('Synthetic preserved role', (string) $role->name);
        $this->assertSame('NORMAL', (string) $role->kind);
        $this->assertSame('ACTIVE', (string) $role->status);
        $this->assertSame('Synthetic role retained across catalog publication.', (string) $role->purpose);
        $this->assertNull($role->expires_at);
        $this->assertSame(1, RolePage::query()->where('role_code', $role->code)->count());
        $this->assertSame('attendance', RolePage::query()->where('role_code', $role->code)->sole()->page_code);
        $this->assertSame(1, RoleCapability::query()->where('role_code', $role->code)->count());
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
        ]);

        $this->assertSame(1, IamCatalogRevision::query()->where('status', 'PUBLISHED')->count());
        $this->assertSame(1, IamCatalogRevision::query()->where('status', 'SUPERSEDED')->count());
        $this->assertSame(2, (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole()->version);
    }

    public function test_publication_ignores_menu_overrides_and_uses_registered_metadata(): void
    {
        MenuOverride::query()->create([
            'page_code' => 'attendance',
            'label' => 'Synthetic ignored attendance',
            'visible' => false,
            'sort_order' => 77,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'baseline with ignored menu override'])->assertExitCode(0);

        $page = IamPage::query()->where('page_code', 'attendance')->sole();
        $this->assertSame('员工考勤', (string) $page->name_zh);
        $this->assertTrue((bool) $page->menu_visible);
        $this->assertSame(55, (int) $page->sort_order);
        $this->assertSame('ACTIVE', (string) $page->state);

        $page->forceFill([
            'name_zh' => 'Synthetic DB-owned attendance',
            'menu_visible' => false,
            'sort_order' => 77,
        ])->save();
        MenuOverride::query()->where('page_code', 'attendance')->update([
            'label' => 'Synthetic later override',
            'visible' => true,
            'sort_order' => 1,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'second publication'])->assertExitCode(0);

        $page->refresh();
        $this->assertSame('Synthetic DB-owned attendance', (string) $page->name_zh);
        $this->assertFalse((bool) $page->menu_visible);
        $this->assertSame(77, (int) $page->sort_order);
    }

    public function test_new_pages_are_draft_after_the_baseline_and_catalog_sync_grants_them_to_no_role(): void
    {
        IamPage::query()->create([
            'page_code' => 'attendance',
            'node_type' => 'workspace',
            'route_key' => 'attendance',
            'component_key' => 'attendance/index',
            'name_zh' => 'Attendance baseline',
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'time.attendance.read',
            'protected' => false,
            'version' => 1,
        ]);
        $role = Role::query()->create([
            'code' => 'DRAFT_PAGE_OBSERVER',
            'name' => 'Synthetic draft page observer',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role proving draft pages are not granted.',
            'expires_at' => null,
        ]);
        RolePage::query()->create([
            'role_code' => $role->code,
            'page_code' => 'attendance',
            'created_at' => now(),
        ]);
        IamCatalogRevision::query()->create([
            'version' => 1,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'diff_json' => ['baseline' => true],
            'reason' => 'Synthetic prior publication',
            'published_at' => now(),
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'add pages'])->assertExitCode(0);

        $resources = require base_path('app/Modules/IAM/Authorization/registeredResources.generated.php');
        $directoryCount = count($this->expectedMenuGroups($resources['pages']));

        $this->assertSame(38, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->count());
        $this->assertSame($directoryCount, IamPage::query()->where('node_type', 'DIRECTORY')->count());
        $this->assertSame(1, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->where('state', 'ACTIVE')->count());
        $this->assertSame(37, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->where('state', 'DRAFT')->count());
        $this->assertSame($directoryCount, IamPage::query()->where('node_type', 'DIRECTORY')->where('state', 'DRAFT')->count());
        $this->assertSame('ACTIVE', (string) IamPage::query()->where('page_code', 'attendance')->sole()->state);
        $this->assertSame(1, RolePage::query()->where('role_code', $role->code)->count());
        $this->assertSame('attendance', RolePage::query()->where('role_code', $role->code)->sole()->page_code);
        $this->assertDatabaseMissing('role_pages', [
            'role_code' => $role->code,
            'page_code' => 'dashboard',
        ]);
    }

    public function test_missing_resources_are_retired_without_deleting_grant_history(): void
    {
        $this->capabilityRow('legacy.catalog.read', FieldProfile::P1_INTERNAL, ['COMPANY']);
        $role = Role::query()->create([
            'code' => 'LEGACY_HOLDER',
            'name' => 'Synthetic legacy holder',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role preserving retired grant evidence.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'legacy.catalog.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::query()->create([
            'principal_id' => (int) $user->id,
            'capability_code' => 'legacy.catalog.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'LEGACY_HOLDER',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'source_type' => 'ROLE',
            'source_id' => null,
            'source_binding_key' => '',
            'auth_version' => 1,
            'created_at' => '2026-01-01 00:00:00',
        ]);
        IamPage::query()->create([
            'page_code' => 'legacy-page',
            'node_type' => 'governance',
            'route_key' => 'legacy-page',
            'component_key' => 'legacy/page',
            'name_zh' => 'Legacy page',
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'legacy.catalog.read',
            'protected' => false,
            'version' => 1,
        ]);
        IamPageAction::query()->create([
            'page_code' => 'legacy-page',
            'action_key' => 'legacy.catalog.read',
            'capability_code' => 'legacy.catalog.read',
            'label_zh' => 'Legacy read',
            'sort_order' => 1,
            'state' => 'ACTIVE',
            'registry_ref' => 'legacy.catalog.read',
            'version' => 1,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'retire legacy'])->assertExitCode(0);

        $this->assertSame('RETIRED', (string) Capability::query()->whereKey('legacy.catalog.read')->sole()->state);
        $this->assertSame('RETIRED', (string) IamPage::query()->where('page_code', 'legacy-page')->sole()->state);
        $this->assertSame('RETIRED', (string) IamPageAction::query()->where('action_key', 'legacy.catalog.read')->sole()->state);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'LEGACY_HOLDER',
            'capability_code' => 'legacy.catalog.read',
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'legacy.catalog.read',
            'auth_version' => 1,
        ]);
        $this->assertSame(1, RoleCapability::query()->where('role_code', 'LEGACY_HOLDER')->count());
    }

    public function test_security_reduction_is_reported_by_dry_run_and_refused_without_acceptance_without_writes(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY', 'ORG_UNIT']);
        $role = Role::query()->create([
            'code' => 'REDUCTION_HOLDER',
            'name' => 'Synthetic reduction holder',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role proving reduction preflight.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);
        $this->currentUserRole($user, $role->code, 1);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'inspect reduction'])
            ->expectsOutputToContain('security reduction')
            ->assertExitCode(0);

        $this->assertDatabaseCount('capabilities', 1);
        $this->assertDatabaseCount('iam_pages', 0);
        $this->assertDatabaseCount('iam_page_actions', 0);
        $this->assertDatabaseCount('iam_catalog_revisions', 0);
        $this->assertDatabaseCount('audit_events', 0);

        $this->artisan('iam:sync-catalog', ['--reason' => 'reject reduction'])
            ->expectsOutputToContain('--accept-security-reduction')
            ->assertExitCode(1);

        $this->assertDatabaseCount('capabilities', 1);
        $this->assertDatabaseCount('iam_pages', 0);
        $this->assertDatabaseCount('iam_page_actions', 0);
        $this->assertDatabaseCount('iam_catalog_revisions', 0);
        $this->assertDatabaseCount('audit_events', 0);
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) Capability::query()->whereKey('platform.settings.read')->sole()->field_profile_max);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'REDUCTION_HOLDER',
            'capability_code' => 'platform.settings.read',
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
    }

    public function test_accepted_security_reduction_trims_only_illegal_profile_and_anchor_grants_and_audits(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY', 'ORG_UNIT']);
        $role = Role::query()->create([
            'code' => 'ACCEPTED_REDUCTION',
            'name' => 'Synthetic accepted reduction',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role proving minimal reduction therapy.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'ORG_UNIT',
            'anchor_id' => 55,
            'anchor_key' => '55',
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $user = User::factory()->create(['auth_version' => 1]);
        $this->currentUserRole($user, $role->code, 1);
        $this->authorityBinding($user, 'platform.settings.read', 'COMPANY', null, 0, FieldProfile::P3_RESTRICTED);
        $this->authorityBinding($user, 'platform.settings.read', 'ORG_UNIT', 55, 55, FieldProfile::P2_SENSITIVE);
        $this->authorityBinding($user, 'iam.role.manage', 'COMPANY', null, 0, FieldProfile::P1_INTERNAL);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'accepted reduction',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $this->assertSame(1, RoleCapability::query()
            ->where('role_code', $role->code)
            ->where('capability_code', 'platform.settings.read')
            ->count());
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'ORG_UNIT',
        ]);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $newVersion = (int) $user->fresh()->auth_version;
        $this->assertGreaterThan(1, $newVersion);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'auth_version' => $newVersion,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'ORG_UNIT',
            'auth_version' => $newVersion,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'auth_version' => $newVersion,
        ]);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => null,
            'action' => 'iam.catalog.security_reduction',
            'aggregate_type' => 'iam_catalog',
        ]);
        $this->assertSame(1, IamCatalogRevision::query()->where('status', 'PUBLISHED')->count());
    }

    public function test_security_reduction_ignores_historical_snapshots_and_dead_role_assignments(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY']);

        $activeUser = User::factory()->create(['auth_version' => 2]);
        $activeRole = Role::query()->create([
            'code' => 'ACTIVE_REDUCTION_ROLE',
            'name' => 'Synthetic active reduction role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic active role that must be regenerated after reduction.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $activeRole->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $activeUser->id,
            'role_code' => $activeRole->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic active role assignment.',
            'auth_version' => 2,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);
        $this->authorityBinding($activeUser, 'platform.settings.read', 'COMPANY', null, 0, FieldProfile::P3_RESTRICTED, 2);
        $historicalBinding = $this->authorityBinding(
            $activeUser,
            'platform.settings.read',
            'COMPANY',
            null,
            0,
            FieldProfile::P3_RESTRICTED,
            1,
            '2025-01-01 00:00:00',
        );
        $expiredBinding = $this->authorityBinding(
            $activeUser,
            'platform.settings.read',
            'COMPANY',
            null,
            0,
            FieldProfile::P3_RESTRICTED,
            2,
            '2025-06-01 00:00:00',
            '2026-01-01 00:00:00',
        );

        $disabledUser = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_DISABLED,
        ]);
        $disabledBinding = $this->authorityBinding(
            $disabledUser,
            'platform.settings.read',
            'COMPANY',
            null,
            0,
            FieldProfile::P3_RESTRICTED,
        );

        $expiredRole = Role::query()->create([
            'code' => 'EXPIRED_REDUCTION_ROLE',
            'name' => 'Synthetic expired reduction role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role with an expired user-role window.',
            'expires_at' => null,
        ]);
        $expiredRoleGrant = RoleCapability::query()->create([
            'role_code' => $expiredRole->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $activeUser->id,
            'role_code' => $expiredRole->code,
            'valid_from' => '2025-01-01 00:00:00',
            'valid_to' => '2026-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic expired role assignment.',
            'auth_version' => 2,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);

        $revokedRole = Role::query()->create([
            'code' => 'REVOKED_REDUCTION_ROLE',
            'name' => 'Synthetic revoked reduction role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role with a revoked user-role assignment.',
            'expires_at' => null,
        ]);
        $revokedRoleGrant = RoleCapability::query()->create([
            'role_code' => $revokedRole->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $activeUser->id,
            'role_code' => $revokedRole->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic revoked role assignment.',
            'auth_version' => 2,
            'state' => 'REVOKED',
            'revoked_at' => '2026-06-01 00:00:00',
        ]);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'inspect live scope'])
            ->expectsOutputToContain('security reduction: 2 role grant(s) and 2 authority binding(s)')
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'apply live scope',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $newVersion = (int) $activeUser->fresh()->auth_version;
        $this->assertSame(3, $newVersion);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $activeUser->id,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'auth_version' => $newVersion,
        ]);
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) $historicalBinding->fresh()->field_profile);
        $this->assertSame(1, (int) $historicalBinding->fresh()->auth_version);
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) $expiredBinding->fresh()->field_profile);
        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $disabledBinding->fresh()->field_profile);
        $this->assertSame(1, (int) $disabledUser->fresh()->auth_version, 'Disabled users are trimmed but not replayed.');
        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $expiredRoleGrant->fresh()->field_profile);
        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $revokedRoleGrant->fresh()->field_profile);

        $audit = DB::table('audit_events')
            ->where('action', 'iam.catalog.security_reduction')
            ->orderByDesc('id')
            ->first();
        $this->assertNotNull($audit);
        $metadata = json_decode((string) $audit->metadata_json, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame([(int) $activeUser->id, (int) $disabledUser->id], $metadata['affected_user_ids']);
        $this->assertSame([(int) $activeUser->id], $metadata['replayed_user_ids']);
        $this->assertSame(2, $metadata['affected_users']);
        $this->assertSame(1, $metadata['replayed_users']);
    }

    public function test_security_reduction_orders_and_replays_only_affected_current_users(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY']);
        $first = User::factory()->create(['auth_version' => 1]);
        $second = User::factory()->create(['auth_version' => 1]);
        $this->authorityBinding($first, 'platform.settings.read', 'COMPANY', null, 0, FieldProfile::P3_RESTRICTED);
        $this->authorityBinding($second, 'platform.settings.read', 'COMPANY', null, 0, FieldProfile::P3_RESTRICTED);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'order affected users',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $audit = DB::table('audit_events')
            ->where('action', 'iam.catalog.security_reduction')
            ->orderByDesc('id')
            ->first();
        $this->assertNotNull($audit);
        $metadata = json_decode((string) $audit->metadata_json, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame([(int) $first->id, (int) $second->id], $metadata['affected_user_ids']);
        $this->assertSame([(int) $first->id, (int) $second->id], $metadata['replayed_user_ids']);
        $this->assertSame(2, $metadata['affected_users']);
        $this->assertSame(2, $metadata['replayed_users']);
        $this->assertSame(2, (int) $first->fresh()->auth_version);
        $this->assertSame(2, (int) $second->fresh()->auth_version);
    }

    public function test_malformed_anchor_identity_is_reported_and_trimmed_for_live_grants(): void
    {
        $this->capabilityRow('people.employee.read', FieldProfile::P2_SENSITIVE, ['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'COMPANY']);
        $user = User::factory()->create(['auth_version' => 1]);
        $this->authorityBinding($user, 'people.employee.read', 'COMPANY', 7, 7, FieldProfile::P1_INTERNAL);
        $this->authorityBinding($user, 'people.employee.read', 'ORG_UNIT', null, 0, FieldProfile::P1_INTERNAL);

        $role = Role::query()->create([
            'code' => 'MALFORMED_ANCHOR_ROLE',
            'name' => 'Synthetic malformed anchor role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic custom role proving anchor identity validation.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'ORG_UNIT',
            'anchor_id' => null,
            'anchor_key' => '0',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'ORG_SUBTREE',
            'anchor_id' => 88,
            'anchor_key' => '99',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $this->currentUserRole($user, $role->code, 1);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'inspect malformed anchors'])
            ->expectsOutputToContain('security reduction: 2 role grant(s) and 2 authority binding(s)')
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'trim malformed anchors',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
        $currentVersion = (int) $user->fresh()->auth_version;
        $this->assertSame(2, $currentVersion);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'auth_version' => $currentVersion,
        ]);
    }

    public function test_template_role_anchors_are_concrete_or_dynamic_and_never_placeholders(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'template baseline'])->assertExitCode(0);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $user = User::factory()->create(['auth_version' => 1]);
        $this->currentUserRole($user, 'HR_SPECIALIST', 1);

        $orgGrant = RoleCapability::query()
            ->where('role_code', 'HR_SPECIALIST')
            ->where('capability_code', 'people.employee.read')
            ->where('anchor_type', 'ORG_SUBTREE')
            ->sole();
        $this->assertNotNull($orgGrant->anchor_id);
        $this->assertSame('FIXED', (string) $orgGrant->anchor_mode);
        $this->assertSame((string) $orgGrant->anchor_id, (string) $orgGrant->anchor_key);

        $caseGrant = RoleCapability::query()
            ->where('role_code', 'HR_SPECIALIST')
            ->where('capability_code', 'workflow.case.decide')
            ->where('anchor_type', 'CASE')
            ->sole();
        $this->assertNull($caseGrant->anchor_id);
        $this->assertSame('DYNAMIC', (string) $caseGrant->anchor_mode);
        $this->assertSame('assigned_case', (string) $caseGrant->anchor_key);

        $this->artisan('iam:sync-catalog', ['--reason' => 'template anchors remain valid'])
            ->expectsOutputToContain('Catalog unchanged at version 1; no database writes were made.')
            ->assertExitCode(0);
        $this->assertSame(1, IamCatalogRevision::query()->count());
    }

    public function test_dynamic_role_grant_survives_sync_without_reduction(): void
    {
        $role = Role::query()->create([
            'code' => 'DYNAMIC_ROLE',
            'name' => 'Synthetic dynamic role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role proving dynamic anchor declarations.',
            'expires_at' => null,
        ]);
        $grant = RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'workflow.case.decide',
            'anchor_type' => 'CASE',
            'anchor_mode' => 'DYNAMIC',
            'anchor_id' => null,
            'anchor_key' => 'assigned_case',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);
        $this->currentUserRole($user, $role->code, 1);

        $this->artisan('iam:sync-catalog', ['--reason' => 'dynamic grant remains valid'])->assertExitCode(0);

        $grant->refresh();
        $this->assertSame('DYNAMIC', (string) $grant->anchor_mode);
        $this->assertNull($grant->anchor_id);
        $this->assertSame('assigned_case', (string) $grant->anchor_key);
        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $grant->field_profile);
        $this->assertDatabaseMissing('audit_events', ['action' => 'iam.catalog.security_reduction']);
    }

    public function test_unassigned_current_role_reduction_is_refused_without_acceptance(): void
    {
        $role = Role::query()->create([
            'code' => 'UNASSIGNED_REDUCTION_ROLE',
            'name' => 'Synthetic unassigned reduction role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic unassigned role proving current definitions are scanned.',
            'expires_at' => null,
        ]);
        $grant = RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'anchor_key' => '0',
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'inspect unassigned reduction'])
            ->expectsOutputToContain('security reduction: 1 role grant(s) and 0 authority binding(s)')
            ->expectsOutputToContain('affected_roles=UNASSIGNED_REDUCTION_ROLE')
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', ['--reason' => 'refuse unassigned reduction'])
            ->expectsOutputToContain('--accept-security-reduction')
            ->assertExitCode(1);

        $this->assertSame(0, IamPage::query()->count());
        $this->assertSame(0, IamCatalogRevision::query()->count());
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) $grant->fresh()->field_profile);
    }

    public function test_disabled_user_current_binding_is_trimmed_while_historical_snapshot_is_preserved(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY']);
        $user = User::factory()->create([
            'auth_version' => 2,
            'status' => User::STATUS_DISABLED,
        ]);
        $current = $this->authorityBinding($user, 'platform.settings.read', 'COMPANY', null, 0, FieldProfile::P3_RESTRICTED, 2);
        $historical = $this->authorityBinding(
            $user,
            'platform.settings.read',
            'COMPANY',
            null,
            0,
            FieldProfile::P3_RESTRICTED,
            1,
            '2025-01-01 00:00:00',
        );

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'trim disabled current authority',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $current->fresh()->field_profile);
        $this->assertSame(2, (int) $current->fresh()->auth_version);
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) $historical->fresh()->field_profile);
        $this->assertSame(1, (int) $historical->fresh()->auth_version);
        $this->assertSame(2, (int) $user->fresh()->auth_version, 'Disabled users must not be replayed.');

        $audit = DB::table('audit_events')
            ->where('action', 'iam.catalog.security_reduction')
            ->orderByDesc('id')
            ->first();
        $this->assertNotNull($audit);
        $metadata = json_decode((string) $audit->metadata_json, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame([(int) $user->id], $metadata['affected_user_ids']);
        $this->assertSame([], $metadata['replayed_user_ids']);
        $this->assertSame(1, $metadata['affected_users']);
        $this->assertSame(0, $metadata['replayed_users']);
    }

    public function test_expired_and_revoked_role_assignments_are_not_replayed_for_role_reductions(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY']);
        $role = Role::query()->create([
            'code' => 'CURRENT_DEFINITION_ROLE',
            'name' => 'Synthetic current definition role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic role proving definition trimming without stale replay.',
            'expires_at' => null,
        ]);
        $grant = RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'anchor_key' => '0',
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2025-01-01 00:00:00',
            'valid_to' => '2026-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic expired role assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'trim current definition only',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $this->assertSame(FieldProfile::P1_INTERNAL->value, (string) $grant->fresh()->field_profile);
        $this->assertSame(1, (int) $user->fresh()->auth_version, 'Stale role assignments must not be replayed.');
        $audit = DB::table('audit_events')
            ->where('action', 'iam.catalog.security_reduction')
            ->orderByDesc('id')
            ->first();
        $this->assertNotNull($audit);
        $metadata = json_decode((string) $audit->metadata_json, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame([], $metadata['affected_user_ids']);
        $this->assertSame([], $metadata['replayed_user_ids']);
        $this->assertSame(0, $metadata['affected_users']);
        $this->assertSame(0, $metadata['replayed_users']);
    }

    public function test_draft_and_disabled_role_definitions_are_scanned_for_reductions(): void
    {
        $this->capabilityRow('platform.settings.read', FieldProfile::P3_RESTRICTED, ['COMPANY']);

        foreach (['DRAFT', 'DISABLED'] as $status) {
            $role = Role::query()->create([
                'code' => $status.'_REDUCTION_ROLE',
                'name' => 'Synthetic '.$status.' reduction role',
                'kind' => 'NORMAL',
                'status' => $status,
                'owner' => null,
                'purpose' => 'Synthetic '.$status.' role proving definition scanning.',
                'expires_at' => null,
            ]);
            RoleCapability::query()->create([
                'role_code' => $role->code,
                'capability_code' => 'platform.settings.read',
                'anchor_type' => 'COMPANY',
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'anchor_key' => '0',
                'field_profile' => FieldProfile::P3_RESTRICTED->value,
            ]);
        }

        $retired = Role::query()->create([
            'code' => 'RETIRED_REDUCTION_ROLE',
            'name' => 'Synthetic retired reduction role',
            'kind' => 'NORMAL',
            'status' => 'RETIRED',
            'owner' => null,
            'purpose' => 'Retired role must not be scanned.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $retired->code,
            'capability_code' => 'platform.settings.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'anchor_key' => '0',
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'inspect inactive roles'])
            ->expectsOutputToContain('security reduction: 2 role grant(s) and 0 authority binding(s)')
            ->expectsOutputToContain('affected_roles=DISABLED_REDUCTION_ROLE, DRAFT_REDUCTION_ROLE')
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', [
            '--reason' => 'trim inactive role definitions',
            '--accept-security-reduction' => true,
        ])->assertExitCode(0);

        $this->assertSame(2, RoleCapability::query()
            ->whereIn('role_code', ['DRAFT_REDUCTION_ROLE', 'DISABLED_REDUCTION_ROLE'])
            ->where('field_profile', FieldProfile::P1_INTERNAL->value)
            ->count());
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) RoleCapability::query()
            ->where('role_code', 'RETIRED_REDUCTION_ROLE')
            ->sole()
            ->field_profile);
    }

    public function test_catalog_publishes_menu_directories_and_page_hierarchy(): void
    {
        $resources = require base_path('app/Modules/IAM/Authorization/registeredResources.generated.php');
        $registered = new RegisteredResourceCatalog;
        $compiledMenus = $registered->menus();
        $groups = $this->expectedMenuGroups($resources['pages']);
        $directoryCount = count($groups);
        $publishedNodeCount = count($resources['pages']) + $directoryCount;

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'menu baseline dry run'])
            ->expectsOutputToContain('pages added=38 changed=0 retired=0')
            ->expectsOutputToContain('dry-run directories: added='.$directoryCount.' changed=0 retired=0')
            ->expectsOutputToContain('dry-run published_nodes='.$publishedNodeCount)
            ->expectsOutputToContain('menu_digest=')
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', ['--reason' => 'menu baseline'])
            ->expectsOutputToContain('published-node summary: pages=38 directories='.$directoryCount.' total='.$publishedNodeCount)
            ->assertExitCode(0);

        $firstRevision = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $firstDiff = $firstRevision->diff_json;
        $this->assertCount($directoryCount, $firstDiff['directories']['added']);
        $this->assertSame([], $firstDiff['directories']['changed']);
        $this->assertSame([], $firstDiff['directories']['retired']);
        $this->assertSame($publishedNodeCount, $firstDiff['node_counts']['published_nodes']);
        $this->assertSame($directoryCount, $firstDiff['node_counts']['directories']);
        $this->assertSame($directoryCount, $firstDiff['menu']['directory_count']);
        $this->assertSame(27, $firstDiff['menu']['menu_page_count']);
        $this->assertSame(11, $firstDiff['menu']['hidden_page_count']);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $firstDiff['menu']['digest']);
        $this->assertCount($directoryCount, $firstDiff['menu']['directories']);
        $this->assertCount(38, $firstDiff['menu']['page_nodes']);
        $pageNodes = array_column($firstDiff['menu']['page_nodes'], null, 'page_code');
        $this->assertTrue($pageNodes['dashboard']['menu_visible']);
        $this->assertSame('hr-employees', $pageNodes['employee-detail']['detail_of']);
        $this->assertFalse($pageNodes['employee-detail']['menu_visible']);
        $this->assertNull($pageNodes['employee-detail']['directory_page_code']);

        $directories = IamPage::query()->where('node_type', 'DIRECTORY')->get()->keyBy('name_zh');
        $directoriesByCode = $directories->keyBy('page_code');
        $this->assertCount($directoryCount, $directories);
        $this->assertCount($directoryCount, $compiledMenus);
        $this->assertSame($publishedNodeCount, IamPage::query()->count());

        $pages = IamPage::query()
            ->whereIn('page_code', array_keys($resources['pages']))
            ->get()
            ->keyBy('page_code');
        $detailParents = [
            'employee-detail' => 'hr-employees',
            'hr-movements-by-id' => 'hr-movements',
            'hr-contracts-by-id' => 'hr-contracts',
            'payroll-run-detail' => 'payroll',
            'performance-cycle-detail' => 'performance',
            'recruitment-candidates-by-id' => 'recruitment-candidates',
            'workflow-case-detail' => 'workflow',
        ];

        foreach ($resources['pages'] as $pageCode => $resource) {
            $pageCode = (string) $pageCode;
            $page = $pages->get($pageCode);
            $this->assertInstanceOf(IamPage::class, $page);

            if (! in_array((string) $resource['kind'], ['base', 'detail'], true)) {
                $menu = $registered->menuFor($pageCode);
                $this->assertNotNull($menu, "{$pageCode}: generated menu metadata is required.");
                $directory = $directoriesByCode->get((string) $menu['key']);
                $this->assertInstanceOf(IamPage::class, $directory);
                $this->assertSame((int) $directory->id, (int) $page->parent_id);
                $this->assertTrue((bool) $page->menu_visible);
                $this->assertSame((int) $menu['order'], (int) $page->sort_order);

                continue;
            }

            $this->assertNull($page->parent_id);
            $this->assertFalse((bool) $page->menu_visible);

            if ((string) $resource['kind'] === 'detail') {
                $this->assertSame($detailParents[$pageCode], $page->detail_of);
            } else {
                $this->assertNull($page->detail_of);
            }
        }

        foreach ($groups as $label => $order) {
            $directory = $directories->get($label);
            $this->assertInstanceOf(IamPage::class, $directory);
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9._-]+$/', (string) $directory->page_code);
            $this->assertSame('DIRECTORY', (string) $directory->node_type);
            $this->assertNull($directory->required_read_code);
            $this->assertSame($order, (int) $directory->sort_order);
        }

        foreach ($compiledMenus as $menuKey => $menu) {
            $directory = $directoriesByCode->get($menuKey);
            $this->assertInstanceOf(IamPage::class, $directory, "Directory {$menuKey} must use the generated menu key.");
            $this->assertSame((string) $menu['label'], (string) $directory->name_zh);
            $this->assertSame((int) $menu['order'], (int) $directory->sort_order);
            $this->assertSame((string) $menu['icon'], (string) $directory->icon_key);
        }

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $directoryCodes = IamPage::query()
            ->where('node_type', 'DIRECTORY')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $this->assertSame(0, RolePage::query()->whereIn('page_code', $directoryCodes)->count());
        $this->assertSame(38, RolePage::query()->where('role_code', 'SUPER_ADMIN')->count());

        $changedDirectory = IamPage::query()
            ->where('page_code', $directoryCodes[0])
            ->sole();
        $changedDirectory->forceFill([
            'name_zh' => 'Synthetic DB-owned directory name',
            'sort_order' => -99,
            'route_key' => 'tampered-directory-route',
        ])->save();
        $obsoleteDirectory = IamPage::query()->create([
            'page_code' => 'menu-group-obsolete',
            'node_type' => 'DIRECTORY',
            'route_key' => null,
            'component_key' => null,
            'name_zh' => 'Synthetic obsolete directory',
            'sort_order' => 999,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => null,
            'protected' => false,
            'version' => 1,
        ]);

        $this->artisan('iam:sync-catalog', ['--dry-run' => true, '--reason' => 'directory delta dry run'])
            ->expectsOutputToContain('dry-run directories: added=0 changed=1 retired=1')
            ->expectsOutputToContain('dry-run published_nodes='.$publishedNodeCount)
            ->assertExitCode(0);

        $this->artisan('iam:sync-catalog', ['--reason' => 'directory delta apply'])
            ->expectsOutputToContain('published-node summary: pages=38 directories='.$directoryCount.' total='.$publishedNodeCount)
            ->assertExitCode(0);

        $changedDirectory->refresh();
        $this->assertSame('Synthetic DB-owned directory name', (string) $changedDirectory->name_zh);
        $this->assertSame(-99, (int) $changedDirectory->sort_order);
        $this->assertNull($changedDirectory->route_key);
        $this->assertSame('RETIRED', (string) $obsoleteDirectory->fresh()->state);
        $secondRevision = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $secondDiff = $secondRevision->diff_json;
        $this->assertSame([(string) $changedDirectory->page_code], $secondDiff['directories']['changed']);
        $this->assertSame(['menu-group-obsolete'], $secondDiff['directories']['retired']);
        $this->assertSame($publishedNodeCount, $secondDiff['node_counts']['published_nodes']);
        $this->assertSame($firstDiff['menu']['digest'], $secondDiff['menu']['digest']);
    }

    public function test_catalog_sync_only_updates_and_retires_catalog_owned_directories(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'manual directory baseline'])->assertExitCode(0);

        $manual = IamPage::query()->create([
            'page_code' => 'manual-directory-retained',
            'node_type' => 'DIRECTORY',
            'parent_id' => null,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => 'Synthetic retained manual directory',
            'icon_key' => 'Menu',
            'sort_order' => 777,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_MANUAL,
            'version' => 1,
        ]);
        $converted = IamPage::query()
            ->where('node_type', 'DIRECTORY')
            ->where('page_code', '!=', (string) $manual->page_code)
            ->orderBy('page_code')
            ->firstOrFail();
        $converted->forceFill([
            'origin' => IamPage::ORIGIN_MANUAL,
            'name_zh' => 'Synthetic preserved converted directory',
        ])->save();
        $obsolete = IamPage::query()->create([
            'page_code' => 'catalog-obsolete-directory',
            'node_type' => 'DIRECTORY',
            'parent_id' => null,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => 'Synthetic obsolete catalog directory',
            'icon_key' => 'Menu',
            'sort_order' => 999,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
        ]);

        $preview = app(SyncCatalogCommand::class)->preview();
        $this->assertContains('catalog-obsolete-directory', $preview['diff']['directories']['retired']);
        $this->assertNotContains((string) $manual->page_code, $preview['diff']['directories']['retired']);
        $this->assertNotContains((string) $converted->page_code, $preview['diff']['directories']['retired']);
        $this->assertNotContains((string) $converted->page_code, $preview['diff']['directories']['changed']);

        $this->artisan('iam:sync-catalog', ['--reason' => 'manual directory preservation'])->assertExitCode(0);

        $this->assertSame('ACTIVE', (string) $manual->fresh()->state);
        $this->assertSame('Synthetic retained manual directory', (string) $manual->fresh()->name_zh);
        $this->assertSame('ACTIVE', (string) $converted->fresh()->state);
        $this->assertSame('Synthetic preserved converted directory', (string) $converted->fresh()->name_zh);
        $this->assertSame(IamPage::ORIGIN_MANUAL, (string) $converted->fresh()->origin);
        $this->assertSame('RETIRED', (string) $obsolete->fresh()->state);
    }

    public function test_seed_role_presets_repairs_existing_system_admin_only_after_a_new_catalog_page_is_published(): void
    {
        $oldResources = (new RegisteredResourceCatalog)->resources();
        unset($oldResources['pages']['system-permissions']);
        $this->bindRegisteredResources($oldResources);
        $this->artisan('iam:sync-catalog', ['--reason' => 'system admin repair baseline'])->assertExitCode(0);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $this->assertDatabaseMissing('iam_pages', ['page_code' => 'system-permissions']);

        $role = Role::query()->whereKey('SYSTEM_ADMIN')->sole();
        $this->assertDatabaseMissing('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);

        $publisher = User::factory()->create([
            'username' => 'synthetic-system-admin-upgrade-publisher',
            'auth_version' => 1,
        ]);
        $this->artisan('iam:bind-role', [
            '--user' => (int) $publisher->id,
            '--role' => 'SYSTEM_ADMIN',
        ])->assertExitCode(0);

        $this->bindRegisteredResources((new RegisteredResourceCatalog)->resources());
        $this->artisan('iam:sync-catalog', ['--reason' => 'publish new system permissions page'])->assertExitCode(0);
        $targetPage = IamPage::query()->where('page_code', 'system-permissions')->sole();
        $this->assertSame('DRAFT', (string) $targetPage->state);
        $this->assertDatabaseMissing('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $this->assertDatabaseMissing('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);

        config()->set('iam.mfa.enabled', true);
        $this->enableMfa($publisher);
        $auth = $this->loginAs($publisher);
        $this->stepUp($auth['session']);

        $publishResponse = $this->postJson('/v1/system/pages/system-permissions/publish', [
            'expected_version' => (int) $targetPage->version,
            'catalog_version' => (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'),
            'reason' => 'Synthetic existing catalog upgrade publication',
        ], [
            'X-CSRF-Token' => $auth['csrf'],
            'Idempotency-Key' => 'system-permissions-upgrade-publish',
        ]);
        $publishResponse->assertOk()->assertJsonPath('data.state', 'ACTIVE');
        $targetPage->refresh();
        $this->assertSame('ACTIVE', (string) $targetPage->state);

        $role->forceFill([
            'name' => 'Synthetic customized system administrator',
            'purpose' => 'Preserve operator-owned role metadata during additive repair.',
            'version' => 7,
            'updated_at' => '2026-11-29 00:00:00',
        ])->save();

        $member = User::factory()->create([
            'username' => 'synthetic-system-admin-repair-member',
            'password_hash' => 'synthetic-password-hash',
            'auth_version' => 1,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => 'SYSTEM_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic SYSTEM_ADMIN page repair replay.',
            'auth_version' => 1,
        ]);

        $pageCodesBefore = RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $capabilitiesBefore = RoleCapability::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('id')
            ->get(['capability_code', 'anchor_type', 'anchor_mode', 'anchor_key', 'anchor_id', 'field_profile'])
            ->toArray();
        $roleBefore = $role->fresh()->getAttributes();
        $superAdminPageCodesBefore = RolePage::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $auditorPageCodesBefore = RolePage::query()
            ->where('role_code', 'AUDITOR')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $auditorCapabilitiesBefore = RoleCapability::query()
            ->where('role_code', 'AUDITOR')
            ->orderBy('id')
            ->get(['capability_code', 'anchor_type', 'anchor_mode', 'anchor_key', 'anchor_id', 'field_profile'])
            ->toArray();
        $revisionCount = IamCatalogRevision::query()->count();

        $rolePagesBeforeRepair = RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertDatabaseHas('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);
        $this->assertDatabaseHas('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-pages',
        ]);
        $pageCodesAfter = RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $expectedPageCodes = [...$rolePagesBeforeRepair, 'system-permissions'];
        sort($expectedPageCodes);
        $this->assertSame($expectedPageCodes, $pageCodesAfter);
        $this->assertSame($rolePagesBeforeRepair, $pageCodesBefore);
        $this->assertSame($capabilitiesBefore, RoleCapability::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('id')
            ->get(['capability_code', 'anchor_type', 'anchor_mode', 'anchor_key', 'anchor_id', 'field_profile'])
            ->toArray());

        $superAdminPageCodesAfter = RolePage::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $expectedSuperAdminPageCodes = [...$superAdminPageCodesBefore, 'system-permissions'];
        sort($expectedSuperAdminPageCodes);
        $this->assertSame(
            $expectedSuperAdminPageCodes,
            $superAdminPageCodesAfter,
            'SUPER_ADMIN receives active pages under the pre-existing full protected-role seed policy, independently of the SYSTEM_ADMIN additive repair.',
        );

        $roleAfter = $role->fresh()->getAttributes();
        $this->assertSame('Synthetic customized system administrator', (string) $roleAfter['name']);
        $this->assertSame('Preserve operator-owned role metadata during additive repair.', (string) $roleAfter['purpose']);
        $this->assertSame((int) $roleBefore['version'] + 1, (int) $roleAfter['version']);
        $this->assertNotSame($roleBefore['updated_at'], $roleAfter['updated_at']);
        $this->assertSame(2, (int) $member->fresh()->auth_version);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => null,
            'action' => 'iam.role.page_grant.repaired',
            'aggregate_type' => 'role',
            'aggregate_id' => 'SYSTEM_ADMIN',
        ]);
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertSame(0, RolePage::query()->where('role_code', 'AUDITOR')->where('page_code', 'system-permissions')->count());
        $this->assertSame($expectedSuperAdminPageCodes, $superAdminPageCodesAfter);
        $auditorPageCodesAfter = RolePage::query()
            ->where('role_code', 'AUDITOR')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $auditorCapabilitiesAfter = RoleCapability::query()
            ->where('role_code', 'AUDITOR')
            ->orderBy('id')
            ->get(['capability_code', 'anchor_type', 'anchor_mode', 'anchor_key', 'anchor_id', 'field_profile'])
            ->toArray();
        $this->assertSame($auditorPageCodesBefore, $auditorPageCodesAfter);
        $this->assertSame($auditorCapabilitiesBefore, $auditorCapabilitiesAfter);

        $roleVersionAfterRepair = (int) $roleAfter['version'];
        $roleUpdatedAtAfterRepair = (string) $roleAfter['updated_at'];
        $memberAuthVersionAfterRepair = (int) $member->fresh()->auth_version;
        $auditCountAfterRepair = AuditEvent::query()
            ->where('action', 'iam.role.page_grant.repaired')
            ->count();
        $rolePagesAfterRepair = $pageCodesAfter;

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $roleAfterSecondRun = $role->fresh();
        $this->assertSame($roleVersionAfterRepair, (int) $roleAfterSecondRun->version);
        $this->assertSame($roleUpdatedAtAfterRepair, $roleAfterSecondRun->updated_at?->toDateTimeString());
        $this->assertSame($memberAuthVersionAfterRepair, (int) $member->fresh()->auth_version);
        $this->assertSame($auditCountAfterRepair, AuditEvent::query()
            ->where('action', 'iam.role.page_grant.repaired')
            ->count());
        $this->assertSame($rolePagesAfterRepair, RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all());
    }

    public function test_seed_role_presets_does_not_repair_system_admin_when_target_page_is_not_active(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'inactive target repair guard'])->assertExitCode(0);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $role = Role::query()->whereKey('SYSTEM_ADMIN')->sole();
        RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('page_code', 'system-permissions')
            ->delete();
        $page = IamPage::query()->where('page_code', 'system-permissions')->sole();
        $page->forceFill(['state' => 'DRAFT'])->save();
        $roleVersion = (int) $role->version;
        $auditCount = AuditEvent::query()->count();

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertDatabaseMissing('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);
        $this->assertSame('DRAFT', (string) $page->fresh()->state);
        $this->assertSame($roleVersion, (int) $role->fresh()->version);
        $this->assertSame($auditCount, AuditEvent::query()->count());
    }

    public function test_seed_role_presets_does_not_repair_a_suspended_system_admin(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'suspended role repair guard'])->assertExitCode(0);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $role = Role::query()->whereKey('SYSTEM_ADMIN')->sole();
        RolePage::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('page_code', 'system-permissions')
            ->delete();
        $role->forceFill(['status' => 'SUSPENDED'])->save();
        $roleVersion = (int) $role->version;
        $auditCount = AuditEvent::query()->count();

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertDatabaseMissing('role_pages', [
            'role_code' => 'SYSTEM_ADMIN',
            'page_code' => 'system-permissions',
        ]);
        $this->assertSame('SUSPENDED', (string) $role->fresh()->status);
        $this->assertSame($roleVersion, (int) $role->fresh()->version);
        $this->assertSame($auditCount, AuditEvent::query()->count());
    }

    public function test_seed_role_presets_creates_only_missing_presets_and_is_idempotent(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'seed baseline'])->assertExitCode(0);

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')
            ->expectsOutputToContain('Role presets seeded: created=')
            ->assertExitCode(0);

        $this->assertSame(14, Role::query()->count(), 'SUPER_ADMIN plus thirteen ordinary presets; EMPLOYEE is not auto-created.');
        $this->assertDatabaseHas('roles', ['code' => 'ONBOARDING_CLERK']);
        $this->assertDatabaseMissing('roles', ['code' => 'EMPLOYEE']);
        $this->assertSame(1, Role::query()->where('kind', 'PROTECTED')->count());
        $this->assertSame(1, Role::query()->where('code', 'SUPER_ADMIN')->where('kind', 'PROTECTED')->where('status', 'ACTIVE')->count());
        $this->assertSame(1, RoleCapability::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->where('capability_code', '*')
            ->count());
        $this->assertSame(
            IamPage::query()
                ->where('node_type', '!=', 'DIRECTORY')
                ->where('state', 'ACTIVE')
                ->count(),
            RolePage::query()->where('role_code', 'SUPER_ADMIN')->count(),
        );

        $systemAdmin = Role::query()->whereKey('SYSTEM_ADMIN')->sole();
        $this->assertSame('NORMAL', (string) $systemAdmin->kind);
        $this->assertSame('ACTIVE', (string) $systemAdmin->status);
        $this->assertNull($systemAdmin->expires_at);
        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => 'SYSTEM_ADMIN',
            'capability_code' => '*',
        ]);
        foreach (['iam.page.read', 'iam.permission.read', 'iam.role.authorize', 'iam.user.assign-roles', 'iam.audit.export', 'iam.binding.manage', 'platform.settings.read', 'system.settings.manage'] as $code) {
            $this->assertDatabaseHas('role_capabilities', [
                'role_code' => 'SYSTEM_ADMIN',
                'capability_code' => $code,
            ]);
        }
        $this->assertSame(0, RoleCapability::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('capability_code', 'like', 'payroll.%')
            ->count());
        $this->assertSame(0, RoleCapability::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('field_profile', FieldProfile::P3_RESTRICTED->value)
            ->count());

        foreach (Role::query()->where('code', '!=', 'SUPER_ADMIN')->get() as $role) {
            $this->assertSame('NORMAL', (string) $role->kind);
            $this->assertSame('ACTIVE', (string) $role->status);
            $this->assertNull($role->expires_at);
        }

        $member = User::factory()->create([
            'username' => 'synthetic-preserve-member',
            'password_hash' => 'synthetic-password-hash',
            'auth_version' => 1,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => 'HR_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic seed preservation',
            'auth_version' => 1,
        ]);
        $passwordHash = (string) $member->fresh()?->password_hash;

        $hr = Role::query()->whereKey('HR_ADMIN')->sole();
        $hr->forceFill([
            'name' => 'Synthetic edited HR role',
            'purpose' => 'Synthetic edited purpose retained across seeding.',
            'status' => 'SUSPENDED',
        ])->save();
        RoleCapability::query()->where('role_code', 'HR_ADMIN')->delete();
        RoleCapability::query()->create([
            'role_code' => 'HR_ADMIN',
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RolePage::query()->where('role_code', 'HR_ADMIN')->delete();
        RolePage::query()->create([
            'role_code' => 'HR_ADMIN',
            'page_code' => 'workspace',
            'created_at' => now(),
        ]);

        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')
            ->expectsOutputToContain('skipped')
            ->assertExitCode(0);

        $this->assertSame(14, Role::query()->count());
        $this->assertSame(1, Role::query()->where('code', 'SUPER_ADMIN')->count());
        $this->assertSame(
            IamPage::query()
                ->where('node_type', '!=', 'DIRECTORY')
                ->where('state', 'ACTIVE')
                ->count(),
            RolePage::query()->where('role_code', 'SUPER_ADMIN')->count(),
        );
        $hr->refresh();
        $this->assertSame('Synthetic edited HR role', (string) $hr->name);
        $this->assertSame('Synthetic edited purpose retained across seeding.', (string) $hr->purpose);
        $this->assertSame('SUSPENDED', (string) $hr->status);
        $this->assertSame(1, RoleCapability::query()->where('role_code', 'HR_ADMIN')->count());
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'HR_ADMIN',
            'capability_code' => 'people.employee.read',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $this->assertSame(1, RolePage::query()->where('role_code', 'HR_ADMIN')->count());
        $this->assertSame('workspace', RolePage::query()->where('role_code', 'HR_ADMIN')->sole()->page_code);
        $this->assertSame(1, UserRole::query()->where('user_id', (int) $member->id)->where('role_code', 'HR_ADMIN')->count());
        $this->assertSame($passwordHash, (string) $member->fresh()?->password_hash);
    }

    public function test_installer_binds_the_single_protected_super_admin_and_repeat_install_preserves_the_admin_and_presets(): void
    {
        $options = $this->installOptions();

        $this->artisan('hrms:install', $options)->assertExitCode(0);

        $admin = User::query()->where('username', 'installer')->sole();
        $passwordHash = (string) $admin->password_hash;
        $this->assertSame(1, Role::query()->where('code', 'SUPER_ADMIN')->count());
        $this->assertSame(1, Role::query()->where('kind', 'PROTECTED')->count());
        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $admin->id,
            'role_code' => 'SUPER_ADMIN',
        ]);
        $this->assertDatabaseMissing('user_roles', [
            'user_id' => (int) $admin->id,
            'role_code' => 'SYSTEM_ADMIN',
        ]);

        $hr = Role::query()->whereKey('HR_ADMIN')->sole();
        $hr->forceFill(['name' => 'Synthetic installer-edited HR'])->save();
        $roleCount = Role::query()->count();
        $superRolePageCount = RolePage::query()->where('role_code', 'SUPER_ADMIN')->count();
        $userRoleCount = UserRole::query()->where('user_id', (int) $admin->id)->count();

        $this->artisan('hrms:install', $options)->assertExitCode(0);

        $this->assertSame($roleCount, Role::query()->count());
        $this->assertSame(1, Role::query()->where('code', 'SUPER_ADMIN')->count());
        $this->assertSame($passwordHash, (string) $admin->fresh()?->password_hash);
        $this->assertSame('Synthetic installer-edited HR', (string) Role::query()->whereKey('HR_ADMIN')->sole()->name);
        $this->assertSame($superRolePageCount, RolePage::query()->where('role_code', 'SUPER_ADMIN')->count());
        $this->assertSame($userRoleCount, UserRole::query()->where('user_id', (int) $admin->id)->count());
        $this->assertSame(1, IamCatalogRevision::query()->where('status', 'PUBLISHED')->count());
        $revisions = IamCatalogRevision::query()->orderBy('version')->get();
        $this->assertCount(1, $revisions);
        $this->assertSame([1], $revisions->pluck('version')->map(static fn (mixed $version): int => (int) $version)->all());
        $this->assertSame(['PUBLISHED'], $revisions->pluck('status')->all());
    }

    /**
     * @param  list<string>  $anchors
     */
    private function capabilityRow(string $code, FieldProfile $profile, array $anchors): Capability
    {
        return Capability::query()->create([
            'code' => $code,
            'resource' => 'synthetic_catalog',
            'actions_json' => ['read'],
            'anchor_types_json' => $anchors,
            'field_profile_max' => $profile->value,
            'risk' => 'high',
            'sod_group' => null,
            'description' => 'Synthetic catalog row used for publication tests.',
            'name_zh' => '合成目录行',
            'module_code' => 'IAM',
            'state' => 'ACTIVE',
            'protected' => false,
            'version' => 1,
            'registry_ref' => $code,
            'synced_at' => now(),
        ]);
    }

    private function authorityBinding(
        User $user,
        string $capability,
        string $anchorType,
        ?int $anchorId,
        int $anchorKey,
        FieldProfile $profile,
        int $authVersion = 1,
        string $validFrom = '2026-01-01 00:00:00',
        string $validTo = '2030-01-01 00:00:00',
    ): AuthorityBinding {
        return AuthorityBinding::query()->create([
            'principal_id' => (int) $user->id,
            'capability_code' => $capability,
            'anchor_type' => $anchorType,
            'anchor_id' => $anchorId,
            'anchor_key' => $anchorKey,
            'field_profile' => $profile->value,
            'purpose_code' => 'SYNTHETIC',
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
            'source_type' => 'ROLE',
            'source_id' => null,
            'source_binding_key' => '',
            'auth_version' => $authVersion,
            'created_at' => $validFrom,
        ]);
    }

    /**
     * Bind a synthetic compiled contract for menu-key/removal migration tests.
     *
     * @param  array<string, mixed>  $resources
     */
    private function bindRegisteredResources(array $resources): void
    {
        $catalog = new RegisteredResourceCatalog;
        $property = (new \ReflectionClass($catalog))->getProperty('resources');
        $property->setAccessible(true);
        $property->setValue($catalog, $resources);
        $this->app->instance(RegisteredResourceCatalog::class, $catalog);
    }

    /**
     * @param  array<string, array<string, mixed>>  $resources
     * @return array<string, int>
     */
    private function expectedMenuGroups(array $resources): array
    {
        $registered = new RegisteredResourceCatalog;
        $groups = [];

        foreach ($resources as $pageCode => $resource) {
            if (in_array((string) $resource['kind'], ['base', 'detail'], true)) {
                continue;
            }

            $menu = $registered->menuFor((string) $pageCode);
            $this->assertNotNull($menu, "Compiled menu metadata is missing for {$pageCode}.");
            $group = (string) $menu['group'];
            $groups[$group] = min($groups[$group] ?? PHP_INT_MAX, (int) $menu['order']);
        }

        ksort($groups);

        return $groups;
    }

    private function currentUserRole(User $user, string $roleCode, int $authVersion): UserRole
    {
        return UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic current live role assignment.',
            'auth_version' => $authVersion,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);
    }

    /**
     * @return array<string, string>
     */
    private function installOptions(): array
    {
        return [
            '--company-code' => 'ACME-CN',
            '--company-name' => 'Synthetic Catalog Company',
            '--country' => 'CN',
            '--timezone' => 'Asia/Shanghai',
            '--currency' => 'CNY',
            '--admin-username' => 'installer',
            '--admin-email' => 'installer@example.test',
            '--admin-password' => 'Synthetic-Installer-9!',
            '--annual-days' => '10.00',
            '--legal-basis' => 'Synthetic policy appendix for catalog tests.',
        ];
    }
}
