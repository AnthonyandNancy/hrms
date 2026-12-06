<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\Yaml\Yaml;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

/**
 * V2.7 Step 7 page-administration API.
 *
 * The fixtures publish only the protected page-admin surface (its compiled
 * menu directory, page and actions). The rest of the catalog stays unpublished
 * so creation, publication and runtime projection remain independent of a full
 * `iam:sync-catalog` run.
 */
final class V27PageAdminApiTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;
    use SeedsCapabilityStates;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        config()->set('iam.mfa.enabled', false);
        $this->clock = new FrozenClock('2026-11-30T02:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->seedActiveCapabilityStates();
        $this->seedPageAdminSurface();
    }

    public function test_page_list_filters_paginates_and_uses_a_server_sort_whitelist(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $directory = $this->postJson('/v1/system/pages', [
            'type' => 'DIRECTORY',
            'name_zh' => '合成薪资目录',
            'icon_key' => 'Money',
            'sort_order' => 10,
            'menu_visible' => true,
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'page-list-directory'))
            ->assertCreated()
            ->assertJsonPath('data.type', 'DIRECTORY')
            ->assertJsonPath('data.state', 'DRAFT')
            ->json('data');

        $page = $this->postJson('/v1/system/pages', [
            'type' => 'PAGE',
            'page_code' => 'attendance',
            'route_key' => 'attendance',
            'component_key' => 'attendance/index',
            'required_read_code' => 'time.attendance.read',
            'name_zh' => '合成考勤页面',
            'parent_id' => $directory['id'],
            'sort_order' => 20,
            'icon_key' => 'Clock',
            'menu_visible' => true,
            'description' => '仅用于页面管理测试的合成说明。',
            'catalog_version' => $directory['catalog_version'],
        ], $this->writeHeaders($headers, 'page-list-page'))
            ->assertCreated()
            ->assertJsonPath('data.page_code', 'attendance')
            ->assertJsonPath('data.parent_code', $directory['page_code'])
            ->json('data');

        $response = $this->getJson(
            '/v1/system/pages?name=考勤&module=time&read_code=time.attendance.read&type=PAGE&state=DRAFT&menu_visible=true&parent='.$directory['page_code'].'&sort=name&direction=asc&page=1&page_size=1',
        )->assertOk();

        $response->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 1)
            ->assertJsonPath('data.total', 1)
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.page_code', 'attendance')
            ->assertJsonPath('data.items.0.parent_name_zh', '合成薪资目录')
            ->assertJsonPath('data.items.0.description', '仅用于页面管理测试的合成说明。')
            ->assertJsonPath('data.tree.0.page_code', 'attendance');

        $this->assertSame((int) $page['catalog_version'], (int) $response->json('data.catalog_version'));
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.created',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'attendance',
        ]);

        $this->getJson('/v1/system/pages?sort=sql_injection')
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED');

        $this->patchJson('/v1/system/pages/attendance', [
            'component_key' => '../../evil/component',
            'expected_version' => $page['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'page-identity-immutable'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_IDENTITY_IMMUTABLE');

        $this->getJson('/v1/system/pages/not-a-real-page')
            ->assertNotFound()
            ->assertJsonPath('data.reason', 'PAGE_NOT_FOUND');
    }

    public function test_create_directory_and_registered_page_rejects_every_unknown_resource_atom(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $this->postJson('/v1/system/pages', [
            'type' => 'PAGE',
            'page_code' => 'invented-page',
            'route_key' => 'invented-page',
            'component_key' => 'invented/index',
            'required_read_code' => 'time.attendance.read',
            'name_zh' => '不得创建',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'unknown-page-code'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_PAGE_CODE');

        $this->postJson('/v1/system/pages', [
            'type' => 'PAGE',
            'page_code' => 'attendance',
            'route_key' => 'evil-route',
            'component_key' => 'attendance/index',
            'required_read_code' => 'time.attendance.read',
            'name_zh' => '伪造路由',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'unknown-route-key'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_ROUTE_KEY');

        $this->postJson('/v1/system/pages', [
            'type' => 'PAGE',
            'page_code' => 'attendance',
            'route_key' => 'attendance',
            'component_key' => '../../outside/component',
            'required_read_code' => 'time.attendance.read',
            'name_zh' => '伪造组件',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'unknown-component-key'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_COMPONENT_KEY');

        $this->postJson('/v1/system/pages', [
            'type' => 'PAGE',
            'page_code' => 'attendance',
            'route_key' => 'attendance',
            'component_key' => 'attendance/index',
            'required_read_code' => 'SELECT * FROM users',
            'name_zh' => '伪造读取能力',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'unknown-read-code'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_READ_CODE');

        $this->assertDatabaseMissing('iam_pages', ['page_code' => 'invented-page']);
        $this->assertDatabaseMissing('iam_pages', ['page_code' => 'attendance']);
    }

    public function test_parent_cycles_and_protected_system_pages_are_rejected(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $left = $this->createDirectory($headers, '父目录甲', 'cycle-left', 0);
        $right = $this->createDirectory($headers, '父目录乙', 'cycle-right', $left['catalog_version']);

        $leftUpdated = $this->patchJson('/v1/system/pages/'.$left['page_code'], [
            'parent_id' => $right['id'],
            'expected_version' => 1,
            'catalog_version' => $right['catalog_version'],
        ], $this->writeHeaders($headers, 'cycle-parent-left'))
            ->assertOk()
            ->assertJsonPath('data.version', 2)
            ->json('data');

        $this->patchJson('/v1/system/pages/'.$right['page_code'], [
            'parent_id' => $left['id'],
            'expected_version' => 1,
            'catalog_version' => $leftUpdated['catalog_version'],
        ], $this->writeHeaders($headers, 'cycle-parent-right'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_PARENT_CYCLE');

        $registered = app(RegisteredResourceCatalog::class)->find('login');
        $this->assertNotNull($registered);

        $login = $this->postJson('/v1/system/pages', [
            'type' => 'SYSTEM',
            'page_code' => 'login',
            'route_key' => $registered['route_key'],
            'component_key' => $registered['component_key'],
            'required_read_code' => $registered['required_read_code'],
            'name_zh' => '登录',
            'catalog_version' => $leftUpdated['catalog_version'],
        ], $this->writeHeaders($headers, 'protected-login-create'))
            ->assertCreated()
            ->assertJsonPath('data.type', 'SYSTEM')
            ->assertJsonPath('data.protected', true)
            ->json('data');

        $this->deleteJson('/v1/system/pages/login', [
            'expected_version' => $login['version'],
            'catalog_version' => $login['catalog_version'],
        ], $this->writeHeaders($headers, 'protected-login-delete'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_PAGE_IMMUTABLE');

        $published = $this->postJson('/v1/system/pages/login/publish', [
            'expected_version' => $login['version'],
            'catalog_version' => $login['catalog_version'],
        ], $this->writeHeaders($headers, 'protected-login-publish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->json('data');

        $this->postJson('/v1/system/pages/login/disable', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'reason' => '受保护页面不得停用。',
        ], $this->writeHeaders($headers, 'protected-login-disable'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_PAGE_IMMUTABLE');
    }

    public function test_page_list_survives_a_malformed_parent_cycle_without_hanging(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $left = $this->createDirectory($headers, '合成环目录甲', 'cycle-list-left', 0);
        $right = $this->createDirectory($headers, '合成环目录乙', 'cycle-list-right', (int) $left['catalog_version']);
        IamPage::query()->whereKey((int) $left['id'])->update(['parent_id' => (int) $right['id']]);
        IamPage::query()->whereKey((int) $right['id'])->update(['parent_id' => (int) $left['id']]);

        $response = $this->getJson('/v1/system/pages?type=DIRECTORY')->assertOk();

        $this->assertSame(3, (int) $response->json('data.total'));
        $this->assertCount(3, $response->json('data.items'));
        $tree = $response->json('data.tree');
        $this->assertCount(3, $tree);
        $treeCodes = array_column($tree, 'page_code');
        $this->assertContains($left['page_code'], $treeCodes);
        $this->assertContains($right['page_code'], $treeCodes);
    }

    public function test_api_directory_requires_explicit_publish_before_children_can_activate(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $directory = $this->createDirectory($headers, '合成发布目录', 'directory-publish', 0);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => $directory['page_code'],
            'state' => 'DRAFT',
            'origin' => IamPage::ORIGIN_MANUAL,
        ]);

        $page = $this->createRegisteredPage(
            $headers,
            'attendance',
            (int) $directory['catalog_version'],
            (int) $directory['id'],
        );

        $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $page['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'directory-child-before-parent-publish'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAGE_PARENT_NOT_ACTIVE');

        $publishedDirectory = $this->postJson('/v1/system/pages/'.$directory['page_code'].'/publish', [
            'expected_version' => $directory['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'directory-publish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.version', 2)
            ->json('data');

        $publishedPage = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $page['version'],
            'catalog_version' => $publishedDirectory['catalog_version'],
        ], $this->writeHeaders($headers, 'directory-child-after-parent-publish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.parent_code', $directory['page_code'])
            ->json('data');

        $this->assertSame('ACTIVE', (string) IamPage::query()
            ->where('page_code', $directory['page_code'])
            ->sole()
            ->state);
        $this->assertSame((int) $directory['id'], (int) $publishedPage['parent_id']);
    }

    public function test_patch_active_page_under_inactive_directory_is_rejected(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $directory = $this->createDirectory($headers, '合成停用父目录', 'inactive-parent', 0);
        $publishedDirectory = $this->postJson('/v1/system/pages/'.$directory['page_code'].'/publish', [
            'expected_version' => $directory['version'],
            'catalog_version' => $directory['catalog_version'],
        ], $this->writeHeaders($headers, 'inactive-parent-publish'))
            ->assertOk()
            ->json('data');

        $page = $this->createRegisteredPage(
            $headers,
            'attendance',
            (int) $publishedDirectory['catalog_version'],
            (int) $directory['id'],
        );
        $publishedPage = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $page['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'inactive-parent-page-publish'))
            ->assertOk()
            ->json('data');

        $disabledDirectory = $this->postJson('/v1/system/pages/'.$directory['page_code'].'/disable', [
            'expected_version' => $publishedDirectory['version'],
            'catalog_version' => $publishedPage['catalog_version'],
            'reason' => '合成停用父目录验证。',
        ], $this->writeHeaders($headers, 'inactive-parent-disable'))
            ->assertOk()
            ->json('data');

        $this->patchJson('/v1/system/pages/attendance', [
            'name_zh' => '不得在停用父链下更新',
            'expected_version' => $publishedPage['version'],
            'catalog_version' => $disabledDirectory['catalog_version'],
        ], $this->writeHeaders($headers, 'inactive-parent-page-update'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAGE_PARENT_NOT_ACTIVE');

        $this->assertSame('ACTIVE', (string) IamPage::query()->where('page_code', 'attendance')->sole()->state);
    }

    public function test_manual_directory_survives_catalog_sync_in_dry_run_and_apply(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $directory = $this->createDirectory($headers, '合成手工目录', 'manual-directory', 0);
        $published = $this->postJson('/v1/system/pages/'.$directory['page_code'].'/publish', [
            'expected_version' => $directory['version'],
            'catalog_version' => $directory['catalog_version'],
        ], $this->writeHeaders($headers, 'manual-directory-publish'))
            ->assertOk()
            ->json('data');

        $preview = $this->postJson('/v1/system/pages/sync', [
            'reason' => '合成手工目录同步预演。',
            'dry_run' => true,
            'catalog_version' => $published['catalog_version'],
        ], $this->writeHeaders($headers, 'manual-directory-sync-preview'))
            ->assertOk()
            ->json('data');

        $this->assertNotContains($directory['page_code'], $preview['diff']['directories']['retired']);

        $synced = $this->postJson('/v1/system/pages/sync', [
            'reason' => '合成手工目录同步。',
            'dry_run' => false,
            'catalog_version' => $published['catalog_version'],
        ], $this->writeHeaders($headers, 'manual-directory-sync-apply'))
            ->assertOk()
            ->json('data');

        $this->assertNotContains($directory['page_code'], $synced['diff']['directories']['retired']);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => $directory['page_code'],
            'state' => 'ACTIVE',
            'origin' => IamPage::ORIGIN_MANUAL,
            'name_zh' => '合成手工目录',
        ]);
    }

    public function test_synced_protected_directory_ancestor_cannot_be_disabled_retired_or_reparented(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $synced = $this->postJson('/v1/system/pages/sync', [
            'reason' => '合成受保护祖先发布。',
            'dry_run' => false,
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'protected-ancestor-sync'))
            ->assertOk()
            ->json('data');

        $systemPages = IamPage::query()->where('page_code', 'system-pages')->sole();
        $ancestor = IamPage::query()->whereKey((int) $systemPages->parent_id)->sole();
        $this->assertTrue((bool) $ancestor->protected, 'Catalog sync must protect the parent directory of system-pages.');

        // Subtree protection is dynamic, not dependent on the denormalized flag.
        $ancestor->forceFill(['protected' => false])->save();

        $other = $this->createDirectory($headers, '合成其他目录', 'other-directory', (int) $synced['catalog_version']);
        $catalogVersion = (int) $other['catalog_version'];

        $this->postJson('/v1/system/pages/'.$ancestor->page_code.'/disable', [
            'expected_version' => (int) $ancestor->version,
            'catalog_version' => $catalogVersion,
            'reason' => '受保护祖先不得停用。',
        ], $this->writeHeaders($headers, 'protected-ancestor-disable'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_PAGE_IMMUTABLE');

        $this->patchJson('/v1/system/pages/'.$ancestor->page_code, [
            'parent_id' => (int) $other['id'],
            'expected_version' => (int) $ancestor->version,
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, 'protected-ancestor-reparent'))
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'PROTECTED_PAGE_STRUCTURE_IMMUTABLE');

        $this->deleteJson('/v1/system/pages/'.$ancestor->page_code, [
            'expected_version' => (int) $ancestor->version,
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, 'protected-ancestor-delete'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_PAGE_IMMUTABLE');

        $this->assertSame('ACTIVE', (string) $ancestor->fresh()->state);
        $this->getJson('/v1/system/pages/system-pages')
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.parent_code', $ancestor->page_code);
    }

    public function test_publish_reconciles_changed_compiled_action_capability_and_identity(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $page = $this->createRegisteredPage($headers, 'attendance', 0);
        $published = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $page['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'action-drift-first-publish'))
            ->assertOk()
            ->json('data');

        $disabled = $this->postJson('/v1/system/pages/attendance/disable', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'reason' => '合成动作能力漂移验证。',
        ], $this->writeHeaders($headers, 'action-drift-disable'))
            ->assertOk()
            ->json('data');

        $compiled = app(RegisteredResourceCatalog::class)->find('attendance')['actions'][0];
        $persisted = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('action_key', (string) $compiled['action_key'])
            ->sole();
        $persisted->forceFill([
            'capability_code' => 'iam.page.read',
            'label_zh' => '陈旧动作标签',
            'registry_ref' => 'legacy.action.identity',
            'version' => 7,
        ])->save();

        $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $disabled['version'],
            'catalog_version' => $disabled['catalog_version'],
        ], $this->writeHeaders($headers, 'action-drift-republish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE');

        $persisted->refresh();
        $this->assertSame((string) $compiled['capability_code'], (string) $persisted->capability_code);
        $this->assertSame('attendance@'.(string) $compiled['action_key'], (string) $persisted->registry_ref);
        $this->assertSame((string) $compiled['label'], (string) $persisted->label_zh);
        $this->assertGreaterThan(7, (int) $persisted->version);
    }

    public function test_republish_does_not_restore_page_actions_removed_through_page_permissions(): void
    {
        [, $headers] = $this->wildcardActor();
        $page = $this->createRegisteredPage($headers, 'attendance', 0);
        $published = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $page['version'],
            'catalog_version' => $page['catalog_version'],
        ], $this->writeHeaders($headers, 'page-action-preserve-publish'))
            ->assertOk()
            ->json('data');

        $configured = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [],
            'reason' => '管理员显式移除页面动作。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-action-preserve-replace'))
            ->assertOk()
            ->json('data');
        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
        ]);

        $disabled = $this->postJson('/v1/system/pages/attendance/disable', [
            'expected_version' => $configured['page']['version'],
            'catalog_version' => $configured['catalog_version'],
            'reason' => '合成页面动作保持验证。',
        ], $this->writeHeaders($headers, 'page-action-preserve-disable'))
            ->assertOk()
            ->json('data');

        $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $disabled['version'],
            'catalog_version' => $disabled['catalog_version'],
        ], $this->writeHeaders($headers, 'page-action-preserve-republish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE');

        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
        ]);
    }

    public function test_sync_endpoint_dry_runs_then_publishes_only_the_compiled_diff(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $dryRun = $this->postJson('/v1/system/pages/sync', [
            'reason' => 'Synthetic Step 7 dry-run.',
            'dry_run' => true,
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'page-sync-dry-run'))
            ->assertOk()
            ->assertJsonPath('data.dry_run', true)
            ->assertJsonPath('data.catalog_version', 0)
            ->json('data');

        $this->assertContains('attendance', $dryRun['diff']['pages']['added']);
        $this->assertArrayHasKey('capabilities', $dryRun['diff']);
        $this->assertArrayHasKey('directories', $dryRun['diff']);
        $this->assertArrayHasKey('actions', $dryRun['diff']);
        $this->assertArrayHasKey('security_reduction', $dryRun['diff']);
        $this->assertArrayHasKey('node_counts', $dryRun['diff']);
        $this->assertArrayHasKey('menu', $dryRun['diff']);
        $this->assertDatabaseCount('iam_pages', 2);
        $this->assertDatabaseCount('iam_catalog_revisions', 0);
        $this->assertDatabaseCount('audit_events', 0);

        $synced = $this->postJson('/v1/system/pages/sync', [
            'reason' => 'Synthetic Step 7 publication.',
            'dry_run' => false,
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'page-sync-publish'))
            ->assertOk()
            ->assertJsonPath('data.dry_run', false)
            ->assertJsonPath('data.catalog_version', 1)
            ->json('data');

        $this->assertSame($dryRun['diff'], $synced['diff'], 'Dry-run and apply must use the same canonical catalog preview.');
        $this->assertDatabaseCount('iam_pages', 55);
        $this->assertSame(38, IamPage::query()
            ->where('node_type', '!=', 'DIRECTORY')
            ->count());
        $this->assertDatabaseCount('iam_catalog_revisions', 1);
        $this->assertDatabaseHas('iam_catalog_revisions', [
            'version' => 1,
            'status' => 'PUBLISHED',
            'actor_user_id' => (int) $actor->id,
        ]);
    }

    public function test_sync_apply_rejects_catalog_changed_after_preview_without_writes(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $firstDirectory = $this->createDirectory($headers, '合成并发目录甲', 'concurrent-one', 0);
        $preview = $this->postJson('/v1/system/pages/sync', [
            'reason' => '合成并发预演。',
            'dry_run' => true,
            'catalog_version' => $firstDirectory['catalog_version'],
        ], $this->writeHeaders($headers, 'concurrent-preview'))
            ->assertOk()
            ->json('data');

        $this->createDirectory(
            $headers,
            '合成并发目录乙',
            'concurrent-two',
            (int) $preview['catalog_version'],
        );

        $pageCount = IamPage::query()->count();
        $revisionCount = IamCatalogRevision::query()->count();

        $this->postJson('/v1/system/pages/sync', [
            'reason' => '合成并发发布。',
            'dry_run' => false,
            'catalog_version' => $preview['catalog_version'],
        ], $this->writeHeaders($headers, 'concurrent-apply'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');

        $this->assertSame($pageCount, IamPage::query()->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertDatabaseMissing('iam_pages', ['page_code' => 'attendance']);
    }

    public function test_page_mutations_and_sync_share_the_catalog_publication_lock(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        config()->set('iam.catalog.lock_wait_seconds', 0);

        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/system/pages', [
                'type' => 'DIRECTORY',
                'name_zh' => '合成锁等待目录',
                'catalog_version' => 0,
            ], $this->writeHeaders($headers, 'catalog-lock-create'))
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');

            $this->assertDatabaseMissing('iam_pages', ['page_code' => 'attendance']);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);

            $this->postJson('/v1/system/pages/sync', [
                'reason' => '合成锁等待同步。',
                'dry_run' => false,
                'catalog_version' => 0,
            ], $this->writeHeaders($headers, 'catalog-lock-sync'))
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');

            $this->assertDatabaseCount('iam_pages', 2);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);
        } finally {
            $lock->release();
        }
    }

    public function test_publishing_a_registered_page_materializes_pending_ui_permission_candidates(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        IamCatalogRevision::query()->create([
            'version' => 1,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'Synthetic installed catalog baseline.',
            'published_at' => $this->clock->now(),
        ]);

        $created = $this->createRegisteredPage($headers, 'attendance', 1);
        $compiled = array_values(array_filter(
            app(PageCatalogRepository::class)->uiPermissionDefinitions(),
            static fn (array $definition): bool => (string) $definition['page_code'] === 'attendance',
        ));
        $this->assertNotEmpty($compiled);

        $published = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'publish-attendance-ui-candidates'))
            ->assertOk()
            ->json('data');

        foreach ($compiled as $definition) {
            $this->assertDatabaseHas('iam_ui_permissions', [
                'permission_key' => $definition['permission_key'],
                'operation_key' => $definition['operation_key'],
                'page_code' => 'attendance',
                'source_present' => true,
                'configured' => false,
                'state' => 'RETIRED',
                'catalog_version' => $published['catalog_version'],
            ]);
        }

        $nodes = app(PageCatalogRepository::class)->uiNodes();
        $node = collect($nodes)->firstWhere('page_code', 'attendance');
        $this->assertIsArray($node);
        /** @var list<array<string, mixed>> $nodePermissions */
        $nodePermissions = $node['ui_permissions'];
        $pairs = collect($nodePermissions)->flatMap(static fn (array $permission): array => array_map(
            static fn (array $operation): array => [
                'permission_key' => $permission['permission_key'],
                'operation_key' => $operation['operation_key'],
                'publication_state' => $operation['publication_state'],
                'grantable' => $operation['grantable'],
            ],
            $permission['operations'],
        ))->keyBy(static fn (array $pair): string => $pair['permission_key'].chr(0).$pair['operation_key']);
        foreach ($compiled as $definition) {
            $pair = $pairs->get($definition['permission_key'].chr(0).$definition['operation_key']);
            $this->assertIsArray($pair);
            $this->assertSame('RETIRED', $pair['publication_state']);
            $this->assertFalse($pair['grantable']);
        }
    }

    public function test_registered_resources_are_compiled_safe_and_only_active_pages_are_bindable(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $initial = $this->getJson('/v1/system/registered-resources')
            ->assertOk()
            ->assertJsonStructure([
                'data' => [
                    'registry_digest',
                    'catalog_version',
                    'items',
                    'service_actions',
                    'publishable_page_codes',
                ],
            ])
            ->json('data');

        $this->assertCount(38, $initial['items']);
        $this->assertSame('工作台', $this->findResource($initial['items'], 'workspace')['name_zh']);
        $this->assertSame('员工档案详情', $this->findResource($initial['items'], 'employee-detail')['name_zh']);
        $this->assertSame((new RegisteredResourceCatalog)->serviceActions(), $initial['service_actions']);
        $this->assertSame(['system-pages'], $initial['publishable_page_codes']);
        $this->assertStringNotContainsStringIgnoringCase('D:', json_encode($initial, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('__DIR__', json_encode($initial, JSON_THROW_ON_ERROR));

        $attendance = $this->findResource($initial['items'], 'attendance');
        $this->assertSame('/attendance', $attendance['path']);
        $this->assertSame('attendance/index', $attendance['component_key']);
        $this->assertNotEmpty($attendance['actions']);
        $this->assertSame('P1_INTERNAL', $attendance['required_read_field_profile_max']);

        $created = $this->createRegisteredPage($headers, 'attendance', 0);
        $draftCatalog = $this->getJson('/v1/system/registered-resources')->assertOk()->json('data');
        $draft = $this->findResource($draftCatalog['items'], 'attendance');
        $this->assertSame('DRAFT', $draft['publication_state']);
        $this->assertFalse($draft['publishable']);
        $this->assertNotContains('attendance', $draftCatalog['publishable_page_codes']);

        Role::query()->create([
            'code' => 'DRAFT_PAGE_GRANT',
            'name' => '合成草稿页面授权角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic draft page grant rejection fixture.',
            'expires_at' => null,
        ]);
        $this->seedSystemRolesAuthorizationPage();
        $this->putJson('/v1/roles/DRAFT_PAGE_GRANT/authorization', [
            'expected_version' => 1,
            'catalog_version' => $draftCatalog['catalog_version'],
            'pages' => ['attendance'],
            'ui_permissions' => [],
            'capabilities' => [],
            'reason' => 'Synthetic draft page authorization rejection.',
        ], $this->writeHeaders($headers, 'draft-page-role-authorization'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_PAGE_CODE');

        $published = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'registered-resource-publish'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->json('data');

        $activeCatalog = $this->getJson('/v1/system/registered-resources')->assertOk()->json('data');
        $active = $this->findResource($activeCatalog['items'], 'attendance');
        $this->assertSame('ACTIVE', $active['publication_state']);
        $this->assertTrue($active['publishable']);
        $this->assertContains('attendance', $activeCatalog['publishable_page_codes']);
        $this->assertSame((int) $published['catalog_version'], (int) $activeCatalog['catalog_version']);
    }

    public function test_expected_version_publish_impact_disable_and_delete_draft_contracts(): void
    {
        [$actor, $headers] = $this->wildcardActor();

        $leave = $this->createRegisteredPage($headers, 'leave', 0);

        $updated = $this->patchJson('/v1/system/pages/leave', [
            'name_zh' => '合成请假管理',
            'sort_order' => 31,
            'menu_visible' => false,
            'description' => '合成展示说明。',
            'expected_version' => $leave['version'],
            'catalog_version' => $leave['catalog_version'],
        ], $this->writeHeaders($headers, 'page-update-presentation'))
            ->assertOk()
            ->assertJsonPath('data.name_zh', '合成请假管理')
            ->assertJsonPath('data.sort_order', 31)
            ->assertJsonPath('data.menu_visible', false)
            ->assertJsonPath('data.version', 2)
            ->json('data');

        $this->patchJson('/v1/system/pages/leave', [
            'name_zh' => '陈旧标签页写入',
            'expected_version' => $leave['version'],
            'catalog_version' => $updated['catalog_version'],
        ], $this->writeHeaders($headers, 'page-update-stale-version'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAGE_VERSION_CONFLICT');

        $this->patchJson('/v1/system/pages/leave', [
            'name_zh' => '陈旧目录写入',
            'expected_version' => $updated['version'],
            'catalog_version' => $leave['catalog_version'],
        ], $this->writeHeaders($headers, 'page-update-stale-catalog'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');

        $published = $this->postJson('/v1/system/pages/leave/publish', [
            'expected_version' => $updated['version'],
            'catalog_version' => $updated['catalog_version'],
        ], $this->writeHeaders($headers, 'page-publish-leave'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.version', 3)
            ->json('data');

        Role::query()->create([
            'code' => 'PAGE_VIEWER',
            'name' => '合成页面查看角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic page disable impact fixture.',
            'expires_at' => null,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => 'PAGE_VIEWER',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic page disable impact assignment.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        RolePage::query()->create([
            'role_code' => 'PAGE_VIEWER',
            'page_code' => 'leave',
            'created_at' => $this->clock->now(),
        ]);

        $disabled = $this->postJson('/v1/system/pages/leave/disable', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'reason' => '合成停用验证。',
        ], $this->writeHeaders($headers, 'page-disable-leave'))
            ->assertOk()
            ->assertJsonPath('data.state', 'DISABLED')
            ->assertJsonPath('data.version', 4)
            ->assertJsonPath('data.impact.role_count', 1)
            ->assertJsonPath('data.impact.user_count', 1)
            ->json('data');

        $this->assertDatabaseHas('role_pages', ['role_code' => 'PAGE_VIEWER', 'page_code' => 'leave']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.disabled',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'leave',
        ]);

        $retired = $this->deleteJson('/v1/system/pages/leave', [
            'expected_version' => $disabled['version'],
            'catalog_version' => $disabled['catalog_version'],
        ], $this->writeHeaders($headers, 'page-retire-published'))
            ->assertOk()
            ->assertJsonPath('data.deleted', false)
            ->assertJsonPath('data.retired', true)
            ->assertJsonPath('data.state', 'RETIRED')
            ->assertJsonPath('data.version', 5)
            ->assertJsonPath('data.impact.role_count', 1)
            ->json('data');

        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'leave',
            'state' => 'RETIRED',
            'version' => 5,
        ]);
        $this->assertDatabaseHas('role_pages', ['role_code' => 'PAGE_VIEWER', 'page_code' => 'leave']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.retired',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'leave',
        ]);

        $travel = $this->createRegisteredPage($headers, 'travel', $retired['catalog_version']);
        $travelDeleted = $this->deleteJson('/v1/system/pages/travel', [
            'expected_version' => $travel['version'],
            'catalog_version' => $travel['catalog_version'],
        ], $this->writeHeaders($headers, 'page-delete-draft'))
            ->assertOk()
            ->assertJsonPath('data.deleted', true)
            ->assertJsonPath('data.retired', false)
            ->assertJsonPath('data.page_code', 'travel')
            ->json('data');

        $this->assertDatabaseMissing('iam_pages', ['page_code' => 'travel']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.deleted',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'travel',
        ]);

        $referencedDraft = $this->createRegisteredPage($headers, 'performance', $travelDeleted['catalog_version']);
        RolePage::query()->create([
            'role_code' => 'PAGE_VIEWER',
            'page_code' => 'performance',
            'created_at' => $this->clock->now(),
        ]);
        $this->deleteJson('/v1/system/pages/performance', [
            'expected_version' => $referencedDraft['version'],
            'catalog_version' => $referencedDraft['catalog_version'],
        ], $this->writeHeaders($headers, 'page-delete-referenced-draft'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAGE_IN_USE')
            ->assertJsonPath('data.role_codes.0', 'PAGE_VIEWER');
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'performance', 'state' => 'DRAFT']);
    }

    public function test_menu_visibility_is_display_only_but_disable_denies_runtime_deep_links_immediately(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $created = $this->createRegisteredPage($headers, 'attendance', 0);
        $published = $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'page-runtime-publish'))
            ->assertOk()
            ->json('data');

        $role = Role::query()->create([
            'code' => 'PAGE_DEEP_LINK_VIEWER',
            'name' => '合成深链查看角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic page deep-link runtime projection fixture.',
            'expires_at' => null,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic deep-link page grant.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        RolePage::query()->create([
            'role_code' => (string) $role->code,
            'page_code' => 'attendance',
            'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/time/attendance/records')
            ->assertStatus(422);

        $projection = $this->getJson('/v1/me/permissions')->assertOk()->json('data');
        $this->assertContains('attendance', array_column($projection['accessible_pages'], 'page_code'));
        $this->assertTrue($projection['menus'] !== []);
        $authVersion = (int) $projection['auth_version'];

        $hidden = $this->patchJson('/v1/system/pages/attendance', [
            'menu_visible' => false,
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
        ], $this->writeHeaders($headers, 'page-menu-hidden'))->assertOk()->json('data');

        $hiddenProjection = $this->getJson('/v1/me/permissions')->assertOk()->json('data');
        $this->assertContains('attendance', array_column($hiddenProjection['accessible_pages'], 'page_code'));
        $this->assertSame([], $hiddenProjection['menus']);
        $this->assertSame($authVersion, (int) $hiddenProjection['auth_version']);
        $this->getJson('/v1/time/attendance/records')->assertStatus(422);

        $disabled = $this->postJson('/v1/system/pages/attendance/disable', [
            'expected_version' => $hidden['version'],
            'catalog_version' => $hidden['catalog_version'],
            'reason' => '合成运行时停用验证。',
        ], $this->writeHeaders($headers, 'page-runtime-disable'))
            ->assertOk()
            ->json('data');

        $this->assertSame('DISABLED', $disabled['state']);
        $this->assertGreaterThan((int) $hiddenProjection['catalog_version'], (int) $disabled['catalog_version']);
        $this->getJson('/v1/time/attendance/records')
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PAGE_NOT_ACTIVE');

        $deniedProjection = $this->getJson('/v1/me/permissions')->assertOk()->json('data');
        $this->assertNotContains('attendance', array_column($deniedProjection['accessible_pages'], 'page_code'));
        $this->assertContains(
            ['page_code' => 'attendance', 'reason' => 'PAGE_DISABLED'],
            array_map(
                static fn (array $row): array => ['page_code' => $row['page_code'], 'reason' => $row['reason']],
                $deniedProjection['denied'],
            ),
        );
        $this->assertSame($authVersion, (int) $deniedProjection['auth_version']);
        $this->assertSame((int) $actor->auth_version, (int) $actor->fresh()->auth_version);
    }

    public function test_legacy_menu_reads_use_iam_pages_but_every_legacy_write_is_gone(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $created = $this->createRegisteredPage($headers, 'attendance', 0);
        $this->postJson('/v1/system/pages/attendance/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'page-menu-publish'))->assertOk();

        $this->postJson('/v1/system/menus', [
            'page_code' => 'attendance',
            'label' => '不得写入的标签',
            'visible' => false,
            'sort_order' => 1,
        ], $this->writeHeaders($headers, 'legacy-menu-create'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->patchJson('/v1/system/menus/attendance', [
            'visible' => false,
        ], $this->writeHeaders($headers, 'legacy-menu-update'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->deleteJson('/v1/system/menus/attendance', [], $this->writeHeaders($headers, 'legacy-menu-delete'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseCount('menu_overrides', 0);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'attendance',
            'state' => 'ACTIVE',
            'name_zh' => '员工考勤',
        ]);

        $this->getJson('/v1/system/menus?page_code=attendance')
            ->assertOk()
            ->assertJsonPath('data.items.0.page_code', 'attendance')
            ->assertJsonPath('data.items.0.label', '员工考勤')
            ->assertJsonPath('data.items.0.visible', true);
    }

    public function test_page_write_requires_fresh_step_up_and_each_route_has_its_granular_capability(): void
    {
        [$actor, $headers] = $this->wildcardActor(stepUp: false);

        config()->set('iam.mfa.enabled', true);

        $this->postJson('/v1/system/pages', [
            'type' => 'DIRECTORY',
            'name_zh' => '无二次确认目录',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'page-step-up-required'))
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'MFA_STEP_UP_REQUIRED');

        config()->set('iam.mfa.enabled', false);
        $unprivileged = User::factory()->create(['auth_version' => 1]);
        $this->enableMfa($unprivileged);
        $auth = $this->loginAs($unprivileged);

        $this->postJson('/v1/system/pages', [
            'type' => 'DIRECTORY',
            'name_zh' => '无能力目录',
            'catalog_version' => 0,
        ], $this->writeHeaders(['X-CSRF-Token' => $auth['csrf']], 'page-capability-denied'))
            ->assertForbidden();
    }

    public function test_openapi_routes_capabilities_labels_and_version_fields_stay_consistent(): void
    {
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $expected = [
            'GET /v1/system/pages' => 'iam.page.read',
            'GET /v1/system/pages/{pageCode}' => 'iam.page.read',
            'POST /v1/system/pages' => 'iam.page.create',
            'PATCH /v1/system/pages/{pageCode}' => 'iam.page.update',
            'POST /v1/system/pages/{pageCode}/publish' => 'iam.page.publish',
            'POST /v1/system/pages/{pageCode}/disable' => 'iam.page.disable',
            'DELETE /v1/system/pages/{pageCode}' => 'iam.page.delete',
            'POST /v1/system/pages/sync' => 'iam.page.sync',
            'GET /v1/system/registered-resources' => 'iam.page.read',
            'GET /v1/pages/catalog' => 'iam.page.read',
            'GET /v1/system/menus' => 'iam.menu.manage',
            'POST /v1/system/menus' => 'iam.menu.manage',
            'PATCH /v1/system/menus/{page_code}' => 'iam.menu.manage',
            'DELETE /v1/system/menus/{page_code}' => 'iam.menu.manage',
        ];

        $routes = app('router')->getRoutes()->getRoutes();
        $writeMethods = ['POST', 'PUT', 'PATCH', 'DELETE'];

        foreach ($expected as $operation => $capability) {
            [$method, $path] = explode(' ', $operation, 2);
            $documented = $spec['paths'][$path][strtolower($method)] ?? null;
            $this->assertIsArray($documented, "Missing OpenAPI operation {$operation}");
            $this->assertSame($capability, $documented['x-capability'] ?? null, "{$operation} x-capability drifted.");
            $this->assertIsString($documented['x-action-label'] ?? null, "{$operation} needs x-action-label.");
            $this->assertNotSame('', trim((string) $documented['x-action-label']), "{$operation} has an empty x-action-label.");

            if (in_array($method, $writeMethods, true)) {
                $this->assertMatchesRegularExpression('/\p{Han}/u', (string) $documented['x-action-label']);
            }

            $route = null;
            foreach ($routes as $candidate) {
                if ('/'.$candidate->uri() === $path && in_array($method, $candidate->methods(), true)) {
                    $route = $candidate;
                    break;
                }
            }

            $this->assertNotNull($route, "Missing route {$operation}");
            $routeCapabilities = [];
            foreach ($route->gatherMiddleware() as $middleware) {
                if (is_string($middleware) && str_starts_with($middleware, 'capability:')) {
                    $routeCapabilities[] = trim(explode(',', substr($middleware, 11))[0]);
                }
            }
            $this->assertNotEmpty($routeCapabilities, "{$operation} is not capability-guarded.");
            $this->assertSame($capability, $routeCapabilities[0], "{$operation} route capability drifted.");
        }

        foreach (['POST /v1/system/menus', 'PATCH /v1/system/menus/{page_code}', 'DELETE /v1/system/menus/{page_code}'] as $operation) {
            [$method, $path] = explode(' ', $operation, 2);
            $this->assertArrayHasKey('410', $spec['paths'][$path][strtolower($method)]['responses']);
        }

        foreach (['PageCreateRequest', 'PageUpdateRequest', 'PageTransitionRequest', 'PageSyncRequest'] as $schema) {
            $properties = $spec['components']['schemas'][$schema]['properties'] ?? [];
            $this->assertArrayHasKey('catalog_version', $properties, "{$schema} must carry catalog_version.");
        }

        foreach (['PageUpdateRequest', 'PageTransitionRequest'] as $schema) {
            $properties = $spec['components']['schemas'][$schema]['properties'] ?? [];
            $this->assertArrayHasKey('expected_version', $properties, "{$schema} must carry expected_version.");
        }
    }

    /**
     * Publish only the compiled recovery surface required to call the page
     * administration routes. No catalog revision or audit row is created.
     */
    private function seedPageAdminSurface(): void
    {
        $registered = app(RegisteredResourceCatalog::class);
        $resource = $registered->find('system-pages');
        $this->assertNotNull($resource);
        $menuKey = (string) $resource['menu_key'];
        $menu = $registered->menus()[$menuKey] ?? null;
        $this->assertNotNull($menu);

        $directory = IamPage::query()->create([
            'page_code' => $menuKey,
            'node_type' => 'DIRECTORY',
            'parent_id' => null,
            'route_key' => null,
            'component_key' => null,
            'name_zh' => (string) $menu['label'],
            'icon_key' => (string) $menu['icon'],
            'sort_order' => (int) $menu['order'],
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => null,
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
        ]);

        IamPage::query()->create([
            'page_code' => 'system-pages',
            'node_type' => (string) $resource['kind'],
            'parent_id' => (int) $directory->id,
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'name_zh' => '页面目录',
            'icon_key' => 'Lock',
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => (string) $resource['required_read_code'],
            'detail_of' => null,
            'protected' => true,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
        ]);

        foreach ($resource['actions'] as $index => $action) {
            IamPageAction::query()->create([
                'page_code' => 'system-pages',
                'action_key' => (string) $action['action_key'],
                'capability_code' => (string) $action['capability_code'],
                'label_zh' => (string) $action['label'],
                'sort_order' => $index + 1,
                'state' => 'ACTIVE',
                'registry_ref' => 'system-pages@'.(string) $action['action_key'],
                'version' => 1,
            ]);
        }
    }

    private function seedSystemRolesAuthorizationPage(): void
    {
        if (IamPage::query()->whereKey('system-roles')->exists()) {
            return;
        }

        $resource = app(RegisteredResourceCatalog::class)->find('system-roles');
        $this->assertNotNull($resource);
        IamPage::query()->create([
            'page_code' => 'system-roles',
            'node_type' => (string) $resource['kind'],
            'parent_id' => null,
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'name_zh' => '角色管理',
            'icon_key' => 'Lock',
            'sort_order' => 2,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => (string) $resource['required_read_code'],
            'detail_of' => null,
            'protected' => true,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
        ]);

        foreach ($resource['actions'] as $index => $action) {
            IamPageAction::query()->create([
                'page_code' => 'system-roles',
                'action_key' => (string) $action['action_key'],
                'capability_code' => (string) $action['capability_code'],
                'label_zh' => (string) $action['label'],
                'sort_order' => $index + 1,
                'state' => 'ACTIVE',
                'registry_ref' => 'system-roles@'.(string) $action['action_key'],
                'version' => 1,
            ]);
        }
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function wildcardActor(bool $stepUp = true): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);

        if ($stepUp) {
            $this->stepUp($auth['session']);
        }

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, string>
     */
    private function writeHeaders(array $headers, string $key): array
    {
        return [...$headers, 'Idempotency-Key' => $key];
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, mixed>
     */
    private function createDirectory(array $headers, string $name, string $key, int $catalogVersion): array
    {
        return $this->postJson('/v1/system/pages', [
            'type' => 'DIRECTORY',
            'name_zh' => $name,
            'sort_order' => 1,
            'menu_visible' => true,
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, $key))
            ->assertCreated()
            ->assertJsonPath('data.type', 'DIRECTORY')
            ->json('data');
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, mixed>
     */
    private function createRegisteredPage(array $headers, string $pageCode, int $catalogVersion, ?int $parentId = null): array
    {
        $resource = app(RegisteredResourceCatalog::class)->find($pageCode);
        $this->assertNotNull($resource, "Registered resource {$pageCode} is missing.");

        return $this->postJson('/v1/system/pages', [
            'type' => (string) $resource['kind'] === 'DETAIL' ? 'DETAIL' : 'PAGE',
            'page_code' => (string) $resource['page_code'],
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'required_read_code' => (string) $resource['required_read_code'],
            'name_zh' => $this->resourceName($resource),
            'parent_id' => $parentId,
            'sort_order' => 1,
            'menu_visible' => ! in_array((string) $resource['kind'], ['base', 'detail'], true),
            'description' => '合成页面管理 fixture。',
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, 'create-'.$pageCode))
            ->assertCreated()
            ->assertJsonPath('data.page_code', $pageCode)
            ->assertJsonPath('data.state', 'DRAFT')
            ->json('data');
    }

    /**
     * @param  list<array<string, mixed>>  $items
     * @return array<string, mixed>
     */
    private function findResource(array $items, string $pageCode): array
    {
        foreach ($items as $item) {
            if (($item['page_code'] ?? null) === $pageCode) {
                return $item;
            }
        }

        $this->fail("Registered resource {$pageCode} was not returned.");
    }

    /**
     * @param  array<string, mixed>  $resource
     */
    private function resourceName(array $resource): string
    {
        return match ((string) $resource['page_code']) {
            'attendance' => '员工考勤',
            'leave' => '请假管理',
            'travel' => '出差管理',
            default => '合成页面',
        };
    }
}
