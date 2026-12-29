<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\PayrollPeriodLockReader;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Http\Controllers\OvertimeRequestController;
use App\Modules\Time\Models\OvertimePolicyVersion;
use App\Modules\Time\Models\OvertimeRequest;
use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Services\TemplateService;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\TestPrincipal;
use Tests\Support\Time\FakeEmploymentDirectory;
use Tests\Support\Time\FakeTimeActorResolver;
use Tests\Support\Time\TimeTestFixtures;
use Tests\TestCase;

/** Real capability gate, Case membership, DecisionService and Time effect path. */
final class OvertimeApprovalAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    private FakeTimeActorResolver $actors;

    private FakeAssigneeDirectory $assignees;

    protected function setUp(): void
    {
        parent::setUp();

        $this->app->instance(Clock::class, new FrozenClock('2026-11-23T09:00:00Z'));
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic overtime approval regression'])->assertSuccessful();
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        foreach ([10, 20, 30, 40, 50] as $userId) {
            User::factory()->create(['id' => $userId, 'auth_version' => 1]);
        }

        $people = new FakeEmploymentDirectory;
        $people->add(TimeTestFixtures::employment(1));
        $people->add(TimeTestFixtures::employment(2));
        $this->app->instance(EmploymentDirectory::class, $people);
        $this->actors = new FakeTimeActorResolver;
        $this->app->instance(TimeActorResolver::class, $this->actors);
        $this->assignees = new FakeAssigneeDirectory;
        $this->app->instance(AssigneeDirectory::class, $this->assignees);
        $this->app->bind(CaseMembershipDirectory::class, EloquentCaseMembershipDirectory::class);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app->instance(PayrollPeriodLockReader::class, new class implements PayrollPeriodLockReader
        {
            public function isFrozen(int $employmentId, string $period): bool
            {
                return false;
            }
        });
    }

    public function test_assigned_manager_uses_the_dedicated_endpoint_without_time_manage_and_applies_one_effect(): void
    {
        $request = $this->pendingRequest();
        $this->grant(20, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->actor(20, 'SELF');
        $payload = ['decision' => 'APPROVE', 'comment' => 'Synthetic assigned manager decision.'];

        $first = $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-assigned-manager'])
            ->assertOk()->assertJsonPath('data.status', 'APPROVED');
        $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-assigned-manager'])
            ->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data', $first->json('data'));
        $this->postJson($this->approveUrl($request), [...$payload, 'reason' => 'Different synthetic evidence.'], [
            'Idempotency-Key' => 'overtime-assigned-manager',
        ])->assertConflict()->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'APPROVED', 'effect_status' => 'APPLIED']);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $request->case_id, 'assignee_user_id' => 20, 'status' => 'APPROVED']);
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseCount('effects', 1);
        $this->assertDatabaseCount('overtime_records', 0);
        $this->assertDatabaseCount('overtime_settlements', 0);
    }

    public function test_assigned_hr_decides_without_an_employment_scope_or_admin_reason(): void
    {
        $request = $this->pendingRequest(assigneeUserId: 30);
        $this->grant(30, 'time.overtime.manage');
        $this->grant(30, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->actor(30, 'SELF');

        $this->postJson($this->approveUrl($request), ['decision' => 'REJECT', 'comment' => 'Synthetic HR rejection.'], [
            'Idempotency-Key' => 'overtime-assigned-hr',
        ])->assertOk()->assertJsonPath('data.status', 'REJECTED');

        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'REJECTED']);
        $this->assertDatabaseHas('overtime_requests', ['id' => $request->id, 'status' => 'REJECTED']);
        $this->assertDatabaseMissing('audit_events', ['action' => 'workflow.decision.admin_override']);
    }

    public function test_independent_administrator_reason_reaches_the_workflow_override_audit(): void
    {
        $request = $this->pendingRequest();
        $this->grant(40, '*');
        $this->actor(40);
        $reason = 'Synthetic independent administrator review reason.';

        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE', 'reason' => $reason], [
            'Idempotency-Key' => 'overtime-administrator-reason',
        ])->assertOk()->assertJsonPath('data.status', 'APPROVED');

        $decision = Decision::query()->where('case_id', $request->case_id)->sole();
        $this->assertSame($reason, $decision->actor_snapshot_json['admin_override_reason']);
        $this->assertDatabaseHas('audit_events', ['action' => 'workflow.decision.admin_override', 'actor_user_id' => 40]);
        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'APPROVED', 'effect_status' => 'APPLIED']);
    }

    public function test_missing_short_or_blank_admin_reason_is_422_without_business_or_decision_writes(): void
    {
        $request = $this->pendingRequest();
        $this->grant(40, '*');
        $this->actor(40);

        foreach ([null, 'short', '          '] as $index => $reason) {
            $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE', 'reason' => $reason], [
                'Idempotency-Key' => 'overtime-invalid-admin-reason-'.$index,
            ])->assertUnprocessable()->assertJsonStructure(['data' => ['fields' => ['reason']]]);
        }

        $this->assertPendingWithoutDecision($request);
    }

    public function test_time_manage_is_not_approval_authority_even_for_a_pending_task_assignee(): void
    {
        $request = $this->pendingRequest();
        $this->grant(20, 'time.overtime.manage');
        $this->actor(20);

        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'overtime-time-manage-only',
        ])->assertForbidden()->assertJsonPath('data.capability', 'workflow.case.decide');

        $this->assertPendingWithoutDecision($request);
    }

    public function test_case_authority_for_another_request_does_not_authorize_this_request(): void
    {
        $request = $this->pendingRequest();
        $other = $this->pendingRequest(employmentId: 2, businessDate: '2026-11-25', assigneeUserId: 50);
        $this->grant(50, 'workflow.case.decide', AnchorType::CASE, (int) $other->case_id);
        $this->actor(50);

        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'overtime-wrong-case-authority',
        ])->assertNotFound();

        $this->assertPendingWithoutDecision($request);
    }

    /** @param array<string, mixed> $changes */
    #[DataProvider('mismatchedCases')]
    public function test_case_identity_and_subject_are_validated_before_a_decision(array $changes): void
    {
        $request = $this->pendingRequest();
        $this->grant(20, 'time.overtime.manage');
        $this->grant(20, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->actor(20);
        CaseModel::query()->findOrFail($request->case_id)->forceFill($changes)->save();

        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'overtime-mismatched-case',
        ])->assertConflict()->assertJsonPath('data.reason', 'OVERTIME_CASE_SUBJECT_MISMATCH');

        $this->assertPendingWithoutDecision($request);
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function mismatchedCases(): array
    {
        return [
            'wrong case type' => [['type' => 'TRAVEL_REQUEST']],
            'wrong subject type' => [['subject_type' => 'person']],
            'wrong subject employment' => [['subject_id' => 2]],
            'wrong payload employment' => [['payload_json' => ['employment_id' => 2]]],
        ];
    }

    public function test_requester_cannot_use_an_administrator_override_to_approve_their_own_request(): void
    {
        $request = $this->pendingRequest();
        $this->grant(10, '*');
        $this->actor(10);

        $this->postJson($this->approveUrl($request), [
            'decision' => 'APPROVE', 'reason' => 'Synthetic requester override is still forbidden.',
        ], ['Idempotency-Key' => 'overtime-requester-self-approval'])
            ->assertConflict()->assertJsonPath('data.reason', 'SELF_APPROVAL_FORBIDDEN');

        $this->assertPendingWithoutDecision($request);
    }

    public function test_unknown_request_and_already_decided_request_do_not_create_another_decision(): void
    {
        $request = $this->pendingRequest();
        $this->grant(40, '*');
        $this->actor(40);
        $payload = ['decision' => 'APPROVE', 'reason' => 'Synthetic administrator completion review.'];

        $this->postJson('/v1/time/overtime/requests/99999/approve', $payload, [
            'Idempotency-Key' => 'overtime-unknown-request',
        ])->assertNotFound();
        $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-first-decision'])->assertOk();
        $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-second-decision'])
            ->assertConflict()->assertJsonPath('data.reason', 'OVERTIME_REQUEST_NOT_SUBMITTED');

        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseCount('effects', 1);
    }

    public function test_object_actions_use_current_case_authority_and_do_not_offer_requester_self_approval(): void
    {
        $request = $this->pendingRequest();
        $this->grant(20, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->grant(30, 'time.overtime.manage');

        $this->actor(20);
        $this->assertContains('overtime.request.approve', $this->projectedActions());
        $this->actor(30);
        $this->assertNotContains('overtime.request.approve', $this->projectedActions());
        $this->grant(10, '*');
        $this->actor(10);
        $this->assertNotContains('overtime.request.approve', $this->projectedActions());
    }

    public function test_closed_case_or_mismatched_request_does_not_offer_the_approve_action(): void
    {
        $request = $this->pendingRequest();
        $this->grant(40, '*');
        $this->actor(40);
        CaseModel::query()->findOrFail($request->case_id)->forceFill(['status' => 'APPROVED'])->save();

        $this->assertNotContains('overtime.request.approve', $this->projectedActions());
    }

    public function test_changed_case_subject_cannot_replay_a_previously_successful_command(): void
    {
        $request = $this->pendingRequest();
        $this->grant(40, '*');
        $this->actor(40);
        $payload = ['decision' => 'APPROVE', 'reason' => 'Synthetic replay subject integrity check.'];
        $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-subject-replay'])->assertOk();
        $request->forceFill(['employment_id' => 2])->save();

        $this->postJson($this->approveUrl($request), $payload, ['Idempotency-Key' => 'overtime-subject-replay'])
            ->assertConflict()->assertJsonPath('data.reason', 'OVERTIME_CASE_SUBJECT_MISMATCH');

        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseCount('effects', 1);
    }

    public function test_dedicated_facade_preserves_an_intermediate_case_decision_until_the_next_node_approves(): void
    {
        $template = WorkflowTemplate::query()->where('code', 'overtime.request')->orderByDesc('version')->firstOrFail();
        $definition = $template->definition_json;
        $definition['nodes'] = [
            ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
            ['key' => 'manager', 'name' => 'Manager', 'type' => 'APPROVAL', 'sequence' => 2, 'assignee_rule' => ['type' => 'USER', 'user_id' => 20], 'required_count' => 1],
            ['key' => 'review', 'name' => 'Review', 'type' => 'APPROVAL', 'sequence' => 3, 'assignee_rule' => ['type' => 'USER', 'user_id' => 30], 'required_count' => 1],
            ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 4],
        ];
        app(TemplateService::class)->create(10, [
            'code' => 'overtime.request', 'name' => 'Synthetic independent two-node approval',
            'version' => (int) $template->version + 1, 'status' => 'PUBLISHED', 'definition' => $definition,
        ]);
        $request = $this->pendingRequest();
        $this->grant(20, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->grant(30, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->actor(20);

        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], ['Idempotency-Key' => 'overtime-manager-first-node'])
            ->assertOk()->assertJsonPath('data.status', 'SUBMITTED');
        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'IN_REVIEW']);
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseCount('effects', 0);
        $this->actor(30);
        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], ['Idempotency-Key' => 'overtime-review-final-node'])
            ->assertOk()->assertJsonPath('data.status', 'APPROVED');
        $this->assertDatabaseCount('decisions', 2);
        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'APPROVED', 'effect_status' => 'APPLIED']);
    }

    public function test_dedicated_facade_preserves_an_intermediate_case_decision_until_required_count_is_met(): void
    {
        Role::query()->create([
            'code' => 'HR_ADMIN', 'name' => 'Synthetic HR role', 'kind' => 'NORMAL', 'purpose' => 'Synthetic overtime quorum', 'status' => 'ACTIVE',
        ]);
        $template = WorkflowTemplate::query()->where('code', 'overtime.request')->orderByDesc('version')->firstOrFail();
        $definition = $template->definition_json;
        $definition['nodes'][1]['assignee_rule'] = ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'];
        $definition['nodes'][1]['required_count'] = 2;
        app(TemplateService::class)->create(10, [
            'code' => 'overtime.request', 'name' => 'Synthetic quorum overtime approval',
            'version' => (int) $template->version + 1, 'status' => 'PUBLISHED', 'definition' => $definition,
        ]);
        $this->assignees->roleUsers['HR_ADMIN'] = [20, 30];
        $request = $this->pendingRequest();
        $this->assertSame(2, \App\Modules\Workflow\Models\WorkflowTask::query()->where('case_id', $request->case_id)->count());
        $this->grant(20, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);
        $this->grant(30, 'workflow.case.decide', AnchorType::CASE, (int) $request->case_id);

        $this->actor(20);
        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], ['Idempotency-Key' => 'overtime-quorum-first'])
            ->assertOk()->assertJsonPath('data.status', 'SUBMITTED');
        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'IN_REVIEW']);
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseCount('effects', 0);

        $this->actor(30);
        $this->postJson($this->approveUrl($request), ['decision' => 'APPROVE'], ['Idempotency-Key' => 'overtime-quorum-second'])
            ->assertOk()->assertJsonPath('data.status', 'APPROVED');
        $this->assertDatabaseCount('decisions', 2);
        $this->assertDatabaseHas('cases', ['id' => $request->case_id, 'status' => 'APPROVED', 'effect_status' => 'APPLIED']);
    }

    /** @return list<string> */
    private function projectedActions(): array
    {
        $response = app(OvertimeRequestController::class)->index(Request::create('/v1/time/overtime/requests', 'GET', ['employment_id' => 1, 'as_of' => '2026-11-24']));

        return $response->getData(true)['data']['items'][0]['allowed_actions'];
    }

    private function pendingRequest(int $employmentId = 1, string $businessDate = '2026-11-24', int $assigneeUserId = 20): OvertimeRequest
    {
        if (! OvertimePolicyVersion::query()->exists()) {
            OvertimePolicyVersion::query()->create([
                'version' => 1, 'status' => OvertimePolicyVersion::STATUS_PUBLISHED,
                'effective_from' => '2026-01-01', 'effective_to' => '2026-12-31',
                'time_unit_minutes' => 30, 'multiplier' => '1.500000', 'statutory_holiday_multiplier' => '3.000000',
                'allow_pay' => true, 'allow_timeoff' => true, 'allocation' => 'EMPLOYEE_CHOICE', 'rounding' => 'HALF_UP',
                'legal_basis' => 'Synthetic approval authorization policy', 'published_at' => app(Clock::class)->now(),
                'published_by' => 10, 'created_at' => app(Clock::class)->now(),
            ]);
        }
        $this->assignees->managers['employment:'.$employmentId] = $assigneeUserId;
        $this->actor(10);

        $request = app(OvertimeRequestService::class)->apply($employmentId, $businessDate, 90, 'Synthetic overtime declaration.', 10);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $request->case_id, 'assignee_user_id' => $assigneeUserId, 'status' => 'PENDING']);

        return $request;
    }

    private function grant(int $userId, string $capability, AnchorType $anchor = AnchorType::COMPANY, ?int $anchorId = null): void
    {
        AuthorityBinding::factory()->forPrincipal($userId)->anchor($anchor, $anchorId)->create(['capability_code' => $capability]);
    }

    private function actor(int $userId, string $scope = 'COMPANY'): void
    {
        $principal = new TestPrincipal(userId: $userId);
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
        $this->actors->setActor(TimeTestFixtures::actor(userId: $userId, employmentId: null, scope: $scope, capabilities: []));
    }

    private function approveUrl(OvertimeRequest $request): string
    {
        return '/v1/time/overtime/requests/'.$request->id.'/approve';
    }

    private function assertPendingWithoutDecision(OvertimeRequest $request): void
    {
        $this->assertDatabaseHas('overtime_requests', ['id' => $request->id, 'status' => 'SUBMITTED', 'confirmed_minutes' => null, 'overtime_record_id' => null]);
        $this->assertSame(0, Decision::query()->where('case_id', $request->case_id)->count());
        $this->assertDatabaseMissing('effects', ['case_id' => $request->case_id]);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $request->case_id, 'status' => 'PENDING']);
        $this->assertDatabaseCount('overtime_records', 0);
        $this->assertDatabaseCount('overtime_settlements', 0);
    }
}
