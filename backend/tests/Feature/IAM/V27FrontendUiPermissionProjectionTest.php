<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PermissionProjection;
use App\Modules\IAM\Http\Controllers\MeController;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class V27FrontendUiPermissionProjectionTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FrozenClock('2026-12-05T10:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic UI projection baseline'])->assertExitCode(0);
    }

    public function test_explicit_page_without_ui_operation_keeps_page_visible_but_hides_all_ui_operations(): void
    {
        [$user] = $this->userWithRole('PROJECTION_PAGE_ONLY');
        $this->grantPage('PROJECTION_PAGE_ONLY', 'hr-employees');
        $this->grantCapability($user, 'people.employee.read');

        $projection = $this->projection($user);
        $pages = $this->byCode($projection['accessible_pages']);

        $this->assertArrayHasKey('hr-employees', $pages);
        $this->assertSame([], $projection['ui_business_permissions']);
        $this->assertSame([], $pages['hr-employees']['ui_business_permissions']);
    }

    public function test_one_ui_operation_derives_only_its_owning_page_and_not_the_sibling_operation(): void
    {
        [$user] = $this->userWithRole('PROJECTION_UI_ONE');
        $this->grantUi('PROJECTION_UI_ONE', 'people.employee', 'create');

        $projection = $this->projection($user);
        $pages = $this->byCode($projection['accessible_pages']);

        $this->assertArrayHasKey('hr-employees', $pages);
        $this->assertArrayNotHasKey('attendance', $pages);
        $this->assertSame([
            ['permission_key' => 'people.employee', 'page_code' => 'hr-employees', 'operations' => ['create']],
        ], $projection['ui_business_permissions']);
        $this->assertSame(['create'], $pages['hr-employees']['ui_business_permissions'][0]['operations']);
    }

    public function test_ui_operation_does_not_grant_a_backend_capability(): void
    {
        [$user] = $this->userWithRole('PROJECTION_UI_NO_CAP');
        $this->grantUi('PROJECTION_UI_NO_CAP', 'people.employee', 'create');

        $projection = $this->projection($user);

        $this->assertSame([], $projection['grants']);
        $this->assertSame([], $projection['page_actions']['hr-employees'] ?? []);
        $this->assertSame('PAGE_NOT_GRANTED', $this->deniedReason($projection, 'attendance'));
    }

    public function test_detail_ui_operation_projects_the_detail_and_its_owning_list_page(): void
    {
        [$user] = $this->userWithRole('PROJECTION_UI_DETAIL');
        $this->grantUi('PROJECTION_UI_DETAIL', 'people.employee.detail', 'read');

        $projection = $this->projection($user);
        $pages = $this->byCode($projection['accessible_pages']);

        $this->assertArrayHasKey('employee-detail', $pages);
        $this->assertArrayHasKey('hr-employees', $pages);
        $this->assertContains('员工档案', array_column($projection['menus'], 'label'));
        $this->assertSame([], $projection['grants']);
        $this->assertSame([], $projection['page_actions']['employee-detail'] ?? []);
    }

    public function test_directory_entry_operation_projects_only_the_directory_without_backend_capability(): void
    {
        [$user] = $this->userWithRole('PROJECTION_DIRECTORY_ENTRY');
        $page = IamPage::query()->where('page_code', 'hr-employees')->firstOrFail();
        $directory = IamPage::query()->whereKey($page->parent_id)->where('node_type', 'DIRECTORY')->firstOrFail();
        $entryKey = 'nav.directory.entry.'.hash('sha256', (string) $directory->page_code);
        $this->grantUi('PROJECTION_DIRECTORY_ENTRY', $entryKey, 'read');

        $projection = $this->projection($user);
        $menuCodes = array_column($projection['menus'], 'key');
        $pageCodes = array_keys($this->byCode($projection['accessible_pages']));

        $this->assertContains($entryKey, array_column($projection['ui_business_permissions'], 'permission_key'));
        $this->assertContains($directory->page_code, $menuCodes);
        $this->assertNotContains('hr-employees', $pageCodes);
        $this->assertSame([], $projection['grants']);
        $this->assertSame([], $projection['actions']);
        $this->assertSame([], $projection['page_actions']);
    }

    public function test_directory_selection_is_not_an_authorization_row_and_does_not_grant_a_child(): void
    {
        [$user] = $this->userWithRole('PROJECTION_DIRECTORY');
        $projection = $this->projection($user);

        $this->assertArrayNotHasKey('hr-employees', $this->byCode($projection['accessible_pages']));
        foreach ($projection['accessible_pages'] as $page) {
            $this->assertSame('PAGE', (string) $page['node_type']);
        }
    }

    public function test_retired_catalog_operation_fails_closed_and_is_not_projected(): void
    {
        [$user] = $this->userWithRole('PROJECTION_RETIRED');
        \App\Modules\IAM\Models\IamUiPermission::query()
            ->where('permission_key', 'people.employee')
            ->where('operation_key', 'read')
            ->firstOrFail()
            ->forceFill(['state' => 'RETIRED'])->save();
        $this->grantUi('PROJECTION_RETIRED', 'people.employee', 'read');

        $projection = $this->projection($user);

        $this->assertSame([], $projection['ui_business_permissions']);
        $this->assertArrayNotHasKey('hr-employees', $this->byCode($projection['accessible_pages']));
    }

    public function test_one_projection_carries_pages_ui_operations_and_capability_dimensions_together(): void
    {
        [$user] = $this->userWithRole('PROJECTION_ALL');
        $this->grantPage('PROJECTION_ALL', 'attendance');
        $this->grantCapability($user, 'time.attendance.read');
        $this->grantCapability($user, 'people.employee.read');
        $this->grantUi('PROJECTION_ALL', 'people.employee', 'read');

        $projection = $this->projection($user);

        $this->assertArrayHasKey('hr-employees', $this->byCode($projection['accessible_pages']));
        $this->assertArrayHasKey('attendance', $this->byCode($projection['accessible_pages']));
        $this->assertNotEmpty($projection['ui_business_permissions']);
        $this->assertArrayHasKey('grants', $projection);
        $this->assertArrayHasKey('page_actions', $projection);
        $this->assertArrayHasKey('field_capabilities', $projection);
        $this->assertArrayHasKey('scope_labels', $projection);
    }

    /** @return array<string, mixed> */
    private function projection(User $user): array
    {
        return app(PermissionProjection::class)->forUser((int) $user->id, 1);
    }

    public function test_me_permissions_returns_the_ui_operation_dimension(): void
    {
        [$user] = $this->userWithRole('PROJECTION_ME');
        $this->grantUi('PROJECTION_ME', 'people.employee', 'create');
        $principal = new \App\Modules\IAM\Auth\AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: null,
            authVersion: 1,
            privileged: false,
            mfa: true,
            sessionId: 'synthetic-ui-projection',
        );
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->app->instance(\App\Modules\IAM\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        \Illuminate\Support\Facades\Route::middleware(['api', 'auth.session'])->prefix('v1')->group(function (): void {
            \Illuminate\Support\Facades\Route::get('/me/permissions', [MeController::class, 'permissions']);
        });

        $data = $this->getJson('/v1/me/permissions')->assertOk()->json('data');

        $this->assertSame([
            ['permission_key' => 'people.employee', 'page_code' => 'hr-employees', 'operations' => ['create']],
        ], $data['ui_business_permissions']);
        $this->assertContains('/hr/employees', array_column($data['accessible_pages'], 'path'));
    }

    public function test_custom_ui_permission_projects_as_a_ui_operation_without_capability_or_page_grant(): void
    {
        [$user] = $this->userWithRole('PROJECTION_UI_CUSTOM');
        \App\Modules\IAM\Models\IamUiPermission::query()->create([
            'permission_key' => 'synthetic.custom.projection',
            'operation_key' => 'export',
            'page_code' => 'hr-employees',
            'origin' => 'CUSTOM',
            'kind' => 'RESOURCE',
            'label_zh' => '自定义投影项',
            'operation_label_zh' => '导出自定义项',
            'responsibility_zh' => '合成自定义投影职责',
            'sort_order' => 90,
            'state' => 'ACTIVE',
            'configured' => true,
            'source_present' => true,
            'catalog_version' => (int) \App\Modules\IAM\Models\IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'),
            'source_hash' => null,
        ]);
        $this->grantUi('PROJECTION_UI_CUSTOM', 'synthetic.custom.projection', 'export');

        $projection = $this->projection($user);
        $pages = $this->byCode($projection['accessible_pages']);

        $this->assertArrayHasKey('hr-employees', $pages);
        $this->assertSame([
            ['permission_key' => 'synthetic.custom.projection', 'page_code' => 'hr-employees', 'operations' => ['export']],
        ], $projection['ui_business_permissions']);
        $this->assertSame([], $projection['grants']);
        $this->assertSame([], $projection['page_actions']['hr-employees'] ?? []);
    }

    /** @return array{0: User, 1: Role, 2: UserRole} */
    private function userWithRole(string $roleCode): array
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic UI projection role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic UI projection role.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic UI projection assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'created_at' => $this->clock->now(),
        ]);

        return [$user, $role, $assignment];
    }

    private function grantCapability(User $user, string $capability): void
    {
        \App\Modules\IAM\Models\AuthorityBinding::query()->create([
            'principal_id' => (int) $user->id,
            'capability_code' => $capability,
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => 'P1_INTERNAL',
            'purpose_code' => 'SYNTHETIC',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'source_id' => null,
            'source_binding_key' => '',
            'auth_version' => (int) $user->auth_version,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function grantPage(string $roleCode, string $pageCode): void
    {
        RolePage::query()->create(['role_code' => $roleCode, 'page_code' => $pageCode, 'created_at' => $this->clock->now()]);
    }

    private function grantUi(string $roleCode, string $permissionKey, string $operationKey): void
    {
        RoleUiPermission::query()->create([
            'role_code' => $roleCode,
            'permission_key' => $permissionKey,
            'operation_key' => $operationKey,
            'created_at' => $this->clock->now(),
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $pages
     * @return array<string, array<string, mixed>>
     */
    private function byCode(array $pages): array
    {
        $rows = [];
        foreach ($pages as $page) {
            $rows[(string) $page['page_code']] = $page;
        }

        return $rows;
    }

    /** @param array<string, mixed> $projection */
    private function deniedReason(array $projection, string $pageCode): string
    {
        foreach ($projection['denied'] as $denial) {
            if ($denial['page_code'] === $pageCode) {
                return (string) $denial['reason'];
            }
        }

        $this->fail('Missing denial for '.$pageCode);
    }
}
