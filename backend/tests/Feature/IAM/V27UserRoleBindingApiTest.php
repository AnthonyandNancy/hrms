<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\PermissionProjection;
use App\Modules\IAM\Http\Controllers\UserAdminController;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Modules\Payroll\Authorization\EloquentPayrollRunMembershipDirectory;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\PayrollScheme;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthorityPlanner;
use App\Shared\Authorization\SodRules;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27UserRoleBindingApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_replacement_requires_sod_acknowledgement_for_cumulative_role_risk(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_SOD_BINDING_MANAGER', 'iam.binding.manage');
        $this->seedFixedBindingRole('USER_SOD_AUDITOR', 'iam.audit.read');
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.audit.read', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        $beforeEvents = DB::table('auth_events')->count();

        try {
            app(UserRoleBindingService::class)->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [
                    ['role_code' => 'USER_SOD_BINDING_MANAGER', 'parameters' => [], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                    ['role_code' => 'USER_SOD_AUDITOR', 'parameters' => [], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                ],
                'Synthetic cumulative SoD risk without acknowledgement',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('Cumulative capability risks require explicit acknowledgement.');
        } catch (ValidationException $exception) {
            $this->assertSame('SOD_RISK_NOT_ACKNOWLEDGED', $exception->details()['reason'] ?? null);
            $this->assertSame('iam.audit.read', $exception->details()['risks'][0]['pair'][0]);
            $this->assertSame('iam.binding.manage', $exception->details()['risks'][0]['pair'][1]);
        }

        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id]);
        $this->assertSame($beforeEvents, DB::table('auth_events')->count());
    }

    public function test_acknowledged_sod_risk_is_returned_and_audited_on_replacement(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_SOD_BINDING_MANAGER', 'iam.binding.manage');
        $this->seedFixedBindingRole('USER_SOD_AUDITOR', 'iam.audit.read');
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.audit.read', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.binding.manage', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);

        $result = app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [
                ['role_code' => 'USER_SOD_BINDING_MANAGER', 'parameters' => [], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                ['role_code' => 'USER_SOD_AUDITOR', 'parameters' => [], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
            ],
            'Synthetic acknowledged cumulative SoD risk',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
            acknowledgeSodRisk: true,
        );

        $expectedRisks = [[
            'pair' => ['iam.audit.read', 'iam.binding.manage'],
            'kind' => SodRules::KIND_CUMULATIVE,
        ]];
        $this->assertSame($expectedRisks, $result['warnings']);
        $event = DB::table('auth_events')->where('event_type', 'security.sod_risk_accepted')->sole();
        $metadata = json_decode((string) $event->metadata_json, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame((int) $target->id, $metadata['target_user_id']);
        $this->assertSame($expectedRisks, $metadata['risks']);
    }

    public function test_controller_rejects_unacknowledged_sod_risk_and_passes_acknowledgement(): void
    {
        [$actor] = $this->roleManager();
        app(AuthenticationContext::class)->set(new AuthenticatedPrincipal(
            userId: (int) $actor->id,
            employmentId: 1,
            authVersion: (int) $actor->auth_version,
            privileged: false,
            mfa: true,
            sessionId: 'synthetic-step10-controller-test',
        ));
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_SOD_BINDING_MANAGER', 'iam.binding.manage');
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.audit.read', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        $payload = [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [[
                'role_code' => 'USER_SOD_BINDING_MANAGER',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'reason' => 'Synthetic controller SoD acknowledgement',
        ];
        $controller = app(UserAdminController::class);

        try {
            $controller->replaceRoleBindings(Request::create('/test', 'PUT', $payload), (int) $target->id);
            $this->fail('Controller must reject a risky replacement without acknowledgement.');
        } catch (ValidationException $exception) {
            $this->assertSame('SOD_RISK_NOT_ACKNOWLEDGED', $exception->details()['reason'] ?? null);
        }
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id]);

        $response = $controller->replaceRoleBindings(
            Request::create('/test', 'PUT', [...$payload, 'acknowledge_sod_risk' => true]),
            (int) $target->id,
        );
        $this->assertSame(200, $response->getStatusCode());
        $body = $response->getData(true);
        $expectedRisks = [[
            'pair' => ['iam.audit.read', 'iam.binding.manage'],
            'kind' => SodRules::KIND_CUMULATIVE,
        ]];
        $this->assertSame($expectedRisks, $body['data']['warnings']);
        $event = DB::table('auth_events')->where('event_type', 'security.sod_risk_accepted')->sole();
        $metadata = json_decode((string) $event->metadata_json, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame((int) $target->id, $metadata['target_user_id']);
        $this->assertSame($expectedRisks, $metadata['risks']);
    }

    public function test_role_binding_http_classifies_sod_and_complete_valid_submission(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor, $baseHeaders] = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = [...$baseHeaders, 'X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        // The actor's wildcard ceiling ends in 2030, so keep the synthetic successful binding inside that window.
        AuthorityBinding::query()->where('principal_id', (int) $actor->id)->update(['valid_to' => null]);
        $this->seedFixedBindingRole('USER_HTTP_SUCCESS', 'people.employee.read');
        $this->seedFixedBindingRole('USER_HTTP_SOD_WRITER', 'iam.binding.manage');
        $this->seedFixedBindingRole('USER_HTTP_SOD_AUDITOR', 'iam.audit.read');
        $catalogVersion = $this->publishedCatalogVersion();
        $payload = [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'bindings' => [[
                'role_code' => 'USER_HTTP_SUCCESS',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => null,
            ]],
            'reason' => 'Synthetic complete assignment',
            'acknowledge_sod_risk' => false,
        ];

        $success = $this->putJson('/v1/users/'.$target->id.'/role-bindings', $payload, $headers)
            ->assertOk();
        $this->assertSame([], $success->json('data.warnings'));
        $this->assertDatabaseHas('user_roles', ['user_id' => (int) $target->id, 'role_code' => 'USER_HTTP_SUCCESS']);

        $sodTarget = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $sodTarget->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'iam.audit.read', 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        $sodPayload = [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'bindings' => [[
                'role_code' => 'USER_HTTP_SOD_WRITER',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => null,
            ]],
            'reason' => 'Synthetic SoD assignment HTTP classification',
            'acknowledge_sod_risk' => false,
        ];
        $this->putJson('/v1/users/'.$sodTarget->id.'/role-bindings', $sodPayload, $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'SOD_RISK_NOT_ACKNOWLEDGED')
            ->assertJsonPath('data.fields.acknowledge_sod_risk.0', 'This replacement creates a separation-of-duties risk. Confirm to proceed.');

        $this->putJson('/v1/users/'.$sodTarget->id.'/role-bindings', [...$sodPayload, 'acknowledge_sod_risk' => true], [...$headers, 'Idempotency-Key' => 'sod-confirm-http'])
            ->assertOk()
            ->assertJsonPath('data.warnings.0.pair.0', 'iam.audit.read')
            ->assertJsonPath('data.warnings.0.pair.1', 'iam.binding.manage');
        $this->assertDatabaseHas('auth_events', ['event_type' => 'security.sod_risk_accepted']);
    }

    public function test_role_binding_http_routes_return_current_axis_with_strict_date_and_null_end(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_HTTP_BINDING', 'people.employee.read');
        $catalogVersion = $this->publishedCatalogVersion();

        $this->getJson('/v1/users/'.$target->id.'/role-bindings', $headers)
            ->assertOk()
            ->assertJsonPath('data.expected_version', 1)
            ->assertJsonPath('data.current', []);

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'bindings' => [[
                'role_code' => 'USER_HTTP_BINDING',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'reason' => 'Synthetic strict-date HTTP replacement',
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.bindings.0.role_code', 'USER_HTTP_BINDING')
            ->assertJsonPath('data.bindings.0.valid_from', '2026-11-23')
            ->assertJsonPath('data.bindings.0.valid_to', '2027-01-01')
            ->assertJsonPath('data.row_version', 2);

        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => 'USER_HTTP_BINDING',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'state' => 'ACTIVE',
        ]);

        $this->getJson('/v1/users/'.$target->id.'/role-bindings', $headers)
            ->assertOk()
            ->assertJsonPath('data.current.0.role_code', 'USER_HTTP_BINDING')
            ->assertJsonPath('data.current.0.valid_from', '2026-11-23')
            ->assertJsonPath('data.current.0.valid_to', '2027-01-01');

        $users = $this->getJson('/v1/users?page=1&page_size=100', $headers)->assertOk();
        /** @var list<array<string, mixed>> $items */
        $items = $users->json('data.items');
        $item = collect($items)->firstWhere('id', (int) $target->id);
        $this->assertIsArray($item);
        $this->assertSame('2026-11-23', $item['roles'][0]['valid_from']);
        $this->assertSame('2027-01-01', $item['roles'][0]['valid_to']);

        $projection = app(PermissionProjection::class)
            ->forUser((int) $target->id, (int) $target->fresh()->auth_version);
        /** @var list<array{code: string, name: string, valid_from: string, valid_to: string|null}> $projectedRoles */
        $projectedRoles = $projection['roles'];
        $projectedRole = collect($projectedRoles)->firstWhere('code', 'USER_HTTP_BINDING');
        $this->assertIsArray($projectedRole);
        $this->assertSame('2026-11-23', $projectedRole['valid_from']);
        $this->assertSame('2027-01-01', $projectedRole['valid_to']);
    }

    public function test_http_assigned_case_binding_requires_explicit_null_and_preserves_marker(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedRoleWithAnchor('HR_ADMIN', 'workflow.case.decide', 'case', AnchorType::CASE);
        $this->seedRoleWithAnchor('UNREGISTERED_CASE_ROLE', 'workflow.case.decide', 'case', AnchorType::CASE);
        $parameter = ['key' => 'case', 'anchor_type' => 'CASE'];
        $assignment = ['valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'];
        $path = '/v1/users/'.$target->id.'/role-bindings';
        $base = [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'reason' => 'Assign pending approval cases',
        ];

        foreach ([
            ['HR_ADMIN', $parameter],
            ['HR_ADMIN', [...$parameter, 'anchor_id' => '']],
            ['HR_ADMIN', [...$parameter, 'anchor_id' => null, 'anchor_key' => 'assigned_case']],
            ['UNREGISTERED_CASE_ROLE', [...$parameter, 'anchor_id' => null]],
        ] as [$role, $selection]) {
            $this->putJson($path, [...$base, 'bindings' => [[
                ...$assignment, 'role_code' => $role, 'parameters' => [$selection],
            ]]], $headers)->assertUnprocessable();
        }
        $this->assertDatabaseCount('user_role_anchors', 0);

        $explicit = [...$parameter, 'anchor_id' => null];
        $this->putJson($path, [...$base, 'bindings' => [[
            ...$assignment, 'role_code' => 'HR_ADMIN', 'parameters' => [$explicit],
        ]]], $headers)->assertOk()->assertJsonPath('data.bindings.0.parameters.0.assigned_case', true);

        $this->assertDatabaseHas('user_role_anchors', [
            'parameter_key' => 'case', 'anchor_type' => 'CASE', 'anchor_id' => null, 'anchor_key' => 'assigned_case',
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => $target->id, 'capability_code' => 'workflow.case.decide',
        ]);
        $this->getJson($path, $headers)->assertOk()->assertJsonPath('data.current.0.parameters.0.assigned_case', true);
    }

    public function test_assignment_preview_and_write_reject_single_case_ceiling_for_assigned_case_scope(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        $actor = User::factory()->create(['auth_version' => 1]);
        foreach (['iam.user.read', 'iam.user.assign-roles', 'iam.permission.read'] as $capability) {
            AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
                ->create(['capability_code' => $capability]);
        }
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::CASE, 41, FieldProfile::P1_INTERNAL)
            ->create(['capability_code' => 'workflow.case.decide']);
        $this->cases->knownCaseIds[41] = true;
        $this->cases->casesByUser[(int) $actor->id] = [41];
        $this->cases->memberships[41] = ['workflow.case.decide'];
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedRoleWithAnchor('HR_ADMIN', 'workflow.case.decide', 'case', AnchorType::CASE);

        foreach ([null, 41] as $id) {
            $assignment = [
                'parameters' => [['key' => 'case', 'anchor_type' => 'CASE', 'anchor_id' => $id]],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ];
            $preview = $this->postJson('/v1/system/authorization/preview-change', [
                'change_type' => 'USER',
                'user_id' => (int) $target->id,
                'proposed' => ['roles' => ['HR_ADMIN'], ...$assignment],
            ], $headers)->assertOk();
            $write = $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
                'expected_version' => 1,
                'catalog_version' => $this->publishedCatalogVersion(),
                'bindings' => [['role_code' => 'HR_ADMIN', ...$assignment]],
                'reason' => 'Synthetic case scope ceiling test',
            ], $headers);

            if ($id === null) {
                $preview->assertJsonPath('data.blockers.0.reason', AdminProtectionGuard::REASON_ESCALATION);
                $write->assertForbidden();
            } else {
                $preview->assertJsonPath('data.blockers', []);
                $write->assertOk();
            }
        }
        $this->assertDatabaseMissing('user_role_anchors', ['anchor_key' => 'assigned_case']);
    }

    public function test_role_binding_http_replace_rejects_datetime_whitespace_and_empty_windows(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_HTTP_STRICT_DATES', 'people.employee.read');
        $payload = [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [[
                'role_code' => 'USER_HTTP_STRICT_DATES',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'reason' => 'Synthetic strict date validation',
        ];

        foreach ([
            ['valid_from' => '2026-11-23T00:00:00Z'],
            ['valid_from' => ' 2026-11-23 '],
            ['valid_from' => '2026-02-30'],
            ['valid_from' => '2026-11-23', 'valid_to' => '2026-11-23'],
            ['valid_from' => '2026-11-24', 'valid_to' => '2026-11-23'],
        ] as $invalidRange) {
            $invalid = $payload;
            $invalid['bindings'][0] = [...$invalid['bindings'][0], ...$invalidRange];
            $response = $this->putJson('/v1/users/'.$target->id.'/role-bindings', $invalid, $headers);
            $this->assertSame(422, $response->status(), json_encode($invalidRange, JSON_THROW_ON_ERROR));
        }

        $this->assertDatabaseCount('user_roles', 0);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
    }

    public function test_role_binding_http_replacement_rolls_back_when_second_binding_is_invalid(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_HTTP_ATOMIC', 'people.employee.read');
        $beforeAudit = DB::table('audit_events')->count();
        $beforeAuthEvents = DB::table('auth_events')->count();

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [
                [
                    'role_code' => 'USER_HTTP_ATOMIC',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
                [
                    'role_code' => 'MISSING_ROLE',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => null,
                ],
            ],
            'reason' => 'Synthetic atomic HTTP replacement',
        ], $headers)->assertStatus(422);

        $this->assertDatabaseCount('user_roles', 0);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($beforeAudit, DB::table('audit_events')->count());
        $this->assertSame($beforeAuthEvents, DB::table('auth_events')->count());
    }

    public function test_role_binding_reader_uses_utc_date_half_open_boundary(): void
    {
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedBindingRole('USER_UTC_HALF_OPEN', 'people.employee.read', 'department');
        $binding = $this->createDatedRoleBinding(
            $target,
            'USER_UTC_HALF_OPEN',
            '2026-12-01 00:00:00',
            '2026-12-02 00:00:00',
            21,
        );

        $this->clock->set('2026-12-01T12:00:00Z');
        $active = app(UserRoleBindingService::class)->list($target)['current'];
        $this->assertCount(1, $active);
        $this->assertSame((string) $binding->binding_key, $active[0]['binding_id']);
        $this->assertSame('2026-12-01', $active[0]['valid_from']);
        $this->assertSame('2026-12-02', $active[0]['valid_to']);

        $this->clock->set('2026-12-02');
        $expired = app(UserRoleBindingService::class)->list($target);
        $this->assertSame([], $expired['current']);
        $this->assertSame((string) $binding->binding_key, $expired['history'][0]['binding_id']);
    }

    public function test_role_binding_reader_and_projection_return_null_end_as_unbounded(): void
    {
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedBindingRole('USER_NULL_END', 'people.employee.read', 'department');
        $binding = $this->createDatedRoleBinding(
            $target,
            'USER_NULL_END',
            '2026-11-23 00:00:00',
            null,
            21,
        );

        $listed = app(UserRoleBindingService::class)->list($target);
        $this->assertCount(1, $listed['current']);
        $this->assertSame((string) $binding->binding_key, $listed['current'][0]['binding_id']);
        $this->assertNull($listed['current'][0]['valid_to']);

        $projection = app(PermissionProjection::class)
            ->forUser((int) $target->id, 1);
        /** @var list<array{code: string, name: string, valid_from: string, valid_to: string|null}> $projectedRoles */
        $projectedRoles = $projection['roles'];
        $projectedRole = collect($projectedRoles)->firstWhere('code', 'USER_NULL_END');
        $this->assertIsArray($projectedRole);
        $this->assertSame('2026-11-23', $projectedRole['valid_from']);
        $this->assertNull($projectedRole['valid_to']);
    }

    public function test_role_expiry_date_is_the_first_invalid_utc_date_for_projection_and_plan(): void
    {
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedBindingRole('USER_ROLE_DATE_EXPIRY', 'people.employee.read', 'department');
        $this->createDatedRoleBinding(
            $target,
            'USER_ROLE_DATE_EXPIRY',
            '2026-11-23 00:00:00',
            null,
            21,
        );
        Role::query()->whereKey('USER_ROLE_DATE_EXPIRY')->update([
            'kind' => 'TEMPORARY',
            'expires_at' => '2026-12-02 12:00:00',
        ]);

        $this->clock->set('2026-12-01T23:59:59Z');
        $beforeExpiry = app(PermissionProjection::class)
            ->forUser((int) $target->id, 1);
        $this->assertContains('USER_ROLE_DATE_EXPIRY', array_column($beforeExpiry['roles'], 'code'));

        $this->clock->set('2026-12-02T00:00:00Z');
        $projection = app(PermissionProjection::class)
            ->forUser((int) $target->id, 1);
        $this->assertNotContains('USER_ROLE_DATE_EXPIRY', array_column($projection['roles'], 'code'));

        $plan = app(RoleAuthorityPlanner::class)
            ->plan($target->fresh());
        $this->assertSame([], $plan['rows']);
    }

    public function test_duplicate_role_parameters_are_rejected_before_database_writes(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->organization->knownUnits[35] = true;
        Role::query()->create([
            'code' => 'USER_DUPLICATE_PARAMETER_ROLE',
            'name' => 'Synthetic duplicate parameter role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic duplicate parameter validation',
            'expires_at' => null,
        ]);
        foreach (['department_a', 'department_b'] as $key) {
            RoleCapability::query()->create([
                'role_code' => 'USER_DUPLICATE_PARAMETER_ROLE',
                'capability_code' => 'people.employee.read',
                'anchor_type' => 'ORG_SUBTREE',
                'anchor_mode' => 'BINDING',
                'anchor_key' => $key,
                'anchor_id' => null,
                'field_profile' => 'P1_INTERNAL',
            ]);
        }

        try {
            app(UserRoleBindingService::class)->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'role_code' => 'USER_DUPLICATE_PARAMETER_ROLE',
                    'parameters' => [
                        ['key' => 'department_a', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21],
                        ['key' => 'department_a', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35],
                    ],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic duplicate parameter key',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('Duplicate parameter keys must fail validation before persistence.');
        } catch (ValidationException $exception) {
            $this->assertSame('BINDING_PARAMETER_DUPLICATE', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id]);
    }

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

    public function test_role_binding_reader_uses_company_business_date_for_expiry_classification(): void
    {
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedBindingRole('USER_BUSINESS_DATE_EXPIRED', 'people.employee.read', 'department');
        $binding = $this->createDatedRoleBinding($target, 'USER_BUSINESS_DATE_EXPIRED', '2026-11-23 00:00:00', '2026-11-23 16:00:00', 21);
        $this->clock->set(CarbonImmutable::parse('2026-11-23T16:30:00Z'));

        $this->assertSame('2026-11-24', app(CompanyBusinessDate::class)->today()->value());
        $listed = app(UserRoleBindingService::class)->list($target);

        $this->assertSame([], $listed['current']);
        $this->assertCount(1, $listed['history']);
        $this->assertSame((string) $binding->binding_key, $listed['history'][0]['binding_id']);
    }

    public function test_full_replacement_does_not_revoke_a_binding_expired_by_company_business_date(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedBindingRole('USER_BUSINESS_DATE_EXPIRED_WRITE', 'people.employee.read', 'department');
        $binding = $this->createDatedRoleBinding($target, 'USER_BUSINESS_DATE_EXPIRED_WRITE', '2026-11-23 00:00:00', '2026-11-23 16:00:00', 21);
        $before = $binding->fresh()->toArray();
        $this->clock->set(CarbonImmutable::parse('2026-11-23T16:30:00Z'));
        $service = app(UserRoleBindingService::class);
        $this->assertSame([], $service->list($target)['current']);
        $this->assertContains((string) $binding->binding_key, array_column($service->list($target)['history'], 'binding_id'));
        $expectedVersion = $service->list($target)['expected_version'];

        $service->replace(
            (int) $target->id,
            $expectedVersion,
            $this->publishedCatalogVersion(),
            [],
            'Synthetic omission after company business-date expiry',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $original = UserRole::query()->whereKey((int) $binding->id)->firstOrFail();
        $this->assertSame('ACTIVE', (string) $original->state, 'The business-date-expired row is history, not an omitted writable binding.');
        $this->assertNull($original->revoked_at);
        $this->assertSame((int) $before['row_version'], (int) $original->row_version);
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
                ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                ['role_code' => 'USER_BINDING_B', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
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
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic replacement and revoke',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $listed = $service->list($target->fresh());

        $this->assertCount(1, $listed['current']);
        $this->assertSame($bindingA['binding_id'], $listed['current'][0]['binding_id']);
        $this->assertSame(3, $listed['current'][0]['auth_version']);
        $previousVersions = collect($listed['history'])->where('binding_id', $bindingA['binding_id'])->pluck('auth_version');
        $this->assertContains(2, $previousVersions);
        $this->assertSame(35, $listed['current'][0]['parameters'][0]['anchor_id']);
        $this->assertContains($bindingB['binding_id'], array_column($listed['history'], 'binding_id'));
        $this->assertSame(3, $updated['auth_version']);
        $this->assertSame(3, $updated['row_version']);
    }

    public function test_last_super_admin_cannot_remove_two_current_assignments_together(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $first = $this->seedSuperAdminAssignment($admin);
        $second = $this->seedSuperAdminAssignment($admin);
        $service = app(UserRoleBindingService::class);
        $before = $service->list($admin);
        $beforeFirst = $first->fresh()->toArray();
        $beforeSecond = $second->fresh()->toArray();

        try {
            $service->replace(
                (int) $admin->id,
                1,
                $this->publishedCatalogVersion(),
                [],
                'Synthetic simultaneous removal of all SUPER_ADMIN assignments',
                (int) $admin->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('Removing all current SUPER_ADMIN assignments must be rejected as one set.');
        } catch (ValidationException $exception) {
            $this->assertSame('LAST_ENABLED_ADMIN_PROTECTED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $admin->fresh()->row_version);
        $this->assertSame(1, (int) $admin->fresh()->auth_version);
        $this->assertSame($beforeFirst, $first->fresh()->toArray());
        $this->assertSame($beforeSecond, $second->fresh()->toArray());
        $this->assertSame($before, $service->list($admin->fresh()));
    }

    public function test_one_super_admin_assignment_can_be_removed_when_another_same_user_assignment_remains(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $kept = $this->seedSuperAdminAssignment($admin);
        $removed = $this->seedSuperAdminAssignment($admin);
        $service = app(UserRoleBindingService::class);

        $result = $service->replace(
            (int) $admin->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'binding_id' => (string) $kept->binding_key,
                'role_code' => 'SUPER_ADMIN',
                'parameters' => [],
                'valid_from' => '2026-01-01',
                'valid_to' => '2029-12-31',
            ]],
            'Synthetic preserve one SUPER_ADMIN assignment',
            (int) $admin->id,
            Request::create('/test', 'PUT'),
            acknowledgeSodRisk: true,
        );

        $this->assertSame('ACTIVE', (string) $kept->fresh()->state);
        $this->assertSame('REVOKED', (string) $removed->fresh()->state);
        $this->assertSame(2, $result['auth_version']);
        $this->assertTrue(app(AdminProtectionGuard::class)->isSuperAdmin((int) $admin->id));
    }

    public function test_last_super_admin_cannot_shorten_its_only_assignment_to_today_end(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        Role::query()->create([
            'code' => 'SUPER_ADMIN',
            'name' => 'Synthetic protected administrator',
            'kind' => 'PROTECTED',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic last administrator fixture',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => 'SUPER_ADMIN',
            'capability_code' => CapabilityWildcard::WILDCARD,
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $admin->id,
            'role_code' => 'SUPER_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic protected administrator',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $admin->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $assignment->binding_key,
                'purpose_code' => 'ROLE_SUPER_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);
        $service = app(UserRoleBindingService::class);
        Session::factory()->create(['user_id' => (int) $admin->id]);
        $before = $service->list($admin);
        $beforeRole = $assignment->fresh()->toArray();
        $beforeAuditCount = DB::table('audit_events')->count();
        $beforeAuthEventCount = DB::table('auth_events')->count();
        $beforeSession = Session::query()->where('user_id', (int) $admin->id)->firstOrFail()->toArray();

        try {
            $service->replace(
                (int) $admin->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $assignment->binding_key,
                    'role_code' => 'SUPER_ADMIN',
                    'parameters' => [],
                    'valid_from' => '2026-01-01',
                    'valid_to' => '2026-11-24',
                ]],
                'Synthetic forbidden sole-superadmin expiry',
                (int) $admin->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('The only usable SUPER_ADMIN must not expire at the end of today.');
        } catch (ValidationException $exception) {
            $this->assertSame('LAST_ENABLED_ADMIN_PROTECTED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $admin->fresh()->row_version);
        $this->assertSame(1, (int) $admin->fresh()->auth_version);
        $this->assertSame($beforeRole, $assignment->fresh()->toArray());
        $this->assertSame($before, $service->list($admin->fresh()));
        $this->assertSame($beforeAuditCount, DB::table('audit_events')->count());
        $this->assertSame($beforeAuthEventCount, DB::table('auth_events')->count());
        $this->assertSame($beforeSession, Session::query()->where('user_id', (int) $admin->id)->firstOrFail()->toArray());
        $this->assertDatabaseCount('user_role_anchors', 0);
        $this->assertDatabaseCount('authority_bindings', 1);
    }

    public function test_last_super_admin_cannot_repurpose_its_only_binding_as_an_ordinary_role(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $assignment = $this->seedSuperAdminAssignment($admin);
        $this->seedBindingRole('USER_ORDINARY_ROLE', 'people.employee.read', 'department');
        $this->organization->knownUnits[21] = true;
        $service = app(UserRoleBindingService::class);
        $before = $service->list($admin);
        $beforeRole = $assignment->fresh()->toArray();

        try {
            $service->replace(
                (int) $admin->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $assignment->binding_key,
                    'role_code' => 'USER_ORDINARY_ROLE',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-01-01',
                    'valid_to' => '2029-12-31',
                ]],
                'Synthetic forbidden conversion of the last SUPER_ADMIN binding',
                (int) $admin->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('The only usable SUPER_ADMIN binding cannot be repurposed as a normal role.');
        } catch (ValidationException $exception) {
            $this->assertSame('LAST_ENABLED_ADMIN_PROTECTED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $admin->fresh()->row_version);
        $this->assertSame(1, (int) $admin->fresh()->auth_version);
        $this->assertSame($beforeRole, $assignment->fresh()->toArray());
        $this->assertSame($before, $service->list($admin->fresh()));
    }

    public function test_last_super_admin_cannot_delay_its_only_binding_to_tomorrow(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $assignment = $this->seedSuperAdminAssignment($admin);
        $service = app(UserRoleBindingService::class);
        $before = $service->list($admin);

        try {
            $service->replace(
                (int) $admin->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $assignment->binding_key,
                    'role_code' => 'SUPER_ADMIN',
                    'parameters' => [],
                    'valid_from' => '2026-11-24',
                    'valid_to' => '2029-12-31',
                ]],
                'Synthetic forbidden delay of the last SUPER_ADMIN start',
                (int) $admin->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('The only usable SUPER_ADMIN binding cannot start tomorrow.');
        } catch (ValidationException $exception) {
            $this->assertSame('LAST_ENABLED_ADMIN_PROTECTED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $admin->fresh()->row_version);
        $this->assertSame(1, (int) $admin->fresh()->auth_version);
        $this->assertSame($before, $service->list($admin->fresh()));
    }

    public function test_last_super_admin_cannot_shorten_its_only_assignment_to_tomorrow_end(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $assignment = $this->seedSuperAdminAssignment($admin);
        $service = app(UserRoleBindingService::class);

        try {
            $service->replace(
                (int) $admin->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $assignment->binding_key,
                    'role_code' => 'SUPER_ADMIN',
                    'parameters' => [],
                    'valid_from' => '2026-01-01',
                    'valid_to' => '2026-11-25',
                ]],
                'Synthetic forbidden next-day sole-superadmin expiry',
                (int) $admin->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('The only usable SUPER_ADMIN must not expire tomorrow.');
        } catch (ValidationException $exception) {
            $this->assertSame('LAST_ENABLED_ADMIN_PROTECTED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $admin->fresh()->row_version);
        $this->assertSame(1, (int) $admin->fresh()->auth_version);
        $this->assertSame('2029-12-31', $service->list($admin->fresh())['current'][0]['valid_to']);
    }

    public function test_super_admin_assignment_can_shorten_when_another_usable_super_admin_remains(): void
    {
        $admin = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $keeper = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedSuperAdminRole();
        $assignment = $this->seedSuperAdminAssignment($admin);
        $keeperRole = $this->seedSuperAdminAssignment($keeper);
        $keeperWildcard = AuthorityBinding::query()
            ->where('principal_id', (int) $keeper->id)
            ->where('source_binding_key', (string) $keeperRole->binding_key)
            ->firstOrFail();
        $keeperWildcard->forceFill(['valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00'])->save();
        $service = app(UserRoleBindingService::class);

        $result = $service->replace(
            (int) $admin->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'binding_id' => (string) $assignment->binding_key,
                'role_code' => 'SUPER_ADMIN',
                'parameters' => [],
                'valid_from' => '2026-01-01',
                'valid_to' => '2026-11-24',
            ]],
            'Synthetic shortening with another active super administrator',
            (int) $keeper->id,
            Request::create('/test', 'PUT'),
            acknowledgeSodRisk: true,
        );

        $this->assertSame(2, $result['auth_version']);
        $this->assertSame('2026-11-24', $service->list($admin->fresh())['current'][0]['valid_to']);
        $this->assertTrue(app(AdminProtectionGuard::class)->isSuperAdmin((int) $keeper->id));
    }

    public function test_future_role_binding_survives_authorization_replay_without_early_authority(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_FUTURE_REPLAY', 'people.employee.read', 'department');
        $futureStart = '2026-12-01';
        $futureEnd = '2027-01-01';

        $result = app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'USER_BINDING_FUTURE_REPLAY',
                'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                'valid_from' => $futureStart,
                'valid_to' => $futureEnd,
            ]],
            'Synthetic future role start',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertSame(2, $result['auth_version']);
        $this->assertCount(1, $result['bindings'], 'The scheduled assignment must survive snapshot replay.');
        $bindingId = $result['bindings'][0]['binding_id'];
        $futureBinding = UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('binding_key', $bindingId)
            ->where('auth_version', 2)
            ->sole();
        $this->assertSame($futureStart, CarbonImmutable::parse((string) $futureBinding->valid_from)->utc()->toDateString());
        $this->assertDatabaseHas('user_role_anchors', ['user_role_id' => (int) $futureBinding->id, 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $target->id,
            'auth_version' => 2,
            'capability_code' => 'people.employee.read',
        ]);
        $this->assertFalse(app(CapabilityAuthorizer::class)->allows(
            $this->actingAsUser($target->fresh()),
            'people.employee.read',
            AnchorRef::orgSubtree(21),
            '2026-11-23',
        ));

        $this->clock->set('2026-12-02T12:00:00Z');
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        app(AuthorizationMaterializer::class)->rebuildForUser($target->fresh(), 'scheduled binding effective', true);
        $this->assertSame(3, (int) $target->fresh()->auth_version);
        // Clock advancement alone does not activate a role: this explicit
        // recompute is a test-only prerequisite, not production scheduler evidence.
        app(AuthorizationMaterializer::class)->rebuildForUser($target->fresh(), 'test-only scheduled authorization recompute', true);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->assertTrue(app(CapabilityAuthorizer::class)->allows(
            $this->actingAsUser($target->fresh()),
            'people.employee.read',
            AnchorRef::orgSubtree(21),
            '2026-12-02',
        ));
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $target->id,
            'auth_version' => 3,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'ORG_SUBTREE',
            'anchor_id' => 21,
            'source_binding_key' => $result['bindings'][0]['binding_id'],
        ]);
    }

    public function test_same_day_role_binding_is_replayed_once_using_utc_date_semantics(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_SAME_DAY_FUTURE', 'people.employee.read', 'department');

        $result = app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'USER_SAME_DAY_FUTURE',
                'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic same-day binding future instant',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertCount(1, $result['bindings']);
        $bindings = UserRole::query()->where('user_id', (int) $target->id)->where('auth_version', 2)->get();
        $this->assertCount(1, $bindings, 'The same-day binding must not be copied as both effective and scheduled.');
        $this->assertSame(1, $bindings->unique('binding_key')->count());
        $authority = AuthorityBinding::query()->where('principal_id', (int) $target->id)->where('auth_version', 2)->where('capability_code', 'people.employee.read')->get();
        $this->assertCount(1, $authority);
        $this->assertSame($result['bindings'][0]['binding_id'], (string) $authority[0]->source_binding_key);
        $this->assertDatabaseHas('user_role_anchors', ['user_role_id' => (int) $bindings[0]->id, 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]);
        $listed = app(UserRoleBindingService::class)->list($target->fresh());
        $this->assertCount(1, $listed['current'], 'Same-day timestamps follow current business-date classification.');
        $this->assertCount(1, $listed['history'], 'The previous authorization generation remains historical.');
        $this->assertSame($result['bindings'][0]['binding_id'], $listed['history'][0]['binding_id']);

        // Automatic activation at a later business date is not asserted here;
        // the explicit test-only recompute below is the trigger.
        app(AuthorizationMaterializer::class)->rebuildForUser($target->fresh(), 'test-only unrelated replay', true);
        $this->assertSame(3, (int) $target->fresh()->auth_version);
        $this->assertSame(1, UserRole::query()->where('user_id', (int) $target->id)->where('auth_version', 3)->count());
        $this->assertSame(1, AuthorityBinding::query()->where('principal_id', (int) $target->id)->where('auth_version', 3)->where('capability_code', 'people.employee.read')->count());

        $service = app(UserRoleBindingService::class);
        $version = $service->list($target->fresh())['expected_version'];
        $service->replace((int) $target->id, $version, $this->publishedCatalogVersion(), [], 'Synthetic omission after same-day replay', (int) $actor->id, Request::create('/test', 'PUT'));
        $this->assertDatabaseHas('user_roles', ['user_id' => (int) $target->id, 'binding_key' => $result['bindings'][0]['binding_id'], 'auth_version' => 3, 'state' => 'REVOKED']);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => (int) $target->id, 'auth_version' => 4, 'capability_code' => 'people.employee.read']);
    }

    public function test_future_active_binding_id_is_history_and_cannot_be_submitted_for_update(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_FUTURE', 'people.employee.read', 'department');
        $future = $this->createDatedRoleBinding($target, 'USER_BINDING_FUTURE', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 21);
        $service = app(UserRoleBindingService::class);
        $before = $future->fresh()->toArray();
        $listed = $service->list($target);
        $this->assertSame([], $listed['current']);
        $this->assertSame((string) $future->binding_key, $listed['history'][0]['binding_id']);

        try {
            $service->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $future->binding_key,
                    'role_code' => 'USER_BINDING_FUTURE',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-12-01',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic future assignment must remain history-only',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('A scheduled binding id is not an in-force binding id.');
        } catch (ValidationException $exception) {
            $this->assertSame('BINDING_ID_INVALID', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($before, $future->fresh()->toArray());
    }

    public function test_expired_binding_id_is_not_accepted_for_update(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_EXPIRED', 'people.employee.read', 'department');
        $expired = $this->createDatedRoleBinding($target, 'USER_BINDING_EXPIRED', '2026-01-01 00:00:00', '2026-02-01 00:00:00', 21);
        $service = app(UserRoleBindingService::class);
        $this->assertSame((string) $expired->binding_key, $service->list($target)['history'][0]['binding_id']);

        try {
            $service->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'binding_id' => (string) $expired->binding_key,
                    'role_code' => 'USER_BINDING_EXPIRED',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-01-01',
                    'valid_to' => '2026-02-01',
                ]],
                'Synthetic expired identity must remain history-only',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('An expired binding id cannot be used as a stable update identity.');
        } catch (ValidationException $exception) {
            $this->assertSame('BINDING_ID_INVALID', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame('ACTIVE', (string) $expired->fresh()->state);
    }

    public function test_role_expiring_before_future_assignment_is_rejected_without_writes(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_ROLE_EXPIRED', 'people.employee.read', 'department');
        Role::query()->whereKey('USER_BINDING_ROLE_EXPIRED')->update(['expires_at' => '2026-12-15 00:00:00']);

        try {
            app(UserRoleBindingService::class)->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'role_code' => 'USER_BINDING_ROLE_EXPIRED',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-12-20',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic role expires before its scheduled assignment',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('A role cannot be scheduled beyond its expiry.');
        } catch (ValidationException $exception) {
            $this->assertSame('ROLE_INACTIVE', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $target->id]);
    }

    public function test_omitting_scheduled_binding_does_not_revoke_it(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_BINDING_SCHEDULED', 'people.employee.read', 'department');
        $this->seedBindingRole('USER_BINDING_CURRENT', 'time.attendance.read', 'department');
        $current = $this->createDatedRoleBinding($target, 'USER_BINDING_CURRENT', '2026-01-01 00:00:00', '2027-01-01 00:00:00', 21);
        $scheduled = $this->createDatedRoleBinding($target, 'USER_BINDING_SCHEDULED', '2026-12-01 00:00:00', '2027-01-01 00:00:00', 21);
        $service = app(UserRoleBindingService::class);
        $listed = $service->list($target);
        $this->assertCount(1, $listed['current']);
        $this->assertCount(1, $listed['history']);
        $beforeCurrent = $current->fresh()->toArray();

        $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'binding_id' => (string) $current->binding_key,
                'role_code' => 'USER_BINDING_CURRENT',
                'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                'valid_from' => '2026-01-01',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic preserve omitted scheduled assignment beside current',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $this->assertSame($beforeCurrent['binding_key'], $current->fresh()->binding_key);
        $this->assertSame('ACTIVE', (string) $current->fresh()->state);

        $this->assertSame('ACTIVE', (string) $scheduled->fresh()->state);
        $this->assertNull($scheduled->fresh()->revoked_at);
        $this->assertSame(1, (int) $scheduled->fresh()->row_version);
        $this->assertContains((string) $scheduled->binding_key, array_column($service->list($target->fresh())['history'], 'binding_id'));
    }

    public function test_replacement_cannot_overlap_an_omitted_scheduled_binding(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_SCHEDULE_OVERLAP', 'people.employee.read', 'department');
        $scheduled = $this->createDatedRoleBinding($target, 'USER_SCHEDULE_OVERLAP', '2026-11-24 00:00:00', '2027-01-01 00:00:00', 21);
        $session = Session::factory()->create(['user_id' => (int) $target->id]);
        $service = app(UserRoleBindingService::class);
        $before = $service->list($target);
        $beforeRole = $scheduled->fresh()->toArray();
        $beforeSession = $session->fresh()->toArray();
        $auditCount = DB::table('audit_events')->count();
        $authEventCount = DB::table('auth_events')->count();

        try {
            $service->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'role_code' => 'USER_SCHEDULE_OVERLAP',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic overlap of a preserved schedule',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('A new binding must not overlap an omitted scheduled binding.');
        } catch (ValidationException $exception) {
            $this->assertSame('BINDING_OVERLAP', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($before, $service->list($target->fresh()));
        $this->assertSame($beforeRole, $scheduled->fresh()->toArray());
        $this->assertSame($beforeSession, $session->fresh()->toArray());
        $this->assertSame($auditCount, DB::table('audit_events')->count());
        $this->assertSame($authEventCount, DB::table('auth_events')->count());
        $this->assertDatabaseCount('user_roles', 1);
        $this->assertDatabaseCount('user_role_anchors', 1);
    }

    public function test_replacement_accepts_disjoint_dates_or_anchors_and_preserves_a_schedule(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->organization->knownUnits[22] = true;
        $this->seedBindingRole('USER_SCHEDULE_DISJOINT', 'people.employee.read', 'department');
        $scheduled = $this->createDatedRoleBinding($target, 'USER_SCHEDULE_DISJOINT', '2026-11-24 00:00:00', '2027-01-01 00:00:00', 21);
        $service = app(UserRoleBindingService::class);

        $result = $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [
                [
                    'role_code' => 'USER_SCHEDULE_DISJOINT',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2026-11-24',
                ],
                [
                    'role_code' => 'USER_SCHEDULE_DISJOINT',
                    'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 22]],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
            ],
            'Synthetic non-overlapping bindings leaving a schedule intact',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $listed = $service->list($target->fresh());
        $this->assertSame(2, $result['auth_version']);
        $this->assertCount(2, $listed['current']);
        $this->assertContains((string) $scheduled->binding_key, array_column($listed['history'], 'binding_id'));
        $this->assertDatabaseHas('user_roles', ['binding_key' => (string) $scheduled->binding_key, 'auth_version' => 2, 'state' => 'ACTIVE', 'revoked_at' => null]);
    }

    public function test_expired_binding_with_deleted_role_does_not_block_replacement(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->organization->knownUnits[21] = true;
        $this->seedBindingRole('USER_EXPIRED_ORPHAN', 'people.employee.read', 'department');
        $expired = $this->createDatedRoleBinding($target, 'USER_EXPIRED_ORPHAN', '2026-01-01 00:00:00', '2026-02-01 00:00:00', 21);
        Role::query()->whereKey('USER_EXPIRED_ORPHAN')->delete();
        $this->seedBindingRole('USER_REPLACES_ORPHAN', 'people.employee.read', 'department');
        $service = app(UserRoleBindingService::class);
        $beforeRole = $expired->fresh()->toArray();

        $result = $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'USER_REPLACES_ORPHAN',
                'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic replacement preserving expired orphan history',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertSame(2, $result['auth_version']);
        $this->assertSame($beforeRole, $expired->fresh()->toArray());
        $listed = $service->list($target->fresh());
        $this->assertSame('USER_REPLACES_ORPHAN', $listed['current'][0]['role_code']);
        $this->assertSame('USER_EXPIRED_ORPHAN', $listed['history'][0]['role_name']);
    }

    public function test_existing_case_can_be_assigned_even_when_target_is_not_case_member(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $case = CaseModel::query()->create([
            'case_no' => 'SYN-CASE-ROLE-BOUND',
            'type' => 'leave.request',
            'subject_type' => 'employment',
            'subject_id' => 1,
            'title' => 'Synthetic case for role scope',
            'payload_json' => [],
            'status' => 'SUBMITTED',
            'effect_status' => 'NONE',
            'requester_user_id' => (int) $actor->id,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => [],
            'business_date' => '2026-11-23',
            'submitted_at' => $this->clock->now(),
            'closed_at' => null,
        ]);
        $this->seedRoleWithAnchor('USER_CASE_SCOPE', 'workflow.case.read', 'case', AnchorType::CASE);

        $cases = app(EloquentCaseMembershipDirectory::class);
        $this->assertFalse($cases->caseExists(999999));
        $this->assertTrue($cases->caseExists((int) $case->id));
        $this->cases->knownCaseIds[(int) $case->id] = true;
        $this->assertFalse($cases->isMember((int) $target->id, (int) $case->id, 'workflow.case.read'));

        $result = app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'USER_CASE_SCOPE',
                'parameters' => [['key' => 'case', 'anchor_type' => 'CASE', 'anchor_id' => (int) $case->id]],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic existing nonmember case assignment',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertCount(1, $result['bindings']);
        $this->assertSame((int) $case->id, $result['bindings'][0]['parameters'][0]['anchor_id']);
        $this->assertSame(2, $result['auth_version']);
    }

    public function test_existing_payroll_run_can_be_assigned_even_when_target_is_not_a_member(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $runId = $this->createPayrollRunFixture();
        $directory = app(EloquentPayrollRunMembershipDirectory::class);
        $this->assertFalse($directory->runExists(999999));
        $this->assertTrue($directory->runExists($runId));
        $this->assertFalse($directory->isMember((int) $target->id, $runId, 'payroll.run.read'));
        $this->payroll->knownRunIds[$runId] = true;
        $this->seedRoleWithAnchor('USER_PAYROLL_SCOPE', 'payroll.run.read', 'run', AnchorType::PAYROLL_RUN);

        $result = app(UserRoleBindingService::class)->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'USER_PAYROLL_SCOPE',
                'parameters' => [['key' => 'run', 'anchor_type' => 'PAYROLL_RUN', 'anchor_id' => $runId]],
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic existing nonmember payroll-run assignment',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );

        $this->assertCount(1, $result['bindings']);
        $this->assertSame($runId, $result['bindings'][0]['parameters'][0]['anchor_id']);
        $this->assertSame(2, $result['auth_version']);
    }

    public function test_nonexistent_payroll_run_anchor_is_rejected_atomically(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedRoleWithAnchor('USER_PAYROLL_SCOPE', 'payroll.run.read', 'run', AnchorType::PAYROLL_RUN);
        Session::factory()->create(['user_id' => (int) $target->id]);
        $beforeAuditCount = DB::table('audit_events')->count();
        $beforeSessionCount = Session::query()->where('user_id', (int) $target->id)->count();
        $beforeAuthEvents = DB::table('auth_events')->count();
        $beforeRoles = DB::table('user_roles')->where('user_id', (int) $target->id)->get()->toArray();
        $beforeAnchors = DB::table('user_role_anchors')->get()->toArray();

        try {
            app(UserRoleBindingService::class)->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'role_code' => 'USER_PAYROLL_SCOPE',
                    'parameters' => [['key' => 'run', 'anchor_type' => 'PAYROLL_RUN', 'anchor_id' => 999999]],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic nonexistent payroll-run anchor',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('A nonexistent payroll-run anchor must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertSame('ANCHOR_NOT_FOUND', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($beforeRoles, DB::table('user_roles')->where('user_id', (int) $target->id)->get()->toArray());
        $this->assertSame($beforeAnchors, DB::table('user_role_anchors')->get()->toArray());
        $this->assertSame($beforeAuditCount, DB::table('audit_events')->count());
        $this->assertSame($beforeAuthEvents, DB::table('auth_events')->count());
        $this->assertSame($beforeSessionCount, Session::query()->where('user_id', (int) $target->id)->count());
    }

    public function test_nonexistent_case_anchor_is_rejected_atomically(): void
    {
        [$actor] = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedRoleWithAnchor('USER_CASE_SCOPE', 'workflow.case.read', 'case', AnchorType::CASE);
        Session::factory()->create(['user_id' => (int) $target->id]);
        $beforeAuditCount = DB::table('audit_events')->count();
        $beforeSessionCount = Session::query()->where('user_id', (int) $target->id)->count();
        $beforeAuthEvents = DB::table('auth_events')->count();
        $beforeRoles = DB::table('user_roles')->where('user_id', (int) $target->id)->get()->toArray();
        $beforeAnchors = DB::table('user_role_anchors')->get()->toArray();

        try {
            app(UserRoleBindingService::class)->replace(
                (int) $target->id,
                1,
                $this->publishedCatalogVersion(),
                [[
                    'role_code' => 'USER_CASE_SCOPE',
                    'parameters' => [['key' => 'case', 'anchor_type' => 'CASE', 'anchor_id' => 999999]],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ]],
                'Synthetic nonexistent case anchor',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('A nonexistent case anchor must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertSame('ANCHOR_NOT_FOUND', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame($beforeRoles, DB::table('user_roles')->where('user_id', (int) $target->id)->get()->toArray());
        $this->assertSame($beforeAnchors, DB::table('user_role_anchors')->get()->toArray());
        $this->assertSame($beforeAuditCount, DB::table('audit_events')->count());
        $this->assertSame($beforeAuthEvents, DB::table('auth_events')->count());
        $this->assertSame($beforeSessionCount, Session::query()->where('user_id', (int) $target->id)->count());
    }

    public function test_historical_binding_with_deleted_role_uses_role_code_fallback(): void
    {
        $target = User::factory()->create(['auth_version' => 2]);
        $this->seedBindingRole('USER_DELETED_ROLE', 'people.employee.read', 'department');
        $binding = $this->createDatedRoleBinding($target, 'USER_DELETED_ROLE', '2026-01-01 00:00:00', '2026-02-01 00:00:00', 21, 1);
        Role::query()->whereKey('USER_DELETED_ROLE')->delete();

        $listed = app(UserRoleBindingService::class)->list($target);

        $this->assertCount(1, $listed['history']);
        $this->assertSame('USER_DELETED_ROLE', $listed['history'][0]['role_code']);
        $this->assertSame('USER_DELETED_ROLE', $listed['history'][0]['role_name']);
        $this->assertSame((string) $binding->binding_key, $listed['history'][0]['binding_id']);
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
                    ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                    ['role_code' => 'MISSING_ROLE', 'parameters' => [], 'valid_from' => '2026-11-23'],
                ],
                'Synthetic all-or-nothing user binding test',
                (int) $actor->id,
                Request::create('/test', 'PUT'),
            );
            $this->fail('An invalid second binding must abort the complete replacement.');
        } catch (ValidationException $exception) {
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
                ['role_code' => 'USER_BINDING_A', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 21]], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
                ['role_code' => 'USER_BINDING_B', 'parameters' => [['key' => 'department', 'anchor_type' => 'ORG_SUBTREE', 'anchor_id' => 35]], 'valid_from' => '2026-11-23', 'valid_to' => '2027-01-01'],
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

    private function createDatedRoleBinding(
        User $user,
        string $roleCode,
        string $validFrom,
        ?string $validTo,
        int $anchorId,
        ?int $authVersion = null,
    ): UserRole {
        $binding = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
            'granted_by' => null,
            'reason' => 'Synthetic dated binding',
            'auth_version' => $authVersion ?? (int) $user->auth_version,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        UserRoleAnchor::query()->create([
            'user_role_id' => (int) $binding->id,
            'parameter_key' => 'department',
            'anchor_type' => AnchorType::ORG_SUBTREE->value,
            'anchor_id' => $anchorId,
            'anchor_key' => (string) $anchorId,
        ]);

        return $binding;
    }

    private function seedSuperAdminRole(): void
    {
        Role::query()->firstOrCreate(
            ['code' => 'SUPER_ADMIN'],
            [
                'name' => 'Synthetic protected administrator',
                'kind' => 'PROTECTED',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => null,
                'purpose' => 'Synthetic protected role fixture',
                'expires_at' => null,
            ],
        );
        RoleCapability::query()->firstOrCreate(
            [
                'role_code' => 'SUPER_ADMIN',
                'capability_code' => CapabilityWildcard::WILDCARD,
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_key' => '0',
            ],
            ['anchor_id' => null, 'field_profile' => FieldProfile::P3_RESTRICTED->value],
        );
    }

    private function seedSuperAdminAssignment(User $user): UserRole
    {
        $binding = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'SUPER_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic protected administrator',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
            'row_version' => 1,
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_id' => (int) $binding->id,
                'source_binding_key' => (string) $binding->binding_key,
                'purpose_code' => 'ROLE_SUPER_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        return $binding;
    }

    private function createPayrollRunFixture(): int
    {
        $scheme = PayrollScheme::query()->create([
            'tenant_id' => 1,
            'legal_entity_id' => 1,
            'code' => 'SYNTHETIC-ROLE-SCOPE',
            'name' => 'Synthetic payroll binding fixture',
            'frequency' => 'MONTHLY',
            'currency' => 'CNY',
            'version' => 1,
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'proration_divisor' => 'ANNUAL_DAYS_365',
            'rounding_mode' => 'HALF_UP',
            'overtime_multiplier' => '1.500000',
            'allow_negative_net' => false,
            'base_salary_cents' => 0,
        ]);
        $run = PayrollRun::query()->create([
            'tenant_id' => 1,
            'legal_entity_id' => 1,
            'scheme_id' => (int) $scheme->id,
            'period' => '2026-11',
            'earning_period_start' => '2026-11-01',
            'earning_period_end' => '2026-11-30',
            'posting_period' => '2026-11',
            'pay_date' => '2026-11-30',
            'cutoff_at' => $this->clock->now(),
            'status' => 'DRAFT',
            'run_type' => 'REGULAR',
            'prepared_by' => 1,
            'rule_version' => 'SYNTHETIC-TEST',
            'snapshot_version' => 1,
            'correction_sequence' => 0,
            'correction_status' => 'NONE',
            'gross_cents' => 0,
            'deductions_cents' => 0,
            'net_cents' => 0,
            'employer_cost_cents' => 0,
            'reopen_count' => 0,
            'payslip_status' => 'UNPUBLISHED',
            'disbursement_status' => 'NOT_REGISTERED',
        ]);

        return (int) $run->id;
    }

    private function seedRoleWithAnchor(string $code, string $capability, string $parameter, AnchorType $anchor): void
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
            'anchor_type' => $anchor->value,
            'anchor_mode' => 'BINDING',
            'anchor_key' => $parameter,
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
    }

    private function seedFixedBindingRole(string $code, string $capability): void
    {
        Role::query()->create([
            'code' => $code,
            'name' => $code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic fixed role grant',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $code,
            'capability_code' => $capability,
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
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

    public function test_role_binding_http_open_end_produces_live_null_grant(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();

        // An open-ended delegation must not widen the actor's own ceiling, so
        // the delegating wildcard itself has to be open-ended.
        AuthorityBinding::query()->where('principal_id', (int) $actor->id)->update(['valid_to' => null]);

        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_HTTP_OPEN_END', 'people.employee.read');

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [[
                'role_code' => 'USER_HTTP_OPEN_END',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => null,
            ]],
            'reason' => 'Synthetic open ended HTTP replacement',
        ], $headers)->assertOk();

        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => 'USER_HTTP_OPEN_END',
            'valid_to' => null,
        ]);

        $grant = AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', 'people.employee.read')
            ->where('auth_version', (int) $target->fresh()->auth_version)
            ->firstOrFail();

        $this->assertNull($grant->valid_to, 'The materialized ROLE grant kept a sentinel instead of NULL.');

        $preview = $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)
            ->assertOk()
            ->json('data');

        // Guard against a false pass on an empty payload.
        $this->assertCount(1, $preview['roles']);
        $this->assertSame('USER_HTTP_OPEN_END', $preview['roles'][0]['code']);
        $this->assertNull($preview['roles'][0]['valid_to']);

        $grants = $preview['grants'];
        $this->assertIsArray($grants);
        $openEnded = null;
        foreach ($grants as $grant) {
            $this->assertIsArray($grant);
            if (($grant['capability'] ?? null) === 'people.employee.read') {
                $openEnded = $grant;
            }
        }

        $this->assertIsArray($openEnded, 'The open-ended role grant was not materialized.');
        $this->assertNull($openEnded['valid_to']);
        $this->assertSame('USER_HTTP_OPEN_END', $openEnded['source_role']);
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
