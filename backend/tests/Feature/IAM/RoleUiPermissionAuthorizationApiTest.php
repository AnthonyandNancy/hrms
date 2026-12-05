<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class RoleUiPermissionAuthorizationApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-12-05T09:00:00Z'));
        config()->set('app.key', 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic ui role api baseline'])->assertExitCode(0);
    }

    public function test_one_ui_operation_is_persisted_without_granting_siblings_or_capabilities(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_ONE_OPERATION');
        $headers['Idempotency-Key'] = 'ui-one-operation';

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [
                ['permission_key' => 'people.employee', 'operations' => ['create']],
            ],
            'reason' => 'Synthetic one UI operation.',
        ], $headers)->assertOk()->assertJsonPath('data.role.version', 2);

        $this->assertSame(['create'], RoleUiPermission::query()
            ->where('role_code', $role->code)
            ->where('permission_key', 'people.employee')
            ->orderBy('operation_key')
            ->pluck('operation_key')->all());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
        $this->assertSame(0, RolePage::query()->where('role_code', $role->code)->count());
    }

    public function test_unknown_permission_unknown_operation_and_duplicate_operation_are_rejected_atomically(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_INVALID');
        $cases = [
            ['reason' => 'UNKNOWN_UI_PERMISSION', 'pages' => [], 'ui_permissions' => [['permission_key' => 'synthetic.none', 'operations' => ['read']]]],
            ['reason' => 'UNKNOWN_UI_OPERATION', 'pages' => [], 'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['explode']]]],
            ['reason' => 'DUPLICATE_UI_OPERATION', 'pages' => [], 'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read', 'read']]]],
        ];

        foreach ($cases as $index => $case) {
            $payload = [
                'expected_version' => 1,
                'catalog_version' => $this->catalogVersion(),
                'pages' => $case['pages'],
                'ui_permissions' => $case['ui_permissions'],
                'reason' => 'Synthetic invalid UI authorization '.$case['reason'].'.',
            ];
            $response = $this->putJson('/v1/roles/'.$role->code.'/authorization', $payload, [...$headers, 'Idempotency-Key' => 'ui-invalid-'.$index.'-'.substr(hash('sha256', json_encode($payload)), 0, 12)]);

            $this->assertSame($case['reason'], $response->json('data.reason'));
            $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
            $this->assertDatabaseCount('role_ui_permissions', 0);
        }
    }

    public function test_ui_operation_allows_its_own_page_entry_without_a_capability_and_without_grants_for_other_pages(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_DERIVE_PAGE');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read']]],
            'reason' => 'UI operation derives its owner page without a capability.',
        ], [...$headers, 'Idempotency-Key' => 'ui-owned-page-without-capability'])->assertOk();

        $this->assertSame(['hr-employees'], RolePage::query()->where('role_code', $role->code)->pluck('page_code')->all());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
        $this->assertDatabaseMissing('role_pages', ['role_code' => $role->code, 'page_code' => 'attendance']);
    }

    public function test_omitted_ui_permissions_preserve_rows_and_explicit_empty_clears_them(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_PRESERVE');
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'created_at' => now(),
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'capabilities' => [],
            'reason' => 'Legacy client preserves UI rows.',
        ], [...$headers, 'Idempotency-Key' => 'ui-preserve-legacy'])->assertOk();

        $this->assertDatabaseCount('role_ui_permissions', 1);
        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 2,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'reason' => 'Explicit empty clears UI rows.',
        ], [...$headers, 'Idempotency-Key' => 'ui-clear-explicit'])->assertOk();
        $this->assertDatabaseCount('role_ui_permissions', 0);
    }

    public function test_omitted_capabilities_preserve_rows_and_explicit_capabilities_replace_them(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_CAPABILITIES');
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read']]],
            'reason' => 'UI client preserves legacy capability rows.',
        ], [...$headers, 'Idempotency-Key' => 'ui-cap-preserve'])->assertOk();
        $this->assertSame(1, RoleCapability::query()->where('role_code', $role->code)->count());

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 2,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'capabilities' => [],
            'ui_permissions' => [],
            'reason' => 'Legacy explicit capability replacement.',
        ], [...$headers, 'Idempotency-Key' => 'ui-cap-replace'])->assertOk();
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_stale_role_or_catalog_version_rolls_back_ui_rows_and_writes_one_audit(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_AUDIT');
        $payload = [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read']]],
            'reason' => 'Synthetic UI audit.',
        ];
        $this->putJson('/v1/roles/'.$role->code.'/authorization', $payload, [...$headers, 'Idempotency-Key' => 'ui-audit-ok'])->assertOk();
        $this->assertSame(1, DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->where('aggregate_id', $role->code)->count());

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [...$payload, 'ui_permissions' => []], [...$headers, 'Idempotency-Key' => 'ui-stale-role'])
            ->assertStatus(409)->assertJsonPath('data.reason', 'ROLE_AUTHORIZATION_VERSION_CONFLICT');
        $this->assertSame(1, RoleUiPermission::query()->where('role_code', $role->code)->count());

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [...$payload, 'expected_version' => 2, 'catalog_version' => 999, 'ui_permissions' => []], [...$headers, 'Idempotency-Key' => 'ui-stale-catalog'])
            ->assertStatus(409)->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');
        $this->assertSame(1, (int) RoleUiPermission::query()->where('role_code', $role->code)->value(DB::raw('COUNT(*)')));
    }

    private function catalogVersion(): int
    {
        return (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
    }

    /** @return array{0: array<string, string>} */
    private function roleManager(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        foreach (range(1, 20) as $unitId) {
            $this->organization->knownUnits[$unitId] = true;
        }
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)->create([
            'capability_code' => CapabilityWildcard::WILDCARD,
            'valid_from' => '2025-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
        ]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [['X-CSRF-Token' => $auth['csrf']]];
    }

    private function customRole(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => '合成 UI 授权角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic role for UI authorization tests.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
    }
}
