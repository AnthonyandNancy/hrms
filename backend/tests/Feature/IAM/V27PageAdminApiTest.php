<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Symfony\Component\Yaml\Yaml;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

/**
 * V2.7 Step 7 page-administration API.
 *
 * The fixtures intentionally publish capability state without the page tree so
 * the first page administration call is the only actor that creates catalog
 * pages. This keeps creation, publication and runtime projection assertions
 * independent of `iam:sync-catalog`.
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
        $this->assertDatabaseCount('iam_pages', 0);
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

        $this->assertArrayHasKey('pages', $synced['diff']);
        $this->assertDatabaseCount('iam_pages', 54);
        $this->assertSame(37, \App\Modules\IAM\Models\IamPage::query()
            ->where('node_type', '!=', 'DIRECTORY')
            ->count());
        $this->assertDatabaseCount('iam_catalog_revisions', 1);
        $this->assertDatabaseHas('iam_catalog_revisions', [
            'version' => 1,
            'status' => 'PUBLISHED',
            'actor_user_id' => (int) $actor->id,
        ]);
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
                    'publishable_page_codes',
                ],
            ])
            ->json('data');

        $this->assertCount(37, $initial['items']);
        $this->assertSame([], $initial['publishable_page_codes']);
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
        $this->putJson('/v1/roles/DRAFT_PAGE_GRANT/pages', [
            'pages' => ['attendance'],
        ], $headers)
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

        Route::middleware(['api', 'auth.session', RequireCapability::class.':time.attendance.read,COMPANY'])
            ->get('/v1/v27-attendance-deep-link', static fn () => ApiResponse::ok(['reachable' => true]));

        $this->getJson('/v1/v27-attendance-deep-link')->assertOk();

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
        $this->getJson('/v1/v27-attendance-deep-link')->assertOk();

        $disabled = $this->postJson('/v1/system/pages/attendance/disable', [
            'expected_version' => $hidden['version'],
            'catalog_version' => $hidden['catalog_version'],
            'reason' => '合成运行时停用验证。',
        ], $this->writeHeaders($headers, 'page-runtime-disable'))
            ->assertOk()
            ->json('data');

        $this->assertSame('DISABLED', $disabled['state']);
        $this->assertGreaterThan((int) $hiddenProjection['catalog_version'], (int) $disabled['catalog_version']);
        $this->getJson('/v1/v27-attendance-deep-link')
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
    private function createRegisteredPage(array $headers, string $pageCode, int $catalogVersion): array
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
