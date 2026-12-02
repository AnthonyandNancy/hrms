<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27GranularIamCapabilityApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_role_read_actor_can_list_but_cannot_create_roles(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actor(['iam.role.read']);
        $headers = $this->loginHeaders($actor);

        $this->getJson('/v1/roles', $headers)->assertOk();
        $this->postJson('/v1/roles', $this->rolePayload('GRANULAR_DENIED_CREATE'), $this->writeHeaders($headers, 'granular-read-create-denied'))
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        $this->assertDatabaseMissing('roles', ['code' => 'GRANULAR_DENIED_CREATE']);
    }

    public function test_role_create_actor_can_create_but_cannot_delete_roles(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actor(['iam.role.create']);
        $headers = $this->loginHeaders($actor);

        $this->postJson('/v1/roles', $this->rolePayload('GRANULAR_CREATE_ONLY'), $this->writeHeaders($headers, 'granular-create-role'))
            ->assertCreated()
            ->assertJsonPath('data.code', 'GRANULAR_CREATE_ONLY');
        $this->assertDatabaseHas('roles', ['code' => 'GRANULAR_CREATE_ONLY']);

        $this->deleteJson('/v1/roles/GRANULAR_CREATE_ONLY', [], $this->writeHeaders($headers, 'granular-create-delete-denied'))
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        $this->assertDatabaseHas('roles', ['code' => 'GRANULAR_CREATE_ONLY']);
    }

    public function test_user_disable_actor_can_disable_but_cannot_reset_passwords(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actor(['iam.user.disable']);
        $headers = $this->loginHeaders($actor);
        $target = User::factory()->create([
            'username' => 'granular.disable.target',
            'auth_version' => 1,
            'row_version' => 1,
        ]);
        $session = Session::query()->create([
            'id' => 'granular-disable-session',
            'tenant_id' => (int) $target->tenant_id,
            'user_id' => (int) $target->id,
            'token_hash' => hash('sha256', 'granular-disable-session'),
            'auth_version' => 1,
            'csrf_hash' => hash('sha256', 'granular-disable-session-csrf'),
            'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(),
            'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(),
            'created_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/users/'.$target->id.'/disable', [
            'reason' => 'Synthetic granular disable.',
        ], $this->writeHeaders($headers, 'granular-user-disable'))
            ->assertOk()
            ->assertJsonPath('data.status', User::STATUS_DISABLED);
        $this->assertNotNull($session->fresh()->revoked_at);

        $this->postJson('/v1/users/'.$target->id.'/reset-password', [
            'new_password' => 'Granular-Reset-Password-9!',
            'reason' => 'Synthetic granular reset denial.',
        ], $this->writeHeaders($headers, 'granular-reset-denied'))
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    public function test_compatibility_migration_adds_granular_grants_without_broadening_binding_manage(): void
    {
        $roleManager = $this->role('LEGACY_ROLE_MANAGER');
        $userManager = $this->role('LEGACY_USER_MANAGER');
        $bindingManager = $this->role('LEGACY_BINDING_MANAGER');
        $this->coarseGrant($roleManager, 'iam.role.manage');
        $this->coarseGrant($userManager, 'iam.user.manage');
        $this->coarseGrant($bindingManager, 'iam.binding.manage');

        /** @var \Illuminate\Database\Migrations\Migration $migration */
        $migration = require database_path('migrations/2026_12_02_000100_bridge_v27_granular_iam_capabilities.php');
        $migration->up();

        $roleCodes = RoleCapability::query()
            ->where('role_code', $roleManager->code)
            ->pluck('capability_code')
            ->all();
        foreach (['iam.role.read', 'iam.role.create', 'iam.role.update', 'iam.role.delete', 'iam.role.copy', 'iam.role.authorize', 'iam.role.assign-users'] as $code) {
            $this->assertContains($code, $roleCodes);
        }

        $userCodes = RoleCapability::query()
            ->where('role_code', $userManager->code)
            ->pluck('capability_code')
            ->all();
        foreach (['iam.user.create', 'iam.user.update', 'iam.user.disable', 'iam.user.reset-password', 'iam.user.assign-roles', 'iam.user.revoke-session'] as $code) {
            $this->assertContains($code, $userCodes);
        }

        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => $bindingManager->code,
            'capability_code' => 'iam.user.assign-roles',
        ]);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $roleManager->code,
            'capability_code' => 'iam.role.manage',
        ]);
    }

    public function test_legacy_leave_aliases_return_410_without_writes(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->actor(['time.leave.request', 'time.leave.request.cancel']);
        $headers = $this->loginHeaders($actor);
        $before = \Illuminate\Support\Facades\DB::table('audit_events')->count();

        $this->postJson('/v1/leave/requests', [
            'leave_type_id' => 1,
            'employment_id' => 1,
            'start_date' => '2026-11-24',
            'end_date' => '2026-11-24',
            'reason' => 'Synthetic retired alias.',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.replacement', '/v1/time/leave/requests');
        $this->postJson('/v1/leave/requests/99/cancel', [
            'reason' => 'Synthetic retired cancel alias.',
        ], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertSame($before, \Illuminate\Support\Facades\DB::table('audit_events')->count());
        $this->assertDatabaseCount('leave_request_projections', 0);
    }

    public function test_retirement_migration_maps_old_grants_to_narrow_replacements(): void
    {
        $role = $this->role('RETIRED_CAPABILITY_ROLE');
        $this->coarseGrant($role, 'notification.manage');
        $this->coarseGrant($role, 'reporting.report.create');
        $this->coarseGrant($role, 'time.travel.manage');

        /** @var \Illuminate\Database\Migrations\Migration $migration */
        $migration = require database_path('migrations/2026_12_02_000200_retire_v27_legacy_capabilities.php');
        $migration->up();

        $codes = RoleCapability::query()->where('role_code', $role->code)->pluck('capability_code')->all();
        $this->assertContains('notification.template.manage', $codes);
        $this->assertContains('notification.delivery.manage', $codes);
        $this->assertContains('reporting.definition.manage', $codes);
        $this->assertContains('time.travel.request', $codes);
        $this->assertContains('time.travel.approve', $codes);
        foreach (['notification.manage', 'reporting.report.create', 'time.travel.manage'] as $retired) {
            $this->assertNotContains($retired, $codes);
        }
    }

    public function test_workflow_template_write_requires_the_dedicated_template_capability(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $legacyActor = $this->actor(['workflow.case.admin']);
        $this->people->employmentByUser[(int) $legacyActor->id] = [1];
        $legacyHeaders = $this->loginHeaders($legacyActor);
        $this->postJson('/v1/workflow/templates', [], $legacyHeaders)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $templateActor = $this->actor(['workflow.template.manage']);
        $this->people->employmentByUser[(int) $templateActor->id] = [1];
        $templateHeaders = $this->loginHeaders($templateActor);
        $this->postJson('/v1/workflow/templates', [], $templateHeaders)
            ->assertStatus(422);
    }

    /** @param list<string> $capabilities */
    private function actor(array $capabilities): User
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }

        return $actor;
    }

    /** @return array<string, string> */
    private function loginHeaders(User $actor): array
    {
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);

        return ['X-CSRF-Token' => $auth['csrf']];
    }

    /** @return array<string, string> */
    private function writeHeaders(array $headers, string $key): array
    {
        return ['Idempotency-Key' => $key] + $headers;
    }

    /** @return array<string, string> */
    private function rolePayload(string $code): array
    {
        return [
            'code' => $code,
            'name' => 'Synthetic granular role',
            'purpose' => 'Synthetic role for granular capability route checks.',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'expires_at' => null,
        ];
    }

    private function role(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic migration bridge role.',
            'expires_at' => null,
        ]);
    }

    private function coarseGrant(Role $role, string $capability): void
    {
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => $capability,
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }
}
