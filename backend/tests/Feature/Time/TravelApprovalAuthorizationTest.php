<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Services\TravelService;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Models\Decision;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\EmploymentRef;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Time\Clock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Fakes\FakeOrganizationScopeDirectory;
use Tests\Fakes\FakePersonEmploymentDirectory;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\Time\FakeEmploymentDirectory;
use Tests\Support\Time\FakeTimeActorResolver;
use Tests\Support\Time\TimeTestFixtures;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

/**
 * Step 6e / BUG-0154 with D4=C: travel approval requires both
 * time.travel.approve scoped to the trip employment and workflow.case.decide
 * on the actual pending case. ATTENDANCE_SPECIALIST keeps its current matrix
 * and cannot approve without workflow.case.decide.
 */
final class TravelApprovalAuthorizationTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    private FakeTimeActorResolver $timeActors;

    private FakeEmploymentDirectory $employments;

    private FakePersonEmploymentDirectory $people;

    private FakeOrganizationScopeDirectory $organization;

    /** @var array<int, int> */
    private array $userIds = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->bootWorkflow(10, [
            'workflow.case.read',
            'workflow.case.create',
            'workflow.case.decide',
            'workflow.case.admin',
            'time.travel.read',
            'time.travel.request',
            'time.travel.approve',
        ]);
        $this->artisan('workflow:seed-templates')->assertSuccessful();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);

        foreach ([20, 30, 40, 50, 60] as $slot) {
            $this->userIds[$slot] = (int) User::factory()->create([
                'auth_version' => 3,
                'status' => User::STATUS_ACTIVE,
            ])->id;
        }

        $this->employments = new FakeEmploymentDirectory;
        $this->employments->add(TimeTestFixtures::employment(1));
        $this->employments->add(TimeTestFixtures::employment(2));
        $this->timeActors = new FakeTimeActorResolver;

        $this->people = new FakePersonEmploymentDirectory;
        $this->people->employmentByOrgUnit[1] = [1];
        $this->people->employmentByOrgUnit[2] = [2];
        $this->people->managedByUser[$this->userIds[40]] = [1];
        $this->people->contexts[1] = new EmploymentRef(1, 1, 10, 1);
        $this->people->contexts[2] = new EmploymentRef(2, 2, 11, 2);
        $this->organization = new FakeOrganizationScopeDirectory;
        $this->organization->knownUnits = [1 => true, 2 => true];
        $this->organization->descendants = [1 => [1], 2 => [2]];

        $this->app->instance(EmploymentDirectory::class, $this->employments);
        $this->app->instance(TimeActorResolver::class, $this->timeActors);
        $this->app->instance(PersonEmploymentDirectory::class, $this->people);
        $this->app->instance(OrganizationScopeDirectory::class, $this->organization);
        $this->app->bind(CaseMembershipDirectory::class, EloquentCaseMembershipDirectory::class);
        $this->app->instance(Clock::class, $this->clock);
    }

    public function test_company_hr_admin_can_approve_pending_travel(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $this->useRealApprovalAuthorization($this->userIds[20], [
            ['time.travel.approve', AnchorType::COMPANY, null],
            ['workflow.case.decide', AnchorType::CASE, $caseId],
        ], $this->travelActor($this->userIds[20], 'COMPANY', null));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic company HR approval.',
        ], ['Idempotency-Key' => 'travel-auth-company'])->assertOk();

        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('decisions', ['case_id' => $caseId]);
    }

    public function test_company_hr_domain_override_can_approve_without_case_membership(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $userId = $this->userIds[30];
        $this->useRealApprovalAuthorization($userId, [
            ['time.travel.approve', AnchorType::COMPANY, null],
            ['workflow.case.decide', AnchorType::COMPANY, null],
        ], $this->travelActor($userId, 'COMPANY', null));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'reason' => 'Synthetic company override approval without case membership.',
        ], ['Idempotency-Key' => 'travel-auth-company-override'])->assertOk();

        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('decisions', ['case_id' => $caseId]);
    }

    public function test_company_wildcard_preserves_the_domain_override_reason_without_inventing_a_direct_task(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $userId = $this->userIds[30];
        $this->useTravelDomainOverrideAuthorization($userId, $this->travelActor($userId, 'COMPANY', null));
        $this->grant($userId, '*', AnchorType::COMPANY, null);
        $reason = 'Synthetic wildcard company travel review reason.';

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE', 'comment' => 'Synthetic review comment.', 'reason' => $reason,
        ], ['Idempotency-Key' => 'travel-auth-wildcard-reason'])->assertOk();

        $decision = Decision::query()->where('case_id', $caseId)->sole();
        $this->assertTrue($decision->actor_snapshot_json['admin_override']);
        $this->assertSame($reason, $decision->actor_snapshot_json['admin_override_reason']);
        $this->assertSame('Synthetic review comment.', $decision->comment);
    }

    public function test_real_task_is_decidable_when_today_has_no_managed_employments(): void
    {
        $userId = $this->userIds[40];
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $userId);
        $this->people->managedByUser[$userId] = [];
        $this->useRealApprovalAuthorization($userId, [
            ['time.travel.approve', AnchorType::MANAGED, null],
            ['workflow.case.decide', AnchorType::MANAGED, null],
        ], $this->travelActor($userId, 'MANAGED', []));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE', 'comment' => 'OK',
        ], ['Idempotency-Key' => 'travel-auth-real-task-no-today-scope'])->assertOk();

        $decision = Decision::query()->where('case_id', $caseId)->sole();
        $this->assertSame($userId, (int) $decision->actor_user_id);
        $this->assertArrayNotHasKey('admin_override', $decision->actor_snapshot_json);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
    }

    public function test_org_unit_specialist_can_approve_in_scope_and_gets_404_out_of_scope(): void
    {
        [$inTravel, $inCase] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[30]);
        $this->useRealApprovalAuthorization($this->userIds[30], [
            ['time.travel.approve', AnchorType::ORG_UNIT, 1],
            ['workflow.case.decide', AnchorType::CASE, $inCase],
        ], $this->travelActor($this->userIds[30], 'ORG_UNIT', [1]));

        $this->postJson("/v1/travel/requests/{$inTravel}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic org approval.',
        ], ['Idempotency-Key' => 'travel-auth-org-in'])->assertOk();

        [$outTravel, $outCase] = $this->createPendingTravel(employmentId: 2, assigneeUserId: $this->userIds[20]);
        $this->useRealApprovalAuthorization($this->userIds[30], [
            ['time.travel.approve', AnchorType::ORG_UNIT, 1],
            ['workflow.case.decide', AnchorType::CASE, $outCase],
        ], $this->travelActor($this->userIds[30], 'ORG_UNIT', [1]));

        $this->postJson("/v1/travel/requests/{$outTravel}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic out-of-org approval.',
        ], ['Idempotency-Key' => 'travel-auth-org-out'])->assertNotFound();

        $this->assertDatabaseMissing('decisions', ['case_id' => $outCase]);
        $this->assertDatabaseHas('business_trip_records', ['id' => $outTravel, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_line_manager_can_approve_subordinate_travel_only(): void
    {
        [$inTravel, $inCase] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[40]);
        $this->useRealApprovalAuthorization($this->userIds[40], [
            ['time.travel.approve', AnchorType::MANAGED, null],
            ['workflow.case.decide', AnchorType::MANAGED, null],
        ], $this->travelActor($this->userIds[40], 'MANAGED', [1]));

        $this->postJson("/v1/travel/requests/{$inTravel}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic manager approval.',
        ], ['Idempotency-Key' => 'travel-auth-manager-in'])->assertOk();

        [$outTravel, $outCase] = $this->createPendingTravel(employmentId: 2, assigneeUserId: $this->userIds[20]);
        $this->useRealApprovalAuthorization($this->userIds[40], [
            ['time.travel.approve', AnchorType::MANAGED, null],
            ['workflow.case.decide', AnchorType::MANAGED, null],
        ], $this->travelActor($this->userIds[40], 'MANAGED', [1]));
        $this->postJson("/v1/travel/requests/{$outTravel}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic out-of-scope manager approval.',
        ], ['Idempotency-Key' => 'travel-auth-manager-out'])->assertNotFound();

        $this->assertDatabaseMissing('decisions', ['case_id' => $outCase]);
        $this->assertDatabaseHas('business_trip_records', ['id' => $outTravel, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_attendance_specialist_without_workflow_case_authority_is_forbidden_without_writes(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[50]);
        $this->useRealApprovalAuthorization($this->userIds[50], [
            ['time.travel.approve', AnchorType::ORG_UNIT, 1],
        ], $this->travelActor($this->userIds[50], 'ORG_UNIT', [1]));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic attendance specialist approval.',
        ], ['Idempotency-Key' => 'travel-auth-attendance-specialist'])->assertForbidden();

        $this->assertDatabaseMissing('decisions', ['case_id' => $caseId]);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_self_actor_without_approve_capability_is_forbidden(): void
    {
        [$travelId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[60]);
        $this->useRealApprovalAuthorization($this->userIds[60], [], $this->travelActor($this->userIds[60], 'SELF', [1], ['time.travel.read', 'time.travel.request']));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
        ], ['Idempotency-Key' => 'travel-auth-self'])->assertForbidden();
    }

    public function test_raw_reason_is_part_of_the_travel_decision_idempotency_payload(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $this->useRealApprovalAuthorization($this->userIds[20], [
            ['time.travel.approve', AnchorType::COMPANY, null],
            ['workflow.case.decide', AnchorType::CASE, $caseId],
        ], $this->travelActor($this->userIds[20], 'COMPANY', null));

        $comment = 'Synthetic direct travel approval.';
        $payload = [
            'decision' => 'APPROVE',
            'comment' => $comment,
        ];

        $this->postJson("/v1/travel/requests/{$travelId}/approve", $payload, [
            'Idempotency-Key' => 'travel-auth-reason-fingerprint',
        ])->assertOk();

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            ...$payload,
            'reason' => $comment,
        ], ['Idempotency-Key' => 'travel-auth-reason-fingerprint'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    }

    public function test_optional_travel_reason_is_limited_to_two_thousand_characters(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $this->useRealApprovalAuthorization($this->userIds[20], [
            ['time.travel.approve', AnchorType::COMPANY, null],
            ['workflow.case.decide', AnchorType::CASE, $caseId],
        ], $this->travelActor($this->userIds[20], 'COMPANY', null));

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic direct travel approval.',
            'reason' => str_repeat('R', 2001),
        ], ['Idempotency-Key' => 'travel-auth-reason-too-long'])
            ->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $this->assertDatabaseMissing('decisions', ['case_id' => $caseId]);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_domain_travel_approval_falls_back_to_comment_as_override_reason(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $userId = $this->userIds[30];
        $this->useTravelDomainOverrideAuthorization($userId, $this->travelActor($userId, 'ORG_UNIT', [1]));
        $comment = 'Synthetic travel review reason supplied as the comment.';

        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => $comment,
        ], ['Idempotency-Key' => 'travel-auth-comment-reason-fallback'])->assertOk();

        $decision = Decision::query()->where('case_id', $caseId)->sole();
        $this->assertTrue($decision->actor_snapshot_json['admin_override']);
        $this->assertSame($comment, $decision->actor_snapshot_json['admin_override_reason']);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'workflow.decision.admin_override',
            'actor_user_id' => $userId,
        ]);
    }

    public function test_domain_travel_approval_requires_a_ten_character_effective_reason(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $userId = $this->userIds[30];
        $this->useTravelDomainOverrideAuthorization($userId, $this->travelActor($userId, 'ORG_UNIT', [1]));

        foreach ([null, 'short', '          '] as $index => $comment) {
            $this->postJson("/v1/travel/requests/{$travelId}/approve", [
                'decision' => 'APPROVE',
                'comment' => $comment,
            ], ['Idempotency-Key' => 'travel-auth-short-reason-'.$index])
                ->assertUnprocessable()
                ->assertJsonPath('data.reason', 'TRAVEL_APPROVAL_REASON_REQUIRED');
        }

        $this->assertDatabaseMissing('decisions', ['case_id' => $caseId]);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_travel_service_rejects_an_unsupported_override_domain_capability(): void
    {
        [$travelId, $caseId] = $this->createPendingTravel(employmentId: 1, assigneeUserId: $this->userIds[20]);
        $userId = $this->userIds[20];
        $this->useRealApprovalAuthorization($userId, [
            ['time.travel.approve', AnchorType::COMPANY, null],
            ['workflow.case.decide', AnchorType::CASE, $caseId],
        ], $this->travelActor($userId, 'COMPANY', null));

        try {
            $this->app->make(TravelService::class)->approve(
                $travelId,
                'APPROVE',
                'Synthetic direct approval.',
                $userId,
                [],
                true,
                null,
                'workflow.case.admin',
            );
        } catch (NotFoundOrForbiddenException) {
            $this->assertDatabaseMissing('decisions', ['case_id' => $caseId]);
            $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);

            return;
        }

        $this->fail('TravelService accepted an unsupported override domain capability.');
    }

    /**
     * @return array{0: int, 1: int}
     */
    private function createPendingTravel(int $employmentId, int $assigneeUserId): array
    {
        /** @var FakeAssigneeDirectory $assignees */
        $assignees = $this->app->make(AssigneeDirectory::class);
        $assignees->managers['employment:'.$employmentId] = $assigneeUserId;

        $this->actAs(10, [
            'workflow.case.read',
            'workflow.case.create',
            'workflow.case.decide',
            'workflow.case.admin',
            'time.travel.read',
            'time.travel.request',
            'time.travel.approve',
        ]);
        $this->timeActors->setActor(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'SELF',
            capabilities: ['time.travel.read', 'time.travel.request'],
            capabilityScopes: [
                'time.travel.read' => [$employmentId],
                'time.travel.request' => [$employmentId],
            ],
        ));

        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => $employmentId,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-02',
            'destination' => 'Synthetic Authorization City',
            'purpose' => 'Synthetic authorization travel request.',
        ], ['Idempotency-Key' => 'travel-auth-create-'.$employmentId.'-'.$assigneeUserId])->assertCreated();

        return [(int) $created->json('data.travel_id'), (int) $created->json('data.case_id')];
    }

    /**
     * @param  list<array{0: string, 1: AnchorType, 2: int|null}>  $grants
     */
    private function useRealApprovalAuthorization(int $userId, array $grants, TimeActor $actor): void
    {
        $this->actAs($userId, [
            'workflow.case.read',
            'workflow.case.create',
            'workflow.case.decide',
            'workflow.case.admin',
            'time.travel.read',
            'time.travel.request',
            'time.travel.approve',
        ]);
        $this->timeActors->setActor($actor);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);

        foreach ($grants as [$capability, $anchor, $anchorId]) {
            $this->grant($userId, $capability, $anchor, $anchorId);
        }
    }

    private function useTravelDomainOverrideAuthorization(int $userId, TimeActor $actor): void
    {
        $this->actAs($userId, [
            'workflow.case.read',
            'workflow.case.create',
            'workflow.case.decide',
            'time.travel.read',
            'time.travel.request',
            'time.travel.approve',
        ]);
        $this->timeActors->setActor($actor);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);

        $this->grant($userId, 'time.travel.approve', AnchorType::ORG_UNIT, 1);
        $this->grant($userId, 'workflow.case.decide', AnchorType::MANAGED, null);
    }

    private function grant(int $userId, string $capability, AnchorType $anchor, ?int $anchorId): void
    {
        $exists = AuthorityBinding::query()
            ->where('principal_id', $userId)
            ->where('auth_version', 3)
            ->where('capability_code', $capability)
            ->where('anchor_type', $anchor->value)
            ->where('anchor_id', $anchorId)
            ->exists();

        if ($exists) {
            return;
        }

        AuthorityBinding::factory()
            ->forPrincipal($userId, 3)
            ->anchor($anchor, $anchorId, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'SYNTHETIC_TRAVEL_APPROVAL',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }

    /**
     * @param  list<int>|null  $approveScope
     * @param  list<string>|null  $capabilities
     */
    private function travelActor(
        int $userId,
        string $scope,
        ?array $approveScope,
        ?array $capabilities = null,
    ): TimeActor {
        $capabilities ??= ['time.travel.read', 'time.travel.request', 'time.travel.approve'];

        return new TimeActor(
            userId: $userId,
            employmentId: null,
            scope: $scope,
            capabilities: $capabilities,
            managedEmploymentIds: $scope === 'MANAGED' ? ($approveScope ?? []) : [],
            capabilityScopes: [
                'time.travel.read' => $approveScope,
                'time.travel.request' => $approveScope,
                'time.travel.approve' => in_array('time.travel.approve', $capabilities, true) ? $approveScope : [],
            ],
            capabilityAnchors: [
                'time.travel.approve' => $scope === 'COMPANY' ? ['COMPANY'] : [$scope],
            ],
        );
    }
}
