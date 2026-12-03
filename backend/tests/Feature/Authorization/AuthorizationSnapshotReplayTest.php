<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Carbon\CarbonImmutable;
use Tests\Support\AuthenticatesRequests;

/**
 * Snapshot replay is a projection, not a row copy. Only direct bindings and
 * effective user-role assignments move forward; ROLE authority is regenerated
 * from current role definitions by RoleAuthorityPlanner.
 */
final class AuthorizationSnapshotReplayTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_password_change_does_not_revoke_existing_capability_bindings(): void
    {
        $this->freeze();
        $user = $this->userWithSessionCapability();
        $auth = $this->loginAs($user);

        $this->withHeader('X-CSRF-Token', $auth['csrf'])
            ->postJson('/v1/auth/password', [
                'current_password' => 'Correct-Horse-9!',
                'new_password' => 'New-Correct-Horse-10!',
            ])
            ->assertOk();

        $this->assertSame(1, (int) $user->fresh()->auth_version);
        $this->assertSame(1, AuthorityBinding::query()->where('principal_id', $user->id)->count());

        $second = $this->loginAs($user, 'New-Correct-Horse-10!');

        $this->withHeader('X-CSRF-Token', $second['csrf'])
            ->getJson('/v1/me/capabilities')
            ->assertOk()
            ->assertJsonFragment(['capability' => 'iam.session.manage']);
    }

    public function test_logout_all_does_not_change_the_authorization_generation(): void
    {
        $this->freeze();
        $user = $this->userWithSessionCapability();
        $auth = $this->loginAs($user);

        $this->withHeader('X-CSRF-Token', $auth['csrf'])
            ->postJson('/v1/auth/logout-all')
            ->assertOk();

        $this->assertSame(1, (int) $user->fresh()->auth_version);
    }

    public function test_replay_copies_direct_bindings_and_regenerates_role_authority(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('HR_SPECIALIST');
        $this->grant($role->code, 'people.employee.read', AnchorType::COMPANY);
        $userRole = $this->assignRole($user, $role);
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'org_unit',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 77,
            'anchor_key' => '77',
        ]);
        $direct = AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::SELF, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'iam.session.manage',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'TEST',
                'source_binding_key' => 'DIRECT-SNAPSHOT-SOURCE',
            ]);

        $newVersion = app(\App\Shared\Authorization\AuthorizationSnapshot::class)
            ->replay($user->fresh(), 'test.replay');

        $this->assertSame(2, $newVersion);
        $this->assertSame(2, (int) $user->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'id' => (int) $direct->id,
            'auth_version' => 1,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'iam.session.manage',
            'source_type' => 'TEST',
            'source_binding_key' => 'DIRECT-SNAPSHOT-SOURCE',
            'auth_version' => 2,
        ]);
        $replayedRole = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', 'HR_SPECIALIST')
            ->where('auth_version', 2)
            ->sole();
        $this->assertSame((string) $userRole->binding_key, (string) $replayedRole->binding_key);
        $this->assertDatabaseHas('user_role_anchors', [
            'user_role_id' => (int) $replayedRole->id,
            'parameter_key' => 'org_unit',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 77,
            'anchor_key' => '77',
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 2,
        ]);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'authorization.snapshot.replayed',
            'aggregate_id' => (string) $user->id,
        ]);
    }

    public function test_replay_replaces_stale_nonempty_role_rows_with_current_grants(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('STALE_SOURCE_ROLE');
        $this->grant($role->code, 'people.employee.read', AnchorType::COMPANY);
        $userRole = $this->assignRole($user, $role);
        $this->roleBinding(
            $user,
            $userRole,
            'org.unit.read',
            AnchorType::COMPANY,
            (string) $userRole->binding_key,
        );

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.stale-nonempty');

        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->get();
        $this->assertCount(1, $rows);
        $this->assertSame('people.employee.read', (string) $rows->first()->capability_code);
        $this->assertSame((string) $userRole->binding_key, (string) $rows->first()->source_binding_key);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'org.unit.read',
            'auth_version' => 2,
        ]);
    }

    public function test_stale_legacy_empty_source_row_does_not_remove_the_current_grant(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('CURRENT_GRANT_ROLE');
        $this->grant($role->code, 'people.employee.read', AnchorType::COMPANY);
        $userRole = $this->assignRole($user, $role);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'org.unit.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_'.$role->code,
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.stale-empty');

        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 2,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'org.unit.read',
            'auth_version' => 2,
        ]);
    }

    public function test_replay_never_copies_a_role_row_without_a_current_grant(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('NO_CURRENT_GRANT_ROLE');
        $userRole = $this->assignRole($user, $role);
        $this->roleBinding(
            $user,
            $userRole,
            'people.employee.read',
            AnchorType::COMPANY,
            (string) $userRole->binding_key,
        );

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.no-blind-copy');

        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->count());
    }

    public function test_replay_clamps_to_the_short_user_role_window_and_drops_expired_assignments(): void
    {
        $this->freeze();

        $current = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('WINDOW_ROLE', expiresAt: '2027-10-15 00:00:00');
        $this->grant($role->code, 'people.employee.read', AnchorType::COMPANY);
        $this->assignRole($current, $role, validTo: '2027-03-31 00:00:00');

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($current->fresh(), 'test.window-clamp');

        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $current->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'auth_version' => 2,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-03-31 00:00:00',
        ]);

        $expired = User::factory()->create(['auth_version' => 1]);
        $this->assignRole($expired, $role, validTo: '2025-12-31 00:00:00');

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($expired->fresh(), 'test.expired-window');

        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $expired->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->count());
        $this->assertSame(0, UserRole::query()
            ->where('user_id', (int) $expired->id)
            ->where('auth_version', 2)
            ->count());
    }

    public function test_replay_does_not_generate_role_authority_when_the_role_is_inactive(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole('DRAFT_ROLE', status: 'DRAFT');
        $this->grant($role->code, 'people.employee.read', AnchorType::COMPANY);
        $this->assignRole($user, $role);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.inactive-role');

        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->count());
        $this->assertSame(0, UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('auth_version', 2)
            ->count());
    }

    public function test_malformed_ordinary_wildcard_is_ignored_even_with_a_valid_protected_assignment(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        $ordinary = $this->createRole('ORDINARY_WILDCARD_ROLE');
        $protected = $this->createRole('SUPER_ADMIN', kind: 'PROTECTED', expiresAt: null);
        $this->grant($ordinary->code, CapabilityWildcard::WILDCARD, AnchorType::COMPANY, FieldProfile::P3_RESTRICTED);
        $this->grant($protected->code, CapabilityWildcard::WILDCARD, AnchorType::COMPANY, FieldProfile::P3_RESTRICTED);
        $ordinaryRole = $this->assignRole($user, $ordinary);
        $protectedRole = $this->assignRole($user, $protected);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_'.$ordinary->code,
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.mixed-wildcard');

        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->where('capability_code', CapabilityWildcard::WILDCARD)
            ->get();
        $this->assertCount(1, $rows);
        $this->assertSame((string) $protectedRole->binding_key, (string) $rows->first()->source_binding_key);
        $this->assertNotSame((string) $ordinaryRole->binding_key, (string) $rows->first()->source_binding_key);
    }

    public function test_replay_gives_empty_source_manual_bindings_a_stable_deterministic_key(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'MANUAL',
                'source_binding_key' => '',
                'purpose_code' => 'MANUAL_DETERMINISTIC',
            ]);

        $snapshot = app(\App\Shared\Authorization\AuthorizationSnapshot::class);
        $snapshot->replay($user->fresh(), 'test.manual-first');
        $versionTwo = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'MANUAL')
            ->sole();
        $this->assertSame(26, strlen((string) $versionTwo->source_binding_key));

        $snapshot->replay($user->fresh(), 'test.manual-second');
        $versionThree = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 3)
            ->where('source_type', 'MANUAL')
            ->sole();
        $this->assertSame((string) $versionTwo->source_binding_key, (string) $versionThree->source_binding_key);
    }

    public function test_replay_does_not_copy_expired_or_future_direct_bindings(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'source_type' => 'TEST',
                'valid_from' => '2020-01-01 00:00:00',
                'valid_to' => '2025-01-01 00:00:00',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'org.unit.read',
                'source_type' => 'TEST',
                'valid_from' => '2027-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.replay');

        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'auth_version' => 2,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'org.unit.read',
            'auth_version' => 2,
        ]);
    }

    private function roleBinding(
        User $user,
        UserRole $userRole,
        string $capability,
        AnchorType $anchor,
        string $sourceBindingKey,
    ): AuthorityBinding {
        return AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => (int) $userRole->id,
                'source_binding_key' => $sourceBindingKey,
                'purpose_code' => 'ROLE_'.$userRole->role_code,
            ]);
    }

    private function createRole(
        string $code,
        string $kind = 'NORMAL',
        string $status = 'ACTIVE',
        ?string $expiresAt = '2030-01-01 00:00:00',
    ): Role {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'kind' => $kind,
            'status' => $status,
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for snapshot replay.',
            'expires_at' => $expiresAt,
        ]);
    }

    private function assignRole(
        User $user,
        Role $role,
        string $validFrom = '2026-01-01 00:00:00',
        string $validTo = '2030-01-01 00:00:00',
    ): UserRole {
        return UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => (int) $user->auth_version,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function grant(
        string $roleCode,
        string $capability,
        AnchorType $anchor,
        FieldProfile $profile = FieldProfile::P1_INTERNAL,
        ?int $anchorId = null,
        string $mode = 'FIXED',
        string $anchorKey = '0',
    ): RoleCapability {
        return RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => $anchor->value,
            'anchor_mode' => $mode,
            'anchor_key' => $anchorKey,
            'anchor_id' => $anchorId,
            'field_profile' => $profile->value,
        ]);
    }

    private function freeze(): void
    {
        $this->clock = new FrozenClock(CarbonImmutable::parse('2026-11-23T09:00:00Z', 'UTC'));
        $this->app->instance(Clock::class, $this->clock);
    }

    private function userWithSessionCapability(): User
    {
        $user = User::factory()->create([
            'auth_version' => 1,
            'mfa_enrolled_at' => now(),
        ]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::SELF, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'iam.session.manage',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        return $user;
    }
}
