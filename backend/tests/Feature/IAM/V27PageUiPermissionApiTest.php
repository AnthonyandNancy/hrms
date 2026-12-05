<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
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
            'version' => 10,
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
            'operations' => [['permission_key' => 'people.employee', 'operation_key' => 'read']],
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
