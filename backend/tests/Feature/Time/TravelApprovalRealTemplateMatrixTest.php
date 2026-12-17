<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Auth\TimeActorBridge;
use App\Modules\IAM\Auth\WorkflowPrincipalBridge;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Authorization\EloquentEmploymentManagerDirectory;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Services\ReassignmentService;
use App\Shared\Auth\AuthenticatedPrincipal as SharedAuthenticatedPrincipal;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\EmploymentManagerDirectory;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleScenario;
use Tests\Support\SeedsRootOrgUnit;
use Tests\TestCase;

/**
 * Real-template BUG-0162 matrix. The test principal is an identity fixture;
 * all permissions, case decisions and employment scopes come from seeded
 * templates, materialized database bindings and production bridges.
 */
final class TravelApprovalRealTemplateMatrixTest extends TestCase
{
    use RefreshDatabase;
    use SeedsRootOrgUnit;

    private FrozenClock $clock;

    private PeopleScenario $scenario;

    private int $rootOrgUnitId;

    private int $managerAssignmentId;

    private int $subjectEmploymentId;

    private User $requester;

    private User $lineManager;

    private int $requestSequence = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock('2026-11-23T09:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        config()->set('hrms.default_timezone', 'Asia/Shanghai');

        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic real-template travel matrix'])->assertSuccessful();
        $this->rootOrgUnitId = $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        $this->app->instance(PersonEmploymentDirectory::class, new EloquentPersonEmploymentDirectory);
        $this->app->instance(
            OrganizationScopeDirectory::class,
            $this->app->make(EloquentOrganizationScopeDirectory::class),
        );
        $this->app->instance(CaseMembershipDirectory::class, new EloquentCaseMembershipDirectory);
        $this->app->instance(EmploymentManagerDirectory::class, new EloquentEmploymentManagerDirectory);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app->bind(TimeActorResolver::class, TimeActorBridge::class);
        $this->app->forgetInstance(TimeActorResolver::class);
        $this->app->bind(WorkflowPrincipalResolver::class, WorkflowPrincipalBridge::class);
        $this->app->forgetInstance(WorkflowPrincipalResolver::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);

        $this->scenario = new PeopleScenario($this->clock);
        $root = OrgUnit::query()->whereKey($this->rootOrgUnitId)->firstOrFail();
        $child = $this->scenario->orgUnit('TRAVEL-MATRIX-IN-SCOPE', $root, 'Synthetic Travel Scope');

        $managerEmployment = $this->scenario->employment(
            $this->scenario->person(['legal_name' => 'Synthetic Travel Manager']),
            'TRAVEL-MATRIX-MGR',
        );
        $managerAssignment = $this->scenario->assignment($managerEmployment, $child);
        $this->managerAssignmentId = (int) $managerAssignment->id;

        $subjectEmployment = $this->scenario->employment(
            $this->scenario->person(['legal_name' => 'Synthetic Travel Requester']),
            'TRAVEL-MATRIX-SUBJECT',
        );
        $this->scenario->assignment($subjectEmployment, $child, [
            'manager_assignment_id' => $this->managerAssignmentId,
        ]);
        $this->subjectEmploymentId = (int) $subjectEmployment->id;

        $this->lineManager = User::factory()->create(['auth_version' => 1]);
        $this->identityLink($this->lineManager, (int) $managerEmployment->id);
        $this->assignRole($this->lineManager, 'LINE_MANAGER');
        $this->lineManager = $this->lineManager->fresh();

        $this->requester = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $this->requester->id, (int) $this->requester->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'time.travel.request',
                'purpose_code' => 'SYNTHETIC_TRAVEL_REQUESTER',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }

    public function test_hr_admin_template_performs_domain_override_without_workflow_admin(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $approver = $this->roleUser('HR_ADMIN');

        $this->assertRoleIsMaterialized($approver, 'time.travel.approve', AnchorType::COMPANY, null);
        $workflowPrincipal = $this->actAs($approver);
        $principal = app(AuthenticationContext::class)->requirePrincipal();

        $this->assertSame((int) $approver->id, $principal->userId());
        $this->assertSame((int) $approver->id, $workflowPrincipal->userId);
        $this->assertTrue($workflowPrincipal->can('time.travel.approve'));
        $this->assertTrue($workflowPrincipal->can('workflow.case.decide'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));
        $this->assertDatabaseMissing('case_members', [
            'case_id' => $caseId,
            'user_id' => (int) $approver->id,
            'role' => 'APPROVER',
        ]);

        $reason = 'Synthetic HR administrator domain review.';
        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic travel approval comment.',
            'reason' => $reason,
        ], ['Idempotency-Key' => 'real-template-hr-admin-approval'])->assertOk();

        $decision = Decision::query()->where('case_id', $caseId)->sole();
        $this->assertSame((int) $approver->id, (int) $decision->actor_user_id);
        $this->assertTrue($decision->actor_snapshot_json['admin_override']);
        $this->assertSame($reason, $decision->actor_snapshot_json['admin_override_reason']);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('case_events', [
            'case_id' => $caseId,
            'event_type' => 'decision.recorded',
            'actor_user_id' => (int) $approver->id,
        ]);
        $audit = DB::table('audit_events')->where('action', 'workflow.decision.admin_override')->first();
        $this->assertNotNull($audit);
        $this->assertSame((int) $approver->id, (int) $audit->actor_user_id);
        $this->assertSame($reason, json_decode((string) $audit->metadata_json, true, flags: JSON_THROW_ON_ERROR)['reason']);
        $this->assertDatabaseHas('travel_attendance_links', [
            'travel_id' => $travelId,
            'employment_id' => $this->subjectEmploymentId,
            'status' => 'ACTIVE',
        ]);
    }

    public function test_hr_specialist_template_uses_subtree_scope_and_rejects_non_descendant_without_writes(): void
    {
        $inside = $this->createPendingTravel($this->subjectEmploymentId);
        $outsideEmploymentId = $this->outsideEmployment();
        $outside = $this->createPendingTravel($outsideEmploymentId);
        $approver = $this->roleUser('HR_SPECIALIST');

        $this->assertRoleIsMaterialized(
            $approver,
            'time.travel.approve',
            AnchorType::ORG_SUBTREE,
            $this->rootOrgUnitId,
        );
        $workflowPrincipal = $this->actAs($approver);
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));

        $fallbackComment = 'Synthetic HR specialist review reason.';
        $this->postJson("/v1/travel/requests/{$inside[0]}/approve", [
            'decision' => 'APPROVE',
            'comment' => $fallbackComment,
        ], ['Idempotency-Key' => 'real-template-hr-specialist-in-scope'])
            ->assertOk();

        $decision = Decision::query()->where('case_id', $inside[1])->sole();
        $this->assertTrue($decision->actor_snapshot_json['admin_override']);
        $this->assertSame($fallbackComment, $decision->actor_snapshot_json['admin_override_reason']);
        $this->assertDatabaseHas('cases', ['id' => $inside[1], 'status' => 'APPROVED']);

        $beforeDecisionCount = Decision::query()->count();
        $this->postJson("/v1/travel/requests/{$outside[0]}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic out-of-subtree review reason.',
        ], ['Idempotency-Key' => 'real-template-hr-specialist-out-of-scope'])->assertNotFound();

        $this->assertSame($beforeDecisionCount, Decision::query()->count());
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $outside[0],
            'employment_id' => $outsideEmploymentId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $outside[1], 'status' => 'SUBMITTED']);
        $this->assertNoDecisionWrites($outside[1]);
        $this->assertDatabaseMissing('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'aggregate_id' => (string) $outside[1],
        ]);
    }

    public function test_line_manager_template_decides_assigned_pending_task_without_override_reason(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $workflowPrincipal = $this->actAs($this->lineManager);

        $this->assertTrue($workflowPrincipal->can('time.travel.approve'));
        $this->assertTrue($workflowPrincipal->can('workflow.case.decide'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $caseId,
            'assignee_user_id' => (int) $this->lineManager->id,
            'status' => 'PENDING',
        ]);

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic direct manager approval.',
        ], ['Idempotency-Key' => 'real-template-line-manager-direct'])->assertOk();

        $decision = Decision::query()->where('case_id', $caseId)->sole();
        $this->assertSame((int) $this->lineManager->id, (int) $decision->actor_user_id);
        $this->assertArrayNotHasKey('admin_override', $decision->actor_snapshot_json);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'APPROVED']);
        $this->assertDatabaseMissing('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'aggregate_id' => (string) $caseId,
        ]);
    }

    public function test_line_manager_without_the_pending_task_cannot_fall_back_to_domain_override(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $replacementAssignee = $this->roleUser('HR_ADMIN');
        $lineManagerId = (int) $this->lineManager->id;
        $this->app->instance(AssigneeEligibility::class, new class($lineManagerId) implements AssigneeEligibility
        {
            public function __construct(private readonly int $ineligibleUserId) {}

            public function isEligible(int $userId, string $businessDate): bool
            {
                return $userId !== $this->ineligibleUserId;
            }
        });

        $this->assertSame(
            ['reassigned' => 1, 'exhausted' => 0, 'checked' => 1],
            app(ReassignmentService::class)->reassign($caseId),
        );
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $caseId,
            'assignee_user_id' => $lineManagerId,
            'status' => 'CANCELLED',
        ]);
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $caseId,
            'assignee_user_id' => (int) $replacementAssignee->id,
            'status' => 'PENDING',
        ]);

        $workflowPrincipal = $this->actAs($this->lineManager);
        $this->assertTrue($workflowPrincipal->can('time.travel.approve'));
        $this->assertTrue($workflowPrincipal->can('workflow.case.decide'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));
        $principal = app(AuthenticationContext::class)->requirePrincipal();
        $this->assertTrue(app(Authorizer::class)->allows(
            $principal,
            'workflow.case.decide',
            AnchorRef::case($caseId),
            '2026-11-23',
        ));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic manager without pending task.',
        ], ['Idempotency-Key' => 'real-template-line-manager-not-assigned'])->assertNotFound();

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseMissing('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'aggregate_id' => (string) $caseId,
        ]);
    }

    public function test_line_manager_cannot_approve_a_trip_outside_managed_scope(): void
    {
        $outside = $this->outsideManagedEmployment();
        $outsideEmploymentId = $outside['employment_id'];
        [$travelId, $caseId] = $this->createPendingTravel($outsideEmploymentId);
        $this->actAs($this->lineManager);

        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $caseId,
            'assignee_user_id' => $outside['manager_user_id'],
            'status' => 'PENDING',
        ]);

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic out-of-managed-scope approval.',
        ], ['Idempotency-Key' => 'real-template-line-manager-out-of-scope'])->assertNotFound();

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'employment_id' => $outsideEmploymentId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
    }

    public function test_non_case_member_without_travel_approval_capability_is_denied(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $viewer = $this->roleUser('REPORT_VIEWER');
        $workflowPrincipal = $this->actAs($viewer);

        $this->assertFalse($workflowPrincipal->can('time.travel.approve'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic report viewer attempt.',
        ], ['Idempotency-Key' => 'real-template-report-viewer-denied'])->assertForbidden();

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseMissing('audit_events', ['action' => 'workflow.decision.admin_override']);
    }

    public function test_hr_specialist_real_template_requires_a_valid_effective_reason(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $approver = $this->roleUser('HR_SPECIALIST');
        $workflowPrincipal = $this->actAs($approver);

        $this->assertTrue($workflowPrincipal->can('time.travel.approve'));
        $this->assertTrue($workflowPrincipal->can('workflow.case.decide'));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'short',
        ], ['Idempotency-Key' => 'real-template-hr-specialist-short-comment'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'TRAVEL_APPROVAL_REASON_REQUIRED')
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic comment is long enough.',
            'reason' => 'short',
        ], ['Idempotency-Key' => 'real-template-hr-specialist-short-explicit-reason'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'TRAVEL_APPROVAL_REASON_REQUIRED')
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseMissing('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'aggregate_id' => (string) $caseId,
        ]);
    }

    public function test_attendance_specialist_is_denied_despite_travel_approval_scope(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel($this->subjectEmploymentId);
        $approver = $this->roleUser('ATTENDANCE_SPECIALIST');
        $workflowPrincipal = $this->actAs($approver);

        $this->assertTrue($workflowPrincipal->can('time.travel.approve'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.decide'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic attendance specialist attempt.',
        ], ['Idempotency-Key' => 'real-template-attendance-specialist-denied'])->assertForbidden();

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseMissing('audit_events', ['action' => 'workflow.decision.admin_override']);
    }

    public function test_hr_admin_cannot_self_approve_own_travel_request(): void
    {
        $requester = $this->roleUser('HR_ADMIN');
        $this->identityLink($requester, $this->subjectEmploymentId);
        $workflowPrincipal = $this->actAs($requester);

        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => $this->subjectEmploymentId,
            'from_date' => '2026-12-20',
            'to_date' => '2026-12-21',
            'destination' => 'Synthetic Self Approval City',
            'purpose' => 'Synthetic self-approval guard verification.',
        ], ['Idempotency-Key' => 'real-template-self-approval-create'])->assertCreated();

        $travelId = (int) $created->json('data.travel_id');
        $caseId = (int) $created->json('data.case_id');
        $this->assertTrue($workflowPrincipal->can('workflow.case.decide'));
        $this->assertFalse($workflowPrincipal->can('workflow.case.admin'));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic self-approval override attempt.',
            'reason' => 'Synthetic self-approval override attempt.',
        ], ['Idempotency-Key' => 'real-template-self-approval-denied'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'SELF_APPROVAL_FORBIDDEN');

        $this->assertNoDecisionWrites($caseId);
        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'status' => 'PENDING_APPROVAL',
        ]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseMissing('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'actor_user_id' => (int) $requester->id,
        ]);
    }

    /** @return array{0: int, 1: int} */
    private function createPendingTravel(int $employmentId): array
    {
        $this->actAs($this->requester);
        $this->requestSequence++;
        $fromDay = 5 + (2 * $this->requestSequence);
        $fromDate = sprintf('2026-12-%02d', $fromDay);
        $toDate = sprintf('2026-12-%02d', $fromDay + 1);

        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => $employmentId,
            'from_date' => $fromDate,
            'to_date' => $toDate,
            'destination' => 'Synthetic Real Template City',
            'purpose' => 'Synthetic real-template approval matrix request.',
        ], ['Idempotency-Key' => 'real-template-travel-create-'.$this->requestSequence])->assertCreated();

        return [(int) $created->json('data.travel_id'), (int) $created->json('data.case_id')];
    }

    private function outsideEmployment(): int
    {
        $outsideUnit = $this->scenario->orgUnit(
            'TRAVEL-MATRIX-OUTSIDE',
            null,
            'Synthetic Non-descendant Organization',
        );
        $employment = $this->scenario->employment(
            $this->scenario->person(['legal_name' => 'Synthetic Out-of-Scope Employee']),
            'TRAVEL-MATRIX-OUTSIDE-EMP',
        );
        $this->scenario->assignment($employment, $outsideUnit, [
            'manager_assignment_id' => $this->managerAssignmentId,
        ]);

        return (int) $employment->id;
    }

    /** @return array{employment_id: int, manager_user_id: int} */
    private function outsideManagedEmployment(): array
    {
        $outsideUnit = $this->scenario->orgUnit(
            'TRAVEL-MATRIX-OTHER-MANAGER',
            null,
            'Synthetic Other Manager Organization',
        );
        $managerEmployment = $this->scenario->employment(
            $this->scenario->person(['legal_name' => 'Synthetic Other Travel Manager']),
            'TRAVEL-MATRIX-OTHER-MGR',
        );
        $managerAssignment = $this->scenario->assignment($managerEmployment, $outsideUnit);
        $otherManager = User::factory()->create(['auth_version' => 1]);
        $this->identityLink($otherManager, (int) $managerEmployment->id);
        $this->assignRole($otherManager, 'LINE_MANAGER');

        $employment = $this->scenario->employment(
            $this->scenario->person(['legal_name' => 'Synthetic Other Managed Employee']),
            'TRAVEL-MATRIX-OTHER-EMP',
        );
        $this->scenario->assignment($employment, $outsideUnit, [
            'manager_assignment_id' => (int) $managerAssignment->id,
        ]);

        return [
            'employment_id' => (int) $employment->id,
            'manager_user_id' => (int) $otherManager->id,
        ];
    }

    private function assertNoDecisionWrites(int $caseId): void
    {
        $this->assertDatabaseMissing('decisions', ['case_id' => $caseId]);
        $this->assertDatabaseMissing('case_events', [
            'case_id' => $caseId,
            'event_type' => 'decision.recorded',
        ]);
        $this->assertDatabaseMissing('effects', ['case_id' => $caseId]);
    }

    private function roleUser(string $roleCode): User
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->assignRole($user, $roleCode);

        return $user->fresh();
    }

    private function assignRole(User $user, string $roleCode): void
    {
        Role::query()->whereKey($roleCode)->firstOrFail();
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic real-template travel approval role.',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
            'revoked_at' => null,
        ]);
        app(AuthorizationMaterializer::class)->rebuildForUser(
            $user,
            'Synthetic real-template travel approval role '.$roleCode,
        );
    }

    private function assertRoleIsMaterialized(
        User $user,
        string $capability,
        AnchorType $anchorType,
        ?int $anchorId,
    ): void {
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $user->id,
            'auth_version' => (int) $user->auth_version,
            'capability_code' => $capability,
            'anchor_type' => $anchorType->value,
            'anchor_id' => $anchorId,
            'source_type' => 'ROLE',
        ]);
    }

    private function identityLink(User $user, int $employmentId): EmploymentUserLink
    {
        return EmploymentUserLink::query()->create([
            'user_id' => (int) $user->id,
            'employment_id' => $employmentId,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'link_purpose' => EmploymentUserLink::PURPOSE_IDENTITY,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
    }

    private function actAs(User $user): WorkflowPrincipal
    {
        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: null,
            authVersion: (int) $user->auth_version,
            privileged: false,
            mfa: true,
            sessionId: 'test-session',
        );

        $this->app->instance(Principal::class, $principal);
        $this->app->instance(SharedAuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);

        $workflowPrincipal = app(WorkflowPrincipalResolver::class)->resolve();
        $this->assertNotNull($workflowPrincipal);

        return $workflowPrincipal;
    }
}
