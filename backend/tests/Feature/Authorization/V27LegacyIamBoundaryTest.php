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

    public function test_user_disable_waits_for_catalog_lock_before_sql_transaction(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.user.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            ['iam.user.disable', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $target = User::factory()->create(['status' => User::STATUS_ACTIVE, 'auth_version' => 1]);
        $headers = $this->loginHeaders($actor);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/users/'.$target->id.'/disable', ['reason' => 'Synthetic lock order check'], $headers)
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertSame(User::STATUS_ACTIVE, $target->fresh()->status);
            $this->assertSame(1, (int) $target->fresh()->auth_version);
        } finally {
            $lock->release();
        }
    }

    public function test_legacy_user_role_revocation_is_retired_and_preserves_super_admin(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $target = $this->usableSuperAdmin('synthetic.last.super');
        $headers = $this->loginHeaders($target);
        $before = UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->sole()
            ->toArray();

        $this->deleteJson('/v1/users/'.$target->id.'/roles/SUPER_ADMIN', [
            'reason' => 'Synthetic final super-admin self-revocation attempt.',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertSame($before, UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->sole()
            ->toArray());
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
            ['iam.role.create', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            ['iam.role.copy', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            ['iam.role.authorize', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE],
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
            'ui_permissions' => [],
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

    public function test_direct_binding_writes_are_retired_and_preserve_authority(): void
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

        foreach ([$payload, [...$payload, 'anchor_id' => 7, 'valid_from' => '2026-02-01', 'valid_to' => '2027-01-01']] as $attempt) {
            $this->postJson('/v1/users/'.$target->id.'/bindings', $attempt, $headers)
                ->assertStatus(410)
                ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
        }

        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('purpose_code', 'OUT_OF_SCOPE_BINDING')
            ->count());
        $this->assertSame(1, (int) $target->fresh()->auth_version);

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
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $foreignBinding->id]);
        $this->getJson('/v1/users/'.$target->id.'/bindings', $headers)
            ->assertOk()
            ->assertJsonPath('data.bindings.0.id', (int) $foreignBinding->id);
    }

    public function test_retired_direct_binding_delete_preserves_last_super_admin_authority(): void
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
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $binding->id]);
        $this->assertTrue(app(\App\Modules\IAM\Services\AdminProtectionGuard::class)->isSuperAdmin((int) $target->id));
    }

    public function test_canonical_role_binding_replacement_materializes_two_parameters_and_rejects_out_of_scope_unit(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->organization->knownUnits[10] = true;
        $this->organization->knownUnits[11] = true;
        $this->organization->knownUnits[99] = true;
        $this->organization->descendants[10] = [10, 11];
        $actor = $this->actorWithBindings([
            ['iam.user.assign-roles', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE],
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
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $catalogVersion = $this->catalogVersion();
        $binding = fn (array $parameters, string $validTo = '2026-12-15'): array => [
            'role_code' => $role->code,
            'parameters' => $parameters,
            'valid_from' => '2026-11-23',
            'valid_to' => $validTo,
        ];

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'reason' => 'Synthetic canonical two-anchor assignment.',
            'bindings' => [$binding([
                ['key' => 'org_unit', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 10],
                ['key' => 'org_unit_secondary', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 11],
            ])],
        ], $headers)->assertOk();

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

        $outOfScope = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->putJson('/v1/users/'.$outOfScope->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'reason' => 'Synthetic out-of-scope canonical assignment.',
            'bindings' => [$binding([
                ['key' => 'org_unit', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 10],
                ['key' => 'org_unit_secondary', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 99],
            ])],
        ], $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $overlong = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->putJson('/v1/users/'.$overlong->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'reason' => 'Synthetic validity escalation through canonical assignment.',
            'bindings' => [$binding([
                ['key' => 'org_unit', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 10],
                ['key' => 'org_unit_secondary', 'anchor_type' => AnchorType::ORG_UNIT->value, 'anchor_id' => 11],
            ], '2027-01-01')],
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
            ['iam.user.update', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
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

        $this->postJson('/v1/users/'.$target->id.'/enable', [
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

    public function test_legacy_super_admin_revocation_is_retired_for_ordinary_role_manager(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
        ]);
        $firstTarget = $this->usableSuperAdmin('synthetic.super.first');
        $secondTarget = $this->usableSuperAdmin('synthetic.super.second');
        $headers = $this->loginHeaders($actor);
        $before = UserRole::query()
            ->whereIn('user_id', [(int) $firstTarget->id, (int) $secondTarget->id])
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('id')
            ->get()
            ->toArray();

        $this->deleteJson('/v1/users/'.$firstTarget->id.'/roles/SUPER_ADMIN', [
            'reason' => 'Synthetic retired non-last super-admin revocation attempt.',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertSame($before, UserRole::query()
            ->whereIn('user_id', [(int) $firstTarget->id, (int) $secondTarget->id])
            ->where('role_code', 'SUPER_ADMIN')
            ->orderBy('id')
            ->get()
            ->toArray());
    }

    public function test_retired_role_assignment_route_does_not_write_or_revalidate(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $organization = $this->organization;
        $organization->knownUnits[7] = true;
        $actor = $this->actorWithBindings([
            ['iam.role.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            [CapabilityWildcard::WILDCARD, AnchorType::ORG_UNIT, 7, FieldProfile::P3_RESTRICTED],
        ]);
        $role = $this->ordinaryRole('RETIRED_TOCTOU_ROLE');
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

        $this->postJson('/v1/users/'.$target->id.'/roles', [
            'role_code' => $role->code,
            'reason' => 'Synthetic retired assignment.',
            'binding_anchors' => ['org_unit' => 7],
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseMissing('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => $role->code,
        ]);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('source_type', 'ROLE')
            ->count());
        $this->assertSame(1, (int) $target->fresh()->auth_version);
    }

    public function test_retired_manual_binding_writes_preserve_existing_history(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actorWithBindings([
            ['iam.binding.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL],
            ['people.employee.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE],
        ]);
        $target = User::factory()->create(['auth_version' => 1]);
        $headers = $this->loginHeaders($actor);
        $historical = AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'people.employee.read',
                'source_type' => 'MANUAL',
                'purpose_code' => 'SYNTHETIC_HISTORY',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2026-06-01 00:00:00',
            ]);

        $this->postJson('/v1/users/'.$target->id.'/bindings', [
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'MANUAL_SOURCE_KEY',
            'valid_from' => '2026-11-23',
            'valid_to' => '2026-12-31',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');
        $this->deleteJson('/v1/bindings/'.$historical->id, [], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $historical->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('purpose_code', 'MANUAL_SOURCE_KEY')
            ->count());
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
