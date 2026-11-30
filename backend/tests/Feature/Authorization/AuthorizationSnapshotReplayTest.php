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
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Tests\Support\AuthenticatesRequests;

/**
 * I2: auth_version is the generation of the *authorization snapshot*, not a
 * session-revocation counter. Changing a password must not silently erase
 * every effective binding, while an authorization change must copy every
 * currently effective binding and role forward into the new generation.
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

    public function test_replay_copies_every_effective_binding_and_role_forward(): void
    {
        $this->freeze();
        $user = User::factory()->create([
            'auth_version' => 1,
        ]);
        Role::query()->create([
            'code' => 'HR_SPECIALIST',
            'name' => 'Synthetic HR specialist',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for snapshot replay.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        $sourceBindingKey = (string) Str::ulid();
        $binding = AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'purpose_code' => 'TEST',
                'source_binding_key' => $sourceBindingKey,
            ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'HR_SPECIALIST',
            'valid_from' => CarbonImmutable::parse('2026-01-01 00:00:00', 'UTC'),
            'valid_to' => CarbonImmutable::parse('2030-01-01 00:00:00', 'UTC'),
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => CarbonImmutable::parse('2026-01-01 00:00:00', 'UTC'),
        ]);
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'org_unit',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 77,
            'anchor_key' => '77',
        ]);

        $newVersion = app(\App\Shared\Authorization\AuthorizationSnapshot::class)
            ->replay($user->fresh(), 'test.replay');

        $this->assertSame(2, $newVersion);
        $this->assertSame(2, (int) $user->fresh()->auth_version);
        // History is immutable: the originating row keeps generation 1 and a
        // new generation-2 row carries the effective grant forward.
        $this->assertSame(1, (int) $binding->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'auth_version' => 2,
            'source_binding_key' => $sourceBindingKey,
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
        $this->assertDatabaseHas('audit_events', [
            'action' => 'authorization.snapshot.replayed',
            'aggregate_id' => (string) $user->id,
        ]);
    }

    public function test_replay_does_not_resurrect_empty_source_legacy_role_bindings(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'LEGACY_SHAPE_ROLE',
            'name' => 'Synthetic legacy shape role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for legacy binding replay.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'LEGACY_SHAPE_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_DELETED_LEGACY_ROLE',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::SELF, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'iam.session.manage',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'MANUAL',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.legacy-shape');

        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'auth_version' => 2,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'iam.session.manage',
            'source_type' => 'MANUAL',
            'auth_version' => 2,
        ]);
    }

    public function test_replay_repairs_the_pre_followup_role_binding_shape_from_its_purpose_code(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'MAPPED_LEGACY_ROLE',
            'name' => 'Synthetic mapped legacy role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for mapped legacy binding replay.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        RoleCapability::query()->create([
            'role_code' => 'MAPPED_LEGACY_ROLE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'MAPPED_LEGACY_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_MAPPED_LEGACY_ROLE',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.mapped-legacy');

        $replayedRole = UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', 'MAPPED_LEGACY_ROLE')
            ->where('auth_version', 2)
            ->sole();
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'source_id' => (int) $replayedRole->id,
            'auth_version' => 2,
        ]);
    }

    public function test_replay_does_not_copy_expired_or_future_bindings(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2020-01-01 00:00:00',
                'valid_to' => '2025-01-01 00:00:00',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'org.unit.read',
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

    public function test_replay_does_not_resurrect_role_authority_when_the_role_is_inactive(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'DRAFT_ROLE',
            'name' => 'Synthetic draft role',
            'kind' => 'NORMAL',
            'status' => 'DRAFT',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic draft role for snapshot replay.',
            'expires_at' => null,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'DRAFT_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $sourceBindingKey = (string) $userRole->binding_key;
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_binding_key' => $sourceBindingKey,
                'purpose_code' => 'ROLE_DRAFT_ROLE',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::SELF, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'iam.session.manage',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'MANUAL',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.inactive-role');

        $this->assertDatabaseMissing('user_roles', [
            'user_id' => (int) $user->id,
            'role_code' => 'DRAFT_ROLE',
            'auth_version' => 2,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_binding_key' => $sourceBindingKey,
            'auth_version' => 2,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'iam.session.manage',
            'auth_version' => 2,
            'source_type' => 'MANUAL',
        ]);
    }

    public function test_replay_skips_legacy_role_grants_stale_against_current_role_definition(): void
    {
        $this->freeze();
        $cases = [
            [
                'code' => 'STALE_CAP_ROLE',
                'binding_capability' => 'people.employee.manage',
                'binding_anchor' => AnchorType::COMPANY,
                'binding_id' => null,
                'binding_profile' => FieldProfile::P1_INTERNAL,
                'current_capability' => 'people.employee.read',
                'current_anchor' => AnchorType::COMPANY,
                'current_id' => null,
                'current_mode' => 'FIXED',
                'current_key' => '0',
                'current_profile' => FieldProfile::P1_INTERNAL,
                'selected_anchor' => null,
            ],
            [
                'code' => 'STALE_ANCHOR_ROLE',
                'binding_capability' => 'people.employee.read',
                'binding_anchor' => AnchorType::ORG_UNIT,
                'binding_id' => 7,
                'binding_profile' => FieldProfile::P1_INTERNAL,
                'current_capability' => 'people.employee.read',
                'current_anchor' => AnchorType::ORG_UNIT,
                'current_id' => 8,
                'current_mode' => 'FIXED',
                'current_key' => '8',
                'current_profile' => FieldProfile::P1_INTERNAL,
                'selected_anchor' => null,
            ],
            [
                'code' => 'STALE_PROFILE_ROLE',
                'binding_capability' => 'people.employee.read',
                'binding_anchor' => AnchorType::COMPANY,
                'binding_id' => null,
                'binding_profile' => FieldProfile::P1_INTERNAL,
                'current_capability' => 'people.employee.read',
                'current_anchor' => AnchorType::COMPANY,
                'current_id' => null,
                'current_mode' => 'FIXED',
                'current_key' => '0',
                'current_profile' => FieldProfile::P2_SENSITIVE,
                'selected_anchor' => null,
            ],
            [
                'code' => 'STALE_BINDING_ANCHOR_ROLE',
                'binding_capability' => 'people.employee.read',
                'binding_anchor' => AnchorType::ORG_UNIT,
                'binding_id' => 10,
                'binding_profile' => FieldProfile::P1_INTERNAL,
                'current_capability' => 'people.employee.read',
                'current_anchor' => AnchorType::ORG_UNIT,
                'current_id' => null,
                'current_mode' => 'BINDING',
                'current_key' => 'org_unit',
                'current_profile' => FieldProfile::P1_INTERNAL,
                'selected_anchor' => 11,
            ],
        ];

        foreach ($cases as $case) {
            $user = User::factory()->create(['auth_version' => 1]);
            Role::query()->create([
                'code' => $case['code'],
                'name' => 'Synthetic '.$case['code'],
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => null,
                'purpose' => 'Synthetic stale legacy role.',
                'expires_at' => '2030-01-01 00:00:00',
            ]);
            RoleCapability::query()->create([
                'role_code' => $case['code'],
                'capability_code' => $case['current_capability'],
                'anchor_type' => $case['current_anchor']->value,
                'anchor_mode' => $case['current_mode'],
                'anchor_key' => $case['current_key'],
                'anchor_id' => $case['current_id'],
                'field_profile' => $case['current_profile']->value,
            ]);
            $userRole = UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => $case['code'],
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'granted_by' => null,
                'reason' => 'fixture',
                'auth_version' => 1,
                'created_at' => $this->clock->now(),
            ]);

            if ($case['current_mode'] === 'BINDING') {
                UserRoleAnchor::query()->create([
                    'user_role_id' => (int) $userRole->id,
                    'parameter_key' => $case['current_key'],
                    'anchor_type' => $case['current_anchor']->value,
                    'anchor_id' => $case['selected_anchor'],
                    'anchor_key' => (string) $case['selected_anchor'],
                    'created_at' => $this->clock->now(),
                ]);
            }

            AuthorityBinding::factory()
                ->forPrincipal((int) $user->id, 1)
                ->anchor($case['binding_anchor'], $case['binding_id'], $case['binding_profile'])
                ->create([
                    'capability_code' => $case['binding_capability'],
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                    'source_type' => 'ROLE',
                    'source_id' => null,
                    'source_binding_key' => '',
                    'purpose_code' => 'ROLE_'.$case['code'],
                ]);

            app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.stale-legacy');

            $this->assertDatabaseMissing('authority_bindings', [
                'principal_id' => (int) $user->id,
                'source_type' => 'ROLE',
                'auth_version' => 2,
            ]);
        }
    }

    public function test_replay_never_uses_purpose_fallback_for_an_unknown_non_null_source_id(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'UNKNOWN_SOURCE_ROLE',
            'name' => 'Synthetic unknown source role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic unknown source role.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        RoleCapability::query()->create([
            'role_code' => 'UNKNOWN_SOURCE_ROLE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'UNKNOWN_SOURCE_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => 999999,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_UNKNOWN_SOURCE_ROLE',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.unknown-source');

        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'source_type' => 'ROLE',
            'auth_version' => 2,
        ]);
    }

    public function test_replay_skips_ambiguous_legacy_repair_with_two_active_same_role_assignments(): void
    {
        $this->freeze();
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'AMBIGUOUS_ROLE',
            'name' => 'Synthetic ambiguous role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic ambiguous role.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        RoleCapability::query()->create([
            'role_code' => 'AMBIGUOUS_ROLE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        foreach (['2026-01-01 00:00:00', '2026-02-01 00:00:00'] as $from) {
            UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => 'AMBIGUOUS_ROLE',
                'valid_from' => $from,
                'valid_to' => '2030-01-01 00:00:00',
                'granted_by' => null,
                'reason' => 'fixture',
                'auth_version' => 1,
                'created_at' => $this->clock->now(),
            ]);
        }
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_AMBIGUOUS_ROLE',
            ]);

        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($user->fresh(), 'test.ambiguous');

        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'source_type' => 'ROLE',
            'auth_version' => 2,
        ]);
    }

    public function test_replay_repairs_empty_source_wildcard_only_from_a_protected_super_admin_assignment(): void
    {
        $this->freeze();

        $ordinary = $this->legacyWildcardFixture('ORDINARY_WILDCARD_ROLE', 'NORMAL');
        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($ordinary['user']->fresh(), 'test.ordinary-wildcard');
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $ordinary['user']->id,
            'capability_code' => '*',
            'source_type' => 'ROLE',
            'auth_version' => 2,
        ]);

        $super = $this->legacyWildcardFixture('SUPER_ADMIN', 'PROTECTED');
        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($super['user']->fresh(), 'test.super-wildcard');
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $super['user']->id,
            'capability_code' => '*',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $super['userRole']->binding_key,
            'auth_version' => 2,
        ]);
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

    /**
     * @return array{user: User, userRole: UserRole}
     */
    private function legacyWildcardFixture(string $roleCode, string $kind): array
    {
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => $kind,
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic wildcard provenance role.',
            'expires_at' => '2030-01-01 00:00:00',
        ]);
        RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => '*',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'fixture',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => '*',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => null,
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_'.$roleCode,
            ]);

        return ['user' => $user, 'userRole' => $userRole];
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
