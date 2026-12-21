<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Enums\DecisionAction;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Services\CaseService;
use App\Modules\Workflow\Services\DecisionService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Exceptions\ConflictException;
use Tests\Support\PeopleTestCase;

final class SingleHrIndependentApprovalTest extends PeopleTestCase
{
    public function test_single_hr_request_routes_to_an_already_authorized_independent_administrator(): void
    {
        $requester = User::factory()->create();
        $administrator = User::factory()->create();
        $this->assignCaseApprover((int) $requester->id);
        $this->grantAdministrator((int) $administrator->id);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);

        $case = app(CaseService::class)->create(
            new WorkflowPrincipal((int) $requester->id, null, 1, false),
            'NOTICE_APPROVAL', 'notice', 100, 'Synthetic HR self-submission', [],
            (int) $this->template()->id, '2026-11-23', true,
        );

        $this->assertSame('SUBMITTED', $case->status->value);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => $administrator->id, 'status' => 'PENDING']);
        $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $case->id, 'assignee_user_id' => $requester->id]);
        $this->assertDatabaseHas('case_members', ['case_id' => $case->id, 'user_id' => $administrator->id, 'role' => 'APPROVER']);
        $this->assertDatabaseHas('case_events', ['case_id' => $case->id, 'event_type' => 'ASSIGNEE_FALLBACK']);

        $approved = app(DecisionService::class)->decide(
            new WorkflowPrincipal((int) $administrator->id, null, 1, false, capabilities: ['workflow.case.read', 'workflow.case.decide', 'workflow.case.admin']),
            (int) $case->id, DecisionAction::APPROVE, 'Synthetic independent review.', null, null,
        );
        $this->assertSame('APPROVED', $approved->status->value);
        $this->assertDatabaseCount('decisions', 1);
    }

    public function test_self_approval_remains_forbidden_even_with_administrator_grants(): void
    {
        $requester = User::factory()->create();
        $independent = User::factory()->create();
        $this->assignCaseApprover((int) $requester->id);
        $this->grantAdministrator((int) $requester->id);
        $this->grantAdministrator((int) $independent->id);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $case = app(CaseService::class)->create(
            new WorkflowPrincipal((int) $requester->id, null, 1, false),
            'NOTICE_APPROVAL', 'notice', 100, 'Synthetic self-approval guard', [],
            (int) $this->template()->id, '2026-11-23', true,
        );

        try {
            app(DecisionService::class)->decide(
                new WorkflowPrincipal((int) $requester->id, null, 1, false, capabilities: ['workflow.case.read', 'workflow.case.decide', 'workflow.case.admin']),
                (int) $case->id, DecisionAction::APPROVE, 'Synthetic forbidden approval.', null, 'Synthetic administrator override reason.',
            );
            $this->fail('The requester must never approve their own case.');
        } catch (ConflictException $exception) {
            $this->assertSame('SELF_APPROVAL_FORBIDDEN', $exception->details()['reason']);
        }
        $this->assertDatabaseCount('decisions', 0);
    }

    public function test_manager_based_case_falls_back_to_independent_hr_when_subject_has_no_manager(): void
    {
        $requester = User::factory()->create();
        $administrator = User::factory()->create();
        $employment = $this->scenario()->employment($this->scenario()->person(), 'NO-MANAGER-EMPLOYEE');
        $this->assignCaseApprover((int) $requester->id);
        $this->grantAdministrator((int) $administrator->id);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);

        $case = app(CaseService::class)->create(
            new WorkflowPrincipal((int) $requester->id, null, 1, false),
            'ONBOARDING_REQUEST', 'employment', (int) $employment->id, 'Synthetic no-manager onboarding', [],
            (int) $this->template('onboarding.request', true)->id, '2026-11-23', true,
        );

        $this->assertSame('SUBMITTED', $case->status->value);
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $case->id,
            'assignee_user_id' => $administrator->id,
            'status' => 'PENDING',
        ]);
        $this->assertDatabaseHas('case_events', ['case_id' => $case->id, 'event_type' => 'ASSIGNEE_FALLBACK']);
    }

    public function test_disabled_expired_or_decision_only_candidates_do_not_unlock_single_hr_submission(): void
    {
        $requester = User::factory()->create();
        $disabled = User::factory()->create(['status' => User::STATUS_DISABLED]);
        $expired = User::factory()->create();
        $decisionOnly = User::factory()->create();
        $this->assignCaseApprover((int) $requester->id);
        $this->grantAdministrator((int) $requester->id);
        $this->grantAdministrator((int) $disabled->id);
        $this->grantAdministrator((int) $expired->id, '2026-11-23 00:00:00');
        $this->grant((int) $decisionOnly->id, 'workflow.case.decide');
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);

        $this->expectUnresolved((int) $requester->id, $this->template());
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);
    }

    public function test_dynamic_case_decision_declaration_without_membership_does_not_unlock_unrelated_case(): void
    {
        $requester = User::factory()->create();
        $unassignedAdministrator = User::factory()->create();
        $this->assignCaseApprover((int) $requester->id);
        // Has an explicit company admin grant and an active role declaring the
        // dynamic CASE shape, but no task/request membership on this case.
        $this->grantAdministrator((int) $unassignedAdministrator->id, companyWildcard: false);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);

        $this->expectUnresolved((int) $requester->id, $this->template());
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);
    }

    public function test_unregistered_template_never_implicitly_uses_administrators(): void
    {
        $requester = User::factory()->create();
        $administrator = User::factory()->create();
        $this->assignCaseApprover((int) $requester->id);
        $this->grantAdministrator((int) $administrator->id);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);

        $this->expectUnresolved((int) $requester->id, $this->template('synthetic.custom.approval'));
        $this->assertDatabaseCount('cases', 0);
    }

    private function expectUnresolved(int $requesterId, WorkflowTemplate $template): void
    {
        try {
            app(CaseService::class)->create(
                new WorkflowPrincipal($requesterId, null, 1, false),
                'NOTICE_APPROVAL', 'notice', 100, 'Synthetic unresolved HR case', [],
                (int) $template->id, '2026-11-23', true,
            );
            $this->fail('Submission without an independent eligible approver must remain closed.');
        } catch (ConflictException $exception) {
            $this->assertSame('WORKFLOW_ASSIGNEE_UNRESOLVED', $exception->details()['reason']);
        }
    }

    private function grantAdministrator(int $userId, string $validTo = '2027-01-01 00:00:00', bool $companyWildcard = true): void
    {
        // Model the existing installer-issued explicit COMPANY wildcard. The
        // production fallback never provisions a role or authority binding.
        if ($companyWildcard) {
            $this->grant($userId, '*', $validTo);
        }
        $this->grant($userId, 'workflow.case.admin', $validTo);
        $this->grant($userId, 'workflow.case.read', $validTo);
        Role::query()->firstOrCreate(['code' => 'INDEPENDENT_REVIEWER'], ['name' => 'Synthetic independent reviewer', 'purpose' => 'Single HR review']);
        RoleCapability::query()->firstOrCreate([
            'role_code' => 'INDEPENDENT_REVIEWER', 'capability_code' => 'workflow.case.decide',
            'anchor_type' => 'CASE', 'anchor_mode' => 'DYNAMIC', 'anchor_key' => 'assigned_case', 'anchor_id' => null,
        ], ['field_profile' => 'P1_INTERNAL']);
        UserRole::query()->create([
            'user_id' => $userId, 'role_code' => 'INDEPENDENT_REVIEWER', 'auth_version' => 1,
            'valid_from' => '2026-01-01 00:00:00', 'valid_to' => $validTo, 'reason' => 'Synthetic explicit independent review authority',
        ]);
    }

    private function grant(int $userId, string $capability, string $validTo = '2027-01-01 00:00:00'): void
    {
        AuthorityBinding::factory()->forPrincipal($userId, 1)->anchor(AnchorType::COMPANY, null)->create([
            'capability_code' => $capability,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => $validTo,
        ]);
    }

    private function template(string $code = 'notice.approval', bool $manager = false): WorkflowTemplate
    {
        return WorkflowTemplate::query()->create([
            'code' => $code, 'name' => 'Synthetic single-HR approval', 'version' => 1, 'status' => 'PUBLISHED',
            'definition_json' => ['nodes' => [
                ['key' => 'start', 'type' => 'START', 'sequence' => 1],
                ['key' => $manager ? 'approval' : 'hr', 'type' => 'APPROVAL', 'sequence' => 2, 'required_count' => 1, 'assignee_rule' => $manager ? ['type' => 'MANAGER_OF_SUBJECT'] : ['type' => 'ROLE', 'role_code' => 'HR_ADMIN']],
                ['key' => 'end', 'type' => 'END', 'sequence' => 3],
            ]],
            'created_at' => $this->clock->now(),
        ]);
    }
}
