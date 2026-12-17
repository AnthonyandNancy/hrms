<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Talent\Models\Requisition;
use App\Modules\Time\Models\AttendanceDay;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\PeopleScenario;
use Tests\Support\SeedsRootOrgUnit;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

final class OrganizationTemplateScopeTest extends TestCase
{
    use RefreshDatabase;
    use SeedsRootOrgUnit;

    /**
     * @var array<string, array{total: int, anchors: array<string, int>, capability: string}>
     */
    private const EXPECTED_PRESETS = [
        'HR_SPECIALIST' => [
            'total' => 61,
            'anchors' => ['ORG_SUBTREE' => 55, 'COMPANY' => 4, 'CASE' => 1, 'SELF' => 1],
            'capability' => 'people.employee.read',
        ],
        'RECRUITER' => [
            'total' => 29,
            'anchors' => ['ORG_SUBTREE' => 27, 'CASE' => 1, 'SELF' => 1],
            'capability' => 'recruitment.requisition.read',
        ],
        'ATTENDANCE_SPECIALIST' => [
            'total' => 39,
            'anchors' => ['ORG_SUBTREE' => 33, 'COMPANY' => 5, 'SELF' => 1],
            'capability' => 'time.attendance.read',
        ],
        'REPORT_VIEWER' => [
            'total' => 9,
            'anchors' => ['ORG_SUBTREE' => 8, 'SELF' => 1],
            'capability' => 'reporting.report.read',
        ],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->app->instance(Clock::class, new FrozenClock('2026-12-18T00:00:00Z'));
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
    }

    public function test_newly_seeded_organization_presets_keep_grant_totals_and_use_root_subtree_anchors(): void
    {
        $rootOrgUnitId = $this->seedOrganizationPresets();

        $this->assertCount(15, RoleTemplateCatalog::templates());
        $capabilityCatalog = app(CapabilityCatalog::class);
        foreach (self::EXPECTED_PRESETS as $roleCode => $expectation) {
            $grants = RoleCapability::query()->where('role_code', $roleCode)->orderBy('id')->get();
            $this->assertCount($expectation['total'], $grants, $roleCode.' grant total must remain stable.');

            $actualAnchorCounts = $grants
                ->countBy('anchor_type')
                ->sortKeys()
                ->all();
            $expectedAnchorCounts = $expectation['anchors'];
            ksort($expectedAnchorCounts);
            $this->assertSame($expectedAnchorCounts, $actualAnchorCounts, $roleCode.' anchor totals and types must remain stable.');

            foreach ($grants as $grant) {
                $definition = $capabilityCatalog->find((string) $grant->capability_code);
                $this->assertNotNull($definition, $roleCode.' '.$grant->capability_code.' must be in the capability catalog.');
                $this->assertContains(
                    AnchorType::from((string) $grant->anchor_type),
                    $definition->anchorTypes,
                    $roleCode.' '.$grant->capability_code.' must allow its seeded anchor type.',
                );
            }

            $subtreeGrants = $grants->where('anchor_type', AnchorType::ORG_SUBTREE->value);
            $this->assertCount($expectation['anchors'][AnchorType::ORG_SUBTREE->value], $subtreeGrants, $roleCode);
            $this->assertSame(0, $grants->where('anchor_type', AnchorType::ORG_UNIT->value)->count(), $roleCode);

            foreach ($subtreeGrants as $grant) {
                $this->assertSame('FIXED', (string) $grant->anchor_mode, $roleCode.' '.$grant->capability_code);
                $this->assertSame($rootOrgUnitId, (int) $grant->anchor_id, $roleCode.' '.$grant->capability_code);
                $this->assertSame((string) $rootOrgUnitId, (string) $grant->anchor_key, $roleCode.' '.$grant->capability_code);
            }
        }

        $beforeReseed = RoleCapability::query()
            ->whereIn('role_code', array_keys(self::EXPECTED_PRESETS))
            ->orderBy('role_code')
            ->orderBy('capability_code')
            ->get(['role_code', 'capability_code', 'anchor_type', 'anchor_mode', 'anchor_id', 'anchor_key', 'field_profile'])
            ->map(static fn (RoleCapability $grant): array => $grant->only([
                'role_code', 'capability_code', 'anchor_type', 'anchor_mode', 'anchor_id', 'anchor_key', 'field_profile',
            ]))
            ->all();
        $versions = Role::query()
            ->whereIn('code', array_keys(self::EXPECTED_PRESETS))
            ->orderBy('code')
            ->pluck('version', 'code')
            ->all();

        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $afterReseed = RoleCapability::query()
            ->whereIn('role_code', array_keys(self::EXPECTED_PRESETS))
            ->orderBy('role_code')
            ->orderBy('capability_code')
            ->get(['role_code', 'capability_code', 'anchor_type', 'anchor_mode', 'anchor_id', 'anchor_key', 'field_profile'])
            ->map(static fn (RoleCapability $grant): array => $grant->only([
                'role_code', 'capability_code', 'anchor_type', 'anchor_mode', 'anchor_id', 'anchor_key', 'field_profile',
            ]))
            ->all();
        $this->assertSame($beforeReseed, $afterReseed, 'Reseeding must preserve existing preset grants.');
        $this->assertSame($versions, Role::query()
            ->whereIn('code', array_keys(self::EXPECTED_PRESETS))
            ->orderBy('code')
            ->pluck('version', 'code')
            ->all());
    }

    public function test_materialized_organization_presets_authorize_the_root_and_child_but_not_another_tree(): void
    {
        $rootOrgUnitId = $this->seedOrganizationPresets();
        $clock = app(Clock::class);
        $scenario = new PeopleScenario($clock);
        $root = OrgUnit::query()->findOrFail($rootOrgUnitId);
        $child = $scenario->orgUnit('BUG0163-CHILD', $root);
        $outside = $scenario->orgUnit('BUG0163-OUTSIDE-TREE');
        $rootEmployment = $this->employmentInUnit($scenario, 'BUG0163-ROOT', $root);
        $childEmployment = $this->employmentInUnit($scenario, 'BUG0163-CHILD-EMPLOYEE', $child);
        $outsideEmployment = $this->employmentInUnit($scenario, 'BUG0163-OUTSIDE', $outside);

        $directory = app(OrganizationScopeDirectory::class);
        $this->assertInstanceOf(EloquentOrganizationScopeDirectory::class, $directory);
        $this->assertEqualsCanonicalizing(
            [$rootOrgUnitId, (int) $child->id],
            $directory->descendantOrgUnitIds($rootOrgUnitId),
        );
        $this->assertNotContains((int) $outside->id, $directory->descendantOrgUnitIds($rootOrgUnitId));
        $this->assertInstanceOf(EloquentPersonEmploymentDirectory::class, app(PersonEmploymentDirectory::class));

        $expectedEmploymentIds = [(int) $rootEmployment->id, (int) $childEmployment->id];
        sort($expectedEmploymentIds);

        foreach (self::EXPECTED_PRESETS as $roleCode => $expectation) {
            $user = User::factory()->create(['auth_version' => 1, 'status' => User::STATUS_ACTIVE]);
            UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => $roleCode,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'granted_by' => null,
                'reason' => 'Synthetic BUG-0163 preset scope coverage.',
                'auth_version' => (int) $user->auth_version,
                'state' => 'ACTIVE',
                'revoked_at' => null,
            ]);

            app(AuthorizationMaterializer::class)->rebuildForUser($user, 'BUG-0163 organization preset scope test.');
            $user->refresh();

            $this->assertGreaterThan(0, (int) $user->auth_version);
            $this->assertTrue(AuthorityBinding::query()
                ->where('principal_id', (int) $user->id)
                ->where('capability_code', $expectation['capability'])
                ->where('anchor_type', AnchorType::ORG_SUBTREE->value)
                ->where('anchor_id', $rootOrgUnitId)
                ->where('source_type', 'ROLE')
                ->where('auth_version', (int) $user->auth_version)
                ->exists(), 'The capability must be materialized from the assigned preset role.');

            $principal = new TestPrincipal(
                userId: (int) $user->id,
                authVersion: (int) $user->auth_version,
                privileged: false,
                mfa: false,
                sessionId: null,
                breakGlassGrantId: null,
            );
            $authorizer = app(CapabilityAuthorizer::class);
            $capability = $expectation['capability'];

            $this->assertTrue($authorizer->allows($principal, $capability, AnchorRef::orgSubtree($rootOrgUnitId), '2026-12-18'), $roleCode.' must authorize the root org subtree.');
            $this->assertTrue($authorizer->allows($principal, $capability, AnchorRef::orgSubtree((int) $child->id), '2026-12-18'), $roleCode.' must authorize a real descendant org subtree.');
            $this->assertFalse($authorizer->allows($principal, $capability, AnchorRef::orgSubtree((int) $outside->id), '2026-12-18'), $roleCode.' must not authorize an unrelated org subtree.');

            $scopedEmploymentIds = $authorizer
                ->constrain(Employment::query()->orderBy('id'), $principal, $capability, '2026-12-18')
                ->pluck('id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();
            sort($scopedEmploymentIds);
            $this->assertSame($expectedEmploymentIds, $scopedEmploymentIds, $roleCode.' must scope employment rows through the production People directory.');
            $this->assertNotContains((int) $outsideEmployment->id, $scopedEmploymentIds, $roleCode);
        }
    }

    public function test_seeded_organization_presets_scope_their_production_api_routes(): void
    {
        $rootOrgUnitId = $this->seedOrganizationPresets();
        $clock = app(Clock::class);
        $scenario = new PeopleScenario($clock);
        $root = OrgUnit::query()->findOrFail($rootOrgUnitId);
        $child = $scenario->orgUnit('BUG0163-API-CHILD', $root);
        $outside = $scenario->orgUnit('BUG0163-API-OUTSIDE');

        $rootEmployment = $this->employmentInUnit($scenario, 'BUG0163-API-ROOT', $root);
        $childEmployment = $this->employmentInUnit($scenario, 'BUG0163-API-CHILD-EMP', $child);
        $outsideEmployment = $this->employmentInUnit($scenario, 'BUG0163-API-OUTSIDE', $outside);
        $inScopeEmployments = [$rootEmployment, $childEmployment];

        foreach ([
            [$rootEmployment, 'BUG0163-CONTRACT-ROOT'],
            [$childEmployment, 'BUG0163-CONTRACT-CHILD'],
            [$outsideEmployment, 'BUG0163-CONTRACT-OUTSIDE'],
        ] as [$employment, $contractNo]) {
            $this->contractFor($employment, $contractNo);
        }

        $rootRequisition = $this->requisitionFor((int) $root->id, 'BUG0163-REQ-ROOT');
        $childRequisition = $this->requisitionFor((int) $child->id, 'BUG0163-REQ-CHILD');
        $outsideRequisition = $this->requisitionFor((int) $outside->id, 'BUG0163-REQ-OUTSIDE');

        foreach ([[$rootEmployment, 'ROOT'], [$childEmployment, 'CHILD'], [$outsideEmployment, 'OUTSIDE']] as [$employment, $tag]) {
            AttendanceDay::query()->create([
                'employment_id' => (int) $employment->id,
                'business_date' => '2026-12-18',
                'scheduled_minutes' => 480,
                'worked_minutes' => 480,
                'status' => 'PRESENT',
                'rule_version' => 'BUG0163-TEST',
                'source_hash' => hash('sha256', 'BUG0163-ATTENDANCE-'.$tag),
                'calculated_at' => $clock->now(),
            ]);
        }

        $hr = $this->materializedPresetUser('HR_SPECIALIST', $rootOrgUnitId);
        $this->authenticatePresetIdentity($hr);
        $employeeList = $this->getJson('/v1/employees?as_of=2026-12-18')->assertOk();
        $listedEmploymentIds = array_map(
            static fn (array $item): int => (int) $item['employment_id'],
            (array) $employeeList->json('data.items'),
        );
        $this->assertContains((int) $rootEmployment->id, $listedEmploymentIds);
        $this->assertContains((int) $childEmployment->id, $listedEmploymentIds);
        $this->assertNotContains((int) $outsideEmployment->id, $listedEmploymentIds);
        foreach ($inScopeEmployments as $employment) {
            $this->getJson('/v1/employees/'.(int) $employment->id.'?as_of=2026-12-18')
                ->assertOk()
                ->assertJsonPath('data.employment_id', (int) $employment->id);
        }
        $this->getJson('/v1/employees/'.(int) $outsideEmployment->id.'?as_of=2026-12-18')->assertNotFound();

        $contractExport = $this->get('/v1/employments/contracts/export?as_of=2026-12-18')->assertOk()->streamedContent();
        $this->assertStringContainsString('BUG0163-CONTRACT-ROOT', $contractExport);
        $this->assertStringContainsString('BUG0163-CONTRACT-CHILD', $contractExport);
        $this->assertStringNotContainsString('BUG0163-CONTRACT-OUTSIDE', $contractExport);

        $recruiter = $this->materializedPresetUser('RECRUITER', $rootOrgUnitId);
        $this->authenticatePresetIdentity($recruiter);
        $requisitionRows = $this->getJson('/v1/recruitment/requisitions')->assertOk()->json('data.items');
        $requisitionNumbers = array_column((array) $requisitionRows, 'requisition_no');
        $this->assertContains('BUG0163-REQ-ROOT', $requisitionNumbers);
        $this->assertContains('BUG0163-REQ-CHILD', $requisitionNumbers);
        $this->assertNotContains('BUG0163-REQ-OUTSIDE', $requisitionNumbers);
        $this->assertNotContains((int) $outsideRequisition->id, array_column((array) $requisitionRows, 'requisition_id'));

        $reportViewer = $this->materializedPresetUser('REPORT_VIEWER', $rootOrgUnitId);
        $this->authenticatePresetIdentity($reportViewer);
        $reportRows = $this->postJson('/v1/reporting/run', [
            'definition_code' => 'WORKFORCE_HEADCOUNT',
            'as_of' => '2026-12-18',
            'filters' => [],
        ])->assertOk()->json('data.items');
        $reportEmployeeNumbers = array_column((array) $reportRows, 'employee_no');
        $this->assertContains((string) $rootEmployment->employee_no, $reportEmployeeNumbers);
        $this->assertContains((string) $childEmployment->employee_no, $reportEmployeeNumbers);
        $this->assertNotContains((string) $outsideEmployment->employee_no, $reportEmployeeNumbers);

        $attendanceSpecialist = $this->materializedPresetUser('ATTENDANCE_SPECIALIST', $rootOrgUnitId);
        $this->authenticatePresetIdentity($attendanceSpecialist);
        $attendanceRows = $this->getJson('/v1/time/attendance/records?from=2026-12-18&to=2026-12-18')
            ->assertOk()
            ->json('data.items');
        $attendanceEmploymentIds = array_map(
            static fn (array $item): int => (int) $item['employment_id'],
            (array) $attendanceRows,
        );
        $this->assertContains((int) $rootEmployment->id, $attendanceEmploymentIds);
        $this->assertContains((int) $childEmployment->id, $attendanceEmploymentIds);
        $this->assertNotContains((int) $outsideEmployment->id, $attendanceEmploymentIds);
        $this->getJson('/v1/time/attendance/records?employment_id='.(int) $outsideEmployment->id.'&from=2026-12-18&to=2026-12-18')
            ->assertNotFound();
    }

    private function seedOrganizationPresets(): int
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic BUG-0163 organization template scope baseline'])
            ->assertSuccessful();
        $rootOrgUnitId = $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        return $rootOrgUnitId;
    }

    private function employmentInUnit(PeopleScenario $scenario, string $employeeNo, OrgUnit $unit): Employment
    {
        $employment = $scenario->employment($scenario->person(['legal_name' => 'Synthetic '.$employeeNo]), $employeeNo);
        $scenario->assignment($employment, $unit);

        return $employment;
    }

    private function materializedPresetUser(string $roleCode, int $rootOrgUnitId): User
    {
        $user = User::factory()->create(['auth_version' => 1, 'status' => User::STATUS_ACTIVE]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2030-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic BUG-0163 API scope coverage.',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);

        app(AuthorizationMaterializer::class)->rebuildForUser($user, 'BUG-0163 API route scope test.');
        $user->refresh();

        $this->assertTrue(AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('capability_code', self::EXPECTED_PRESETS[$roleCode]['capability'])
            ->where('anchor_type', AnchorType::ORG_SUBTREE->value)
            ->where('anchor_id', $rootOrgUnitId)
            ->where('source_type', 'ROLE')
            ->where('auth_version', (int) $user->auth_version)
            ->exists(), $roleCode.' API identity must use its materialized preset binding.');

        return $user;
    }

    private function authenticatePresetIdentity(User $user): void
    {
        // The test principal supplies identity only; preset capabilities come from materialized UserRole bindings.
        $principal = new TestPrincipal(
            userId: (int) $user->id,
            authVersion: (int) $user->auth_version,
            privileged: false,
            mfa: false,
            sessionId: 'test-session',
            breakGlassGrantId: null,
        );
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
    }

    private function contractFor(Employment $employment, string $contractNo): EmploymentContract
    {
        return EmploymentContract::query()->create([
            'employment_id' => (int) $employment->id,
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2027-12-31',
            'status' => 'ACTIVE',
            'version' => 1,
            'recorded_at' => app(Clock::class)->now(),
            'source_type' => 'TEST',
        ]);
    }

    private function requisitionFor(int $orgUnitId, string $requisitionNo): Requisition
    {
        return Requisition::query()->create([
            'org_unit_id' => $orgUnitId,
            'requisition_no' => $requisitionNo,
            'title' => 'Synthetic BUG-0163 scope requisition',
            'headcount' => 1,
            'status' => 'OPEN',
            'recorded_at' => app(Clock::class)->now(),
        ]);
    }
}
