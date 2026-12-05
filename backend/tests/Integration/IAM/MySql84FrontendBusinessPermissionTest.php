<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\PasswordHasher;
use App\Modules\IAM\Services\RoleAuthorizationService;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\TestCase;

final class MySql84FrontendBusinessPermissionTest extends TestCase
{
    private const PASSWORD = 'Correct-Horse-9!';

    private const ROLE = 'V27_UI_CLOSED_LOOP_ROLE';

    private const ACTOR = 'v27-ui-closed-loop-actor';

    private const TARGET = 'v27-ui-closed-loop-target';

    protected function setUp(): void
    {
        parent::setUp();
        MySql84Environment::assertRunnerEnvironment();
        MySql84Environment::assertCompatibleServer(DB::connection()->getPdo());
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic frontend business permission closure'])
            ->assertSuccessful();
    }

    public function test_page_operation_projects_its_owner_page_without_sibling_grants(): void
    {
        $catalogVersion = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
        $today = app(Clock::class)->now()->utc()->toDateString();
        $actor = User::factory()->create([
            'username' => self::ACTOR,
            'auth_version' => 1,
            'row_version' => 1,
            'is_privileged' => true,
            'password_hash' => app(PasswordHasher::class)->hash(self::PASSWORD),
        ]);
        foreach (['iam.role.authorize', 'iam.permission.read', 'iam.user.assign-roles', 'people.employee.read'] as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => $today.' 00:00:00',
                    'valid_to' => null,
                ]);
        }

        $role = Role::query()->create([
            'code' => self::ROLE,
            'name' => '合成前端业务权限角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic closed-loop frontend permission role.',
            'expires_at' => null,
        ]);
        app(RoleAuthorizationService::class)->replace(
            self::ROLE,
            (int) $role->version,
            $catalogVersion,
            [],
            [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            (int) $actor->id,
            'synthetic frontend business permission closure',
            [[
                'permission_key' => 'people.employee',
                'operations' => ['read'],
            ]],
            true,
        );

        $target = User::factory()->create([
            'username' => self::TARGET,
            'auth_version' => 1,
            'row_version' => 1,
            'password_hash' => app(PasswordHasher::class)->hash(self::PASSWORD),
        ]);
        app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            (int) $target->row_version,
            $catalogVersion,
            [[
                'role_code' => self::ROLE,
                'parameters' => [],
                'valid_from' => $today,
                'valid_to' => null,
            ]],
            'synthetic frontend business permission closure',
            (int) $actor->id,
            Request::create('/v1/users/'.$target->id.'/role-bindings', 'PUT'),
        );
        $target->refresh();

        $client = new RealEntrypointClient($this->app);
        $targetAuth = $client->login((string) $target->username, self::PASSWORD);
        $me = $client->get('/v1/me/permissions', $targetAuth['cookie'], $targetAuth['csrf']);
        $this->assertSame(200, $me['status'], json_encode($me['body'], JSON_THROW_ON_ERROR));
        $data = (array) ($me['body']['data'] ?? []);
        $pages = array_column((array) ($data['accessible_pages'] ?? []), 'page_code');
        $accessible = array_values(array_filter(
            (array) ($data['accessible_pages'] ?? []),
            static fn (array $page): bool => ($page['page_code'] ?? null) === 'hr-employees',
        ));
        $this->assertCount(1, $accessible, json_encode($pages, JSON_THROW_ON_ERROR));
        $this->assertSame(['read'], (array) ($accessible[0]['ui_business_permissions'][0]['operations'] ?? []));
        $this->assertNotContains('leave', $pages);
        $this->assertSame([[
            'permission_key' => 'people.employee',
            'page_code' => 'hr-employees',
            'operations' => ['read'],
        ]], $data['ui_business_permissions'] ?? null);

        $roleUiRows = RoleUiPermission::query()->where('role_code', self::ROLE)->get();
        $this->assertCount(1, $roleUiRows);
        $this->assertSame('people.employee', (string) $roleUiRows->first()->permission_key);
        $this->assertSame('read', (string) $roleUiRows->first()->operation_key);

        $denied = $client->get('/v1/time/leave/requests', $targetAuth['cookie'], $targetAuth['csrf'], true);
        $this->assertContains($denied['status'], [403, 404], json_encode($denied['body'], JSON_THROW_ON_ERROR));
    }
}
