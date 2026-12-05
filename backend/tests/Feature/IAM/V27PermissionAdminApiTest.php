<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Symfony\Component\Yaml\Yaml;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

/**
 * V2.7 Step 8 permission-catalogue administration API.
 */
final class V27PermissionAdminApiTest extends TestCase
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
        $this->clock = new FrozenClock('2026-12-01T01:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->seedActiveCapabilityStates();
        $this->seedPageAdminBootstrap();
    }

    public function test_permission_page_options_use_the_existing_read_gate_and_published_names(): void
    {
        [, $headers] = $this->wildcardActor();
        $this->createAndPublishPage($headers, 'attendance', 0);
        IamPage::query()->where('page_code', 'attendance')->update(['name_zh' => '自定义考勤页']);

        $uri = '/v1/system/permissions/iam.permission.read';
        [, $limitedHeaders] = $this->limitedActor(['iam.permission.read']);
        $this->getJson($uri, $limitedHeaders)->assertOk()->assertJsonMissingPath('data.page_options');
        /** @var list<array<string, mixed>> $pageOptions */
        $pageOptions = $this->getJson($uri.'?include=page_options', $limitedHeaders)
            ->assertOk()->json('data.page_options');
        $options = collect($pageOptions)->keyBy('page_code');
        $this->assertSame('自定义考勤页', $options->get('attendance')['name_zh']);
        $this->assertArrayHasKey('read_capability', $options->get('attendance'));
        $this->assertSame('time.attendance.read', $options->get('attendance')['read_capability']);
        $this->assertTrue($options->get('attendance')['published']);
        $this->assertSame([], $options->get('attendance')['actions']);
        $this->assertSame('工作台', $options->get('workspace')['name_zh']);
        $this->assertSame('绩效周期详情', $options->get('performance-cycle-detail')['name_zh'] ?? null);
        $this->assertFalse($options->has('login'));

        [, $deniedHeaders] = $this->limitedActor(['iam.user.read']);
        $this->getJson($uri.'?include=page_options', $deniedHeaders)->assertForbidden();
    }

    public function test_permission_page_options_expose_compiled_action_identity_for_both_owners(): void
    {
        [, $headers] = $this->limitedActor(['iam.permission.read']);
        /** @var list<array<string, mixed>> $pageOptionRows */
        $pageOptionRows = $this->getJson('/v1/system/permissions/iam.page.bind-permission?include=page_options', $headers)
            ->assertOk()->json('data.page_options');
        $options = [];
        foreach ($pageOptionRows as $pageOption) {
            $options[(string) $pageOption['page_code']] = $pageOption;
        }
        $this->assertArrayHasKey('read_capability', $options['system-pages']);
        $this->assertSame('iam.page.read', $options['system-pages']['read_capability']);
        $this->assertSame('iam.permission.read', $options['system-permissions']['read_capability']);
        $this->assertSame('system.pages.configure-permissions', $options['system-pages']['actions'][0]['action_key']);
        $this->assertSame('system.permissions.bind-page', $options['system-permissions']['actions'][0]['action_key']);
        $this->assertSame('iam.page.bind-permission', $options['system-pages']['actions'][0]['capability_code']);
        $this->assertSame('PUT /v1/system/pages/{pageCode}/permissions', $options['system-pages']['actions'][0]['api']);
        $this->assertSame($options['system-pages']['actions'][0]['api'], $options['system-permissions']['actions'][0]['api']);
        $this->assertSame([], $options['attendance']['actions']);
    }

    public function test_permission_list_filters_paginates_and_detail_combines_pages_roles_users_and_registered_apis(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);

        $role = $this->role('PERMISSION_AUDITOR');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic permission catalogue relation.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);

        $page = $this->getJson(
            '/v1/system/permissions?code=iam.permission&module=IAM&state=ACTIVE&risk=high&page=1&page_size=2&sort=code&direction=asc',
        )->assertOk()
            ->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 2)
            ->assertJsonPath('data.total', 4)
            ->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.0.code', 'iam.permission.activate')
            ->assertJsonPath('data.items.1.code', 'iam.permission.create')
            ->json('data');

        $this->assertSame('ACTIVE', $page['items'][0]['state']);
        $this->assertSame('high', $page['items'][0]['risk']);
        $this->assertNotSame([], $page['items'][0]['apis']);

        $this->getJson('/v1/system/permissions?sort=sql_injection')
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED');

        $detail = $this->getJson('/v1/system/permissions/time.attendance.manage')
            ->assertOk()
            ->assertJsonPath('data.code', 'time.attendance.manage')
            ->assertJsonPath('data.role_count', 1)
            ->assertJsonPath('data.user_count', 1)
            ->assertJsonPath('data.implementation_state', 'IMPLEMENTED')
            ->json('data');

        $relatedPageCodes = array_column($detail['related_pages'], 'page_code');
        $this->assertContains('attendance', $relatedPageCodes);
        $this->assertGreaterThanOrEqual(1, $detail['related_page_count']);
        $this->assertContains((string) $role->code, $detail['role_codes']);
        $this->assertContains((int) $actor->id, $detail['user_ids']);
        $this->assertNotSame([], $detail['apis']);
        $this->assertStringContainsString('POST /v1/time/attendance/closings', implode("\n", $detail['apis']));
        $this->assertSame((int) $published['catalog_version'], (int) $detail['catalog_version']);
    }

    public function test_permission_detail_uses_published_page_action_relations_not_all_compiled_actions(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $this->createAndPublishPage($headers, 'attendance', 0);
        $actions = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('capability_code', 'time.attendance.manage');
        $this->assertGreaterThan(0, $actions->count());

        $before = $this->getJson('/v1/system/permissions/time.attendance.manage')
            ->assertOk()
            ->assertJsonPath('data.related_page_count', 1)
            ->assertJsonPath('data.related_pages.0.page_code', 'attendance')
            ->json('data');
        $this->assertContains('ACTION', $before['related_pages'][0]['relations']);

        $actions->update(['state' => 'RETIRED']);

        $this->getJson('/v1/system/permissions/time.attendance.manage')
            ->assertOk()
            ->assertJsonPath('data.related_page_count', 0)
            ->assertJsonPath('data.related_pages', []);
    }

    public function test_capability_identity_is_code_owned_while_chinese_metadata_is_editable_and_versioned(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $initial = $this->getJson('/v1/system/permissions/time.attendance.manage')->assertOk()->json('data');

        $this->patchJson('/v1/system/permissions/time.attendance.manage', [
            'expected_version' => $initial['version'],
            'catalog_version' => $initial['catalog_version'],
            'resource' => 'arbitrary_resource',
            'actions' => ['delete-everything'],
            'anchor_types' => ['SELF'],
            'field_profile_max' => 'P3_RESTRICTED',
            'api' => 'DELETE /v1/arbitrary',
        ], $this->writeHeaders($headers, 'permission-identity-immutable'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_IDENTITY_IMMUTABLE');

        $this->assertDatabaseHas('capabilities', [
            'code' => 'time.attendance.manage',
            'resource' => 'attendance_day',
            'version' => 1,
        ]);

        $updated = $this->patchJson('/v1/system/permissions/time.attendance.manage', [
            'name_zh' => '合成考勤维护权限',
            'module_code' => 'ATT',
            'description_zh' => '仅用于权限管理 API 测试的中文说明。',
            'expected_version' => $initial['version'],
            'catalog_version' => $initial['catalog_version'],
            'reason' => '更新合成权限元数据。',
        ], $this->writeHeaders($headers, 'permission-metadata-update'))
            ->assertOk()
            ->assertJsonPath('data.name_zh', '合成考勤维护权限')
            ->assertJsonPath('data.module_code', 'ATT')
            ->assertJsonPath('data.description_zh', '仅用于权限管理 API 测试的中文说明。')
            ->assertJsonPath('data.version', 2)
            ->json('data');

        $this->assertGreaterThan((int) $initial['catalog_version'], (int) $updated['catalog_version']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.permission.updated',
            'aggregate_type' => 'capability',
            'aggregate_id' => 'time.attendance.manage',
        ]);

        $this->patchJson('/v1/system/permissions/time.attendance.manage', [
            'name_zh' => '陈旧写入',
            'expected_version' => $initial['version'],
            'catalog_version' => $updated['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-stale-version'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CAPABILITY_VERSION_CONFLICT');

        $this->patchJson('/v1/system/permissions/time.attendance.manage', [
            'name_zh' => '陈旧目录写入',
            'expected_version' => $updated['version'],
            'catalog_version' => $initial['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-stale-catalog'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');
    }

    public function test_create_only_accepts_compiled_codes_starts_draft_and_activation_requires_an_implementation(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        Capability::query()->whereKey('time.attendance.export')->delete();

        $created = $this->postJson('/v1/system/permissions', [
            'code' => 'time.attendance.export',
            'name_zh' => '合成考勤导出权限',
            'module_code' => 'TIME',
            'description_zh' => '仅用于注册未发布权限行的合成说明。',
            'catalog_version' => 0,
            'reason' => '注册代码合同中的权限行。',
        ], $this->writeHeaders($headers, 'permission-create-compiled'))
            ->assertCreated()
            ->assertJsonPath('data.code', 'time.attendance.export')
            ->assertJsonPath('data.state', 'DRAFT')
            ->assertJsonPath('data.version', 1)
            ->assertJsonPath('data.implementation_state', 'IMPLEMENTED')
            ->json('data');

        $this->assertDatabaseHas('capabilities', [
            'code' => 'time.attendance.export',
            'state' => 'DRAFT',
        ]);
        $this->assertNotContains('time.attendance.export', $this->capabilityCodesFromCompatibilityEndpoint());

        $this->postJson('/v1/system/permissions', [
            'code' => 'time.attendance.export',
            'name_zh' => '重复创建',
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-create-duplicate'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CAPABILITY_CODE_EXISTS');

        $this->postJson('/v1/system/permissions', [
            'code' => 'invented.arbitrary.permission',
            'name_zh' => '不得创建',
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-create-unknown'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_CAPABILITY_CODE');
        $this->assertDatabaseMissing('capabilities', ['code' => 'invented.arbitrary.permission']);

        $activated = $this->postJson('/v1/system/permissions/time.attendance.export/activate', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
            'reason' => '启用已实现权限。',
        ], $this->writeHeaders($headers, 'permission-activate-created'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.version', 2)
            ->json('data');

        $this->assertContains('time.attendance.export', $this->capabilityCodesFromCompatibilityEndpoint());
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.permission.activated',
            'aggregate_type' => 'capability',
            'aggregate_id' => 'time.attendance.export',
        ]);

        $this->assertGreaterThan((int) $created['catalog_version'], (int) $activated['catalog_version']);
    }

    public function test_protected_retire_and_activate_rules_preserve_references_and_do_not_restore_revoked_role_grants(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $this->createAndPublishPage($headers, 'attendance', 0);

        $role = $this->role('ATTENDANCE_MANAGER');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic attendance manager relationship.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);

        $protected = Capability::query()->whereKey('iam.permission.read')->firstOrFail();
        $this->postJson('/v1/system/permissions/iam.permission.read/retire', [
            'expected_version' => (int) $protected->version,
            'catalog_version' => $this->catalogVersion(),
            'reason' => '受保护权限不得退役。',
        ], $this->writeHeaders($headers, 'permission-protected-retire'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_CAPABILITY_IMMUTABLE');
        $this->assertSame('ACTIVE', (string) $protected->fresh()->state);

        $target = $this->getJson('/v1/system/permissions/time.attendance.manage')->assertOk()->json('data');
        $retired = $this->postJson('/v1/system/permissions/time.attendance.manage/retire', [
            'expected_version' => $target['version'],
            'catalog_version' => $target['catalog_version'],
            'reason' => '停用合成考勤维护权限。',
        ], $this->writeHeaders($headers, 'permission-retire-referenced'))
            ->assertOk()
            ->assertJsonPath('data.state', 'RETIRED')
            ->assertJsonPath('data.impact.role_count', 1)
            ->assertJsonPath('data.impact.user_count', 1)
            ->json('data');

        $this->assertGreaterThanOrEqual(1, (int) $retired['impact']['page_count']);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
        ]);
        $this->assertDatabaseHas('iam_page_actions', [
            'page_code' => 'attendance',
            'capability_code' => 'time.attendance.manage',
            'state' => 'ACTIVE',
        ]);

        $this->postJson('/v1/time/attendance/closings', [], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.capability_state', 'INACTIVE');

        RoleCapability::query()
            ->where('role_code', (string) $role->code)
            ->where('capability_code', 'time.attendance.manage')
            ->delete();

        $activated = $this->postJson('/v1/system/permissions/time.attendance.manage/activate', [
            'expected_version' => $retired['version'],
            'catalog_version' => $retired['catalog_version'],
            'reason' => '恢复已重新验证实现的权限。',
        ], $this->writeHeaders($headers, 'permission-activate-retired'))
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->json('data');

        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
        ]);
        $this->assertGreaterThan((int) $retired['catalog_version'], (int) $activated['catalog_version']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.permission.retired',
            'aggregate_type' => 'capability',
            'aggregate_id' => 'time.attendance.manage',
        ]);
    }

    public function test_role_grants_reject_a_retired_capability_even_when_requested_directly(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $target = $this->getJson('/v1/system/permissions/time.attendance.manage')->assertOk()->json('data');
        $this->postJson('/v1/system/permissions/time.attendance.manage/retire', [
            'expected_version' => $target['version'],
            'catalog_version' => $target['catalog_version'],
            'reason' => '停用合成考勤维护权限。',
        ], $this->writeHeaders($headers, 'permission-inactive-role-check-retire'))
            ->assertOk();

        $this->postJson('/v1/roles', [
            'code' => 'INACTIVE_CAPABILITY_ROLE',
            'name' => '合成失效能力角色',
            'purpose' => 'Synthetic inactive capability role.',
            'owner' => (int) $actor->id,
            'capabilities' => [[
                'capability' => 'time.attendance.manage',
                'anchor_type' => AnchorType::COMPANY->value,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
        ], $this->writeHeaders($headers, 'role-inactive-capability-create'))
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'CAPABILITY_NOT_ACTIVE');
    }

    public function test_delete_is_limited_to_unreferenced_drafts(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        Capability::query()->whereKey('time.attendance.export')->delete();

        $created = $this->postJson('/v1/system/permissions', [
            'code' => 'time.attendance.export',
            'name_zh' => '待删除草稿权限',
            'catalog_version' => 0,
        ], $this->writeHeaders($headers, 'permission-delete-draft-create'))
            ->assertCreated()
            ->json('data');

        RoleCapability::query()->create([
            'role_code' => (string) $this->role('DRAFT_REFERENCE_ROLE')->code,
            'capability_code' => 'time.attendance.export',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $this->deleteJson('/v1/system/permissions/time.attendance.export', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-delete-referenced-draft'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CAPABILITY_IN_USE');

        RoleCapability::query()->where('capability_code', 'time.attendance.export')->delete();

        $deleted = $this->deleteJson('/v1/system/permissions/time.attendance.export', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-delete-clean-draft'))
            ->assertOk()
            ->assertJsonPath('data.code', 'time.attendance.export')
            ->assertJsonPath('data.deleted', true)
            ->json('data');

        $this->assertDatabaseMissing('capabilities', ['code' => 'time.attendance.export']);
        $this->assertGreaterThan((int) $created['catalog_version'], (int) $deleted['catalog_version']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.permission.deleted',
            'aggregate_type' => 'capability',
            'aggregate_id' => 'time.attendance.export',
        ]);
    }

    public function test_new_permission_routes_are_capability_guarded_and_old_menu_writes_remain_gone(): void
    {
        [, $readOnlyHeaders] = $this->limitedActor(['iam.permission.read']);

        $this->getJson('/v1/system/permissions')->assertOk();

        $this->postJson('/v1/system/permissions', [
            'code' => 'time.attendance.export',
            'name_zh' => '无权创建',
            'catalog_version' => 0,
        ], $this->writeHeaders($readOnlyHeaders, 'permission-forbidden-create'))
            ->assertForbidden();

        [$actor, $headers] = $this->wildcardActor();
        $this->postJson('/v1/system/menus', [
            'page_code' => 'attendance',
            'label' => '不得恢复旧写入口',
            'visible' => true,
            'sort_order' => 1,
        ], $this->writeHeaders($headers, 'legacy-menu-create-gone'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->patchJson('/v1/system/menus/attendance', [
            'visible' => false,
        ], $this->writeHeaders($headers, 'legacy-menu-update-gone'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->deleteJson('/v1/system/menus/attendance', [], $this->writeHeaders($headers, 'legacy-menu-delete-gone'))
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->assertDatabaseCount('menu_overrides', 0);
    }

    public function test_role_list_exposes_governance_fields_and_role_page_tree_excludes_base_routes(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $superAdmin = Role::query()->firstOrCreate(
            ['code' => 'SUPER_ADMIN'],
            [
                'name' => '超级管理员',
                'kind' => 'PROTECTED',
                'status' => 'ACTIVE',
                'owner' => null,
                'purpose' => 'Synthetic protected super-administrator role.',
                'expires_at' => null,
            ],
        );
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $superAdmin->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic protected role member.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $custom = $this->role('ROLE_TREE_TEST');
        RolePage::query()->create([
            'role_code' => (string) $custom->code,
            'page_code' => 'login',
            'created_at' => $this->clock->now(),
        ]);

        $roles = $this->getJson('/v1/roles', $headers)
            ->assertOk()
            ->json('data.roles');
        $super = $this->roleByCode($roles, 'SUPER_ADMIN');
        $customRow = $this->roleByCode($roles, 'ROLE_TREE_TEST');

        $this->assertSame('PROTECTED', $super['kind']);
        $this->assertSame('ACTIVE', $super['status']);
        $this->assertTrue($super['protected']);
        $this->assertSame(1, (int) $super['version']);
        $this->assertSame('NORMAL', $customRow['kind']);
        $this->assertFalse($customRow['protected']);
        $this->assertSame(1, (int) $customRow['page_count']);
        $this->assertArrayHasKey('counts', $customRow);
        $this->assertTrue($super['last_superadmin_safe']['is_last_super_admin']);
        $this->assertFalse($super['last_superadmin_safe']['can_edit']);
        $this->assertFalse($super['actions']['delete']);

        $rolePages = $this->getJson('/v1/roles/ROLE_TREE_TEST/pages', $headers)
            ->assertOk()
            ->assertJsonCount(0, 'data.pages')
            ->assertJsonCount(0, 'data.page_codes')
            ->json('data');
        $this->assertSame([], $rolePages['page_codes']);

        $this->putJson('/v1/roles/ROLE_TREE_TEST/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['login'],
            'ui_permissions' => [],
            'capabilities' => [],
            'reason' => 'Synthetic base-route authorization rejection.',
        ], [...$headers, 'Idempotency-Key' => 'role-page-base-route-rejected'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_PAGE_CODE');
    }

    public function test_openapi_routes_capabilities_version_fields_and_generated_service_actions_stay_consistent(): void
    {
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $fragment = (string) file_get_contents(base_path('../docs/openapi/iam.yaml'));
        $expected = [
            'GET /v1/system/permissions' => 'iam.permission.read',
            'GET /v1/system/permissions/{code}' => 'iam.permission.read',
            'POST /v1/system/permissions' => 'iam.permission.create',
            'PATCH /v1/system/permissions/{code}' => 'iam.permission.update',
            'POST /v1/system/permissions/{code}/retire' => 'iam.permission.retire',
            'POST /v1/system/permissions/{code}/activate' => 'iam.permission.activate',
            'DELETE /v1/system/permissions/{code}' => 'iam.permission.retire',
            'GET /v1/system/pages/{pageCode}/permissions' => 'iam.permission.read',
            'PUT /v1/system/pages/{pageCode}/permissions' => 'iam.page.bind-permission',
            'POST /v1/system/authorization/preview-change' => 'iam.permission.read',
        ];
        $routes = app('router')->getRoutes()->getRoutes();

        foreach ($expected as $operation => $capability) {
            [$method, $path] = explode(' ', $operation, 2);
            $documented = $spec['paths'][$path][strtolower($method)] ?? null;
            $this->assertIsArray($documented, "Missing OpenAPI operation {$operation}");
            $this->assertSame($capability, $documented['x-capability'] ?? null, "{$operation} x-capability drifted.");
            $this->assertNotSame('', trim((string) ($documented['x-action-label'] ?? '')), "{$operation} needs x-action-label.");
            $this->assertArrayHasKey('409', (array) ($documented['responses'] ?? []), "{$operation} must document 409.");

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
            $this->assertSame([$capability], $routeCapabilities, "{$operation} route capability drifted.");
        }

        $fragmentPaths = [
            '/system/permissions',
            '/system/permissions/{code}',
            '/system/permissions/{code}/retire',
            '/system/permissions/{code}/activate',
            '/system/pages/{pageCode}/permissions',
            '/system/authorization/preview-change',
        ];
        foreach ($fragmentPaths as $path) {
            $this->assertStringContainsString('  '.$path.':', $fragment, "Historical iam.yaml is missing {$path}");
        }

        foreach (['PermissionCreateRequest', 'PermissionUpdateRequest', 'PermissionTransitionRequest', 'PermissionDeleteRequest'] as $schema) {
            $properties = $spec['components']['schemas'][$schema]['properties'] ?? [];
            $this->assertArrayHasKey('catalog_version', $properties, "{$schema} must carry catalog_version.");
        }
        foreach (['PermissionUpdateRequest', 'PermissionTransitionRequest', 'PermissionDeleteRequest'] as $schema) {
            $properties = $spec['components']['schemas'][$schema]['properties'] ?? [];
            $this->assertArrayHasKey('expected_version', $properties, "{$schema} must carry expected_version.");
        }
        $pagePermissionProperties = $spec['components']['schemas']['PagePermissionReplaceRequest']['properties'] ?? [];
        $this->assertArrayHasKey('expected_version', $pagePermissionProperties);
        $this->assertArrayHasKey('catalog_version', $pagePermissionProperties);
        $this->assertArrayHasKey('confirm_remove_orphans', $pagePermissionProperties);
        $previewProperties = $spec['components']['schemas']['AuthorizationPreviewRequest']['properties'] ?? [];
        $this->assertArrayHasKey('change_type', $previewProperties);

        $resources = json_decode(
            (string) file_get_contents(base_path('../docs/generated/registered-resources.json')),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $generatedActions = [];
        foreach ($resources['service_actions'] ?? [] as $action) {
            $generatedActions[(string) $action['api']] = (string) $action['capability_code'];
        }
        foreach ($resources['pages'] ?? [] as $page) {
            foreach ($page['actions'] ?? [] as $action) {
                $generatedActions[(string) $action['api']] = (string) $action['capability_code'];
            }
        }
        foreach ($expected as $operation => $capability) {
            [$method] = explode(' ', $operation, 2);
            if (! in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
                continue;
            }
            $this->assertSame($capability, $generatedActions[$operation] ?? null, "Generated action drifted for {$operation}");
        }
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function wildcardActor(): array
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
        $auth = $this->loginAs($actor);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    /**
     * @param  list<string>  $capabilities
     * @return array{0: User, 1: array<string, string>}
     */
    private function limitedActor(array $capabilities): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2027-01-01 00:00:00',
                ]);
        }
        $auth = $this->loginAs($actor);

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
    private function createAndPublishPage(array $headers, string $pageCode, int $catalogVersion): array
    {
        $resource = app(RegisteredResourceCatalog::class)->find($pageCode);
        $this->assertNotNull($resource, "Registered resource {$pageCode} is missing.");

        $type = match ((string) $resource['kind']) {
            'detail' => 'DETAIL',
            'base' => 'SYSTEM',
            default => 'PAGE',
        };

        $created = $this->postJson('/v1/system/pages', [
            'type' => $type,
            'page_code' => $pageCode,
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'required_read_code' => (string) $resource['required_read_code'],
            'name_zh' => '合成权限关系页面',
            'sort_order' => 10,
            'menu_visible' => false,
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, 'permission-page-create-'.$pageCode))
            ->assertCreated()
            ->json('data');

        return $this->postJson('/v1/system/pages/'.$pageCode.'/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'permission-page-publish-'.$pageCode))
            ->assertOk()
            ->json('data');
    }

    /**
     * The integration base enforces exact published page/action ownership on
     * every capability-guarded API. Bootstrap the code-owned page-management
     * surface so Step 8 fixtures exercise the real page administrator rather
     * than weakening that runtime gate.
     */
    private function seedPageAdminBootstrap(): void
    {
        foreach (['system-pages', 'system-roles', 'system-permissions'] as $pageCode) {
            $resource = app(RegisteredResourceCatalog::class)->find($pageCode);
            $this->assertNotNull($resource);

            $name = match ($pageCode) {
                'system-pages' => '页面目录管理',
                'system-roles' => '角色管理',
                default => '权限目录管理',
            };
            IamPage::query()->create([
                'page_code' => $pageCode,
                'node_type' => (string) $resource['kind'],
                'parent_id' => null,
                'route_key' => (string) $resource['route_key'],
                'component_key' => (string) $resource['component_key'],
                'name_zh' => $name,
                'icon_key' => 'Lock',
                'description' => null,
                'sort_order' => 1,
                'menu_visible' => true,
                'state' => 'ACTIVE',
                'required_read_code' => (string) $resource['required_read_code'],
                'detail_of' => null,
                'protected' => true,
                'version' => 1,
                'created_by' => null,
                'updated_by' => null,
            ]);

            foreach ($resource['actions'] as $index => $action) {
                IamPageAction::query()->create([
                    'page_code' => $pageCode,
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'label_zh' => (string) $action['label'],
                    'sort_order' => $index + 1,
                    'state' => 'ACTIVE',
                    'registry_ref' => $pageCode.'@'.(string) $action['action_key'],
                    'version' => 1,
                ]);
            }
        }
    }

    /**
     * @param  list<array<string, mixed>>  $roles
     * @return array<string, mixed>
     */
    private function roleByCode(array $roles, string $code): array
    {
        foreach ($roles as $role) {
            if ((string) ($role['code'] ?? '') === $code) {
                return $role;
            }
        }

        $this->fail("Role {$code} is absent from the response.");
    }

    private function role(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => '合成权限目录角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic permission catalogue role fixture.',
            'expires_at' => null,
        ]);
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @return list<string>
     */
    private function capabilityCodesFromCompatibilityEndpoint(): array
    {
        $data = $this->getJson('/v1/capabilities')->assertOk()->json('data');

        return array_column($data['capabilities'], 'code');
    }
}
