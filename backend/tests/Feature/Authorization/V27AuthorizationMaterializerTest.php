<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;

/**
 * Step 6 role-derived authority materialization.
 *
 * A role edit must replace only the current generation's role-derived
 * bindings, preserve direct and other role sources, and bump the affected
 * users' authorization generation exactly once.
 */
final class V27AuthorizationMaterializerTest extends AuthorizationTestSupport
{
    public function test_capability_change_rebuilds_current_role_bindings_and_preserves_direct_authority(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('MUTABLE_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $stale = $this->roleBinding($user, $userRole, 'people.employee.read', AnchorType::COMPANY);
        $manual = AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::SELF, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'iam.session.manage',
                'source_type' => 'MANUAL',
                'purpose_code' => 'MANUAL',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        RoleCapability::query()->where('role_code', $role->code)->delete();
        $this->grantRoleCapability($role->code, 'org.unit.read', AnchorType::COMPANY, FieldProfile::P2_SENSITIVE);

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.role.changed');

        $this->assertSame(1, $rebuilt);
        $this->assertSame(2, (int) $user->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'id' => (int) $stale->id,
            'auth_version' => 1,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'org.unit.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
            'purpose_code' => 'ROLE_'.$role->code,
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 2,
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 2,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'id' => (int) $manual->id,
            'source_type' => 'MANUAL',
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'iam.session.manage',
            'source_type' => 'MANUAL',
            'auth_version' => 2,
        ]);
    }

    public function test_two_org_unit_grants_produce_two_distinct_authority_bindings(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('MULTI_ORG_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::ORG_UNIT, FieldProfile::P1_INTERNAL, 10);
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::ORG_UNIT, FieldProfile::P1_INTERNAL, 11);

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.multi-org');

        $this->assertSame(2, $rebuilt);
        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->orderBy('anchor_id')
            ->get();

        $this->assertCount(2, $rows);
        $this->assertSame([10, 11], $rows->pluck('anchor_id')->map(static fn (mixed $id): int => (int) $id)->all());
        $this->assertSame([(string) $userRole->binding_key, (string) $userRole->binding_key], $rows->pluck('source_binding_key')->all());
        $this->assertSame(['ROLE_'.$role->code, 'ROLE_'.$role->code], $rows->pluck('purpose_code')->all());
    }

    public function test_binding_anchors_are_expanded_from_user_role_anchors_and_intersect_validity(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('BINDING_ROLE', expiresAt: '2027-10-15 00:00:00');
        $this->grantRoleCapability(
            $role->code,
            'workflow.case.decide',
            AnchorType::CASE,
            FieldProfile::P1_INTERNAL,
            null,
            'BINDING',
            'case',
        );
        $this->grantRoleCapability(
            $role->code,
            'payroll.run.read',
            AnchorType::PAYROLL_RUN,
            FieldProfile::P2_SENSITIVE,
            null,
            'BINDING',
            'payroll_run',
        );
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'case',
            'anchor_type' => AnchorType::CASE->value,
            'anchor_id' => 60,
            'anchor_key' => '60',
            'created_at' => $this->clock->now(),
        ]);
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'payroll_run',
            'anchor_type' => AnchorType::PAYROLL_RUN->value,
            'anchor_id' => 70,
            'anchor_key' => '70',
            'created_at' => $this->clock->now(),
        ]);

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.binding');

        $this->assertSame(2, $rebuilt);
        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->orderBy('capability_code')
            ->get();

        $this->assertCount(2, $rows);
        $this->assertSame([AnchorType::PAYROLL_RUN->value, AnchorType::CASE->value], $rows->pluck('anchor_type')->all());
        $this->assertSame([70, 60], $rows->pluck('anchor_id')->map(static fn (mixed $id): int => (int) $id)->all());
        $this->assertSame([(string) $userRole->binding_key, (string) $userRole->binding_key], $rows->pluck('source_binding_key')->all());
        $this->assertSame('2027-10-15 00:00:00', $rows->first()->valid_to->format('Y-m-d H:i:s'));
        $this->assertSame('2026-01-01 00:00:00', $rows->first()->valid_from->format('Y-m-d H:i:s'));
    }

    public function test_same_capability_from_two_roles_keeps_both_sources_until_one_role_is_removed(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $first = $this->createRole('SOURCE_ONE');
        $second = $this->createRole('SOURCE_TWO');
        $firstRole = $this->assignRole($user, $first);
        $secondRole = $this->assignRole($user, $second);
        $this->grantRoleCapability($first->code, 'people.employee.read', AnchorType::COMPANY);
        $this->grantRoleCapability($second->code, 'people.employee.read', AnchorType::COMPANY);

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.two-sources');

        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('capability_code', 'people.employee.read')
            ->orderBy('source_binding_key')
            ->get();
        $this->assertCount(2, $rows);
        $this->assertEqualsCanonicalizing(
            [(string) $firstRole->binding_key, (string) $secondRole->binding_key],
            $rows->pluck('source_binding_key')->all(),
        );

        UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', (string) $second->code)
            ->delete();

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.one-source');

        $survivors = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 3)
            ->where('capability_code', 'people.employee.read')
            ->get();
        $this->assertCount(1, $survivors);
        $this->assertSame((string) $firstRole->binding_key, (string) $survivors->first()->source_binding_key);
    }

    public function test_inactive_roles_and_inactive_users_clear_current_role_bindings_without_touching_old_generations(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('DRAFT_ROLE');
        $stale = $this->roleBinding($user, $userRole, 'people.employee.read', AnchorType::COMPANY);
        $historical = AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 0)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $userRole->binding_key,
                'purpose_code' => 'ROLE_'.$role->code,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $role->forceFill(['status' => 'DRAFT'])->save();

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.inactive-role');

        $this->assertSame(0, $rebuilt);
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $stale->id, 'auth_version' => 1]);
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $historical->id]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'auth_version' => 2,
            'source_type' => 'ROLE',
        ]);

        $role->forceFill(['status' => 'ACTIVE'])->save();
        $this->grantRoleCapability($role->code, 'org.unit.read', AnchorType::COMPANY);
        $user->forceFill(['status' => User::STATUS_DISABLED])->save();

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.inactive-user');

        $this->assertSame(2, (int) $user->fresh()->auth_version);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->count());
    }

    public function test_rebuild_for_role_replays_each_affected_user_once(): void
    {
        $role = $this->createRole('FANOUT_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $first = User::factory()->create(['auth_version' => 1]);
        $second = User::factory()->create(['auth_version' => 1]);
        $this->assignRole($first, $role);
        $this->assignRole($second, $role);
        $outsider = User::factory()->create(['auth_version' => 1]);

        $result = app(AuthorizationMaterializer::class)->rebuildForRole($role->code, 'test.fanout');

        $this->assertSame($role->code, $result['role_code']);
        $this->assertSame([(int) $first->id, (int) $second->id], $result['user_ids']);
        $this->assertSame(2, $result['bindings']);
        $this->assertSame(2, (int) $first->fresh()->auth_version);
        $this->assertSame(2, (int) $second->fresh()->auth_version);
        $this->assertSame(1, (int) $outsider->fresh()->auth_version);
        $this->assertSame(1, AuthorityBinding::query()
            ->where('principal_id', (int) $first->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->count());
    }

    public function test_rebuild_for_users_deduplicates_requested_ids(): void
    {
        $role = $this->createRole('USER_LIST_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $first = User::factory()->create(['auth_version' => 1]);
        $second = User::factory()->create(['auth_version' => 1]);
        $this->assignRole($first, $role);
        $this->assignRole($second, $role);

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUsers(
            [(int) $first->id, (int) $first->id, (int) $second->id],
            'test.user-list',
        );

        $this->assertSame(2, $rebuilt);
        $this->assertSame(2, (int) $first->fresh()->auth_version);
        $this->assertSame(2, (int) $second->fresh()->auth_version);
    }

    public function test_role_rematerialization_for_a_disabled_user_keeps_current_authority_without_replaying(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('DISABLED_REBUILD_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $user->forceFill(['status' => User::STATUS_DISABLED])->save();

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.disabled.initial');

        $this->assertSame(1, (int) $user->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 1,
        ]);

        RoleCapability::query()->where('role_code', $role->code)->delete();
        $this->grantRoleCapability($role->code, 'org.unit.read', AnchorType::COMPANY);

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.disabled.role-edit');

        $this->assertSame(1, (int) $user->fresh()->auth_version);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'source_type' => 'ROLE',
            'auth_version' => 1,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'org.unit.read',
            'source_type' => 'ROLE',
            'source_binding_key' => (string) $userRole->binding_key,
            'auth_version' => 1,
        ]);
    }

    public function test_materialization_audit_and_preview_expose_destructive_diff_without_writing(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('AUDITED_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $this->roleBinding($user, $userRole, 'people.employee.read', AnchorType::COMPANY);
        RoleCapability::query()->where('role_code', $role->code)->delete();
        $this->grantRoleCapability($role->code, 'org.unit.read', AnchorType::COMPANY, FieldProfile::P2_SENSITIVE);

        $materializer = app(AuthorizationMaterializer::class);
        $preview = $materializer->previewForUser($user->fresh());

        $this->assertTrue($preview['changed']);
        $this->assertSame(1, $preview['deleted_count']);
        $this->assertSame(1, $preview['created_count']);
        $this->assertContains((string) $userRole->binding_key, $preview['deleted_source_binding_keys']);
        $this->assertContains((string) $userRole->binding_key, $preview['created_source_binding_keys']);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'auth_version' => 1,
        ]);

        $materializer->rebuildForUser($user->fresh(), 'test.audit.rebuild');

        $audit = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'authorization.role.materialized')
            ->where('aggregate_type', 'user')
            ->where('aggregate_id', (string) $user->id)
            ->sole();
        $this->assertSame(1, (int) ($audit->before_json['count'] ?? -1));
        $this->assertSame(1, (int) ($audit->after_json['count'] ?? -1));
        $this->assertSame('test.audit.rebuild', $audit->metadata_json['reason'] ?? null);
        $this->assertContains((string) $userRole->binding_key, $audit->before_json['source_binding_keys'] ?? []);
        $this->assertContains((string) $userRole->binding_key, $audit->after_json['source_binding_keys'] ?? []);
    }

    public function test_long_role_codes_produce_a_bounded_purpose_code(): void
    {
        $roleCode = 'LONG_ROLE_'.str_repeat('A', 54);
        [$user, $role] = $this->userWithRole($roleCode);
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);

        app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.long-purpose');

        $purpose = (string) AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->sole()
            ->purpose_code;

        $this->assertLessThanOrEqual(48, strlen($purpose));
        $this->assertStringStartsWith('ROLE_', $purpose);
    }

    public function test_unchanged_rematerialization_does_not_bump_the_generation(): void
    {
        [$user, $role] = $this->userWithRole('NOOP_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);

        $materializer = app(AuthorizationMaterializer::class);
        $materializer->rebuildForUser($user->fresh(), 'test.noop.first');
        $this->assertSame(2, (int) $user->fresh()->auth_version);

        $rebuilt = $materializer->rebuildForUser($user->fresh(), 'test.noop.second');

        $this->assertSame(0, $rebuilt);
        $this->assertSame(2, (int) $user->fresh()->auth_version);
        $this->assertSame(1, \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'authorization.role.materialized')
            ->where('aggregate_id', (string) $user->id)
            ->count());
    }

    public function test_fixed_and_binding_grants_at_the_same_anchor_insert_once_with_the_strongest_profile(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('FIXED_BINDING_OVERLAP');
        $this->grantRoleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            10,
        );
        $this->grantRoleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P2_SENSITIVE,
            null,
            'BINDING',
            'org_unit',
        );
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'org_unit',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 10,
            'anchor_key' => '10',
            'created_at' => $this->clock->now(),
        ]);

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.fixed-binding-overlap');

        $this->assertSame(1, $rebuilt);
        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->get();
        $this->assertCount(1, $rows);
        $this->assertSame(FieldProfile::P2_SENSITIVE->value, (string) $rows->first()->field_profile);
        $this->assertSame(10, (int) $rows->first()->anchor_id);
        $audit = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'authorization.role.materialized')
            ->where('aggregate_id', (string) $user->id)
            ->sole();
        $this->assertSame(1, (int) ($audit->metadata_json['deduplicated_count'] ?? -1));
    }

    public function test_two_binding_parameters_at_the_same_anchor_insert_once_with_the_strongest_profile(): void
    {
        [$user, $role, $userRole] = $this->userWithRole('TWO_BINDING_OVERLAP');
        $this->grantRoleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P1_INTERNAL,
            null,
            'BINDING',
            'org_unit',
        );
        $this->grantRoleCapability(
            $role->code,
            'people.employee.read',
            AnchorType::ORG_UNIT,
            FieldProfile::P3_RESTRICTED,
            null,
            'BINDING',
            'org_unit_secondary',
        );
        foreach (['org_unit', 'org_unit_secondary'] as $parameterKey) {
            UserRoleAnchor::query()->create([
                'user_role_id' => (int) $userRole->id,
                'parameter_key' => $parameterKey,
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 10,
                'anchor_key' => '10',
                'created_at' => $this->clock->now(),
            ]);
        }

        $rebuilt = app(AuthorizationMaterializer::class)->rebuildForUser($user->fresh(), 'test.two-binding-overlap');

        $this->assertSame(1, $rebuilt);
        $rows = AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('auth_version', 2)
            ->where('source_type', 'ROLE')
            ->get();
        $this->assertCount(1, $rows);
        $this->assertSame(FieldProfile::P3_RESTRICTED->value, (string) $rows->first()->field_profile);
        $this->assertSame(10, (int) $rows->first()->anchor_id);
    }

    public function test_materializer_and_direct_snapshot_produce_identical_role_authority(): void
    {
        $role = $this->createRole('SHARED_PLANNER_ROLE');
        $this->grantRoleCapability($role->code, 'people.employee.read', AnchorType::COMPANY);
        $this->grantRoleCapability(
            $role->code,
            'workflow.case.decide',
            AnchorType::CASE,
            FieldProfile::P2_SENSITIVE,
            null,
            'BINDING',
            'case',
        );

        $materializedUser = User::factory()->create(['auth_version' => 1]);
        $replayedUser = User::factory()->create(['auth_version' => 1]);
        $materializedRole = $this->assignRole($materializedUser, $role);
        $replayedRole = $this->assignRole($replayedUser, $role);

        foreach ([$materializedRole, $replayedRole] as $userRole) {
            UserRoleAnchor::query()->create([
                'user_role_id' => (int) $userRole->id,
                'parameter_key' => 'case',
                'anchor_type' => AnchorType::CASE->value,
                'anchor_id' => 60,
                'anchor_key' => '60',
                'created_at' => $this->clock->now(),
            ]);
        }

        app(AuthorizationMaterializer::class)->rebuildForUser($materializedUser->fresh(), 'test.planner.materializer');
        app(\App\Shared\Authorization\AuthorizationSnapshot::class)->replay($replayedUser->fresh(), 'test.planner.snapshot');

        $normalize = static function (int $userId): array {
            return AuthorityBinding::query()
                ->where('principal_id', $userId)
                ->where('auth_version', 2)
                ->where('source_type', 'ROLE')
                ->orderBy('capability_code')
                ->orderBy('anchor_type')
                ->get()
                ->map(static fn (AuthorityBinding $binding): array => [
                    'capability_code' => (string) $binding->capability_code,
                    'anchor_type' => (string) $binding->anchor_type,
                    'anchor_id' => $binding->anchor_id === null ? null : (int) $binding->anchor_id,
                    'anchor_key' => (int) $binding->anchor_key,
                    'field_profile' => (string) $binding->field_profile,
                    'purpose_code' => (string) $binding->purpose_code,
                    'valid_from' => $binding->valid_from->format('Y-m-d H:i:s'),
                    'valid_to' => $binding->valid_to->format('Y-m-d H:i:s'),
                ])
                ->all();
        };

        $this->assertSame($normalize((int) $materializedUser->id), $normalize((int) $replayedUser->id));
    }

    /**
     * @return array{0: User, 1: Role, 2: UserRole}
     */
    private function userWithRole(string $roleCode, ?string $expiresAt = '2029-12-31 00:00:00'): array
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->createRole($roleCode, $expiresAt);
        $userRole = $this->assignRole($user, $role);

        return [$user, $role, $userRole];
    }

    private function createRole(string $code, ?string $expiresAt = '2029-12-31 00:00:00'): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic test role for authorization materialization.',
            'expires_at' => $expiresAt,
        ]);
    }

    private function assignRole(User $user, Role $role): UserRole
    {
        return UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic test assignment',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
        ]);
    }

    private function grantRoleCapability(
        string $roleCode,
        string $capability,
        AnchorType $anchor,
        FieldProfile $profile = FieldProfile::P1_INTERNAL,
        ?int $anchorId = null,
        string $anchorMode = 'FIXED',
        ?string $anchorKey = null,
    ): RoleCapability {
        return RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => $anchor->value,
            'anchor_id' => $anchorId,
            'anchor_mode' => $anchorMode,
            'anchor_key' => $anchorKey ?? ($anchorId === null ? '0' : (string) $anchorId),
            'field_profile' => $profile->value,
        ]);
    }

    private function roleBinding(
        User $user,
        UserRole $userRole,
        string $capability,
        AnchorType $anchor,
    ): AuthorityBinding {
        return AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'ROLE_'.$userRole->role_code,
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $userRole->binding_key,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);
    }
}
