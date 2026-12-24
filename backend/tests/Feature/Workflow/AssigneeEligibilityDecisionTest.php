<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\IAM\Models\User;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Services\DecisionService;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use Illuminate\Foundation\Testing\RefreshDatabase;
use LogicException;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

final class AssigneeEligibilityDecisionTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bootWorkflow();
        foreach ([10, 20, 90] as $id) {
            User::factory()->create(['id' => $id]);
        }
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(
            \App\Modules\People\Contracts\ApproverEmploymentDirectory::class,
            \App\Modules\People\Services\EloquentApproverEmploymentDirectory::class,
        );
        $this->app->forgetInstance(AssigneeEligibility::class);
    }

    public function test_production_binding_resolves_without_a_dependency_cycle(): void
    {
        $resolutions = 0;
        $this->app->beforeResolving(DecisionService::class, static function () use (&$resolutions): void {
            if (++$resolutions > 1) {
                throw new LogicException('DecisionService recursively resolves itself through the leave reader.');
            }
        });

        $this->assertInstanceOf(DecisionService::class, $this->app->make(DecisionService::class));
    }

    public function test_manager_on_approved_leave_cannot_decide_and_no_decision_is_written(): void
    {
        $case = $this->managerCase();
        $this->approvedLeave((int) $case->id);

        $this->decideThroughApi((int) $case->id, 'ineligible-manager')
            ->assertConflict()->assertJsonPath('data.reason', 'ASSIGNEE_INELIGIBLE');

        $this->assertSame(0, Decision::query()->where('case_id', $case->id)->count());
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => 10, 'status' => 'PENDING']);
    }

    public function test_eligible_administrator_can_override_a_task_assigned_to_a_manager_on_leave(): void
    {
        $case = $this->managerCase();
        $this->approvedLeave((int) $case->id);
        $this->actAs(20);

        $this->decideThroughApi((int) $case->id, 'eligible-admin-override', 'APPROVE', [
            'reason' => 'Synthetic manager absence requires administrative approval.',
        ])->assertSuccessful();

        $this->assertDatabaseHas('decisions', ['case_id' => $case->id, 'actor_user_id' => 20]);
        $this->assertDatabaseHas('audit_events', ['action' => 'workflow.decision.admin_override']);
        $this->assertSame('APPROVED', $case->refresh()->status->value);
    }

    public function test_manager_can_decide_when_approved_leave_no_longer_covers_the_business_date(): void
    {
        $case = $this->managerCase();
        $leave = $this->approvedLeave((int) $case->id);
        $this->decideThroughApi((int) $case->id, 'before-recovery')
            ->assertConflict()->assertJsonPath('data.reason', 'ASSIGNEE_INELIGIBLE');
        $leave->update(['to_date' => '2026-11-22']);

        $this->decideThroughApi((int) $case->id, 'after-recovery')->assertSuccessful();

        $this->assertDatabaseHas('decisions', ['case_id' => $case->id, 'actor_user_id' => 10]);
        $this->assertSame('APPROVED', $case->refresh()->status->value);
    }

    public function test_reassignment_skips_missing_candidates_and_replaces_the_manager_on_leave(): void
    {
        $case = $this->managerCase();
        $this->approvedLeave((int) $case->id);
        /** @var FakeAssigneeDirectory $directory */
        $directory = $this->app->make(AssigneeDirectory::class);
        $directory->reassignmentCandidates[$case->id.':10'] = [999999, 20];

        $this->artisan('workflow:reassign', ['--case' => $case->id])->assertSuccessful();

        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => 10, 'status' => 'CANCELLED']);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => 20, 'status' => 'PENDING']);
        $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => 999999]);
    }

    public function test_workflow_approver_link_on_its_own_is_enough_to_make_the_approver_ineligible(): void
    {
        $case = $this->managerCase(withIdentityLink: false);
        $this->approvedLeave((int) $case->id);

        $this->assertSame(
            [],
            $this->app->make(PersonEmploymentDirectory::class)
                ->employmentIdsForUser(10, '2026-11-23'),
            'The IAM identity port must not start returning approver links.',
        );

        $this->decideThroughApi((int) $case->id, 'approver-link-leave')
            ->assertConflict()->assertJsonPath('data.reason', 'ASSIGNEE_INELIGIBLE');

        $this->assertSame(0, Decision::query()->where('case_id', $case->id)->count());
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => 10, 'status' => 'PENDING']);
    }

    public function test_workflow_approver_link_without_leave_can_decide(): void
    {
        $case = $this->managerCase(withIdentityLink: false);

        $this->decideThroughApi((int) $case->id, 'approver-link-clear')->assertSuccessful();

        $this->assertDatabaseHas('decisions', ['case_id' => $case->id, 'actor_user_id' => 10]);
    }

    private function managerCase(bool $withIdentityLink = true): CaseModel
    {
        $employment = Employment::query()->create([
            'person_id' => 1,
            'employee_no' => 'SYNTHETIC-MANAGER-10',
            'employment_type' => 'FULL_TIME',
            'status' => 'ACTIVE',
            'valid_from' => '2020-01-01',
            'valid_to' => '9999-12-31',
            'hire_date' => '2020-01-01',
            'seniority_start_date' => '2020-01-01',
            'recorded_at' => $this->clock->now(),
        ]);
        EmploymentUserLink::query()->create([
            'user_id' => 10,
            'employment_id' => $employment->id,
            'valid_from' => '2020-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'link_purpose' => $withIdentityLink
                ? EmploymentUserLink::PURPOSE_IDENTITY
                : EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
        ]);
        $template = $this->createTemplate();

        return $this->submittedCaseForIndependentApprover($template);
    }

    private function approvedLeave(int $caseId): LeaveRequestProjection
    {
        return LeaveRequestProjection::query()->create([
            'employment_id' => EmploymentUserLink::query()->where('user_id', 10)->value('employment_id'),
            'actor_user_id' => 10,
            'leave_type_id' => 1,
            'case_id' => $caseId,
            'from_date' => '2026-11-01',
            'to_date' => '2026-11-30',
            'minutes' => 480,
            'state' => 'APPROVED',
        ]);
    }
}
