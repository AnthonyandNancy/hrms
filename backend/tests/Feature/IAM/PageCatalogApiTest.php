<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class PageCatalogApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    protected function setUp(): void
    {
        parent::setUp();
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic page catalog baseline'])
            ->assertExitCode(0);
    }

    public function test_catalog_returns_all_38_active_pages_to_a_page_reader(): void
    {
        [, $headers] = $this->viewer(true);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()->json('data');

        $this->assertCount(38, $data['pages']);
        $this->assertTrue($data['read_only']);
        $codes = array_column($data['pages'], 'page_code');
        $this->assertContains('hr-employees', $codes);
        $this->assertContains('system-roles', $codes);
        $this->assertContains('system-pages', $codes);
        $this->assertSame($codes, array_keys($data['action_definitions']));
        $this->assertSame(1, $data['catalog_version']);
    }

    public function test_catalog_projects_ui_nodes_with_uniform_permission_fields(): void
    {
        [, $headers] = $this->viewer(true);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()->json('data');

        $this->assertArrayHasKey('ui_nodes', $data);
        /** @var list<array<string, mixed>> $uiNodes */
        $uiNodes = $data['ui_nodes'];
        $this->assertNotEmpty($uiNodes);
        $this->assertSame([
            'page_code',
            'node_type',
            'parent_code',
            'detail_of',
            'logical_menu_code',
            'name_zh',
            'sort_order',
            'menu_visible',
            'effective_state',
            'grantable_page',
            'ui_permissions',
            'entry_permission',
        ], array_keys($data['ui_nodes'][0]));

        $employee = collect($uiNodes)->firstWhere('page_code', 'hr-employees');
        $this->assertIsArray($employee);
        /** @var list<array<string, mixed>> $employeePermissions */
        $employeePermissions = $employee['ui_permissions'];
        $this->assertNotEmpty($employeePermissions);
        $this->assertContains('people.employee', array_column($employeePermissions, 'permission_key'));

        $permission = collect($employeePermissions)->firstWhere('permission_key', 'people.employee');
        $this->assertIsArray($permission);
        $this->assertSame([
            'permission_key',
            'label',
            'kind',
            'responsibility',
            'sort_order',
            'configured',
            'grantable',
            'operations',
            'origin',
        ], array_keys($permission));

        /** @var list<array<string, mixed>> $permissionOperations */
        $permissionOperations = $permission['operations'];
        $operation = collect($permissionOperations)->firstWhere('operation_key', 'read');
        $this->assertIsArray($operation);
        $this->assertSame([
            'operation_key',
            'label',
            'configured',
            'publication_state',
            'grantable',
        ], array_keys($operation));
        $this->assertSame('ACTIVE', $operation['publication_state']);
        $this->assertTrue($operation['grantable']);
    }

    public function test_catalog_returns_published_directory_hierarchy(): void
    {
        [, $headers] = $this->viewer(true);
        $root = $this->createDirectory('synthetic-root', '合成根目录', 31);
        $child = $this->createDirectory('synthetic-child', '合成子目录', 47, $root);
        $draft = $this->createDirectory('synthetic-draft', '合成草稿目录', 53, $root, 'DRAFT');
        $this->createDirectory('synthetic-under-draft', '合成草稿下子目录', 59, $draft);
        IamPage::query()->where('page_code', 'hr-employees')->update(['parent_id' => $child->id]);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()
            ->assertJsonIsArray('data.directories')->json('data');

        $directories = array_column($data['directories'], null, 'page_code');
        $this->assertSame([
            'page_code' => 'synthetic-root',
            'parent_code' => null,
            'name_zh' => '合成根目录',
            'sort_order' => 31,
        ], $directories['synthetic-root']);
        $this->assertSame([
            'page_code' => 'synthetic-child',
            'parent_code' => 'synthetic-root',
            'name_zh' => '合成子目录',
            'sort_order' => 47,
        ], $directories['synthetic-child']);
        $this->assertArrayNotHasKey('synthetic-draft', $directories);
        $this->assertArrayNotHasKey('synthetic-under-draft', $directories);

        $pages = array_column($data['pages'], null, 'page_code');
        $this->assertSame('synthetic-child', $pages['hr-employees']['parent_code']);
        $this->assertArrayNotHasKey('synthetic-child', $pages);
        $this->assertNotContains('synthetic-child', $data['assignable_page_codes']);
    }

    public function test_catalog_assignable_codes_include_hidden_and_detail_pages_and_exclude_base_pages(): void
    {
        [, $headers] = $this->viewer(true);
        IamPage::query()->where('page_code', 'hr-employees')->update(['menu_visible' => false]);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()
            ->assertJsonIsArray('data.assignable_page_codes')->json('data');

        $pages = array_column($data['pages'], null, 'page_code');
        $this->assertFalse($pages['hr-employees']['menu_visible']);
        $this->assertSame('hr-employees', $pages['employee-detail']['detail_of']);
        $this->assertContains('hr-employees', $data['assignable_page_codes']);
        $this->assertContains('employee-detail', $data['assignable_page_codes']);
        foreach (['login', 'forbidden', 'not-found', 'workspace', 'account'] as $pageCode) {
            $this->assertArrayHasKey($pageCode, $pages);
            $this->assertNotContains($pageCode, $data['assignable_page_codes']);
        }
    }

    public function test_catalog_compatibility_alias_omits_draft_and_disabled_pages(): void
    {
        [, $headers] = $this->viewer(true);

        IamPage::query()->where('page_code', 'system-roles')->update(['state' => 'DRAFT']);
        IamPage::query()->where('page_code', 'system-users')->update(['state' => 'DISABLED']);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()->json('data');
        $codes = array_column($data['pages'], 'page_code');

        $this->assertCount(36, $data['pages']);
        $this->assertNotContains('system-roles', $codes);
        $this->assertNotContains('system-users', $codes);
        $this->assertContains('system-pages', $codes);
        $this->assertNotContains('system-roles', $data['assignable_page_codes']);
        $this->assertNotContains('system-users', $data['assignable_page_codes']);
    }

    public function test_catalog_sync_localizes_old_default_names_and_preserves_custom_names(): void
    {
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'employee-detail', 'name_zh' => '员工档案详情']);
        IamPage::query()->where('page_code', 'employee-detail')->update(['name_zh' => 'Employee Detail']);
        IamPage::query()->where('page_code', 'payroll-run-detail')->update(['name_zh' => '合成自定义批次名称']);

        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic localized catalog sync'])->assertSuccessful();

        $this->assertDatabaseHas('iam_pages', ['page_code' => 'employee-detail', 'name_zh' => '员工档案详情']);
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'payroll-run-detail', 'name_zh' => '合成自定义批次名称']);
    }

    public function test_catalog_is_capability_guarded(): void
    {
        [, $headers] = $this->viewer(false);

        $this->getJson('/v1/pages/catalog', $headers)->assertForbidden();
    }

    private function createDirectory(string $code, string $name, int $sortOrder, ?IamPage $parent = null, string $state = 'ACTIVE'): IamPage
    {
        return IamPage::query()->create([
            'page_code' => $code,
            'node_type' => 'DIRECTORY',
            'parent_id' => $parent?->id,
            'name_zh' => $name,
            'sort_order' => $sortOrder,
            'state' => $state,
            'origin' => IamPage::ORIGIN_MANUAL,
        ]);
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function viewer(bool $grant): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        if ($grant) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => 'iam.page.read',
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }
        $this->people->employmentByUser[(int) $actor->id] = [1];
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }
}
