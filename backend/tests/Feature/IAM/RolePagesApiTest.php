<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class RolePagesApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
    }

    public function test_get_returns_the_catalogued_page_details_for_a_custom_role(): void
    {
        [$actor, $headers] = $this->actor();
        $this->customRole('TEMP_PAGES');
        RolePage::query()->create(['role_code' => 'TEMP_PAGES', 'page_code' => 'hr-employees', 'created_at' => now()]);
        RoleCapability::query()->create([
            'role_code' => 'TEMP_PAGES',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $this->getJson('/v1/roles/TEMP_PAGES/pages', $headers)
            ->assertOk()
            ->assertJsonPath('data.role_code', 'TEMP_PAGES')
            ->assertJsonPath('data.version', 1)
            ->assertJsonPath('data.page_codes.0', 'hr-employees')
            ->assertJsonPath('data.pages.0.page_code', 'hr-employees')
            ->assertJsonPath('data.pages.0.path', '/hr/employees')
            ->assertJsonPath('data.capabilities.0.capability', 'people.employee.read');
    }

    public function test_legacy_page_replace_is_retired_without_writes_or_replay(): void
    {
        [$actor, $headers] = $this->actor();
        $role = $this->customRole('TEMP_PAGES');
        $member = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'reason' => 'TEST',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        RolePage::query()->create(['role_code' => 'TEMP_PAGES', 'page_code' => 'hr-employees', 'created_at' => now()]);

        $this->putJson('/v1/roles/TEMP_PAGES/pages', [
            'pages' => ['hr-contracts'],
        ], [...$headers, 'Idempotency-Key' => 'legacy-role-pages'])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.role_pages_written', false);

        $this->assertSame(['hr-employees'], RolePage::query()
            ->where('role_code', 'TEMP_PAGES')->pluck('page_code')->all());
        $this->assertSame(1, (int) $member->fresh()->auth_version);
        $this->assertSame(1, (int) $actor->fresh()->auth_version);
    }

    public function test_legacy_capability_replace_is_retired_without_writes_or_replay(): void
    {
        [$actor, $headers] = $this->actor();
        $role = $this->customRole('TEMP_LEGACY_CAPABILITIES');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/capabilities', [
            'capabilities' => [[
                'capability' => 'org.unit.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
        ], [...$headers, 'Idempotency-Key' => 'legacy-role-capabilities'])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.role_capabilities_written', false);

        $this->assertSame(['people.employee.read'], RoleCapability::query()
            ->where('role_code', $role->code)
            ->pluck('capability_code')
            ->all());
        $this->assertSame(1, (int) $actor->fresh()->auth_version);
    }

    public function test_only_the_protected_super_admin_role_cannot_be_edited_through_the_api(): void
    {
        [$actor, $headers] = $this->actor();
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $this->putJson('/v1/roles/SUPER_ADMIN/pages', ['pages' => ['hr-employees']], $headers)
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
    }

    public function test_role_list_exposes_page_and_member_counts(): void
    {
        [$actor, $headers] = $this->actor();
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $response = $this->getJson('/v1/roles', $headers)->assertOk();
        $roles = $this->rolesByCode($response->json('data.roles'));

        $this->assertSame(8, (int) $roles['SYSTEM_ADMIN']['page_count']);
        $this->assertSame(38, (int) $roles['SUPER_ADMIN']['page_count']);
        $this->assertGreaterThanOrEqual(0, (int) $roles['SYSTEM_ADMIN']['member_count']);
    }

    public function test_atomic_authorization_rejects_a_role_capability_outside_the_actor_ceiling(): void
    {
        [$actor, $headers] = $this->actor();
        $this->organization->knownUnits[7] = true;
        $this->organization->knownUnits[8] = true;
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::ORG_UNIT, 7, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $role = $this->customRole('TEMP_OUT_OF_SCOPE_PAGE');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '8',
            'anchor_id' => 8,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => now()]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-contracts'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => 8,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic out-of-ceiling authorization.',
        ], [...$headers, 'Idempotency-Key' => 'role-page-out-of-ceiling'])
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'PRIVILEGE_ESCALATION_FORBIDDEN');

        $this->assertSame(['hr-employees'], RolePage::query()
            ->where('role_code', $role->code)
            ->pluck('page_code')
            ->all());
        $this->assertSame([8], RoleCapability::query()
            ->where('role_code', $role->code)
            ->pluck('anchor_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all());
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function actor(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        foreach (['iam.role.read', 'iam.role.authorize', 'iam.role.manage'] as $capability) {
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

    private function customRole(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic custom role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic role for page grant tests.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $roles
     * @return array<string, array<string, mixed>>
     */
    private function rolesByCode(array $roles): array
    {
        $byCode = [];
        foreach ($roles as $role) {
            $byCode[(string) $role['code']] = $role;
        }

        return $byCode;
    }
}
