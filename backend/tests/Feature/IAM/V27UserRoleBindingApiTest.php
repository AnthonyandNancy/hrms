<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Http\Request;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27UserRoleBindingApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_role_binding_reader_returns_current_and_history_collections(): void
    {
        $target = User::factory()->create();

        $result = app(UserRoleBindingService::class)->list($target);

        $this->assertSame(['id' => (int) $target->id, 'username' => (string) $target->username, 'display_name' => (string) $target->username], $result['user']);
        $this->assertSame((int) $target->row_version, $result['expected_version']);
        $this->assertSame([], $result['current']);
        $this->assertSame([], $result['history']);
        $this->assertGreaterThanOrEqual(0, $result['catalog_version']);
    }

    public function test_role_binding_reader_separates_current_and_historical_rows(): void
    {
        $target = User::factory()->create(['auth_version' => 2, 'row_version' => 4]);
        $this->seedBindingRole('USER_HISTORY', 'people.employee.read', 'department');
        UserRole::query()->create([
            'binding_key' => '01J00000000000000000000001',
            'user_id' => (int) $target->id,
            'role_code' => 'USER_HISTORY',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => 3,
            'reason' => 'Synthetic history fixture',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => now(),
        ]);

        $result = app(UserRoleBindingService::class)->list($target);

        $this->assertSame(4, $result['expected_version']);
        $this->assertSame([], $result['current']);
        $this->assertCount(1, $result['history']);
        $this->assertSame('01J00000000000000000000001', $result['history'][0]['binding_id']);
        $this->assertSame('Synthetic history fixture', $result['history'][0]['reason']);
    }

    public function test_replacement_reuses_binding_identity_and_keeps_omitted_binding_in_history(): void
    {
        [$actor] = $this->roleManager();
        AuthorityBinding::query()->where('principal_id', (int) $actor->id)->update(['valid_to' => '2038-01-19 03:14:06']);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->organization->knownUnits[35] = true;
        $this->seedBindingRole('USER_BINDING_A', 'people.employee.read', 'department');
        $this->seedBindingRole('USER_BINDING_B', 'time.attendance.read', 'department');
        $service = app(UserRoleBindingService::class);
        $initial = $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [
                ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23T00:00:00Z', 'valid_to' => '2027-01-01T00:00:00Z'],
                ['role_code' => 'USER_BINDING_B', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]], 'valid_from' => '2026-11-23T00:00:00Z', 'valid_to' => '2027-01-01T00:00:00Z'],
            ],
            'Synthetic initial user bindings',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $bindingA = collect($initial['bindings'])->firstWhere('role_code', 'USER_BINDING_A');
        $bindingB = collect($initial['bindings'])->firstWhere('role_code', 'USER_BINDING_B');

        $updated = $service->replace(
            (int) $target->id,
            $initial['row_version'],
            $initial['catalog_version'],
            [[
                'binding_id' => $bindingA['binding_id'],
                'role_code' => 'USER_BINDING_A',
                'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]],
                'valid_from' => '2026-11-23T00:00:00Z',
                'valid_to' => '2027-01-01T00:00:00Z',
            ]],
            'Synthetic replacement and revoke',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $listed = $service->list($target->fresh());

        $this->assertCount(1, $listed['current']);
        $this->assertSame($bindingA['binding_id'], $listed['current'][0]['binding_id']);
        $this->assertSame(35, $listed['current'][0]['parameters'][0]['anchor_id']);
        $this->assertContains($bindingB['binding_id'], array_column($listed['history'], 'binding_id'));
        $this->assertSame(3, $updated['auth_version']);
        $this->assertSame(3, $updated['row_version']);
    }

    public function test_invalid_second_binding_rolls_back_all_rows_and_user_version(): void
    {
        [$actor, $headers] = $this->roleManager();
        $this->assertNotSame(0, (int) $actor->id);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_A', 'people.employee.read', 'department');
        $service = app(UserRoleBindingService::class);

        try {
            $service->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [
                    ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23T00:00:00Z', 'valid_to' => '2027-01-01T00:00:00Z'],
                    ['role_code' => 'MISSING_ROLE', 'parameters' => [], 'valid_from' => '2026-11-23T00:00:00Z'],
                ],
                'Synthetic all-or-nothing user binding test',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('An invalid second binding must abort the complete replacement.');
        } catch (\App\Shared\Exceptions\ValidationException $exception) {
            $this->assertSame('ROLE_INACTIVE', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id]);
        $this->assertDatabaseCount('user_role_anchors', 0);
    }

    public function test_each_role_binding_persists_its_own_anchor_and_stable_binding_id(): void
    {
        [$actor] = $this->roleManager();
        AuthorityBinding::query()->where('principal_id', (int) $actor->id)->update(['valid_to' => '2038-01-19 03:14:06']);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->organization->knownUnits[35] = true;
        $this->seedBindingRole('USER_BINDING_A', 'people.employee.read', 'department');
        $this->seedBindingRole('USER_BINDING_B', 'time.attendance.read', 'department');
        $service = app(UserRoleBindingService::class);
        $result = $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [
                ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23T00:00:00Z', 'valid_to' => '2027-01-01T00:00:00Z'],
                ['role_code' => 'USER_BINDING_B', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]], 'valid_from' => '2026-11-23T00:00:00Z', 'valid_to' => '2027-01-01T00:00:00Z'],
            ],
            'Synthetic independent role anchors',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertCount(2, $result['bindings']);
        $this->assertCount(2, array_unique(array_column($result['bindings'], 'binding_id')));
        $this->assertSame(2, $result['auth_version']);
        $this->assertSame(2, $result['row_version']);
        $this->assertDatabaseHas('user_role_anchors', ['anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]);
        $this->assertDatabaseHas('user_role_anchors', ['anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]);
    }

    private function seedBindingRole(string $code, string $capability, string $parameter): void
    {
        Role::query()->create([
            'code' => $code,
            'name' => $code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic test role',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $code,
            'capability_code' => $capability,
            'anchor_type' => 'ORG_SUBTREE',
            'anchor_mode' => 'BINDING',
            'anchor_key' => $parameter,
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
    }

    private function publishedCatalogVersion(): int
    {
        return (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
    }

    /** @return array{0:User,1:array<string,string>} */
    private function roleManager(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        return [$actor, []];
    }
}
