<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class RoleAuthorizationApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
    }

    public function test_role_authorization_waits_for_catalog_lock_before_command_transaction(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('LOCK_ROLE_AUTHORIZATION');
        $headers['Idempotency-Key'] = 'lock-role-authorization';
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->putJson('/v1/roles/'.$role->code.'/authorization', [
                'expected_version' => 1,
                'catalog_version' => $this->catalogVersion(),
                'pages' => [],
                'ui_permissions' => [],
                'capabilities' => [],
                'reason' => 'Synthetic lock order check',
            ], $headers)
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertSame(1, (int) $role->fresh()->version);
            $this->assertSame(0, RolePage::query()->where('role_code', (string) $role->code)->count());
            $this->assertSame(0, RoleCapability::query()->where('role_code', (string) $role->code)->count());
        } finally {
            $lock->release();
        }
    }

    public function test_atomic_authorization_replaces_pages_and_capabilities_with_anchor_id(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $headers['Idempotency-Key'] = 'role-authorization-'.substr(hash('sha256', $this->name()), 0, 16);
        $this->customRole('TEMP_ATOMIC');
        RolePage::query()->create(['role_code' => 'TEMP_ATOMIC', 'page_code' => 'hr-employees', 'created_at' => now()]);

        $this->putJson('/v1/roles/TEMP_ATOMIC/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees', 'system-roles'],
            'ui_permissions' => [],
            'capabilities' => [
                [
                    'capability' => 'people.employee.read',
                    'anchor_type' => 'ORG_UNIT',
                    'anchor_id' => 7,
                    'field_profile' => 'P1_INTERNAL',
                ],
                [
                    'capability' => 'iam.role.read',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ],
                [
                    'capability' => 'people.employee.manage',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ],
            ],
            'reason' => 'Synthetic atomic authorization',
        ], $headers)->assertOk();

        $this->assertSame(
            ['hr-employees', 'system-roles'],
            RolePage::query()->where('role_code', 'TEMP_ATOMIC')->orderBy('page_code')->pluck('page_code')->all(),
        );
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'TEMP_ATOMIC',
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'ORG_UNIT',
            'anchor_id' => 7,
        ]);
        $this->assertSame(
            ['iam.role.read', 'people.employee.manage', 'people.employee.read'],
            RoleCapability::query()
                ->where('role_code', 'TEMP_ATOMIC')
                ->orderBy('capability_code')
                ->pluck('capability_code')
                ->all(),
        );
    }

    public function test_org_anchor_without_anchor_id_is_rejected_without_partial_writes(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $headers['Idempotency-Key'] = 'role-authorization-'.substr(hash('sha256', $this->name()), 0, 16);
        $role = $this->customRole('TEMP_ANCHORLESS');
        RolePage::query()->create(['role_code' => 'TEMP_ANCHORLESS', 'page_code' => 'hr-employees', 'created_at' => now()]);
        $auditBefore = DB::table('audit_events')->count();

        $this->putJson('/v1/roles/TEMP_ANCHORLESS/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-departments'],
            'ui_permissions' => [],
            'capabilities' => [
                [
                    'capability' => 'org.unit.read',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ],
                [
                    'capability' => 'org.unit.manage',
                    'anchor_type' => 'ORG_UNIT',
                    'field_profile' => 'P1_INTERNAL',
                ],
            ],
            'reason' => 'Synthetic rejected authorization',
        ], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_ID_REQUIRED');

        $this->assertSame(['hr-employees'], RolePage::query()
            ->where('role_code', 'TEMP_ANCHORLESS')->pluck('page_code')->all());
        $this->assertSame(0, RoleCapability::query()->where('role_code', 'TEMP_ANCHORLESS')->count());
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertSame($auditBefore, DB::table('audit_events')->count());
    }

    public function test_action_capability_requires_its_page_and_the_whole_request_rolls_back(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $headers['Idempotency-Key'] = 'role-authorization-'.substr(hash('sha256', $this->name()), 0, 16);
        $this->customRole('TEMP_PAGE_ONLY');
        RolePage::query()->create(['role_code' => 'TEMP_PAGE_ONLY', 'page_code' => 'hr-employees', 'created_at' => now()]);

        $this->putJson('/v1/roles/TEMP_PAGE_ONLY/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['system-roles'],
            'ui_permissions' => [],
            'capabilities' => [
                [
                    'capability' => 'iam.role.read',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ],
                [
                    'capability' => 'iam.page.create',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ],
            ],
            'reason' => 'Synthetic missing action page',
        ], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'PAGE_REQUIRED_FOR_ACTION');

        $this->assertSame(['hr-employees'], RolePage::query()
            ->where('role_code', 'TEMP_PAGE_ONLY')->pluck('page_code')->all());
        $this->assertSame(0, RoleCapability::query()->where('role_code', 'TEMP_PAGE_ONLY')->count());
    }

    public function test_protected_super_admin_authorization_is_read_only_but_ordinary_copy_keeps_available_pages_and_actions(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        [$headers] = $this->roleManager();
        $headers['Idempotency-Key'] = 'role-authorization-'.substr(hash('sha256', $this->name()), 0, 16);

        $this->putJson('/v1/roles/SUPER_ADMIN/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['system-roles'],
            'ui_permissions' => [],
            'capabilities' => [],
            'reason' => 'Synthetic template mutation',
        ], $headers)
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_ROLE_IMMUTABLE');

        $sourceCapabilities = RoleCapability::query()
            ->where('role_code', 'HR_ADMIN')
            ->orderBy('capability_code')
            ->pluck('capability_code')
            ->all();

        $this->postJson('/v1/roles/HR_ADMIN/copy', [
            'code' => 'TEMP_HR_ADMIN_COPY',
            'name' => '人力资源管理员副本',
            'purpose' => 'Synthetic copied role for authorization tests.',
            'owner' => 1,
        ], [...$headers, 'Idempotency-Key' => 'role-copy-'.substr(hash('sha256', $this->name()), 0, 16)])->assertCreated();

        $sourcePages = RolePage::query()->where('role_code', 'HR_ADMIN')->orderBy('page_code')->pluck('page_code')->all();
        $assignablePages = array_fill_keys($this->app->make(\App\Modules\IAM\Authorization\PermissionResourceCatalog::class)->assignablePageCodes(), true);
        $expectedPages = array_values(array_filter($sourcePages, static fn (string $pageCode): bool => isset($assignablePages[$pageCode])));
        $this->assertSame(
            $expectedPages,
            RolePage::query()->where('role_code', 'TEMP_HR_ADMIN_COPY')->orderBy('page_code')->pluck('page_code')->all(),
        );
        $this->assertSame($sourcePages, RolePage::query()->where('role_code', 'HR_ADMIN')->orderBy('page_code')->pluck('page_code')->all());
        $this->assertSame(
            $sourceCapabilities,
            RoleCapability::query()->where('role_code', 'TEMP_HR_ADMIN_COPY')->orderBy('capability_code')->pluck('capability_code')->all(),
        );
    }

    public function test_atomic_role_authorization_bumps_each_member_generation_once(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_ONE_REPLAY');
        $member = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic one replay fixture.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic single replay authorization.',
        ], [...$headers, 'Idempotency-Key' => 'role-one-replay'])->assertOk();

        $this->assertSame(2, (int) $member->fresh()->auth_version);
    }

    public function test_atomic_authorization_rejects_an_anchor_parameter_key_over_64_characters(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_LONG_PARAMETER');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_mode' => 'BINDING',
                'anchor_key' => str_repeat('x', 65),
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic overlong parameter key.',
        ], [...$headers, 'Idempotency-Key' => 'role-long-parameter'])->assertStatus(422);

        $this->assertSame(0, RoleCapability::query()
            ->where('role_code', $role->code)
            ->count());
    }

    public function test_authorization_requires_expected_catalog_versions_and_idempotency_key(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_REQUIRED_VERSIONS');
        $headers['Idempotency-Key'] = 'role-required-versions';

        $readGrant = [[
            'capability' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]];

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => $readGrant,
        ], $headers)
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['expected_version'], 'data.fields');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => $readGrant,
        ], $headers)
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['catalog_version'], 'data.fields');

        unset($headers['Idempotency-Key']);
        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => $readGrant,
        ], $headers)
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertSame(0, RolePage::query()->where('role_code', $role->code)->count());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_each_selected_page_requires_its_read_grant(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_MISSING_PAGE_READ');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [],
            'reason' => 'Synthetic missing page read.',
        ], [...$headers, 'Idempotency-Key' => 'role-missing-page-read'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_READ_REQUIRED');

        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertSame(0, RolePage::query()->where('role_code', $role->code)->count());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_same_capability_can_be_granted_for_two_org_units(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_TWO_ORG_UNITS');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [
                [
                    'capability' => 'people.employee.read',
                    'anchor_type' => AnchorType::ORG_UNIT->value,
                    'anchor_mode' => 'FIXED',
                    'anchor_id' => 7,
                    'field_profile' => FieldProfile::P1_INTERNAL->value,
                ],
                [
                    'capability' => 'people.employee.read',
                    'anchor_type' => AnchorType::ORG_UNIT->value,
                    'anchor_mode' => 'FIXED',
                    'anchor_id' => 8,
                    'field_profile' => FieldProfile::P1_INTERNAL->value,
                ],
            ],
            'reason' => 'Synthetic two organization ranges.',
        ], [...$headers, 'Idempotency-Key' => 'role-two-org-units'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);

        $this->assertSame([7, 8], RoleCapability::query()
            ->where('role_code', $role->code)
            ->where('capability_code', 'people.employee.read')
            ->orderBy('anchor_id')
            ->pluck('anchor_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all());
    }

    public function test_duplicate_capability_anchor_tuple_is_rejected_without_writes(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_DUPLICATE_TUPLE');
        $grant = [
            'capability' => 'people.employee.read',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => 7,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ];

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [$grant, $grant],
            'reason' => 'Synthetic duplicate grant.',
        ], [...$headers, 'Idempotency-Key' => 'role-duplicate-tuple'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'DUPLICATE_CAPABILITY_GRANT');

        $this->assertDatabaseHas('roles', ['code' => $role->code, 'version' => 1]);
        $this->assertSame(0, RolePage::query()->where('role_code', $role->code)->count());
        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_dynamic_case_grant_is_stored_without_a_concrete_anchor_id(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_DYNAMIC_CASE');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'workflow.case.decide',
                'anchor_type' => AnchorType::CASE->value,
                'anchor_mode' => 'DYNAMIC',
                'anchor_key' => 'assigned_case',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic dynamic assigned-case scope.',
        ], [...$headers, 'Idempotency-Key' => 'role-dynamic-case'])
            ->assertOk();

        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => 'TEMP_DYNAMIC_CASE',
            'capability_code' => 'workflow.case.decide',
            'anchor_type' => 'CASE',
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => 'assigned_case',
            'anchor_id' => null,
        ]);
    }

    public function test_binding_anchor_mode_is_rejected_as_unknown(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_BINDING_RETIRED');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_mode' => 'BINDING',
                'anchor_key' => 'department',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic retired binding mode.',
        ], [...$headers, 'Idempotency-Key' => 'role-binding-retired'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_MODE_INVALID');

        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_dynamic_grant_rejects_an_unlisted_anchor_key_and_a_mismatched_anchor_type(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_DYNAMIC_INVALID');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'workflow.case.decide',
                'anchor_type' => AnchorType::CASE->value,
                'anchor_mode' => 'DYNAMIC',
                'anchor_key' => 'department',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic unlisted dynamic anchor key.',
        ], [...$headers, 'Idempotency-Key' => 'role-dynamic-bad-key'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_KEY_NOT_SUPPORTED');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'payroll.run.read',
                'anchor_type' => AnchorType::PAYROLL_RUN->value,
                'anchor_mode' => 'DYNAMIC',
                'anchor_key' => 'assigned_case',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P2_SENSITIVE->value,
            ]],
            'reason' => 'Synthetic dynamic anchor type mismatch.',
        ], [...$headers, 'Idempotency-Key' => 'role-dynamic-bad-type'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_TYPE_NOT_SUPPORTED');

        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_dynamic_grant_rejects_a_concrete_anchor_id(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_DYNAMIC_WITH_ID');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'workflow.case.decide',
                'anchor_type' => AnchorType::CASE->value,
                'anchor_mode' => 'DYNAMIC',
                'anchor_key' => 'assigned_case',
                'anchor_id' => 9,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic dynamic grant with concrete id.',
        ], [...$headers, 'Idempotency-Key' => 'role-dynamic-with-id'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED');

        $this->assertSame(0, RoleCapability::query()->where('role_code', $role->code)->count());
    }

    public function test_successful_authorization_writes_one_role_audit_event(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_SINGLE_AUDIT');
        $headers['Idempotency-Key'] = 'role-single-audit';
        $payload = [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic single role audit.',
        ];

        $this->putJson('/v1/roles/'.$role->code.'/authorization', $payload, $headers)
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);
        $this->putJson('/v1/roles/'.$role->code.'/authorization', $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame(1, DB::table('audit_events')
            ->where('action', 'iam.role.authorization.changed')
            ->where('aggregate_type', 'role')
            ->where('aggregate_id', $role->code)
            ->count());
    }

    public function test_role_authorization_uses_the_shared_catalog_lock_even_before_first_publication(): void
    {
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_CATALOG_LOCKED');
        \App\Modules\IAM\Models\IamCatalogRevision::query()->delete();
        $this->assertSame(0, $this->catalogVersion());
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = Cache::lock(CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->putJson('/v1/roles/'.$role->code.'/authorization', [
                'expected_version' => 1,
                'catalog_version' => 0,
                'pages' => ['hr-employees'],
                'ui_permissions' => [],
                'capabilities' => [[
                    'capability' => 'people.employee.read', 'anchor_type' => AnchorType::COMPANY->value,
                    'anchor_mode' => 'FIXED', 'anchor_id' => null, 'field_profile' => FieldProfile::P1_INTERNAL->value,
                ]],
                'reason' => 'Synthetic initial publication lock guard.',
            ], [...$headers, 'Idempotency-Key' => 'role-first-catalog-lock'])
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
        } finally {
            $lock->release();
        }

        $this->assertDatabaseHas('roles', ['code' => 'TEMP_CATALOG_LOCKED', 'version' => 1]);
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'TEMP_CATALOG_LOCKED']);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'TEMP_CATALOG_LOCKED']);
    }

    public function test_action_grant_with_unknown_owner_is_rejected_but_compiled_page_read_is_allowed(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_UNKNOWN_ACTION_OWNER');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['system-roles'],
            'ui_permissions' => [],
            'capabilities' => [
                ['capability' => 'iam.role.read', 'anchor_type' => AnchorType::COMPANY->value,
                    'anchor_mode' => 'FIXED', 'anchor_id' => null, 'field_profile' => FieldProfile::P1_INTERNAL->value],
                ['capability' => 'iam.role.assign-users', 'anchor_type' => AnchorType::COMPANY->value,
                    'anchor_mode' => 'FIXED', 'anchor_id' => null, 'field_profile' => FieldProfile::P1_INTERNAL->value],
            ],
            'reason' => 'Synthetic ownerless action rejection.',
        ], [...$headers, 'Idempotency-Key' => 'role-unknown-owner'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ACTION_OWNER_UNKNOWN');

        $this->assertSame(1, (int) $role->fresh()->version);
        $this->assertDatabaseMissing('role_pages', ['role_code' => $role->code]);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'iam.binding.manage', 'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED', 'anchor_id' => null, 'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic registered service action owner exception.',
        ], [...$headers, 'Idempotency-Key' => 'role-service-action-owner'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 2,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read', 'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED', 'anchor_id' => null, 'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Synthetic compiled read exception.',
        ], [...$headers, 'Idempotency-Key' => 'role-compiled-read-only'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 3);
    }

    public function test_role_authorization_accepts_attendance_export_when_attendance_page_is_granted(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_ATT_EXPORT');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => ['attendance'],
            'ui_permissions' => [],
            'capabilities' => [
                [
                    'capability' => 'time.attendance.read',
                    'anchor_type' => AnchorType::ORG_UNIT->value,
                    'anchor_id' => 3,
                    'field_profile' => FieldProfile::P1_INTERNAL->value,
                ],
                [
                    'capability' => 'time.attendance.export',
                    'anchor_type' => AnchorType::ORG_UNIT->value,
                    'anchor_id' => 3,
                    'field_profile' => FieldProfile::P2_SENSITIVE->value,
                ],
            ],
            'reason' => 'Synthetic attendance export owner test.',
        ], [...$headers, 'Idempotency-Key' => 'role-attendance-export-owner'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);

        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'time.attendance.export',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 3,
        ]);
    }

    public function test_attendance_export_requires_owning_page(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_ATT_EXPORT_NO_PAGE');

        $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => [],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'time.attendance.export',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 3,
                'field_profile' => FieldProfile::P2_SENSITIVE->value,
            ]],
            'reason' => 'Synthetic attendance export page requirement.',
        ], [...$headers, 'Idempotency-Key' => 'role-attendance-export-no-page'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_REQUIRED_FOR_ACTION');

        $this->assertSame(1, (int) $role->fresh()->version);
        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => $role->code,
            'capability_code' => 'time.attendance.export',
        ]);
    }

    public function test_ownerless_get_capabilities_remain_rejected(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$headers] = $this->roleManager();
        $role = $this->customRole('TEMP_OWNERLESS_GETS');

        foreach (['time.punch.read', 'time.calendar.read', 'time.attendance.rule.read', 'org.tree.read'] as $index => $capability) {
            $this->putJson('/v1/roles/'.$role->code.'/authorization', [
                'expected_version' => 1,
                'catalog_version' => $this->catalogVersion(),
                'pages' => [],
                'ui_permissions' => [],
                'capabilities' => [[
                    'capability' => $capability,
                    'anchor_type' => AnchorType::COMPANY->value,
                    'anchor_id' => null,
                    'field_profile' => $capability === 'org.tree.read'
                        ? FieldProfile::P0_PUBLIC->value
                        : FieldProfile::P1_INTERNAL->value,
                ]],
                'reason' => 'Synthetic ownerless GET rejection.',
            ], [...$headers, 'Idempotency-Key' => 'role-ownerless-get-'.$index])
                ->assertUnprocessable()
                ->assertJsonPath('data.reason', 'ACTION_OWNER_UNKNOWN');
        }

        $this->assertSame(1, (int) $role->fresh()->version);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => $role->code]);
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @return array{0: array<string, string>}
     */
    private function roleManager(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        foreach (range(1, 20) as $unitId) {
            $this->organization->knownUnits[$unitId] = true;
        }
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        foreach ([
            'iam.role.manage',
            'iam.permission.read',
            'org.unit.manage',
            'people.employee.manage',
        ] as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [['X-CSRF-Token' => $auth['csrf']]];
    }

    private function customRole(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => '合成授权测试角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic role for atomic authorization tests.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
    }
}
