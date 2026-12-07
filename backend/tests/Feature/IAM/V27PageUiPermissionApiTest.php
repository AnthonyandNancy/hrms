<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\Platform\Models\AuditEvent as PlatformAuditEvent;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

final class V27PageUiPermissionApiTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;
    use SeedsCapabilityStates;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('iam.mfa.enabled', false);
        $this->clock = new FrozenClock('2026-12-05T02:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->seedActiveCapabilityStates();
        $this->seedPublishedPage('system-pages', '页面目录管理', 'iam.page.read');
    }

    public function test_get_ui_permissions_returns_business_catalog_fields_only(): void
    {
        [$headers] = $this->actor(['iam.permission.read']);
        IamCatalogRevision::query()->create([
            'version' => 9,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'fixture',
            'published_at' => $this->clock->now(),
        ]);
        IamPage::query()->create([
            'page_code' => 'hr-employees',
            'node_type' => 'workspace',
            'parent_id' => null,
            'route_key' => 'hr-employees',
            'component_key' => 'hr/employees/index',
            'name_zh' => '员工档案',
            'icon_key' => 'User',
            'description' => null,
            'sort_order' => 10,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'people.employee.read',
            'detail_of' => null,
            'protected' => false,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
        IamUiPermission::query()->create([
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'page_code' => 'hr-employees',
            'kind' => 'RESOURCE',
            'label_zh' => '员工档案',
            'operation_label_zh' => '查看档案',
            'responsibility_zh' => '查看员工档案',
            'sort_order' => 10,
            'source_hash' => str_repeat('a', 64),
            'publication_state' => 'PUBLISHED',
        ]);

        $response = $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers);
        $response
            ->assertOk()
            ->assertJsonPath('data.page_code', 'hr-employees')
            ->assertJsonPath('data.catalog_version', 9)
            ->assertJsonPath('data.permissions.0.permission_key', 'people.employee')
            ->assertJsonPath('data.permissions.0.operations.0.operation_key', 'read')
            ->assertJsonMissingPath('data.capability')
            ->assertJsonMissingPath('data.api')
            ->assertJsonMissingPath('data.scope')
            ->assertJsonMissingPath('data.field_profile');
    }

    public function test_put_replaces_permission_metadata_and_get_projects_effective_overrides(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'permissions' => [
                [
                    'permission_key' => 'people.employee',
                    'label' => '员工档案（管理）',
                    'responsibility' => '维护员工档案与状态',
                    'sort_order' => 20,
                    'operations' => [
                        ['operation_key' => 'read', 'label' => '查看档案'],
                    ],
                ],
            ],
            'reason' => 'synthetic metadata override',
        ], $this->writeHeaders($headers, 'ui-metadata-override'))
            ->assertOk()
            ->assertJsonPath('data.permissions.0.label', '员工档案（管理）')
            ->assertJsonPath('data.permissions.0.responsibility', '维护员工档案与状态')
            ->assertJsonPath('data.permissions.0.sort_order', 20)
            ->assertJsonPath('data.permissions.0.configured', true)
            ->assertJsonPath('data.permissions.0.operations.0.label', '查看档案')
            ->assertJsonPath('data.permissions.0.operations.0.configured', true);

        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'configured' => true,
            'label_zh_override' => '员工档案（管理）',
            'operation_label_zh_override' => '查看档案',
            'responsibility_zh_override' => '维护员工档案与状态',
            'sort_order_override' => 20,
        ]);
    }

    public function test_ui_permission_preview_rejects_a_stale_catalog_version_without_writing(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $role = Role::query()->create([
            'code' => 'UI_PREVIEW_STALE_CATALOG',
            'name' => '合成过期预览角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic stale catalog preview fixture.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $auditCount = PlatformAuditEvent::query()->count();

        IamCatalogRevision::query()->where('version', 9)->update(['status' => 'SUPERSEDED']);
        IamCatalogRevision::query()->create([
            'version' => 10,
            'registry_digest' => str_repeat('b', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'Synthetic concurrent catalog publication.',
            'published_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION',
            'target' => ['page_code' => 'hr-employees'],
            'catalog_version' => 9,
            'proposed' => ['permissions' => []],
        ], $headers)
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT')
            ->assertJsonPath('data.expected_catalog_version', 9)
            ->assertJsonPath('data.current_catalog_version', 10);

        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $this->assertSame(1, $role->fresh()->version);
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_ui_permission_preview_returns_impact_hash_and_stale_confirmation_does_not_revoke_roles(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');

        $firstRole = Role::query()->create([
            'code' => 'UI_IMPACT_FIRST',
            'name' => '合成 UI 影响角色一',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic UI impact fixture.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => $firstRole->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $auditCount = PlatformAuditEvent::query()->count();

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION',
            'target' => ['page_code' => 'hr-employees'],
            'catalog_version' => 9,
            'proposed' => ['permissions' => []],
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.read_only', true)
            ->assertJsonPath('data.writes_performed', false)
            ->assertJsonPath('data.affected_roles', [$firstRole->code])
            ->json('data');

        $this->assertIsString($preview['impact_hash'] ?? null);
        $this->assertNotSame('', $preview['impact_hash']);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $firstRole->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);

        $secondRole = Role::query()->create([
            'code' => 'UI_IMPACT_SECOND',
            'name' => '合成 UI 影响角色二',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic stale impact fixture.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => $secondRole->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [],
            'impact_hash' => $preview['impact_hash'],
            'reason' => 'Synthetic stale UI impact confirmation.',
        ], $this->writeHeaders($headers, 'ui-impact-stale'))
            ->assertConflict()
            ->assertJsonPath('data.reason', 'UI_PERMISSION_IMPACT_STALE');

        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $firstRole->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $secondRole->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $this->assertDatabaseHas('roles', ['code' => $firstRole->code, 'version' => 1]);
        $this->assertDatabaseHas('roles', ['code' => $secondRole->code, 'version' => 1]);
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_ui_operation_removal_previews_impact_and_revokes_role_selection_atomically(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $this->seedUiPermissionDefinition('people.employee', 'create', 10, 'ACTIVE');
        $role = Role::query()->create([
            'code' => 'UI_REVOKE_ROLE',
            'name' => '合成撤权角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for UI permission revocation.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);

        $survivor = RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'people.employee', 'operation_key' => 'create']);
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create(['role_code' => $role->code, 'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY', 'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL']);
        $survivorBefore = $survivor->fresh()->getAttributes();
        $pagesBefore = RolePage::query()->where('role_code', $role->code)->get()->toArray();
        $grantsBefore = RoleCapability::query()->where('role_code', $role->code)->get()->toArray();
        $usersBefore = User::query()->get()->toArray();

        $impactHash = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION',
            'target' => ['page_code' => 'hr-employees'],
            'proposed' => ['permissions' => [['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                'operations' => [['operation_key' => 'create', 'label' => null]]]]],
            'catalog_version' => 9,
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.read_only', true)
            ->assertJsonPath('data.writes_performed', false)
            ->assertJsonPath('data.affected_role_count', 1)
            ->assertJsonPath('data.affected_roles.0', $role->code)
            ->json('data.impact_hash');

        $this->assertIsString($impactHash);
        $this->assertNotSame('', $impactHash);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [['permission_key' => 'people.employee', 'operation_key' => 'create']],
            'impact_hash' => $impactHash,
            'reason' => 'Synthetic UI permission revocation.',
        ], $this->writeHeaders($headers, 'ui-revoke'))
            ->assertOk()
            ->assertJsonPath('data.revoked_role_count', 1)
            ->assertJsonPath('data.affected_roles.0', $role->code);

        $this->assertDatabaseMissing('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 2]);
        $this->assertNotNull($survivor->fresh(), 'Unrelated UI rows retain their stable identity during precise revocation.');
        $this->assertSame($survivorBefore, $survivor->fresh()->getAttributes());
        $this->assertSame($pagesBefore, RolePage::query()->where('role_code', $role->code)->get()->toArray());
        $this->assertSame($grantsBefore, RoleCapability::query()->where('role_code', $role->code)->get()->toArray());
        $this->assertSame($usersBefore, User::query()->get()->toArray());
        $audit = PlatformAuditEvent::query()->where('action', 'iam.role.ui_permission.revoked')->where('aggregate_id', $role->code)->sole();
        $this->assertSame(1, $audit->before_json['version']);
        $this->assertSame(2, $audit->after_json['version']);

        $this->assertDatabaseHas('audit_events', [
            'action' => 'iam.role.ui_permission.revoked',
            'aggregate_type' => 'role',
            'aggregate_id' => $role->code,
        ]);
    }

    public function test_get_includes_retired_operations_publication_state_and_role_usage(): void
    {
        [$headers] = $this->actor(['iam.permission.read']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'create', 10, 'ACTIVE');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'RETIRED');
        $role = Role::query()->create([
            'code' => 'UI_USAGE_ROLE',
            'name' => '合成 UI 使用角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role usage fixture.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);

        $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers)
            ->assertOk()
            ->assertJsonPath('data.permissions.0.operations.0.operation_key', 'create')
            ->assertJsonPath('data.permissions.0.operations.0.publication_state', 'ACTIVE')
            ->assertJsonPath('data.permissions.0.operations.1.operation_key', 'read')
            ->assertJsonPath('data.permissions.0.operations.1.publication_state', 'RETIRED')
            ->assertJsonPath('data.permissions.0.operations.1.role_usage_count', 1);
    }

    public function test_put_can_reactivate_a_retired_operation_and_audits_publication_state(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'RETIRED');

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [['permission_key' => 'people.employee', 'operation_key' => 'read']],
            'reason' => 'synthetic reactivation',
        ], $this->writeHeaders($headers, 'ui-reactivate'))
            ->assertOk()
            ->assertJsonPath('data.permissions.0.operations.0.publication_state', 'ACTIVE');

        $audit = PlatformAuditEvent::query()->where('action', 'iam.page.ui_permissions.changed')->sole();
        $before = $audit->before_json;
        $after = $audit->after_json;
        $this->assertSame('RETIRED', $before['permissions'][0]['operations'][0]['publication_state']);
        $this->assertSame('ACTIVE', $after['permissions'][0]['operations'][0]['publication_state']);
    }

    public function test_put_rejects_unknown_compiled_operation(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        IamCatalogRevision::query()->create([
            'version' => 9,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'fixture',
            'published_at' => $this->clock->now(),
        ]);

        IamPage::query()->create([
            'page_code' => 'hr-employees',
            'node_type' => 'workspace',
            'parent_id' => null,
            'route_key' => 'hr-employees',
            'component_key' => 'hr/employees/index',
            'name_zh' => '员工档案',
            'icon_key' => 'User',
            'description' => null,
            'sort_order' => 10,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'people.employee.read',
            'detail_of' => null,
            'protected' => false,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [
                ['permission_key' => 'people.employee', 'operation_key' => 'explode'],
            ],
            'reason' => 'synthetic invalid operation',
        ], $this->writeHeaders($headers, 'ui-unknown'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_UI_OPERATION');
    }

    public function test_put_replaces_exact_operations_and_rejects_stale_catalog(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        IamCatalogRevision::query()->create([
            'version' => 9,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'fixture',
            'published_at' => $this->clock->now(),
        ]);
        IamPage::query()->create([
            'page_code' => 'hr-employees',
            'node_type' => 'workspace',
            'parent_id' => null,
            'route_key' => 'hr-employees',
            'component_key' => 'hr/employees/index',
            'name_zh' => '员工档案',
            'icon_key' => 'User',
            'description' => null,
            'sort_order' => 10,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'people.employee.read',
            'detail_of' => null,
            'protected' => false,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
        foreach (['read', 'create'] as $operation) {
            IamUiPermission::query()->create([
                'permission_key' => 'people.employee',
                'operation_key' => $operation,
                'page_code' => 'hr-employees',
                'kind' => 'RESOURCE',
                'label_zh' => '员工档案',
                'operation_label_zh' => $operation === 'read' ? '查看档案' : '新增员工',
                'responsibility_zh' => '员工档案维护',
                'sort_order' => 10,
                'state' => 'ACTIVE',
                'catalog_version' => 9,
                'source_hash' => str_repeat('a', 64),
            ]);
        }

        $payload = [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [['permission_key' => 'people.employee', 'operation_key' => 'create']],
            'reason' => 'synthetic exact operation replacement',
        ];
        $writeHeaders = $this->writeHeaders($headers, 'ui-success');
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', $payload, $writeHeaders)
            ->assertOk()
            ->assertJsonPath('data.permissions.0.permission_key', 'people.employee')
            ->assertJsonPath('data.permissions.0.operations.0.operation_key', 'create');
        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'state' => 'RETIRED',
        ]);
        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'people.employee',
            'operation_key' => 'create',
            'state' => 'ACTIVE',
        ]);

        IamCatalogRevision::query()->create([
            'version' => 11,
            'registry_digest' => str_repeat('b', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'next fixture',
            'published_at' => $this->clock->now(),
        ]);
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', $payload, $this->writeHeaders($headers, 'ui-stale'))
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');
    }

    public function test_get_requires_page_read_and_put_requires_bind_permission(): void
    {
        [$readOnlyHeaders] = $this->actor(['iam.permission.read']);
        [$bindHeaders] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');

        $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $readOnlyHeaders)
            ->assertOk();

        $writeOnly = $this->actor(['iam.page.bind-permission'])[0];
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [],
            'reason' => 'synthetic missing read capability',
        ], $this->writeHeaders($writeOnly, 'ui-missing-read'))
            ->assertForbidden();
    }

    public function test_put_rejects_operation_owned_by_another_page_and_unknown_page(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPage('people');
        IamUiPermission::query()->create([
            'permission_key' => 'people.department',
            'operation_key' => 'read',
            'page_code' => 'people',
            'kind' => 'RESOURCE',
            'label_zh' => '部门与组织',
            'operation_label_zh' => '查看组织',
            'responsibility_zh' => '组织维护',
            'sort_order' => 10,
            'state' => 'ACTIVE',
            'catalog_version' => 9,
            'source_hash' => str_repeat('a', 64),
        ]);

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [['permission_key' => 'people.department', 'operation_key' => 'read']],
            'reason' => 'synthetic cross-page rejection',
        ], $this->writeHeaders($headers, 'ui-cross-page'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_UI_OPERATION');

        $this->getJson('/v1/system/pages/not-a-page/ui-permissions', $headers)
            ->assertNotFound();
    }

    public function test_put_is_serialized_by_catalog_publication_lock_and_audited(): void
    {
        [$headers, $actor] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        IamUiPermission::query()->create([
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'page_code' => 'hr-employees',
            'kind' => 'RESOURCE',
            'label_zh' => '员工档案',
            'operation_label_zh' => '查看档案',
            'responsibility_zh' => '员工档案维护',
            'sort_order' => 10,
            'state' => 'ACTIVE',
            'catalog_version' => 9,
            'source_hash' => str_repeat('a', 64),
        ]);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());
        try {
            $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
                'expected_version' => 9,
                'catalog_version' => 9,
                'operations' => [],
                'reason' => 'synthetic locked publication',
            ], $this->writeHeaders($headers, 'ui-locked'))
                ->assertConflict();
            $this->assertDatabaseHas('iam_ui_permissions', [
                'permission_key' => 'people.employee',
                'operation_key' => 'read',
                'state' => 'ACTIVE',
            ]);
        } finally {
            $lock->release();
        }

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'operations' => [],
            'reason' => 'synthetic audited publication',
        ], $this->writeHeaders($headers, 'ui-audited'))
            ->assertOk();

        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.ui_permissions.changed',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'hr-employees',
        ]);
    }

    public function test_complete_snapshot_is_exclusive_and_requires_item_metadata(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $cases = [
            [],
            ['permissions' => [], 'operations' => []],
            ['permissions' => [['permission_key' => 'people.employee', 'operations' => [['operation_key' => 'read', 'label' => null]]]]],
            ['permissions' => [['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10, 'operations' => []]]],
        ];
        foreach ($cases as $index => $snapshot) {
            $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
                'expected_version' => 9, 'catalog_version' => 9, 'reason' => 'Synthetic invalid complete snapshot.', ...$snapshot,
            ], $this->writeHeaders($headers, 'ui-invalid-complete-'.$index))->assertUnprocessable();
        }
        $this->assertDatabaseHas('iam_ui_permissions', ['permission_key' => 'people.employee', 'operation_key' => 'read', 'state' => 'ACTIVE']);
        $this->assertSame(9, (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'));
    }

    public function test_draft_and_disabled_nodes_keep_configured_operations_and_retired_node_is_read_only(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        foreach (['DRAFT', 'DISABLED'] as $index => $state) {
            IamPage::query()->where('page_code', 'hr-employees')->update(['state' => $state]);
            $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers)->assertOk()->assertJsonPath('data.node_state', $state);
            $version = 9 + $index;
            $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
                'expected_version' => $version, 'catalog_version' => $version,
                'permissions' => [['permission_key' => 'people.employee', 'label' => '合成'.$state, 'responsibility' => null, 'sort_order' => 10,
                    'operations' => [['operation_key' => 'read', 'label' => null]]]],
                'reason' => 'Synthetic paused node edit.',
            ], $this->writeHeaders($headers, 'ui-paused-'.$state))->assertOk()->assertJsonPath('data.permissions.0.operations.0.configured', true);
        }
        IamPage::query()->where('page_code', 'hr-employees')->update(['state' => 'RETIRED']);
        $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers)->assertOk()->assertJsonPath('data.node_state', 'RETIRED');
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 11, 'catalog_version' => 11, 'permissions' => [], 'reason' => 'Synthetic retired node edit.',
        ], $this->writeHeaders($headers, 'ui-retired-node'))->assertConflict()->assertJsonPath('data.reason', 'UI_PERMISSION_NODE_RETIRED');
    }

    public function test_real_change_advances_revision_once_and_noop_preserves_it_with_older_provenance(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $row = $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $row->forceFill(['catalog_version' => 3])->save();
        $payload = ['expected_version' => 9, 'catalog_version' => 9,
            'permissions' => [['permission_key' => 'people.employee', 'label' => '合成别名', 'responsibility' => null, 'sort_order' => 17,
                'operations' => [['operation_key' => 'read', 'label' => null]]]], 'reason' => 'Synthetic versioned metadata edit.'];
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', $payload, $this->writeHeaders($headers, 'ui-version-first'))
            ->assertOk()->assertJsonPath('data.catalog_version', 10);
        $auditCount = PlatformAuditEvent::query()->count();
        $payload['expected_version'] = $payload['catalog_version'] = 10;
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', $payload, $this->writeHeaders($headers, 'ui-version-noop'))
            ->assertOk()->assertJsonPath('data.catalog_version', 10);
        $this->assertSame(2, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_duplicate_pairs_and_forged_source_keys_fail_without_mutation(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $this->seedUiPermissionDefinition('synthetic.forged', 'read', 10, 'ACTIVE');
        foreach ([
            [['permission_key' => 'people.employee', 'operation_key' => 'read'], ['permission_key' => 'people.employee', 'operation_key' => 'read']],
            [['permission_key' => 'synthetic.forged', 'operation_key' => 'read']],
        ] as $index => $operations) {
            $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
                'expected_version' => 9, 'catalog_version' => 9, 'operations' => $operations, 'reason' => 'Synthetic invalid identities.',
            ], $this->writeHeaders($headers, 'ui-forged-'.$index))->assertUnprocessable();
        }
        $this->assertSame(9, (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'));
    }

    public function test_preview_requires_company_bind_guard_and_hides_role_names_without_role_read(): void
    {
        [$headers] = $this->actor(['iam.permission.read']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION', 'catalog_version' => 9, 'target' => ['page_code' => 'hr-employees'], 'proposed' => ['permissions' => []],
        ], $headers)->assertForbidden();
    }

    public function test_recovery_control_removal_is_blocked_but_unrelated_super_admin_business_removal_is_allowed(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $role = Role::query()->create(['code' => 'SUPER_ADMIN', 'name' => '合成恢复管理员', 'kind' => 'PROTECTED', 'status' => 'ACTIVE', 'version' => 1, 'purpose' => 'Synthetic recovery fixture.']);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'people.employee', 'operation_key' => 'read']);
        $hash = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION', 'catalog_version' => 9, 'target' => ['page_code' => 'hr-employees'], 'proposed' => ['permissions' => []],
        ], $headers)->assertOk()->json('data.impact_hash');
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9, 'catalog_version' => 9, 'permissions' => [], 'impact_hash' => $hash, 'reason' => 'Synthetic business operation removal.',
        ], $this->writeHeaders($headers, 'ui-super-business'))->assertOk();
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'people.employee']);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 2]);

        IamUiPermission::query()->create(['permission_key' => 'platform.system-pages', 'operation_key' => 'read', 'page_code' => 'system-pages',
            'kind' => 'TAB', 'label_zh' => '页面管理', 'operation_label_zh' => '查看页面', 'responsibility_zh' => '合成管理',
            'state' => 'ACTIVE', 'configured' => true, 'catalog_version' => 10, 'source_hash' => str_repeat('a', 64)]);
        $auditCount = PlatformAuditEvent::query()->count();
        $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION', 'catalog_version' => 10, 'target' => ['page_code' => 'system-pages'], 'proposed' => ['permissions' => []],
        ], $headers)->assertOk()->assertJsonPath('data.allowed', false)->assertJsonPath('data.blockers.0.reason', 'PROTECTED_UI_PERMISSION_IMMUTABLE');
        $this->putJson('/v1/system/pages/system-pages/ui-permissions', [
            'expected_version' => 10, 'catalog_version' => 10, 'permissions' => [], 'reason' => 'Synthetic recovery operation removal.',
        ], $this->writeHeaders($headers, 'ui-recovery'))->assertConflict()->assertJsonPath('data.reason', 'PROTECTED_UI_PERMISSION_IMMUTABLE');
        $this->assertDatabaseHas('iam_ui_permissions', ['permission_key' => 'platform.system-pages', 'state' => 'ACTIVE']);
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_preview_role_names_need_role_read_and_missing_confirmation_writes_nothing(): void
    {
        [$headers, $actor] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $role = Role::query()->create(['code' => 'UI_PRIVATE_ROLE', 'name' => '合成需授权读取名称', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'version' => 1, 'purpose' => 'Synthetic preview fixture.']);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'people.employee', 'operation_key' => 'read']);
        $preview = ['change_type' => 'UI_PERMISSION', 'catalog_version' => 9, 'target' => ['page_code' => 'hr-employees'], 'proposed' => ['permissions' => []]];
        $this->postJson('/v1/system/authorization/preview-change', $preview, $headers)->assertOk()
            ->assertJsonPath('data.affected_role_count', 1)->assertJsonPath('data.affected_role_details', []);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.role.read', 'valid_from' => '2026-01-01 00:00:00', 'valid_to' => null]);
        Cache::flush();
        $this->postJson('/v1/system/authorization/preview-change', $preview, $headers)->assertOk()
            ->assertJsonPath('data.affected_role_details.0.name', $role->name);
        $auditCount = PlatformAuditEvent::query()->count();
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9, 'catalog_version' => 9, 'permissions' => [], 'reason' => 'Synthetic missing impact confirmation.',
        ], $this->writeHeaders($headers, 'ui-missing-confirm'))->assertConflict()->assertJsonPath('data.reason', 'UI_PERMISSION_IMPACT_CONFIRMATION_REQUIRED');
        $this->assertDatabaseHas('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'people.employee']);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_preview_rejects_non_company_bind_scope_without_catalog_or_role_writes(): void
    {
        [$headers, $actor] = $this->actor(['iam.permission.read']);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)->anchor(AnchorType::ORG_UNIT, 73, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.page.bind-permission', 'valid_from' => '2026-01-01 00:00:00', 'valid_to' => null]);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $before = IamUiPermission::query()->get()->toArray();
        $auditCount = PlatformAuditEvent::query()->count();
        $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION', 'catalog_version' => 9, 'target' => ['page_code' => 'hr-employees'], 'proposed' => ['permissions' => []],
        ], $headers)->assertForbidden();
        $this->assertSame($before, IamUiPermission::query()->get()->toArray());
        $this->assertSame(1, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_item_metadata_null_restores_compiled_labels_and_other_node_pair_is_rejected(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $row = $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $row->forceFill(['label_zh_override' => '合成覆盖名称', 'operation_label_zh_override' => '合成覆盖操作', 'responsibility_zh_override' => '合成覆盖职责'])->save();
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9, 'catalog_version' => 9, 'permissions' => [
                ['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                    'operations' => [['operation_key' => 'read', 'label' => null]]],
            ], 'reason' => 'Synthetic null metadata restores defaults.',
        ], $this->writeHeaders($headers, 'ui-null-defaults'))->assertOk()->assertJsonPath('data.permissions.0.label', '员工档案')
            ->assertJsonPath('data.permissions.0.operations.0.label', '查看档案')->assertJsonPath('data.permissions.0.responsibility', '员工档案维护');
        $this->assertNull($row->fresh()->label_zh_override);
        $this->assertNull($row->fresh()->operation_label_zh_override);
        $this->assertNull($row->fresh()->responsibility_zh_override);
        $before = IamUiPermission::query()->get()->toArray();
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 10, 'catalog_version' => 10, 'operations' => [['permission_key' => 'time.attendance', 'operation_key' => 'read']],
            'reason' => 'Synthetic cross node rejection.',
        ], $this->writeHeaders($headers, 'ui-cross-node'))->assertUnprocessable()->assertJsonPath('data.reason', 'UNKNOWN_UI_OPERATION');
        $this->assertSame($before, IamUiPermission::query()->get()->toArray());
    }

    public function test_pending_recovery_control_noop_does_not_block_or_advance_revision(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        IamUiPermission::query()->create(['permission_key' => 'platform.system-pages', 'operation_key' => 'read', 'page_code' => 'system-pages',
            'kind' => 'TAB', 'label_zh' => '页面管理', 'operation_label_zh' => '查看页面', 'responsibility_zh' => '合成管理',
            'state' => 'RETIRED', 'configured' => false, 'catalog_version' => 9, 'source_hash' => str_repeat('a', 64)]);
        $auditCount = PlatformAuditEvent::query()->count();
        $this->putJson('/v1/system/pages/system-pages/ui-permissions', [
            'expected_version' => 9, 'catalog_version' => 9, 'permissions' => [], 'reason' => 'Synthetic pending recovery noop.',
        ], $this->writeHeaders($headers, 'ui-pending-recovery-noop'))->assertOk()->assertJsonPath('data.catalog_version', 9)
            ->assertJsonPath('data.revoked_role_count', 0);
        $this->assertSame(1, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, PlatformAuditEvent::query()->count());
    }

    public function test_custom_ui_permission_item_can_be_created_read_updated_and_removed_with_role_revocation(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9,
            'catalog_version' => 9,
            'permissions' => [
                ['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                    'operations' => [['operation_key' => 'read', 'label' => null]]],
                ['permission_key' => 'synthetic.custom.item', 'label' => '自定义导出', 'responsibility' => '导出合成业务数据', 'sort_order' => 50,
                    'operations' => [['operation_key' => 'export', 'label' => '导出数据'], ['operation_key' => 'review', 'label' => '复核数据']]],
            ],
            'reason' => 'Synthetic custom UI permission create.',
        ], $this->writeHeaders($headers, 'ui-custom-create'))
            ->assertOk()
            ->assertJsonPath('data.permissions.1.permission_key', 'synthetic.custom.item')
            ->assertJsonPath('data.permissions.1.origin', 'CUSTOM')
            ->assertJsonPath('data.permissions.1.label', '自定义导出')
            ->assertJsonPath('data.permissions.1.operations.0.operation_key', 'export');

        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'synthetic.custom.item',
            'operation_key' => 'export',
            'page_code' => 'hr-employees',
            'origin' => 'CUSTOM',
            'configured' => true,
            'source_hash' => null,
        ]);

        $this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers)
            ->assertOk()
            ->assertJsonPath('data.permissions.1.permission_key', 'synthetic.custom.item')
            ->assertJsonPath('data.permissions.1.origin', 'CUSTOM')
            ->assertJsonPath('data.permissions.1.operations.0.operation_key', 'export')
            ->assertJsonPath('data.permissions.1.operations.0.configured', true);

        $role = Role::query()->create([
            'code' => 'UI_CUSTOM_ROLE',
            'name' => '合成自定义权限角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic custom UI permission role.',
            'expires_at' => null,
        ]);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'synthetic.custom.item', 'operation_key' => 'export']);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'synthetic.custom.item', 'operation_key' => 'review']);

        $impactHash = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'UI_PERMISSION',
            'target' => ['page_code' => 'hr-employees'],
            'proposed' => ['permissions' => [
                ['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                    'operations' => [['operation_key' => 'read', 'label' => null]]],
                ['permission_key' => 'synthetic.custom.item', 'label' => '自定义导出', 'responsibility' => '导出合成业务数据', 'sort_order' => 50,
                    'operations' => [['operation_key' => 'export', 'label' => '导出数据']]],
            ]],
            'catalog_version' => 10,
        ], $headers)->assertOk()->assertJsonPath('data.affected_role_count', 1)->json('data.impact_hash');

        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 10,
            'catalog_version' => 10,
            'permissions' => [
                ['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                    'operations' => [['operation_key' => 'read', 'label' => null]]],
                ['permission_key' => 'synthetic.custom.item', 'label' => '自定义导出', 'responsibility' => '导出合成业务数据', 'sort_order' => 50,
                    'operations' => [['operation_key' => 'export', 'label' => '导出数据']]],
            ],
            'impact_hash' => $impactHash,
            'reason' => 'Synthetic custom UI permission removal.',
        ], $this->writeHeaders($headers, 'ui-custom-remove'))
            ->assertOk()
            ->assertJsonPath('data.revoked_role_count', 1);

        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'synthetic.custom.item', 'operation_key' => 'review']);
        $this->assertDatabaseHas('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'synthetic.custom.item', 'operation_key' => 'export']);
        $this->assertDatabaseHas('iam_ui_permissions', [
            'permission_key' => 'synthetic.custom.item',
            'operation_key' => 'review',
            'state' => 'RETIRED',
            'configured' => false,
            'origin' => 'CUSTOM',
        ]);
    }

    public function test_custom_ui_permission_identity_conflicts_and_unknown_compiled_keys_fail_closed(): void
    {
        [$headers] = $this->actor(['iam.permission.read', 'iam.page.bind-permission']);
        $this->seedCatalogRevision(9);
        $this->seedUiPage('hr-employees');
        $this->seedUiPermissionDefinition('people.employee', 'read', 10, 'ACTIVE');
        $this->putJson('/v1/system/pages/hr-employees/ui-permissions', [
            'expected_version' => 9, 'catalog_version' => 9,
            'permissions' => [['permission_key' => 'synthetic.custom.item', 'label' => '自定义', 'responsibility' => null, 'sort_order' => 10,
                'operations' => [['operation_key' => 'read', 'label' => null]]]],
            'reason' => 'Synthetic custom identity creation.',
        ], $this->writeHeaders($headers, 'ui-custom-base'))->assertOk();

        $version = 10;
        foreach ([
            ['permission_key' => 'synthetic.custom.item', 'operations' => [['operation_key' => 'read', 'label' => null], ['operation_key' => 'read', 'label' => null]]],
            ['permission_key' => 'people.employee', 'operations' => [['operation_key' => 'synthetic-extra', 'label' => null]]],
            ['permission_key' => 'synthetic.custom.item', 'operations' => [['operation_key' => 'read', 'label' => null]]],
        ] as $index => $permission) {
            $payload = ['expected_version' => $version, 'catalog_version' => $version, 'reason' => 'Synthetic invalid custom identity.',
                'permissions' => [$permission]];
            if ($index === 1) {
                $payload['permissions'] = [
                    ['permission_key' => 'people.employee', 'label' => null, 'responsibility' => null, 'sort_order' => 10,
                        'operations' => [['operation_key' => 'read', 'label' => null]]],
                    $permission,
                ];
            }
            $this->putJson('/v1/system/pages/hr-employees/ui-permissions', $payload, $this->writeHeaders($headers, 'ui-custom-invalid-'.$index))
                ->assertUnprocessable();
        }
        $this->assertSame(10, (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'));
    }

    private function seedCatalogRevision(int $version): void
    {
        IamCatalogRevision::query()->create([
            'version' => $version,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => [],
            'reason' => 'fixture',
            'published_at' => $this->clock->now(),
        ]);
    }

    private function seedUiPage(string $pageCode): void
    {
        IamPage::query()->firstOrCreate(['page_code' => $pageCode], [
            'node_type' => 'workspace',
            'parent_id' => null,
            'route_key' => $pageCode,
            'component_key' => 'fixture/'.$pageCode,
            'name_zh' => $pageCode,
            'icon_key' => 'Lock',
            'description' => null,
            'sort_order' => 10,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'people.employee.read',
            'detail_of' => null,
            'protected' => false,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
    }

    private function seedUiPermissionDefinition(string $permissionKey, string $operationKey, int $sortOrder, string $state): IamUiPermission
    {
        return IamUiPermission::query()->create([
            'permission_key' => $permissionKey,
            'operation_key' => $operationKey,
            'page_code' => 'hr-employees',
            'kind' => 'RESOURCE',
            'label_zh' => '员工档案',
            'operation_label_zh' => $operationKey === 'read' ? '查看档案' : '新增员工',
            'responsibility_zh' => '员工档案维护',
            'sort_order' => $sortOrder,
            'state' => $state,
            'catalog_version' => 9,
            'source_hash' => str_repeat('a', 64),
        ]);
    }

    /**
     * @param  list<string>  $capabilities
     * @return array{0: array<string,string>, 1: User}
     */
    private function actor(array $capabilities): array
    {
        $user = User::factory()->create(['auth_version' => 1]);
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $user->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2027-01-01 00:00:00',
                ]);
        }
        $session = $this->loginAs($user);

        return [$this->authHeaders($session['csrf']), $user];
    }

    private function seedPublishedPage(string $pageCode, string $name, string $capability): void
    {
        IamPage::query()->create([
            'page_code' => $pageCode,
            'node_type' => 'SYSTEM',
            'parent_id' => null,
            'route_key' => $pageCode,
            'component_key' => 'system/system-pages',
            'name_zh' => $name,
            'icon_key' => 'Lock',
            'description' => null,
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => $capability,
            'detail_of' => null,
            'protected' => true,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
        IamPageAction::query()->create([
            'page_code' => $pageCode,
            'action_key' => 'system.pages.ui-permissions.manage',
            'capability_code' => 'iam.page.bind-permission',
            'label_zh' => '维护页面业务权限',
            'sort_order' => 1,
            'state' => 'ACTIVE',
            'registry_ref' => $pageCode.'@system.pages.ui-permissions.manage',
            'version' => 1,
        ]);
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, string>
     */
    private function writeHeaders(array $headers, string $key): array
    {
        return [...$headers, 'Idempotency-Key' => $key];
    }
}
