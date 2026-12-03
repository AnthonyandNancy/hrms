<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class MePermissionsPageGrantTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-23T09:00:00Z'));
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic page grant baseline'])
            ->assertExitCode(0);
    }

    public function test_only_pages_granted_to_an_effective_role_are_visible(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->grant($user, 'people.employee.read');
        $this->role($user, 'HR_ADMIN');
        RolePage::query()->create(['role_code' => 'HR_ADMIN', 'page_code' => 'employee-detail', 'created_at' => now()]);

        $data = $this->permissions($user);
        $pages = $data['pages'];
        $detail = $this->pageByCode($pages, 'employee-detail');
        $compiled = app(RegisteredResourceCatalog::class)->find('employee-detail');

        $this->assertNotNull($compiled);
        $this->assertSame($pages, $data['accessible_pages']);
        $this->assertContains('/hr/employees/:id', array_column($pages, 'path'));
        $this->assertNotContains('/hr/employees', array_column($pages, 'path'));
        $this->assertSame($compiled['required_apis'], $detail['required_apis']);
        $this->assertContains('GET /v1/employees/{employment_id}', $detail['required_apis']);
        $this->assertContains('POST /v1/employments/{employment_id}/assignments', $detail['required_apis']);
        $this->assertSame('员工档案', $detail['menu_group']);
    }

    public function test_a_page_grant_without_its_required_capability_is_not_visible(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->role($user, 'HR_ADMIN');
        RolePage::query()->create(['role_code' => 'HR_ADMIN', 'page_code' => 'hr-employees', 'created_at' => now()]);

        $nonPublic = array_values(array_filter(
            $this->permissions($user)['pages'],
            static fn (array $page): bool => $page['required_capability'] !== 'public',
        ));
        $this->assertSame([], $nonPublic);
    }

    public function test_me_role_list_exposes_each_current_role_once(): void
    {
        $user = User::factory()->create(['auth_version' => 2]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'HR_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'reason' => 'TEST',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        $this->role($user, 'HR_ADMIN');
        $this->role($user, 'EMPLOYEE');

        $this->actAs($user);
        $roles = $this->getJson('/v1/me')->assertOk()->json('data.roles');

        $this->assertSame(['EMPLOYEE', 'HR_ADMIN'], $roles);
    }

    public function test_an_expired_role_grant_does_not_authorize_a_page(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->grant($user, 'people.employee.read');
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'HR_ADMIN',
            'valid_from' => '2025-01-01 00:00:00',
            'valid_to' => '2025-12-31 00:00:00',
            'reason' => 'TEST',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        RolePage::query()->create(['role_code' => 'HR_ADMIN', 'page_code' => 'hr-employees', 'created_at' => now()]);

        $nonPublic = array_values(array_filter(
            $this->permissions($user)['pages'],
            static fn (array $page): bool => $page['required_capability'] !== 'public',
        ));
        $this->assertSame([], $nonPublic);
    }

    /**
     * @param  list<array<string, mixed>>  $pages
     * @return array<string, mixed>
     */
    private function pageByCode(array $pages, string $pageCode): array
    {
        foreach ($pages as $page) {
            if (($page['page_code'] ?? null) === $pageCode) {
                return $page;
            }
        }

        $this->fail("Page {$pageCode} is absent from the projection.");
    }

    /**
     * @return array<string, mixed>
     */
    private function permissions(User $user): array
    {
        $this->actAs($user);

        return $this->getJson('/v1/me/permissions')->assertOk()->json('data');
    }

    private function actAs(User $user): void
    {
        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: 1,
            authVersion: (int) $user->auth_version,
            privileged: false,
            mfa: true,
            sessionId: 'synthetic-session',
        );
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
    }

    private function role(User $user, string $roleCode): void
    {
        Role::query()->firstOrCreate(
            ['code' => $roleCode],
            [
                'name' => 'Synthetic '.$roleCode.' role',
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'purpose' => 'Synthetic page grant role.',
                'expires_at' => null,
            ],
        );

        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'reason' => 'TEST',
            'auth_version' => (int) $user->auth_version,
            'created_at' => now(),
        ]);
    }

    private function grant(User $user, string $capability): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }
}
