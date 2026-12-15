<?php

declare(strict_types=1);

namespace Tests\Feature\Install;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Http\Middleware\AuthenticateSession;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\MfaFactor;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\StatutoryParameter;
use App\Modules\People\Models\Employment;
use App\Modules\Platform\Models\PlatformInstallationState;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Models\LegalEntityCalendar;
use App\Modules\Time\Models\ShiftTemplate;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Artisan;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\AuthenticatesRequests;
use Tests\TestCase;

final class InstallCommandTest extends TestCase
{
    use AuthenticatesRequests, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-24T09:00:00Z'));
    }

    public function test_it_creates_the_reference_baseline_and_exactly_one_admin(): void
    {
        $exit = Artisan::call('hrms:install', $this->installOptions());
        if ($exit !== 0) {
            fwrite(STDERR, 'INSTALL OUTPUT:
'.Artisan::output().'
');
        }
        $this->assertSame(0, $exit);

        $this->assertSame(1, User::query()->count(), 'The installer must create exactly one account.');
        $this->assertDatabaseHas('users', ['username' => 'installer', 'is_privileged' => true]);
        $this->assertDatabaseHas('platform_installation_states', [
            'instance_key' => 'primary',
            'status' => 'COMPLETED',
            'admin_username' => 'installer',
        ]);
        $this->assertSame(1, PlatformInstallationState::query()->count());
        // MFA is disabled by default (owner decision, ADR-0018): the
        // installer must not fabricate an enrolled timestamp.
        $this->assertSame(0, MfaFactor::query()->whereNotNull('confirmed_at')->count());
        $this->assertNull(User::query()->firstOrFail()->mfa_enrolled_at);

        $this->assertSame(14, Role::query()->count(), 'Installer creates SUPER_ADMIN plus thirteen ordinary presets.');
        $this->assertDatabaseMissing('roles', ['code' => 'EMPLOYEE']);
        $this->assertDatabaseHas('roles', ['code' => 'SUPER_ADMIN', 'kind' => 'PROTECTED', 'status' => 'ACTIVE']);
        $this->assertDatabaseHas('roles', ['code' => 'SYSTEM_ADMIN', 'kind' => 'NORMAL', 'status' => 'ACTIVE']);

        $compiledUiRows = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $directoryCount = IamPage::query()->where('node_type', 'DIRECTORY')->where('state', 'ACTIVE')->count();
        $this->assertSame(38, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->where('state', 'ACTIVE')->count());
        $this->assertSame(17, $directoryCount);
        $this->assertSame(
            count($compiledUiRows['rows']) + $directoryCount,
            IamUiPermission::query()->where('state', 'ACTIVE')->count(),
        );
        $this->assertSame(
            count($compiledUiRows['rows']),
            RoleUiPermission::query()->where('role_code', 'SUPER_ADMIN')->count(),
        );
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => 'SYSTEM_ADMIN',
            'permission_key' => 'platform.page-ui-permissions',
            'operation_key' => 'create',
        ]);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => 'SYSTEM_ADMIN',
            'permission_key' => 'platform.page-ui-permissions',
            'operation_key' => 'delete',
        ]);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => 'SYSTEM_ADMIN',
            'permission_key' => 'platform.page-ui-permissions',
            'operation_key' => 'read',
        ]);
        $this->assertDatabaseHas('role_ui_permissions', [
            'role_code' => 'SYSTEM_ADMIN',
            'permission_key' => 'platform.page-ui-permissions',
            'operation_key' => 'update',
        ]);
        foreach ([
            ['permission_key' => 'payroll.run', 'operation_key' => 'read'],
            ['permission_key' => 'payroll.run', 'operation_key' => 'approve'],
            ['permission_key' => 'payroll.run', 'operation_key' => 'publish'],
            ['permission_key' => 'payroll.run.detail', 'operation_key' => 'read'],
            ['permission_key' => 'payroll.run.detail', 'operation_key' => 'publish'],
        ] as $uiPermission) {
            $this->assertDatabaseHas('role_ui_permissions', [
                'role_code' => 'PAYROLL_APPROVER',
                ...$uiPermission,
            ]);
        }

        $this->assertSame(1, RoleCapability::query()
            ->where('role_code', 'SUPER_ADMIN')
            ->where('capability_code', '*')
            ->count());
        $this->assertSame(0, RoleCapability::query()
            ->where('role_code', 'SYSTEM_ADMIN')
            ->where('capability_code', '*')
            ->count());
        // Derive from the code-owned catalog so adding a capability never
        // silently leaves a stale installer assertion behind.
        $this->assertSame(
            count(app(CapabilityCatalog::class)->codes()),
            Capability::query()->count(),
        );
        $this->assertGreaterThanOrEqual(9, WorkflowTemplate::query()->count());

        foreach (['leave.request', 'attendance.correction', 'travel.request', 'transfer.request', 'contract.renewal', 'onboarding.request', 'offboarding.request', 'payroll.approval', 'generic.approval'] as $code) {
            $this->assertDatabaseHas('workflow_templates', ['code' => $code]);
        }
        $this->assertSame(3, LeaveType::query()->count());
        $this->assertSame(1, LegalEntityCalendar::query()->count());
        $this->assertSame(1, ShiftTemplate::query()->count());

        $this->assertSame(0, Employment::query()->count(), 'The installer must create zero employees.');
        $this->assertSame(0, PayrollRun::query()->count());
        $this->assertSame(0, CaseModel::query()->count());
    }

    public function test_statutory_parameters_are_not_seeded_without_explicit_approver_and_year(): void
    {
        $without = $this->installOptions();
        $this->artisan('hrms:install', $without)->assertExitCode(0);
        $this->assertSame(
            0,
            StatutoryParameter::query()->where('version', 'DEMO-2026-V1')->where('is_demo', true)->count(),
            'Production installs must not fabricate statutory parameters without explicit approval evidence.',
        );
    }

    public function test_statutory_parameters_are_seeded_when_approver_and_year_are_supplied(): void
    {
        $with = $this->installOptions() + [
            '--approved-by' => '1',
            '--payroll-year' => '2026',
        ];
        $this->artisan('hrms:install', $with)->assertExitCode(0);

        $params = StatutoryParameter::query()->where('version', 'DEMO-2026-V1')->where('is_demo', true)->get();
        $this->assertCount(9, $params);
        $this->assertGreaterThanOrEqual(1, $params->where('parameter_set', 'TAX')->count());
        $this->assertGreaterThanOrEqual(1, $params->where('parameter_set', 'SOCIAL_INSURANCE')->count());
        $this->assertGreaterThanOrEqual(1, $params->where('parameter_set', 'HOUSING_FUND')->count());
        $this->assertSame(1, (int) $params->first()->approved_by);
    }

    /** @param array<string, string> $flags */
    #[DataProvider('productionPayrollFlags')]
    public function test_production_payroll_parameters_are_skipped_even_with_demo_flags(array $flags): void
    {
        $this->app['env'] = 'production';
        $this->artisan('hrms:install', [...$this->installOptions(), ...$flags])
            ->expectsOutputToContain('Statutory payroll parameters SKIPPED')
            ->expectsOutputToContain('Payroll API')
            ->assertSuccessful();

        $this->assertSame(0, StatutoryParameter::query()->count());
        $this->assertDatabaseHas('platform_installation_states', ['instance_key' => 'primary', 'status' => 'COMPLETED']);
    }

    /** @return iterable<string, array{array<string, string>}> */
    public static function productionPayrollFlags(): iterable
    {
        yield 'no flags' => [[]];
        yield 'approver only' => [['--approved-by' => '1']];
        yield 'year only' => [['--payroll-year' => '2026']];
        yield 'both flags' => [['--approved-by' => '1', '--payroll-year' => '2026']];
    }

    public function test_it_is_idempotent(): void
    {
        $options = $this->installOptions();
        $this->artisan('hrms:install', $options)->assertExitCode(0);

        $before = [
            'users' => User::query()->count(),
            'roles' => Role::query()->count(),
            'leave_types' => LeaveType::query()->count(),
            'calendars' => LegalEntityCalendar::query()->count(),
            'shifts' => ShiftTemplate::query()->count(),
            'mfa' => MfaFactor::query()->count(),
            'catalog_revisions' => IamCatalogRevision::query()->orderBy('id')->get()->toArray(),
            'pages' => IamPage::query()->orderBy('id')->get()->toArray(),
            'ui_permissions' => IamUiPermission::query()->orderBy('id')->get()->toArray(),
            'role_ui_permissions' => RoleUiPermission::query()->orderBy('id')->get()->toArray(),
        ];

        $secondExit = Artisan::call('hrms:install', $options);
        $secondOutput = Artisan::output();
        $this->assertSame(0, $secondExit, $secondOutput);

        $this->assertSame($before['users'], User::query()->count());
        $this->assertSame($before['roles'], Role::query()->count());
        $this->assertSame($before['leave_types'], LeaveType::query()->count());
        $this->assertSame($before['calendars'], LegalEntityCalendar::query()->count());
        $this->assertSame($before['shifts'], ShiftTemplate::query()->count());
        $this->assertSame($before['mfa'], MfaFactor::query()->count());
        $this->assertSame($before['catalog_revisions'], IamCatalogRevision::query()->orderBy('id')->get()->toArray());
        $this->assertSame($before['pages'], IamPage::query()->orderBy('id')->get()->toArray());
        $this->assertSame($before['ui_permissions'], IamUiPermission::query()->orderBy('id')->get()->toArray());
        $this->assertSame($before['role_ui_permissions'], RoleUiPermission::query()->orderBy('id')->get()->toArray());
    }

    public function test_install_presets_allow_ordinary_accounts_to_complete_the_first_hire(): void
    {
        $this->app['router']->aliasMiddleware('auth.session', AuthenticateSession::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app->bind(CaseMembershipDirectory::class, EloquentCaseMembershipDirectory::class);
        $this->withoutMiddleware(ThrottleRequests::class);
        config(['iam.mfa.enabled' => false]);

        $this->artisan('hrms:install', $this->installOptions())->assertSuccessful();
        $installer = User::query()->sole();
        $clerk = User::factory()->create()->refresh();
        $reviewer = User::factory()->create()->refresh();
        $catalogVersion = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');

        $this->loginAs($installer, $this->installOptions()['--admin-password']);
        $binding = $this->putJson("/v1/users/{$clerk->id}/role-bindings", [
            'expected_version' => $clerk->row_version,
            'catalog_version' => $catalogVersion,
            'bindings' => [[
                'role_code' => 'ONBOARDING_CLERK',
                'parameters' => [],
                'valid_from' => '2026-11-24',
                'valid_to' => '2026-12-15',
            ]],
            'reason' => '设置入职经办人',
        ]);
        $this->assertSame(200, $binding->status(), $binding->getContent());

        $this->putJson("/v1/users/{$reviewer->id}/role-bindings", [
            'expected_version' => $reviewer->row_version,
            'catalog_version' => $catalogVersion,
            'bindings' => [[
                'role_code' => 'HR_ADMIN',
                'parameters' => [['key' => 'case', 'anchor_type' => 'CASE', 'anchor_id' => null]],
                'valid_from' => '2026-11-24',
                'valid_to' => '2026-12-15',
            ]],
            'reason' => '设置人事审批人',
        ])->assertOk();

        $this->loginAs($clerk);
        $this->getJson('/v1/employees')->assertOk();
        $caseId = $this->postJson('/v1/employees/onboard', [
            'person' => ['given_name' => '合成', 'family_name' => '员工'],
            'employment' => ['employee_no' => 'SYNTH-FIRST-HIRE', 'hire_date' => '2026-11-24'],
            'assignment' => ['org_unit_id' => (int) OrgUnit::query()->sole()->id],
            'terms' => ['work_location' => '测试地点', 'work_schedule' => 'STANDARD'],
        ], ['Idempotency-Key' => 'synthetic-first-hire'])->assertAccepted()->json('data.case_id');

        $this->assertDatabaseCount('employments', 0);
        $this->postJson("/v1/cases/{$caseId}/decisions", ['action' => 'APPROVE'], [
            'Idempotency-Key' => 'synthetic-clerk-denied',
        ])->assertForbidden();

        $this->loginAs($reviewer);
        $this->getJson('/v1/cases?view=my_approvals')->assertOk()->assertJsonPath('data.items.0.id', $caseId);
        $approval = $this->postJson("/v1/cases/{$caseId}/decisions", ['action' => 'APPROVE'], [
            'Idempotency-Key' => 'synthetic-first-hire-approval',
        ]);
        $this->assertSame(200, $approval->status(), $approval->getContent());
        $approval->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertDatabaseHas('employments', ['employee_no' => 'SYNTH-FIRST-HIRE', 'source_id' => $caseId]);
        $this->assertDatabaseCount('users', 3);

        $this->loginAs($clerk);
        $probationHire = $this->postJson('/v1/lifecycle/onboarding', [
            'person' => ['legal_name' => '合成试用员工'],
            'employee_no' => 'SYNTH-PROBATION-HIRE',
            'org_unit_id' => (int) OrgUnit::query()->sole()->id,
            'hire_date' => '2026-11-23',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => '测试地点', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ], ['Idempotency-Key' => 'synthetic-probation-hire'])->assertCreated()->json('data.case_id');

        $this->loginAs($reviewer);
        $this->postJson("/v1/cases/{$probationHire}/decisions", ['action' => 'APPROVE'], [
            'Idempotency-Key' => 'synthetic-probation-hire-approval',
        ])->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');

        $employment = Employment::query()->where('employee_no', 'SYNTH-PROBATION-HIRE')->sole();
        $this->assertSame('PROBATION', $employment->status);
        $this->loginAs($installer, $this->installOptions()['--admin-password']);
        $confirmationId = $this->postJson('/v1/lifecycle/probation-confirmations', [
            'employment_id' => (int) $employment->id,
            'effective_date' => '2026-11-24',
            'submit' => true,
        ], ['Idempotency-Key' => 'synthetic-confirm-probation'])->assertCreated()->json('data.case_id');

        $this->loginAs($reviewer);
        $this->getJson('/v1/cases?view=my_approvals')->assertOk()->assertJsonPath('data.items.0.id', $confirmationId);
        $confirmationApproval = $this->postJson("/v1/cases/{$confirmationId}/decisions", ['action' => 'APPROVE'], [
            'Idempotency-Key' => 'synthetic-probation-confirmation-approval',
        ]);
        $this->assertSame(200, $confirmationApproval->status(), $confirmationApproval->getContent());
        $confirmationApproval->assertJsonPath('data.effect_status', 'APPLIED');
        $this->assertSame('ACTIVE', $employment->fresh()?->status);
    }

    public function test_it_fails_loudly_when_the_password_is_too_short(): void
    {
        $this->artisan('hrms:install', [...$this->installOptions(), '--admin-password' => 'short'])->assertExitCode(1);

        $this->assertSame(0, User::query()->count(), 'A failed install must not create a partial admin.');
    }

    /**
     * @return array<string, string>
     */
    private function installOptions(): array
    {
        return [
            '--company-code' => 'ACME-CN',
            '--company-name' => 'Acme China',
            '--country' => 'CN',
            '--timezone' => 'Asia/Shanghai',
            '--currency' => 'CNY',
            '--admin-username' => 'installer',
            '--admin-email' => 'installer@example.test',
            '--admin-password' => 'Install!2026Synthetic',
            '--annual-days' => '10.00',
            '--legal-basis' => 'Company policy appendix A',
        ];
    }

    public function test_it_installs_without_nonessential_leave_parameters_and_leaves_annual_policy_unresolved(): void
    {
        $options = $this->installOptions();
        unset($options['--annual-days'], $options['--legal-basis']);

        $this->artisan('hrms:install', $options)->assertExitCode(0);

        $this->assertSame(1, User::query()->count());
        $this->assertDatabaseHas('leave_types', [
            'code' => 'ANNUAL',
            'annual_entitlement_days' => null,
        ]);
        $this->assertDatabaseHas('platform_installation_states', ['instance_key' => 'primary', 'status' => 'COMPLETED']);
    }

    public function test_it_refuses_a_second_administrator_after_installation_completed(): void
    {
        $first = $this->installOptions();
        $this->artisan('hrms:install', $first)->assertExitCode(0);

        $second = [
            ...$first,
            '--admin-username' => 'second-installer',
            '--admin-email' => 'second-installer@example.test',
            '--admin-password' => 'Install!2026Synthetic2',
        ];
        $this->artisan('hrms:install', $second)->assertExitCode(1);

        $this->assertSame(1, User::query()->count());
        $this->assertDatabaseMissing('users', ['username' => 'second-installer']);
        $this->assertDatabaseHas('platform_installation_states', [
            'instance_key' => 'primary',
            'admin_username' => 'installer',
        ]);
    }

    public function test_readiness_reports_schema_installation_and_administrator_checks(): void
    {
        $this->artisan('hrms:install', $this->installOptions())->assertExitCode(0);

        $response = $this->getJson('/v1/health/ready');
        $response->assertOk()
            ->assertJsonPath('data.checks.migrations', true)
            ->assertJsonPath('data.checks.installation', true)
            ->assertJsonPath('data.checks.administrator', true);
    }

    public function test_a_failed_step_prints_the_partial_report(): void
    {
        $options = $this->installOptions();
        // Force the capability step to fail by pre-creating an unknown binding
        // that sync refuses to remove.
        AuthorityBinding::factory()->create([
            'capability_code' => 'definitely.unknown.code',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
        ]);

        $this->artisan('hrms:install', $options)
            ->expectsOutputToContain('capabilities')
            ->assertExitCode(1);
    }
}
