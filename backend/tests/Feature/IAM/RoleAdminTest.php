<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Cache;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class RoleAdminTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    public function test_role_admin_commands_wait_for_catalog_lock_before_runner_transaction(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        Role::query()->create(['code' => 'LOCK_ROLE_EDIT', 'name' => 'Lock role edit', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic lock test role', 'expires_at' => null]);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/roles', [
                'code' => 'LOCK_ROLE_CREATE',
                'name' => 'Lock role create',
                'purpose' => 'Synthetic lock test role creation',
                'capabilities' => [['capability' => 'reporting.export', 'anchor_type' => 'COMPANY', 'field_profile' => 'P1_INTERNAL']],
            ], ['Idempotency-Key' => 'lock-role-create', ...$headers])
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertDatabaseMissing('roles', ['code' => 'LOCK_ROLE_CREATE']);

            $this->patchJson('/v1/roles/LOCK_ROLE_EDIT', ['name' => 'Changed lock role', 'purpose' => 'Synthetic changed lock role purpose'], ['Idempotency-Key' => 'lock-role-update', ...$headers])
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertDatabaseHas('roles', ['code' => 'LOCK_ROLE_EDIT', 'name' => 'Lock role edit']);

            $this->deleteJson('/v1/roles/LOCK_ROLE_EDIT', ['Idempotency-Key' => 'lock-role-delete', ...$headers])
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertDatabaseHas('roles', ['code' => 'LOCK_ROLE_EDIT']);
        } finally {
            $lock->release();
        }
    }

    public function test_admin_creates_exception_role_and_idempotent_replay_returns_the_same_role(): void
    {
        $actor = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        $body = [
            'code' => 'TEMP_REPORT_VIEWER',
            'name' => 'Temporary report viewer',
            'purpose' => 'Synthetic quarterly reporting access.',
            'capabilities' => [
                ['capability' => 'reporting.export', 'anchor_type' => 'COMPANY', 'field_profile' => 'P1_INTERNAL'],
            ],
        ];
        $headers = ['Idempotency-Key' => 'role-1', 'X-CSRF-Token' => $auth['csrf']];

        $this->postJson('/v1/roles', $body, $headers)->assertCreated()->assertJsonPath('data.code', 'TEMP_REPORT_VIEWER');
        $this->assertDatabaseHas('roles', ['code' => 'TEMP_REPORT_VIEWER', 'kind' => 'NORMAL', 'status' => 'ACTIVE']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'TEMP_REPORT_VIEWER', 'capability_code' => 'reporting.export']);

        $this->postJson('/v1/roles', $body, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
    }

    public function test_role_creation_rejects_unknown_capability_anchor_and_field_profile_without_writing(): void
    {
        $actor = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        $this->postJson('/v1/roles', [
            'code' => 'TEMP_UNKNOWN',
            'name' => 'Temporary unknown',
            'purpose' => 'Synthetic rejected role.',
            'capabilities' => [
                ['capability' => 'not.a.real.capability', 'anchor_type' => 'COMPANY', 'field_profile' => 'P1_INTERNAL'],
            ],
        ], ['Idempotency-Key' => 'role-unknown', 'X-CSRF-Token' => $auth['csrf']])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_CAPABILITY');

        $this->postJson('/v1/roles', [
            'code' => 'TEMP_BAD_ANCHOR',
            'name' => 'Temporary bad anchor',
            'purpose' => 'Synthetic rejected role.',
            'capabilities' => [
                ['capability' => 'reporting.export', 'anchor_type' => 'SELF', 'field_profile' => 'P1_INTERNAL'],
            ],
        ], ['Idempotency-Key' => 'role-bad-anchor', 'X-CSRF-Token' => $auth['csrf']])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_NOT_ALLOWED');

        $this->postJson('/v1/roles', [
            'code' => 'TEMP_BAD_FIELD',
            'name' => 'Temporary bad field',
            'purpose' => 'Synthetic rejected role.',
            'capabilities' => [
                ['capability' => 'reporting.export', 'anchor_type' => 'COMPANY', 'field_profile' => 'P3_RESTRICTED'],
            ],
        ], ['Idempotency-Key' => 'role-bad-field', 'X-CSRF-Token' => $auth['csrf']])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'FIELD_PROFILE_EXCEEDS_CAPABILITY');

        $this->assertDatabaseMissing('roles', ['code' => 'TEMP_UNKNOWN']);
        $this->assertDatabaseMissing('roles', ['code' => 'TEMP_BAD_ANCHOR']);
        $this->assertDatabaseMissing('roles', ['code' => 'TEMP_BAD_FIELD']);
    }

    public function test_role_can_be_copied_and_its_capability_overrides_replay_assigned_user_versions(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $actor = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];

        $this->postJson('/v1/roles/HR_ADMIN/copy', [
            'code' => 'HR_ADMIN_COPY',
            'name' => 'HR admin copy',
            'purpose' => 'Synthetic copied role.',
        ], ['Idempotency-Key' => 'role-copy-1'] + $headers)->assertCreated();

        $this->assertDatabaseHas('roles', ['code' => 'HR_ADMIN_COPY', 'kind' => 'NORMAL', 'status' => 'DRAFT']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'HR_ADMIN_COPY', 'capability_code' => 'people.employee.read']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'HR_ADMIN_COPY']);

        Role::query()->create([
            'code' => 'TEMP_OVERRIDE',
            'name' => 'Temporary override',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic override role.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
        UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => 'TEMP_OVERRIDE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-12-31 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic snapshot replay',
            'auth_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $this->putJson('/v1/roles/TEMP_OVERRIDE/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [
                ['capability' => 'people.employee.read', 'anchor_type' => 'COMPANY', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL'],
            ],
            'reason' => 'Synthetic capability override.',
        ], ['Idempotency-Key' => 'role-cap-1'] + $headers)->assertOk();

        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'TEMP_OVERRIDE', 'capability_code' => 'people.employee.read']);
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $target->id,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => 'P1_INTERNAL',
            'source_type' => 'ROLE',
            'purpose_code' => 'ROLE_TEMP_OVERRIDE',
            'auth_version' => 2,
        ]);
    }

    public function test_only_the_protected_super_admin_role_is_immutable(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $actor = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        $this->putJson('/v1/roles/SUPER_ADMIN/capabilities', [
            'capabilities' => [
                ['capability' => 'people.employee.read', 'anchor_type' => 'COMPANY', 'field_profile' => 'P1_INTERNAL'],
            ],
        ], ['Idempotency-Key' => 'role-protected-1', 'X-CSRF-Token' => $auth['csrf']])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => 'SUPER_ADMIN',
            'capability_code' => 'people.employee.read',
        ]);
    }

    public function test_super_admin_code_is_reserved_for_normal_role_creation(): void
    {
        $actor = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        $this->postJson('/v1/roles', [
            'code' => 'SUPER_ADMIN',
            'name' => 'Synthetic reserved code',
            'purpose' => 'Synthetic reserved role code attempt.',
            'capabilities' => [[
                'capability' => 'reporting.export',
                'anchor_type' => 'COMPANY',
                'field_profile' => 'P1_INTERNAL',
            ]],
        ], [
            'Idempotency-Key' => 'reserved-super-admin-code',
            'X-CSRF-Token' => $auth['csrf'],
        ])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'ROLE_CODE_RESERVED');

        Role::query()->create([
            'code' => 'COPY_SOURCE_ROLE',
            'name' => 'Synthetic copy source',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic role used to attempt a reserved-code copy.',
            'expires_at' => null,
        ]);

        $this->postJson('/v1/roles/COPY_SOURCE_ROLE/copy', [
            'code' => 'SUPER_ADMIN',
            'name' => 'Synthetic reserved copy',
            'purpose' => 'Synthetic reserved role copy attempt.',
        ], [
            'Idempotency-Key' => 'reserved-super-admin-copy',
            'X-CSRF-Token' => $auth['csrf'],
        ])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'ROLE_CODE_RESERVED');

        $this->assertDatabaseMissing('roles', ['code' => 'SUPER_ADMIN']);
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    private function roleManager(): User
    {
        // Assigning a role that grants capabilities requires the operator to
        // hold them too (AdminProtectionGuard). The wildcard fixture is a
        // non-privileged operator that still exercises the normal MFA login.
        $user = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $user->id] = [1];
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        return $user;
    }
}
