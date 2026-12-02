<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\Cache;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class UserRoleAssignmentApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
    }

    public function test_legacy_role_assignment_mutations_wait_for_the_catalog_lock_before_sql_transactions(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        [$actor, $headers] = $this->roleManager();
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, (int) $actor->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create(['capability_code' => CapabilityWildcard::WILDCARD, 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        Role::query()->create(['code' => 'LOCK_TEST_ROLE', 'name' => 'Lock test role', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic lock ordering role', 'expires_at' => null]);
        RoleCapability::query()->create(['role_code' => 'LOCK_TEST_ROLE', 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY', 'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL']);
        $target = User::factory()->create(['auth_version' => 1]);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/users/'.$target->id.'/roles', [
                'role_code' => 'LOCK_TEST_ROLE',
                'reason' => 'Synthetic lock-order check',
            ], $headers)
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertDatabaseCount('user_roles', 0);
            $this->assign($target, 'HR_SPECIALIST');
            $userManage = AuthorityBinding::factory()->forPrincipal((int) $actor->id, (int) $actor->auth_version)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create(['capability_code' => 'iam.user.manage', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);

            $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
                'reason' => 'Synthetic lock-order check',
            ], $headers)
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertSame('ACTIVE', (string) UserRole::query()->where('user_id', (int) $target->id)->where('role_code', 'HR_SPECIALIST')->firstOrFail()->state);
        } finally {
            $lock->release();
        }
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
        $this->assign($target, 'HR_SPECIALIST');

        $response = $this->getJson('/v1/users?page=1&page_size=20', $headers)->assertOk();
        $items = $this->itemsById($response->json('data.items'));

        $this->assertSame('HR_SPECIALIST', $items[(int) $target->id]['roles'][0]['role_code']);
        $this->assertFalse((bool) $items[(int) $target->id]['is_privileged']);
    }

    public function test_revoking_a_role_deletes_its_bundle_replays_the_snapshot_and_revokes_sessions(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        [, $headers] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);
        $userRole = $this->assign($target, 'HR_SPECIALIST');
        $this->grant($target, 'iam.user.read', 'ROLE_HR_SPECIALIST', (string) $userRole->binding_key);

        $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
            'reason' => 'Synthetic revocation',
        ], $headers)->assertOk()->assertJsonPath('data.revoked', true);

        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id, 'role_code' => 'HR_SPECIALIST']);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $target->id,
            'purpose_code' => 'ROLE_HR_SPECIALIST',
            'auth_version' => 1,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $target->id,
            'purpose_code' => 'ROLE_HR_SPECIALIST',
            'auth_version' => 2,
        ]);
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertSame(1, \Illuminate\Support\Facades\DB::table('auth_events')
            ->where('event_type', 'role.revoked')
            ->count());
    }

    public function test_overlapping_capabilities_across_two_roles_keep_both_source_bindings(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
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
        $target = User::factory()->create(['auth_version' => 1]);

        $this->postJson('/v1/users/'.$target->id.'/roles', [
            'role_code' => 'AUDITOR',
            'reason' => 'Synthetic first role assignment',
        ], $headers)->assertCreated();

        $this->postJson('/v1/users/'.$target->id.'/roles', [
            'role_code' => 'TRAINING_ADMIN',
            'reason' => 'Synthetic overlapping role assignment',
        ], $headers)->assertCreated();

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

    public function test_revoking_a_role_the_user_does_not_hold_is_not_found(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [, $headers] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);

        $this->deleteJson('/v1/users/'.$target->id.'/roles/HR_SPECIALIST', [
            'reason' => 'Synthetic revocation',
        ], $headers)->assertNotFound();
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

    private function assign(User $target, string $roleCode): UserRole
    {
        return UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => 10,
            'reason' => 'Synthetic assignment',
            'auth_version' => (int) $target->auth_version,
            'created_at' => now(),
        ]);
    }

    private function grant(User $target, string $capability, string $purpose, string $sourceBindingKey): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'source_type' => 'ROLE',
                'source_binding_key' => $sourceBindingKey,
                'purpose_code' => $purpose,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }
}
