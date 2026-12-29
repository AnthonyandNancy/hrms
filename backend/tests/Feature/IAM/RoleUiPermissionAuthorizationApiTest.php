<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class RoleUiPermissionAuthorizationApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-12-05T09:00:00Z'));
        config()->set('app.key', 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic ui role api baseline'])->assertExitCode(0);
    }

    public function test_new_line_manager_preset_grants_only_report_read_with_existing_managed_scope(): void
    {
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertSame(['read'], RoleUiPermission::query()
            ->where('role_code', 'LINE_MANAGER')->where('permission_key', 'reporting.report')
            ->pluck('operation_key')->all());
        $this->assertDatabaseHas('role_pages', ['role_code' => 'LINE_MANAGER', 'page_code' => 'reports']);
        $this->assertSame([[
            'capability_code' => 'reporting.report.read', 'anchor_type' => 'MANAGED',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null,
            'field_profile' => 'P2_SENSITIVE',
        ]], RoleCapability::query()->where('role_code', 'LINE_MANAGER')
            ->where('capability_code', 'like', 'reporting.report.%')
            ->get(['capability_code', 'anchor_type', 'anchor_mode', 'anchor_key', 'anchor_id', 'field_profile'])->toArray());
    }

    public function test_new_attendance_presets_include_export_only_for_admin_and_attendance_specialist(): void
    {
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        foreach (['HR_ADMIN', 'ATTENDANCE_SPECIALIST'] as $roleCode) {
            $this->assertEqualsCanonicalizing(
                $roleCode === 'HR_ADMIN' ? ['create', 'delete', 'export', 'import', 'read', 'update'] : ['read', 'export'],
                RoleUiPermission::query()
                    ->where('role_code', $roleCode)
                    ->where('permission_key', 'time.attendance')
                    ->pluck('operation_key')
                    ->all(),
            );
        }

        foreach (['HR_SPECIALIST', 'LINE_MANAGER'] as $roleCode) {
            $this->assertSame(
                ['read'],
                RoleUiPermission::query()
                    ->where('role_code', $roleCode)
                    ->where('permission_key', 'time.attendance')
                    ->pluck('operation_key')
                    ->all(),
            );
        }
    }

    public function test_new_hr_specialist_preset_opens_the_four_read_pages_and_employee_import_only(): void
    {
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        foreach (['people.position', 'people.movement', 'people.contract', 'people.contract.detail'] as $permissionKey) {
            $this->assertSame(['read'], RoleUiPermission::query()
                ->where('role_code', 'HR_SPECIALIST')->where('permission_key', $permissionKey)
                ->pluck('operation_key')->all());
        }
        $this->assertEqualsCanonicalizing(['read', 'import'], RoleUiPermission::query()
            ->where('role_code', 'HR_SPECIALIST')->where('permission_key', 'people.employee')
            ->pluck('operation_key')->all());
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'HR_SPECIALIST', 'anchor_type' => 'SELF', 'capability_code' => 'people.employee.import']);
    }

    public function test_hr_admin_ui_whitelist_has_91_pairs_and_audit_export_remains_separate(): void
    {
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);

        $this->assertSame(91, RoleUiPermission::query()->where('role_code', 'HR_ADMIN')->count());
        $this->assertEqualsCanonicalizing(['create', 'read', 'update'], RoleUiPermission::query()
            ->where('role_code', 'HR_ADMIN')->where('permission_key', 'platform.notification.delivery')
            ->pluck('operation_key')->all());
        $this->assertEqualsCanonicalizing(['create', 'read'], RoleUiPermission::query()
            ->where('role_code', 'HR_ADMIN')->where('permission_key', 'platform.notification.template')
            ->pluck('operation_key')->all());
        $this->assertEqualsCanonicalizing(['read', 'export'], RoleUiPermission::query()
            ->where('role_code', 'SYSTEM_ADMIN')->where('permission_key', 'platform.audit')
            ->pluck('operation_key')->all());
        $this->assertSame(['read'], RoleUiPermission::query()
            ->where('role_code', 'AUDITOR')->where('permission_key', 'platform.audit')
            ->pluck('operation_key')->all());
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => 'HR_SPECIALIST', 'permission_key' => 'platform.notification.delivery']);
    }

    public function test_existing_line_manager_report_read_repair_merges_fresh_snapshot_after_conflict(): void
    {
        [$headers] = $this->roleManager();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        RoleUiPermission::query()->where('role_code', 'LINE_MANAGER')->where('permission_key', 'reporting.report')->delete();
        IamUiPermission::query()->create([
            'permission_key' => 'synthetic.manager.custom', 'operation_key' => 'export',
            'page_code' => 'reports', 'origin' => 'CUSTOM', 'kind' => 'RESOURCE',
            'label_zh' => '合成主管权限', 'operation_label_zh' => '合成导出', 'responsibility_zh' => '合成职责',
            'sort_order' => 90, 'state' => 'ACTIVE', 'configured' => true, 'source_present' => true,
            'catalog_version' => $this->catalogVersion(), 'source_hash' => null,
        ]);
        RoleUiPermission::query()->create([
            'role_code' => 'LINE_MANAGER', 'permission_key' => 'synthetic.manager.custom',
            'operation_key' => 'export', 'created_at' => now(),
        ]);
        $member = User::factory()->create(['auth_version' => 1]);
        $history = UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => 'LINE_MANAGER',
            'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2025-12-31 00:00:00',
            'reason' => 'Synthetic historical membership.', 'auth_version' => 1, 'created_at' => now(),
        ]);
        $binding = UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => 'LINE_MANAGER',
            'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00',
            'reason' => 'Synthetic active membership.', 'auth_version' => 1, 'created_at' => now(),
        ]);
        $historyBefore = $history->fresh()->getAttributes();
        $bindingBefore = $binding->fresh()->getAttributes();
        $url = '/v1/roles/LINE_MANAGER/authorization';
        $snapshot = $this->getJson($url, $headers)->assertOk()->json('data');
        $this->assertNotContains('reporting.report', array_column($snapshot['ui_permissions'], 'permission_key'));
        $this->artisan('iam:seed-role-presets')->assertExitCode(0);
        $this->assertSame($snapshot, $this->getJson($url, $headers)->assertOk()->json('data'));

        $concurrentUi = [...$snapshot['ui_permissions'], ['permission_key' => 'platform.notice', 'operations' => ['read']]];
        $this->putJson($url, [
            'expected_version' => $snapshot['version'], 'catalog_version' => $snapshot['catalog_version'],
            'pages' => $snapshot['page_codes'], 'ui_permissions' => $concurrentUi,
            'reason' => 'Synthetic concurrent unrelated UI choice.',
        ], [...$headers, 'Idempotency-Key' => 'manager-report-concurrent'])->assertOk();
        $concurrent = $this->getJson($url, $headers)->assertOk()->json('data');
        $auditCount = DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->where('aggregate_id', 'LINE_MANAGER')->count();

        $this->putJson($url, [
            'expected_version' => $snapshot['version'], 'catalog_version' => $snapshot['catalog_version'],
            'pages' => $snapshot['page_codes'],
            'ui_permissions' => [...$snapshot['ui_permissions'], ['permission_key' => 'reporting.report', 'operations' => ['read']]],
            'reason' => 'Synthetic stale report read repair.',
        ], [...$headers, 'Idempotency-Key' => 'manager-report-stale'])
            ->assertStatus(409)->assertJsonPath('data.reason', 'ROLE_AUTHORIZATION_VERSION_CONFLICT');
        $this->assertSame($concurrent, $this->getJson($url, $headers)->assertOk()->json('data'));
        $this->assertSame($auditCount, DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->where('aggregate_id', 'LINE_MANAGER')->count());

        $fresh = $this->getJson($url, $headers)->assertOk()->json('data');
        $mergedUi = [...$fresh['ui_permissions'], ['permission_key' => 'reporting.report', 'operations' => ['read']]];
        usort($mergedUi, static fn (array $left, array $right): int => $left['permission_key'] <=> $right['permission_key']);
        $this->putJson($url, [
            'expected_version' => $fresh['version'], 'catalog_version' => $fresh['catalog_version'],
            'pages' => $fresh['page_codes'], 'ui_permissions' => $mergedUi,
            'reason' => 'Synthetic fresh snapshot report read union.',
        ], [...$headers, 'Idempotency-Key' => 'manager-report-fresh'])->assertOk();
        $after = $this->getJson($url, $headers)->assertOk()->json('data');
        $this->assertSame($mergedUi, $after['ui_permissions']);
        $this->assertSame($fresh['version'] + 1, $after['version']);
        $this->assertSame($snapshot['page_codes'], $after['page_codes']);
        $this->assertSame($snapshot['grants'], $after['grants']);
        $this->assertSame($historyBefore, $history->fresh()->getAttributes());
        $this->assertSame($bindingBefore, $binding->fresh()->getAttributes());
        $current = UserRole::query()->where('user_id', $member->id)->where('auth_version', $member->fresh()->auth_version)
            ->where('valid_from', '2026-01-01 00:00:00')->sole();
        $this->assertSame($binding->binding_key, $current->binding_key);
        $this->assertSame($auditCount + 1, DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->where('aggregate_id', 'LINE_MANAGER')->count());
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

        $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.catalog_version', $this->catalogVersion())
            ->assertJsonPath('data.ui_permissions', [
                ['permission_key' => 'people.employee', 'operations' => ['create']],
            ]);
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

    public function test_missing_ui_permissions_is_rejected_without_changing_saved_choices(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_REQUIRED');
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'create',
            'created_at' => now(),
        ]);
        $auditBefore = DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->count();

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'reason' => 'Synthetic incomplete authorization snapshot.',
        ], [...$headers, 'Idempotency-Key' => 'ui-required-missing'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['ui_permissions'], 'data.fields');

        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'create',
        ]);
        $this->assertSame($auditBefore, DB::table('audit_events')->where('action', 'iam.role.authorization.changed')->count());
    }

    public function test_explicit_empty_ui_permissions_clears_choices_and_reads_back_an_empty_array(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_CLEAR');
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
            'ui_permissions' => [],
            'reason' => 'Explicit empty clears UI rows.',
        ], [...$headers, 'Idempotency-Key' => 'ui-clear-explicit'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2)
            ->assertJsonPath('data.ui_permissions', []);
        $this->assertDatabaseCount('role_ui_permissions', 0);
        $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('data.catalog_version', $this->catalogVersion())
            ->assertJsonPath('data.page_codes', [])
            ->assertJsonPath('data.ui_permissions', []);
    }

    public function test_round_trip_business_save_preserves_ui_capabilities_and_member_bindings(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_ROUND_TRIP');
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'time.attendance.read',
            'anchor_type' => 'ORG_UNIT',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '7',
            'anchor_id' => 7,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $member = User::factory()->create(['auth_version' => 1]);
        $binding = UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $member->id, 'reason' => 'Synthetic membership to preserve.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'row_version' => 1, 'created_at' => now(),
        ]);
        $bindingBefore = $binding->fresh()->getAttributes();

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['create']]],
            'reason' => 'Synthetic initial exact UI choice.',
        ], [...$headers, 'Idempotency-Key' => 'ui-round-trip-initial'])->assertOk();
        $snapshot = $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('data.catalog_version', $this->catalogVersion())
            ->json('data');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => $snapshot['version'],
            'catalog_version' => $snapshot['catalog_version'],
            'pages' => [...$snapshot['page_codes'], 'attendance'],
            'ui_permissions' => $snapshot['ui_permissions'],
            'reason' => 'Synthetic business save adds an independent page.',
        ], [...$headers, 'Idempotency-Key' => 'ui-round-trip-page'])->assertOk();
        $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.version', 3)
            ->assertJsonPath('data.page_codes', ['attendance'])
            ->assertJsonPath('data.ui_permissions', [['permission_key' => 'people.employee', 'operations' => ['create']]])
            ->assertJsonPath('data.grants', [[
                'capability' => 'time.attendance.read', 'anchor_type' => 'ORG_UNIT', 'anchor_mode' => 'FIXED',
                'anchor_key' => '7', 'anchor_id' => 7, 'field_profile' => 'P1_INTERNAL',
            ]]);
        $this->assertSame($bindingBefore, $binding->fresh()->getAttributes());
        $currentBindings = UserRole::query()->where('role_code', $role->code)
            ->where('auth_version', (int) $member->fresh()->auth_version)->get();
        $this->assertCount(1, $currentBindings);
        $this->assertSame((string) $binding->binding_key, (string) $currentBindings->sole()->binding_key);
        $this->assertSame('ACTIVE', (string) $currentBindings->sole()->state);
        $this->assertSame(1, RoleUiPermission::query()->where('role_code', $role->code)->count());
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

    public function test_active_ui_choice_survives_unrelated_catalog_revision_bump(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_REVISION_BUMP');
        $nextVersion = $this->catalogVersion() + 1;
        IamCatalogRevision::query()->create([
            'version' => $nextVersion,
            'registry_digest' => str_repeat('b', 64),
            'status' => 'PUBLISHED',
            'diff_json' => ['reason' => 'Synthetic unrelated revision bump.'],
            'reason' => 'Synthetic unrelated revision bump.',
            'published_at' => now(),
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $nextVersion,
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['create']]],
            'reason' => 'Synthetic active UI choice after unrelated revision bump.',
        ], [...$headers, 'Idempotency-Key' => 'ui-revision-bump-active'])
            ->assertOk();

        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'create',
        ]);
    }

    public function test_existing_ui_choice_on_disabled_ancestor_is_preserved_when_editing_another_branch(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_PAUSED_PRESERVE');
        RoleUiPermission::query()->create([
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'created_at' => now(),
        ]);
        $hrPage = IamPage::query()->where('page_code', 'hr-employees')->firstOrFail();
        IamPage::query()->whereKey($hrPage->parent_id)->update(['state' => 'DISABLED']);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read']]],
            'reason' => 'Synthetic preserve of paused ancestor choice.',
        ], [...$headers, 'Idempotency-Key' => 'ui-paused-ancestor-preserve'])
            ->assertOk();

        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => $role->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
    }

    public function test_new_ui_choice_on_disabled_page_is_rejected_without_writing(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_PAUSED_REJECT');
        IamPage::query()->where('page_code', 'hr-employees')->update(['state' => 'DISABLED']);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'people.employee', 'operations' => ['read']]],
            'reason' => 'Synthetic reject of new paused UI choice.',
        ], [...$headers, 'Idempotency-Key' => 'ui-paused-new-reject'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_UI_OPERATION');

        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code]);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
    }

    public function test_copy_excludes_ui_choice_owned_by_disabled_page(): void
    {
        [$headers] = $this->roleManager();
        $source = $this->customRole('TEMP_UI_PAUSED_COPY_SOURCE');
        RoleUiPermission::query()->create([
            'role_code' => $source->code,
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'created_at' => now(),
        ]);
        IamPage::query()->where('page_code', 'hr-employees')->update(['state' => 'DISABLED']);

        $this->postJson('/v1/roles/'.$source->code.'/copy', [
            'code' => 'TEMP_UI_PAUSED_COPY_RESULT',
            'name' => 'Synthetic paused copy result',
            'purpose' => 'Synthetic paused UI copy.',
        ], [...$headers, 'Idempotency-Key' => 'ui-paused-copy'])
            ->assertCreated();

        $this->assertDatabaseMissing('role_ui_permissions', [
            'role_code' => 'TEMP_UI_PAUSED_COPY_RESULT',
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
        ]);
    }

    public function test_paused_page_and_ui_snapshot_roundtrips_when_editing_another_branch(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_PAUSED_PAGE_ROUNDTRIP');
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => now()]);
        RoleUiPermission::query()->create(['role_code' => $role->code, 'permission_key' => 'people.employee', 'operation_key' => 'read', 'created_at' => now()]);
        $page = IamPage::query()->where('page_code', 'hr-employees')->firstOrFail();
        IamPage::query()->whereKey($page->parent_id)->update(['state' => 'DISABLED']);
        $snapshot = $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)->assertOk()
            ->assertJsonPath('data.page_codes', ['hr-employees'])->assertJsonPath('data.ui_permissions.0.operations', ['read'])->json('data');
        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => $snapshot['version'], 'catalog_version' => $snapshot['catalog_version'],
            'pages' => $snapshot['page_codes'], 'ui_permissions' => [...$snapshot['ui_permissions'], ['permission_key' => 'time.attendance', 'operations' => ['create']]],
            'reason' => 'Synthetic paused page snapshot roundtrip.',
        ], [...$headers, 'Idempotency-Key' => 'ui-paused-page-roundtrip'])->assertOk();
        $this->assertDatabaseHas('role_pages', ['role_code' => $role->code, 'page_code' => 'hr-employees']);
        $this->assertDatabaseHas('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'people.employee', 'operation_key' => 'read']);
        $this->assertDatabaseHas('role_ui_permissions', ['role_code' => $role->code, 'permission_key' => 'time.attendance', 'operation_key' => 'create']);
    }

    public function test_database_forged_ui_identity_cannot_be_granted_as_a_compiled_control(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_FORGED_SOURCE');
        IamUiPermission::query()->create(['permission_key' => 'synthetic.forged', 'operation_key' => 'read', 'page_code' => 'hr-employees',
            'kind' => 'RESOURCE', 'label_zh' => '合成伪造控件', 'operation_label_zh' => '合成读取', 'responsibility_zh' => '负例',
            'sort_order' => 900, 'configured' => true, 'source_present' => true, 'state' => 'ACTIVE',
            'catalog_version' => $this->catalogVersion(), 'source_hash' => str_repeat('a', 64)]);
        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1, 'catalog_version' => $this->catalogVersion(), 'pages' => [],
            'ui_permissions' => [['permission_key' => 'synthetic.forged', 'operations' => ['read']]], 'reason' => 'Synthetic forged identity rejection.',
        ], [...$headers, 'Idempotency-Key' => 'ui-forged-source'])->assertUnprocessable()->assertJsonPath('data.reason', 'UNKNOWN_UI_PERMISSION');
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => $role->code]);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
    }

    public function test_custom_ui_permission_can_be_granted_and_read_back_without_capability_grants(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UI_CUSTOM_GRANT');
        IamUiPermission::query()->create([
            'permission_key' => 'synthetic.custom.role',
            'operation_key' => 'export',
            'page_code' => 'hr-employees',
            'origin' => 'CUSTOM',
            'kind' => 'RESOURCE',
            'label_zh' => '自定义角色权限',
            'operation_label_zh' => '导出自定义角色数据',
            'responsibility_zh' => '合成自定义角色职责',
            'sort_order' => 90,
            'state' => 'ACTIVE',
            'configured' => true,
            'source_present' => true,
            'catalog_version' => $this->catalogVersion(),
            'source_hash' => null,
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [['permission_key' => 'synthetic.custom.role', 'operations' => ['export']]],
            'reason' => 'Synthetic custom UI role grant.',
        ], [...$headers, 'Idempotency-Key' => 'ui-custom-role-grant'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);

        $this->assertSame(['export'], RoleUiPermission::query()
            ->where('role_code', $role->code)
            ->where('permission_key', 'synthetic.custom.role')
            ->pluck('operation_key')
            ->all());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
        $this->getJson('/v1/roles/'.$role->code.'/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.ui_permissions', [
                ['permission_key' => 'synthetic.custom.role', 'operations' => ['export']],
            ]);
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
