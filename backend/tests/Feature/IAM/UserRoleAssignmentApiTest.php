<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class UserRoleAssignmentApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
    }

    public function test_legacy_role_assignment_writes_are_retired_without_catalog_lock_or_writes(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor, $headers] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/users/'.$target->id.'/roles', [
                'role_code' => 'LOCK_TEST_ROLE',
                'reason' => 'Synthetic retired role assignment',
            ], $headers)
                ->assertStatus(410)
                ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.replacement', '/v1/users/{id}/role-bindings');
            $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
                'reason' => 'Synthetic retired role revocation',
            ], $headers)
                ->assertStatus(410)
                ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
        } finally {
            $lock->release();
        }

        $this->assertDatabaseCount('user_roles', 0);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
    }

    public function test_direct_authority_binding_delete_is_retired_without_writes_even_when_lock_is_busy(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor, $headers] = $this->roleManager();
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, (int) $actor->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $target = User::factory()->create(['auth_version' => 1]);
        $binding = AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'source_type' => 'MANUAL',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->deleteJson('/v1/bindings/'.$binding->id, [], $headers)
                ->assertStatus(410)
                ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
        } finally {
            $lock->release();
        }

        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $binding->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(0, UserRole::query()->where('user_id', (int) $target->id)->count());
    }

    public function test_user_list_exposes_effective_roles_instead_of_the_privileged_flag(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [, $headers] = $this->roleManager();
        $target = User::factory()->create(['is_privileged' => false, 'auth_version' => 1]);
        Role::query()->updateOrCreate(
            ['code' => 'HR_SPECIALIST'],
            ['name' => '人事专员', 'purpose' => '维护员工档案。', 'kind' => 'NORMAL', 'status' => 'ACTIVE'],
        );
        $this->assign($target, 'HR_SPECIALIST', null);

        $response = $this->getJson('/v1/users?page=1&page_size=20', $headers)->assertOk();
        $items = $this->itemsById($response->json('data.items'));

        $this->assertSame('HR_SPECIALIST', $items[(int) $target->id]['roles'][0]['role_code']);
        $this->assertSame('人事专员', $items[(int) $target->id]['roles'][0]['role_name']);
        $this->assertSame('2026-01-01', $items[(int) $target->id]['roles'][0]['valid_from']);
        $this->assertNull($items[(int) $target->id]['roles'][0]['valid_to']);
        $this->assertFalse((bool) $items[(int) $target->id]['is_privileged']);
    }

    public function test_legacy_role_revocation_is_retired_and_preserves_the_binding(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        [, $headers] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);
        $userRole = $this->assign($target, 'HR_SPECIALIST');
        $beforeAudit = DB::table('auth_events')->count();

        $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
            'reason' => 'Synthetic retired revocation',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseHas('user_roles', [
            'id' => (int) $userRole->id,
            'user_id' => (int) $target->id,
            'role_code' => 'HR_SPECIALIST',
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($beforeAudit, DB::table('auth_events')->count());
    }

    public function test_overlapping_capabilities_across_two_roles_keep_both_source_bindings(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        [$actor, $headers] = $this->roleManager();
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [
                [
                    'role_code' => 'AUDITOR',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
                [
                    'role_code' => 'TRAINING_ADMIN',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
            ],
            'reason' => 'Synthetic overlapping role replacement',
        ], $headers)->assertOk();

        $version = (int) $target->fresh()->auth_version;
        $bindings = AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', 'org.tree.read')
            ->where('anchor_type', 'COMPANY')
            ->where('auth_version', $version)
            ->get();

        $this->assertCount(2, $bindings);
        $this->assertCount(2, $bindings->pluck('source_binding_key')->unique());
        $this->assertNotContains('', $bindings->pluck('source_binding_key')->all());
    }

    public function test_revoking_a_role_the_user_does_not_hold_is_retired_too(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [, $headers] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);

        $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
            'reason' => 'Synthetic retired revocation',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->assertDatabaseCount('user_roles', 0);
    }

    /**
     * @param  list<array<string, mixed>>  $items
     * @return array<int, array<string, mixed>>
     */
    private function itemsById(array $items): array
    {
        $byId = [];
        foreach ($items as $item) {
            $byId[(int) $item['id']] = $item;
        }

        return $byId;
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function roleManager(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        foreach (['iam.role.manage', 'iam.user.read'] as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    private function assign(User $target, string $roleCode, ?string $validTo = '2027-01-01 00:00:00'): UserRole
    {
        return UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => $validTo,
            'granted_by' => 10,
            'reason' => 'Synthetic assignment',
            'auth_version' => (int) $target->auth_version,
            'created_at' => now(),
        ]);
    }

    private function publishedCatalogVersion(): int
    {
        return (int) IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version');
    }
}
