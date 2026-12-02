<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Cache;
use Tests\Support\AuthenticatesRequests;

/**
 * Reachable legacy IAM routes must not bypass the Step 6 actor ceiling or the
 * last usable SUPER_ADMIN invariant. These tests use real HTTP routes and real
 * database projections rather than direct service calls.
 */
final class V27LegacyIamBoundaryTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_user_status_update_waits_for_catalog_lock_before_sql_transaction(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.user.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $target = User::factory()->create(['status' => User::STATUS_DISABLED, 'auth_version' => 1]);
        $headers = $this->loginHeaders($actor);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->patchJson('/v1/users/'.$target->id, ['status' => User::STATUS_ACTIVE, 'reason' => 'Synthetic lock order check'], $headers)
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertSame(User::STATUS_DISABLED, $target->fresh()->status);
            $this->assertSame(1, (int) $target->fresh()->auth_version);
        } finally {
            $lock->release();
        }
    }

    public function test_last_super_admin_cannot_be_revoked_through_the_user_role_route(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $target = $this->usableSuperAdmin('synthetic.last.super');
        $headers = $this->loginHeaders($target);

        $this->deleteJson('/v1/users/'.$target->id.'/roles/SUPER_ADMIN', [
            'reason' => 'Synthetic final super-admin self-revocation attempt.',
        ], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'LAST_ENABLED_ADMIN_PROTECTED');

        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => 'SUPER_ADMIN',
            'state' => 'ACTIVE',
        ]);
        $this->assertSame(1, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', CapabilityWildcard::WILDCARD)
            ->count());
    }

    public function test_legacy_role_write_routes_enforce_actor_anchor_scope(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->organization->knownUnits[7] = true;
        $this->organization->knownUnits[8] = true;
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            [CapabilityWildcard::WILDCARD, AnchorType::ORG_UNIT, 7, FieldProfile::P3_RESTRICTED],
        ]);
        $headers = $this->loginHeaders($actor);

        $this->postJson('/v1/roles', [
            'code' => 'OUT_OF_SCOPE_ROLE',
            'name' => 'Out of scope role',
            'purpose' => 'Synthetic role proving the actor anchor ceiling.',
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 8,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
        ], ['Idempotency-Key' => 'legacy-role-out-of-scope'] + $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $this->postJson('/v1/roles', [
            'code' => 'IN_SCOPE_ROLE',
            'name' => 'In scope role',
            'purpose' => 'Synthetic role inside the actor anchor ceiling.',
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 7,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
        ], ['Idempotency-Key' => 'legacy-role-in-scope'] + $headers)
            ->assertCreated();

        $source = $this->ordinaryRole('COPY_OUT_OF_SCOPE');
        $this->roleCapability(
            $source->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            8,
        );

        $this->postJson('/v1/roles/'.$source->code.'/copy', [
            'code' => 'COPY_OUT_OF_SCOPE_NEW',
            'name' => 'Out of scope copy',
            'purpose' => 'Synthetic copy must not exceed the actor anchor.',
        ], ['Idempotency-Key' => 'legacy-role-copy-out-of-scope'] + $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $targetRole = $this->ordinaryRole('CAPABILITY_OUT_OF_SCOPE');
        $this->roleCapability(
            $targetRole->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            7,
        );

        $this->putJson('/v1/roles/'.$targetRole->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 8,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic out-of-scope atomic role save.',
        ], ['Idempotency-Key' => 'legacy-role-auth-out-of-scope'] + $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $this->assertDatabaseMissing('roles', ['code' => 'OUT_OF_SCOPE_ROLE']);
        $this->assertDatabaseMissing('roles', ['code' => 'COPY_OUT_OF_SCOPE_NEW']);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $targetRole->code,
            'capability_code' => 'people.employee.read',
            'anchor_id' => 7,
        ]);
    }

    public function test_direct_binding_create_enforces_anchor_identity_and_validity(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->organization->knownUnits[7] = true;
        $this->organization->knownUnits[8] = true;
        $actor = $this->actorWithBindings([
            ['iam.binding.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            [CapabilityWildcard::WILDCARD, AnchorType::ORG_UNIT, 7, FieldProfile::P3_RESTRICTED],
        ], validTo: '2026-12-31 00:00:00');
        $target = User::factory()->create(['auth_version' => 1]);
        $headers = $this->loginHeaders($actor);

        $payload = [
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 8,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'OUT_OF_SCOPE_BINDING',
        ];

        $this->postJson('/v1/users/'.$target->id.'/bindings', $payload, $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $payload['anchor_id'] = 7;
        $payload['valid_from'] = '2026-02-01';
        $payload['valid_to'] = '2027-01-01';

        $this->postJson('/v1/users/'.$target->id.'/bindings', $payload, $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('purpose_code', 'OUT_OF_SCOPE_BINDING')
            ->count());

        $foreignBinding = AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::ORG_UNIT, 8, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'source_type' => 'MANUAL',
                'purpose_code' => 'FOREIGN_SCOPE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2026-12-31 00:00:00',
            ]);

        $this->deleteJson('/v1/bindings/'.$foreignBinding->id, [], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $foreignBinding->id]);
    }

    public function test_direct_role_derived_binding_delete_cannot_remove_last_super_admin(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.binding.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $target = $this->usableSuperAdmin('synthetic.binding.super');
        $headers = $this->loginHeaders($actor);
        $binding = AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', CapabilityWildcard::WILDCARD)
            ->sole();
        $this->assertTrue(app(\App\Modules\IAM\Services\AdminProtectionGuard::class)->isSuperAdmin((int) $target->id));

        $this->deleteJson('/v1/bindings/'.$binding->id, [], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'LAST_ENABLED_ADMIN_PROTECTED');

        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $binding->id]);
    }

    public function test_user_role_assignment_materializes_two_binding_parameters_and_rejects_out_of_scope_unit(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->organization->knownUnits[10] = true;
        $this->organization->knownUnits[11] = true;
        $this->organization->knownUnits[99] = true;
        $this->organization->descendants[10] = [10, 11];
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            [CapabilityWildcard::WILDCARD, AnchorType::ORG_SUBTREE, 10, FieldProfile::P3_RESTRICTED],
        ], validTo: '2026-12-31 00:00:00');
        $role = $this->ordinaryRole('TWO_PARAMETER_ROLE');
        $this->roleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            null,
            'BINDING',
            'org_unit',
        );
        $this->roleCapability(
            $role->code,
            'org.unit.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            null,
            'BINDING',
            'org_unit_secondary',
        );
        $headers = $this->loginHeaders($actor);
        $target = User::factory()->create(['auth_version' => 1]);

        $this->postJson('/v1/users/'.$target->id.'/roles', [
            'role_code' => $role->code,
            'reason' => 'Synthetic two-anchor assignment.',
            'valid_from' => '2026-11-23',
            'valid_to' => '2026-12-15',
            'binding_anchors' => [
                'org_unit' => 10,
                'org_unit_secondary' => 11,
            ],
        ], $headers)->assertCreated();

        $userRole = UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('role_code', $role->code)
            ->where('auth_version', 2)
            ->sole();
        $this->assertSame(2, UserRoleAnchor::query()
            ->where('user_role_id', (int) $userRole->id)
            ->count());
        $this->assertSame(2, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->where('source_binding_key', (string) $userRole->binding_key)
            ->count());
        $this->assertEqualsCanonicalizing([10, 11], AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->pluck('anchor_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all());

        $outOfScope = User::factory()->create(['auth_version' => 1]);

        $this->postJson('/v1/users/'.$outOfScope->id.'/roles', [
            'role_code' => $role->code,
            'reason' => 'Synthetic out-of-scope assignment.',
            'valid_from' => '2026-11-23',
            'valid_to' => '2026-12-15',
            'binding_anchors' => [
                'org_unit' => 10,
                'org_unit_secondary' => 99,
            ],
        ], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $overlong = User::factory()->create(['auth_version' => 1]);
        $this->postJson('/v1/users/'.$overlong->id.'/roles', [
            'role_code' => $role->code,
            'reason' => 'Synthetic validity escalation.',
            'valid_from' => '2026-11-23',
            'valid_to' => '2027-01-01',
            'binding_anchors' => [
                'org_unit' => 10,
                'org_unit_secondary' => 11,
            ],
        ], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        foreach ([$outOfScope, $overlong] as $rejectedTarget) {
            $this->assertDatabaseMissing('user_roles', [
                'user_id' => (int) $rejectedTarget->id,
                'role_code' => $role->code,
            ]);
            $this->assertSame(0, AuthorityBinding::query()
                ->where('principal_id', (int) $rejectedTarget->id)
                ->where('source_type', 'ROLE')
                ->count());
        }
    }

    public function test_reactivating_a_disabled_user_rematerializes_role_authority_before_returning(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.user.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $role = $this->ordinaryRole('REACTIVATE_ROLE');
        $this->roleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::COMPANY,
            FieldProfile::P1_INTERNAL,
        );
        $target = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_DISABLED,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic reactivation fixture.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);
        $headers = $this->loginHeaders($actor);

        $this->patchJson('/v1/users/'.$target->id, [
            'status' => User::STATUS_ACTIVE,
            'reason' => 'Synthetic reactivation.',
        ], $headers)->assertOk();

        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $target->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'auth_version' => 2,
        ]);
    }

    public function test_non_last_super_admin_cannot_be_revoked_by_an_ordinary_role_manager(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $firstTarget = $this->usableSuperAdmin('synthetic.super.first');
        $secondTarget = $this->usableSuperAdmin('synthetic.super.second');
        $headers = $this->loginHeaders($actor);

        $this->deleteJson('/v1/users/'.$firstTarget->id.'/roles/SUPER_ADMIN', [
            'reason' => 'Synthetic non-last super-admin revocation attempt.',
        ], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'SUPER_ADMIN_GRANT_FORBIDDEN');

        $this->assertSame(2, UserRole::query()
            ->whereIn('user_id', [(int) $firstTarget->id, (int) $secondTarget->id])
            ->where('role_code', 'SUPER_ADMIN')
            ->where('state', 'ACTIVE')
            ->count());
    }

    public function test_assignment_revalidates_a_role_grant_changed_after_preflight(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->organization->knownUnits[7] = true;
        $this->organization->knownUnits[8] = true;
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            [CapabilityWildcard::WILDCARD, AnchorType::ORG_UNIT, 7, FieldProfile::P3_RESTRICTED],
        ]);
        $role = $this->ordinaryRole('TOCTOU_ROLE');
        $this->roleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            null,
            'BINDING',
            'org_unit',
        );
        $headers = $this->loginHeaders($actor);
        $target = User::factory()->create(['auth_version' => 1]);

        $this->app->instance(
            \App\Modules\IAM\Services\RoleAssignmentRevalidationHook::class,
            new class($role->code) extends \App\Modules\IAM\Services\RoleAssignmentRevalidationHook
            {
                public function __construct(private readonly string $roleCode) {}

                public function afterPreflight(): void
                {
                    RoleCapability::query()
                        ->where('role_code', $this->roleCode)
                        ->update([
                            'anchor_mode' => 'FIXED',
                            'anchor_id' => 8,
                            'anchor_key' => '8',
                        ]);
                }
            },
        );

        $this->postJson('/v1/users/'.$target->id.'/roles', [
            'role_code' => $role->code,
            'reason' => 'Synthetic TOCTOU assignment.',
            'binding_anchors' => ['org_unit' => 7],
        ], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $this->assertDatabaseMissing('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => $role->code,
        ]);
        $this->assertDatabaseMissing('user_role_anchors', [
            'parameter_key' => 'org_unit',
        ]);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('source_type', 'ROLE')
            ->count());
    }

    public function test_manual_binding_uses_stable_source_key_and_preserves_history(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.binding.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            ['people.employee.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE],
        ]);
        $target = User::factory()->create(['auth_version' => 1]);
        $headers = $this->loginHeaders($actor);

        $response = $this->postJson('/v1/users/'.$target->id.'/bindings', [
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'MANUAL_SOURCE_KEY',
            'valid_from' => '2026-11-23',
            'valid_to' => '2026-12-31',
        ], $headers)->assertCreated();

        $createdId = (int) $response->json('data.id');
        $created = AuthorityBinding::query()->whereKey($createdId)->sole();
        $this->assertSame(26, strlen((string) $created->source_binding_key));
        $this->assertSame(2, (int) $target->fresh()->auth_version);

        $historical = AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', 'people.employee.read')
            ->where('auth_version', 1)
            ->sole();

        $this->deleteJson('/v1/bindings/'.$historical->id, [], $headers)
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'BINDING_NOT_CURRENT');
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $historical->id]);

        $this->deleteJson('/v1/bindings/'.$createdId, [], $headers)
            ->assertOk()
            ->assertJsonPath('data.revoked', true);
        $this->assertDatabaseMissing('authority_bindings', ['id' => $createdId]);
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $historical->id]);
    }

    /**
     * @param  list<array{0: string, 1: AnchorType, 2: int|null, 3: FieldProfile}>  $bindings
     */
    private function actorWithBindings(array $bindings, string $validTo = '2030-01-01 00:00:00'): User
    {
        $actor = User::factory()->create(['auth_version' => 1]);

        foreach ($bindings as [$capability, $anchor, $anchorId, $profile]) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor($anchor, $anchorId, $profile)
                ->create([
                    'capability_code' => $capability,
                    'source_type' => 'MANUAL',
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => $validTo,
                ]);
        }

        return $actor;
    }

    /**
     * @return array<string, string>
     */
    private function loginHeaders(User $actor): array
    {
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return ['X-CSRF-Token' => $auth['csrf']];
    }

    private function usableSuperAdmin(string $username): User
    {
        $role = Role::query()->firstOrCreate(
            ['code' => 'SUPER_ADMIN'],
            [
                'name' => 'Super administrator',
                'kind' => 'PROTECTED',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => null,
                'purpose' => 'Synthetic protected super administrator.',
                'expires_at' => null,
            ],
        );
        $role->forceFill(['kind' => 'PROTECTED', 'status' => 'ACTIVE'])->save();

        if (! RoleCapability::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->where('capability_code', CapabilityWildcard::WILDCARD)
            ->where('anchor_type', AnchorType::COMPANY->value)
            ->exists()) {
            $this->roleCapability(
                'SUPER_ADMIN',
                CapabilityWildcard::WILDCARD,
                AnchorType::COMPANY,
                FieldProfile::P3_RESTRICTED,
            );
        }

        $user = User::factory()->create([
            'username' => $username,
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'SUPER_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic protected super administrator.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $userRole->binding_key,
                'purpose_code' => 'ROLE_SUPER_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        return $user;
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    private function ordinaryRole(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic ordinary role for security boundary tests.',
            'expires_at' => '2029-12-31 00:00:00',
        ]);
    }

    private function roleCapability(
        string $roleCode,
        string $capability,
        AnchorType $anchor,
        FieldProfile $profile,
        ?int $anchorId = null,
        string $anchorMode = 'FIXED',
        ?string $anchorKey = null,
    ): RoleCapability {
        return RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => $anchor->value,
            'anchor_mode' => $anchorMode,
            'anchor_key' => $anchorKey ?? ($anchorId === null ? '0' : (string) $anchorId),
            'anchor_id' => $anchorId,
            'field_profile' => $profile->value,
        ]);
    }
}
