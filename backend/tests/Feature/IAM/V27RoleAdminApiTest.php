<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27RoleAdminApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_empty_normal_role_is_created_and_defaulted_temporary_roles_require_expiry(): void
    {
        [$actor, $headers] = $this->admin();
        $payload = [
            'code' => 'EMPTY_SPECIALIST',
            'name' => 'Empty specialist',
            'purpose' => 'Synthetic role awaiting authorization.',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'expires_at' => null,
            'reason' => 'Synthetic empty role.',
        ];

        $this->postJson('/v1/roles', $payload, $this->writeHeaders($headers, 'role-empty-create'))
            ->assertCreated()
            ->assertJsonPath('data.code', 'EMPTY_SPECIALIST')
            ->assertJsonPath('data.capabilities', []);

        $this->assertDatabaseHas('roles', ['code' => 'EMPTY_SPECIALIST', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'expires_at' => null]);
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'EMPTY_SPECIALIST']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'EMPTY_SPECIALIST']);

        $this->postJson('/v1/roles', [
            'code' => 'TEMPORARY_WITHOUT_EXPIRY',
            'name' => 'Temporary without expiry',
            'purpose' => 'Synthetic temporary role lacking expiry.',
            'kind' => 'TEMPORARY',
        ], $this->writeHeaders($headers, 'role-temporary-expiry'))
            ->assertUnprocessable();
        $this->assertDatabaseMissing('roles', ['code' => 'TEMPORARY_WITHOUT_EXPIRY']);
    }

    public function test_patch_edits_regular_preset_but_super_admin_is_only_editable_by_super_admin(): void
    {
        [$actor, $headers] = $this->admin();
        Role::query()->create([
            'code' => 'NORMAL_PRESET', 'name' => 'Normal preset', 'kind' => 'PRESET', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic normal role preset.', 'expires_at' => null,
        ]);
        Role::query()->create([
            'code' => 'SUPER_ADMIN', 'name' => 'Protected admin', 'kind' => 'PROTECTED', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => null, 'purpose' => 'Synthetic protected administrator.', 'expires_at' => null,
        ]);

        $this->patchJson('/v1/roles/NORMAL_PRESET', [
            'name' => 'Renamed preset', 'purpose' => 'Updated synthetic role purpose.', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'expires_at' => null,
        ], $this->writeHeaders($headers, 'role-patch-preset'))
            ->assertOk()
            ->assertJsonPath('data.name', 'Renamed preset');

        $this->patchJson('/v1/roles/SUPER_ADMIN', ['name' => 'Modified admin'], $this->writeHeaders($headers, 'role-patch-protected'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_ROLE_IMMUTABLE');
    }

    public function test_copy_preserves_authorization_but_not_members_and_starts_draft(): void
    {
        [$actor, $headers] = $this->admin();
        $source = Role::query()->create([
            'code' => 'COPYABLE_ROLE', 'name' => 'Copyable role', 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic source role purpose.', 'expires_at' => null,
        ]);
        RolePage::query()->create(['role_code' => $source->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create([
            'role_code' => $source->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
            'anchor_mode' => 'BINDING', 'anchor_key' => 'department', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id, 'role_code' => $source->code, 'valid_from' => $this->clock->now(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic membership.',
            'auth_version' => (int) $actor->auth_version, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/roles/COPYABLE_ROLE/copy', [
            'code' => 'COPY_RESULT', 'name' => 'Copy result', 'purpose' => 'Synthetic copied role purpose.',
        ], $this->writeHeaders($headers, 'role-copy-result'))
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');

        $this->assertDatabaseHas('role_pages', ['role_code' => 'COPY_RESULT', 'page_code' => 'hr-employees']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'COPY_RESULT', 'anchor_mode' => 'BINDING', 'anchor_key' => 'department']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'COPY_RESULT']);
    }

    public function test_disable_previews_then_revokes_members_replays_sessions_and_activate_does_not_restore_membership(): void
    {
        [$actor, $headers] = $this->admin();
        $target = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('DISABLE_TARGET', (int) $actor->id);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $target->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic membership.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);
        $session = Session::query()->create([
            'id' => 'disable-target-session', 'tenant_id' => (int) $target->tenant_id, 'user_id' => (int) $target->id,
            'token_hash' => hash('sha256', 'synthetic-token'), 'auth_version' => 1, 'csrf_hash' => hash('sha256', 'synthetic'), 'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(), 'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(), 'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/roles/DISABLE_TARGET/disable-preview', $headers)
            ->assertOk()
            ->assertJsonPath('data.affected_user_count', 1);
        $disableResponse = $this->postJson('/v1/roles/DISABLE_TARGET/disable', [], $this->writeHeaders($headers, 'role-disable-target'));
        $disableResponse->assertOk()
            ->assertJsonPath('data.role.status', 'DISABLED')
            ->assertJsonPath('data.revoked_user_count', 1);

        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'REVOKED']);
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertNotNull($session->fresh()->revoked_at);
        $this->postJson('/v1/roles/DISABLE_TARGET/activate', [], $this->writeHeaders($headers, 'role-activate-target'))
            ->assertOk()
            ->assertJsonPath('data.role.status', 'ACTIVE');
        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'REVOKED']);
    }

    public function test_delete_rejects_future_memberships_and_workflow_lifecycle_or_engagement_references(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('REFERENCED_ROLE', (int) $actor->id);
        $target = User::factory()->create();
        UserRole::query()->create([
            'user_id' => (int) $target->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->addDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Future synthetic membership.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);

        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-future-member'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_IN_USE');
        $this->assertDatabaseHas('roles', ['code' => 'REFERENCED_ROLE']);

        UserRole::query()->where('role_code', $role->code)->delete();
        $this->assertDatabaseMissing('user_roles', ['role_code' => $role->code]);
        \App\Modules\Engagement\Models\Notice::query()->create([
            'title' => 'Synthetic role audience', 'body' => 'Synthetic role audience reference.',
            'audience_json' => ['type' => 'ROLE', 'role_codes' => ['REFERENCED_ROLE']],
            'publish_at' => $this->clock->now(), 'created_by' => (int) $actor->id,
            'status' => 'DRAFT', 'requires_ack' => false, 'audience_count' => 0,
        ]);
        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-engagement-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.engagement', 1);
        \App\Modules\Workflow\Models\WorkflowTemplate::query()->create([
            'code' => 'SYNTHETIC_ROLE_REF', 'name' => 'Synthetic role reference', 'version' => 1,
            'status' => 'DRAFT', 'definition_json' => ['nodes' => [[
                'key' => 'approve', 'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'REFERENCED_ROLE'],
            ]]], 'created_at' => $this->clock->now(),
        ]);

        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-workflow-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.workflow', 1);
        $this->assertDatabaseHas('roles', ['code' => 'REFERENCED_ROLE']);
    }

    public function test_authorization_get_returns_the_same_stable_union_as_compatibility_pages_read(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('AUTHORIZATION_VIEW');
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        foreach ([10, 11] as $anchorId) {
            RoleCapability::query()->create([
                'role_code' => $role->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
                'anchor_mode' => 'FIXED', 'anchor_key' => (string) $anchorId, 'anchor_id' => $anchorId, 'field_profile' => 'P1_INTERNAL',
            ]);
        }

        $authorizationResponse = $this->getJson('/v1/roles/AUTHORIZATION_VIEW/authorization', $headers);
        $authorization = $authorizationResponse->assertOk()
            ->assertJsonPath('data.version', 1)
            ->assertJsonCount(2, 'data.grants')
            ->json('data');
        $compatibility = $this->getJson('/v1/roles/AUTHORIZATION_VIEW/pages', $headers)->assertOk()->json('data');
        $this->assertSame($compatibility['version'], $authorization['version']);
        $this->assertSame($compatibility['page_codes'], $authorization['page_codes']);
        $this->assertSame($compatibility['capabilities'], $authorization['grants']);
    }

    public function test_empty_role_has_no_pages_grants_or_members_and_split_authorization_write_is_retired(): void
    {
        [$actor, $headers] = $this->admin();
        $this->postJson('/v1/roles', [
            'code' => 'EMPTY_SPLIT_CHECK', 'name' => 'Empty split check',
            'purpose' => 'Synthetic empty lifecycle role.', 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'expires_at' => null, 'reason' => 'Synthetic lifecycle test.',
        ], $this->writeHeaders($headers, 'empty-split-check'))
            ->assertCreated()
            ->assertJsonPath('data.capabilities', []);

        $this->putJson('/v1/roles/EMPTY_SPLIT_CHECK/pages', ['pages' => ['hr-employees']], $headers)
            ->assertStatus(410)
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'EMPTY_SPLIT_CHECK']);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'EMPTY_SPLIT_CHECK']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'EMPTY_SPLIT_CHECK']);
    }

    public function test_copy_preserves_pages_grants_and_anchor_keys_without_members(): void
    {
        [$actor, $headers] = $this->admin();
        $this->organization->knownUnits[17] = true;
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::ORG_UNIT, 17, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $source = $this->role('COPY_AUTH_SOURCE', (int) $actor->id);
        RolePage::query()->create(['role_code' => $source->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create([
            'role_code' => $source->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
            'anchor_mode' => 'FIXED', 'anchor_key' => '17', 'anchor_id' => 17, 'field_profile' => 'P1_INTERNAL',
        ]);
        $this->postJson('/v1/roles/COPY_AUTH_SOURCE/copy', [
            'code' => 'COPY_AUTH_RESULT', 'name' => 'Copy auth result', 'purpose' => 'Synthetic copied authorization role.',
        ], $this->writeHeaders($headers, 'copy-auth-result'))
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');
        $this->assertDatabaseHas('role_pages', ['role_code' => 'COPY_AUTH_RESULT', 'page_code' => 'hr-employees']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'COPY_AUTH_RESULT', 'anchor_key' => '17', 'anchor_id' => 17]);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'COPY_AUTH_RESULT']);
    }

    public function test_lifecycle_seeded_template_reference_prevents_role_deletion(): void
    {
        [$actor, $headers] = $this->admin();
        $this->role('HR_ADMIN', (int) $actor->id);

        $this->deleteJson('/v1/roles/HR_ADMIN', [], $this->writeHeaders($headers, 'role-delete-lifecycle-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.lifecycle', 7);
        $this->assertDatabaseHas('roles', ['code' => 'HR_ADMIN']);
    }

    public function test_unreferenced_role_can_be_deleted_without_removing_historical_user_role_rows(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('SAFE_DELETE_ROLE', (int) $actor->id);
        $member = User::factory()->create();
        UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subYear(),
            'valid_to' => $this->clock->now()->subDay(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic historical membership.',
            'auth_version' => 1, 'state' => 'REVOKED', 'revoked_at' => $this->clock->now()->subDay(),
            'created_at' => $this->clock->now()->subYear(),
        ]);

        $this->deleteJson('/v1/roles/SAFE_DELETE_ROLE', [], $this->writeHeaders($headers, 'role-delete-safe'))
            ->assertOk()
            ->assertJsonPath('data.deleted', true);
        $this->assertDatabaseMissing('roles', ['code' => 'SAFE_DELETE_ROLE']);
        $this->assertDatabaseHas('user_roles', ['user_id' => $member->id, 'role_code' => 'SAFE_DELETE_ROLE']);
    }

    public function test_delete_protects_super_admin_and_role_list_exposes_lifecycle_permissions(): void
    {
        [$actor, $headers] = $this->admin();
        Role::query()->create([
            'code' => 'SUPER_ADMIN', 'name' => 'Protected admin', 'kind' => 'PROTECTED', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => null, 'purpose' => 'Synthetic protected administrator.', 'expires_at' => null,
        ]);
        $this->deleteJson('/v1/roles/SUPER_ADMIN', [], $this->writeHeaders($headers, 'delete-super-admin-denied'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_ROLE_IMMUTABLE');

        $response = $this->getJson('/v1/roles', $headers)->assertOk();
        $this->assertSame(false, $response->json('data.roles.0.actions.delete'));
        $this->assertDatabaseHas('roles', ['code' => 'SUPER_ADMIN']);
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function admin(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create(['capability_code' => CapabilityWildcard::WILDCARD, 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    private function role(string $code, ?int $owner = null): Role
    {
        return Role::query()->create([
            'code' => $code, 'name' => 'Synthetic role '.strtolower($code), 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => $owner, 'purpose' => 'Synthetic role lifecycle test.', 'expires_at' => null,
        ]);
    }

    /** @param array<string, string> $headers
     * @return array<string, string>
     */
    private function writeHeaders(array $headers, string $key): array
    {
        return ['Idempotency-Key' => $key] + $headers;
    }
}
