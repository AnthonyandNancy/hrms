<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PermissionProjection;
use App\Modules\IAM\Authorization\RolePageAssignmentCatalog;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\SessionManager;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Authorization\AuthorizationTestSupport;

final class Step42AuthorizationBoundaryTest extends AuthorizationTestSupport
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
    }

    /** @return iterable<string, array{string, bool, bool}> */
    public static function hrOperationQuadrants(): iterable
    {
        foreach (['HR_ADMIN', 'HR_SPECIALIST'] as $roleCode) {
            foreach ([false, true] as $uiWrite) {
                foreach ([false, true] as $capabilityWrite) {
                    yield $roleCode.' UI='.($uiWrite ? 'yes' : 'no').' capability='.($capabilityWrite ? 'yes' : 'no') => [$roleCode, $uiWrite, $capabilityWrite];
                }
            }
        }
    }

    #[DataProvider('hrOperationQuadrants')]
    public function test_hr_page_ui_operation_and_server_capability_are_independent(string $roleCode, bool $uiWrite, bool $capabilityWrite): void
    {
        $user = $this->hrUser($roleCode);
        $this->grantPage($roleCode);
        $this->grantCapability($user, 'people.employee.read');
        $this->grantUi($roleCode, 'read');
        if ($uiWrite) {
            $this->grantUi($roleCode, 'create');
        }
        if ($capabilityWrite) {
            $this->grantCapability($user, 'people.employee.manage');
        }

        $projection = app(PermissionProjection::class)->forUser((int) $user->id, 1);
        $this->assertContains('hr-employees', array_column($projection['accessible_pages'], 'page_code'));
        /** @var list<array<string, mixed>> $uiPermissions */
        $uiPermissions = $projection['ui_business_permissions'];
        $this->assertIsArray($uiPermissions);
        $employeePermission = collect($uiPermissions)->firstWhere('permission_key', 'people.employee');
        $this->assertIsArray($employeePermission);
        $this->assertSame($uiWrite, in_array('create', $employeePermission['operations'], true));
        $this->assertSame($capabilityWrite, in_array('people.employee.manage', array_column($projection['grants'], 'capability'), true));
        $this->assertSame($capabilityWrite, in_array('hr.employees.create.employment', $projection['page_actions']['hr-employees'] ?? [], true));

        $issued = app(SessionManager::class)->issue($user, Request::create('/v1/employments', 'POST'));
        $this->withHeader('X-CSRF-Token', $issued['csrf_token']);
        $principal = $this->actingAsUser($user, sessionId: (string) $issued['session']->id);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->assertSame($capabilityWrite, app(Authorizer::class)->allows($principal, 'people.employee.manage', AnchorRef::company(), '2026-11-23'));

        $response = $this->postJson('/v1/employments', [], ['Idempotency-Key' => 'synthetic-q10-hr-create']);
        if ($capabilityWrite) {
            $response->assertUnprocessable()->assertJsonPath('code', 'VALIDATION_FAILED');
        } else {
            $response->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        }
        $this->assertDatabaseCount('employments', 0);
    }

    /** @return iterable<string, array{string}> */
    public static function hrRoles(): iterable
    {
        yield 'HR_ADMIN' => ['HR_ADMIN'];
        yield 'HR_SPECIALIST' => ['HR_SPECIALIST'];
    }

    #[DataProvider('hrRoles')]
    public function test_page_entry_does_not_manufacture_a_ui_operation(string $roleCode): void
    {
        $user = $this->hrUser($roleCode);
        $this->grantPage($roleCode);
        $this->grantCapability($user, 'people.employee.read');

        $projection = app(PermissionProjection::class)->forUser((int) $user->id, 1);

        $this->assertContains('hr-employees', array_column($projection['accessible_pages'], 'page_code'));
        $this->assertSame([], $projection['ui_business_permissions']);
        $this->assertNotContains('hr.employees.create.employment', $projection['page_actions']['hr-employees'] ?? []);
    }

    #[DataProvider('hrRoles')]
    public function test_backend_capability_without_page_or_ui_grants_does_not_manufacture_page_access(string $roleCode): void
    {
        $user = $this->hrUser($roleCode);
        $this->grantCapability($user, 'people.employee.read');
        $this->grantCapability($user, 'people.employee.manage');

        $projection = app(PermissionProjection::class)->forUser((int) $user->id, 1);

        $this->assertNotContains('hr-employees', array_column($projection['accessible_pages'], 'page_code'));
        $this->assertSame([], $projection['ui_business_permissions']);
        $this->assertSame([], $projection['page_actions']);
        $this->assertContains('people.employee.manage', array_column($projection['grants'], 'capability'));
    }

    #[DataProvider('hrRoles')]
    public function test_shipped_hr_ui_presets_follow_approved_resource_whitelists(string $roleCode): void
    {
        $permissions = (new RolePageAssignmentCatalog)->uiPermissionsForRole($roleCode);

        $this->assertNotEmpty($permissions);
        $expectedByRole = [
            'HR_ADMIN' => [
                'people.employee' => ['create', 'delete', 'export', 'import', 'read', 'restore', 'update'],
                'people.employee.detail' => ['create', 'delete', 'read', 'update'],
                'people.department' => ['create', 'delete', 'export', 'read', 'update'],
                'people.position' => ['create', 'export', 'import', 'read', 'update'],
                'people.movement' => ['approve', 'create', 'read', 'update'],
                'people.contract' => ['archive', 'create', 'create_template', 'publish_template', 'read', 'update'],
                'people.contract.detail' => ['read', 'update'],
                'time.attendance' => ['create', 'delete', 'export', 'import', 'read', 'update'],
                'time.leave' => ['approve', 'create', 'delete', 'read', 'update'],
                'time.overtime' => ['approve', 'create', 'read', 'update'],
                'time.travel' => ['approve', 'create', 'publish', 'read', 'update'],
                'talent.performance' => ['approve', 'create', 'publish', 'read', 'update'],
                'talent.recruitment' => ['approve', 'create', 'read', 'update'],
                'talent.training' => ['create', 'delete', 'publish', 'read', 'update'],
                'payroll.run' => ['read'],
                'payroll.run.detail' => ['read'],
                'benefits.plan' => ['create', 'delete', 'read', 'update'],
                'platform.notice' => ['archive', 'create', 'delete', 'publish', 'read', 'update'],
                'platform.workflow' => ['approve', 'create', 'read', 'review', 'update'],
                'reporting.report' => ['export', 'read'],
                'platform.notification.delivery' => ['create', 'read', 'update'],
                'platform.notification.template' => ['create', 'read'],
            ],
            'HR_SPECIALIST' => [
                'people.employee' => ['import', 'read'],
                'people.employee.detail' => ['read'],
                'people.department' => ['read'],
                'people.position' => ['read'],
                'people.movement' => ['read'],
                'people.contract' => ['read'],
                'people.contract.detail' => ['read'],
                'time.attendance' => ['read'],
                'time.leave' => ['read'],
                'time.overtime' => ['read'],
                'time.travel' => ['read'],
                'reporting.report' => ['read'],
            ],
        ];
        $actual = [];
        foreach ($permissions as $permission) {
            $operations = $permission['operations'];
            sort($operations);
            $actual[$permission['permission_key']] = $operations;
        }
        $expected = $expectedByRole[$roleCode];
        foreach ($expected as &$operations) {
            sort($operations);
        }
        unset($operations);
        ksort($expected);
        ksort($actual);
        $this->assertSame($expected, $actual, $roleCode);
    }

    private function hrUser(string $roleCode): User
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        Role::query()->create([
            'code' => $roleCode, 'name' => 'Synthetic HR boundary role', 'kind' => 'NORMAL',
            'status' => 'ACTIVE', 'purpose' => 'Synthetic Q10 authorization dimensions.', 'version' => 1,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id, 'role_code' => $roleCode, 'state' => 'ACTIVE',
            'auth_version' => 1, 'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00',
            'reason' => 'Synthetic Q10 boundary membership.',
        ]);

        return $user;
    }

    private function grantCapability(User $user, string $code): void
    {
        AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $code, 'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00', 'source_type' => 'TEST', 'purpose_code' => 'SYNTHETIC_Q10',
            ]);
    }

    private function grantPage(string $roleCode): void
    {
        RolePage::query()->create(['role_code' => $roleCode, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
    }

    private function grantUi(string $roleCode, string $operation): void
    {
        RoleUiPermission::query()->create([
            'role_code' => $roleCode, 'permission_key' => 'people.employee',
            'operation_key' => $operation, 'created_at' => $this->clock->now(),
        ]);
    }
}
