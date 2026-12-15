<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\People\Authorization\EloquentEmploymentManagerDirectory;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\People\Services\EloquentNoticeAudienceDirectory;
use App\Modules\People\Services\EmploymentLifecycleDirectoryService;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Services\CaseService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Exceptions\ConflictException;
use Tests\Support\PeopleTestCase;

/**
 * BUG-0134: demo/migrated manager employments lacked effective IAM account
 * links, so MANAGER_OF_SUBJECT approval lines failed closed with 409
 * WORKFLOW_ASSIGNEE_UNRESOLVED. The explicit local-only People command links
 * the existing demo approver account to every manager employment that has no
 * active link, without creating users or widening the workflow contract.
 */
final class SeedDemoApproversCommandTest extends PeopleTestCase
{
    public function test_manager_approval_resolves_after_seeding_and_stays_closed_before(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('APPROVER-ORG');
        $managerEmployment = $scenario->employment($scenario->person(['legal_name' => '合成主管']), 'E001');
        $managerAssignment = $scenario->assignment($managerEmployment, $org);
        $employeeEmployment = $scenario->employment($scenario->person(['legal_name' => '合成员工']), 'E002');
        $scenario->assignment($employeeEmployment, $org, ['manager_assignment_id' => (int) $managerAssignment->id]);

        $managerUser = User::factory()->create(['username' => 'demo.manager', 'auth_version' => 1]);
        $requester = User::factory()->create(['username' => 'demo.employee', 'auth_version' => 1]);

        // The demo manager is a LINE_MANAGER-like approver: MANAGED scope on
        // workflow.case.decide covers approvals for their reports.
        AuthorityBinding::factory()
            ->forPrincipal((int) $managerUser->id, 1)
            ->anchor(AnchorType::MANAGED, null)
            ->create([
                'capability_code' => 'workflow.case.decide',
                'purpose_code' => 'TEST_LINE_MANAGER_APPROVE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        // The requester needs an employment link for IAM/People lookups only
        // when exercising HTTP; direct CaseService creation needs none.
        $template = WorkflowTemplate::query()->create([
            'code' => 'leave.request',
            'name' => 'Synthetic leave request',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => [
                'nodes' => [
                    ['key' => 'start', 'type' => 'START', 'sequence' => 1],
                    [
                        'key' => 'approval',
                        'name' => 'Manager approval',
                        'type' => 'APPROVAL',
                        'sequence' => 2,
                        'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT'],
                        'required_count' => 1,
                    ],
                    ['key' => 'end', 'type' => 'END', 'sequence' => 3],
                ],
            ],
            'created_at' => $this->clock->now(),
        ]);

        $principal = new WorkflowPrincipal((int) $requester->id, null, 1, false);

        // Before the explicit seed there is no active account link on the
        // manager employment: creation must fail closed and roll back.
        try {
            app(CaseService::class)->create(
                principal: $principal,
                type: 'leave.request',
                subjectType: 'employment',
                subjectId: (int) $employeeEmployment->id,
                title: 'Synthetic leave request',
                payload: ['days' => 1],
                templateId: (int) $template->id,
                businessDate: '2026-11-23',
                submit: true,
            );
            $this->fail('An unlinked manager employment must keep MANAGER_OF_SUBJECT unresolved.');
        } catch (ConflictException $exception) {
            $this->assertSame('WORKFLOW_ASSIGNEE_UNRESOLVED', $exception->details()['reason']);
        }
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);

        $this->artisan('people:seed-demo-approvers', [
            '--username' => 'demo.manager',
            '--as-of' => '2026-11-23',
        ])->assertSuccessful();

        $this->assertDatabaseHas('employment_user_links', [
            'user_id' => (int) $managerUser->id,
            'employment_id' => (int) $managerEmployment->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'source_type' => 'DEMO_APPROVER_SEED',
        ]);

        $link = EmploymentUserLink::query()
            ->where('user_id', (int) $managerUser->id)
            ->where('employment_id', (int) $managerEmployment->id)
            ->firstOrFail();
        $this->assertSame('WORKFLOW_APPROVER', $link->getAttribute('link_purpose'));

        $personDirectory = app(EloquentPersonEmploymentDirectory::class);
        $this->assertSame([], $personDirectory->employmentIdsForUser((int) $managerUser->id, '2026-11-23'));
        $this->assertSame([], $personDirectory->managerEmploymentIds((int) $managerUser->id, '2026-11-23'));
        $this->assertNull($personDirectory->findEmployment((int) $managerEmployment->id)?->userId);
        $this->assertNull(app(PeopleDirectory::class)->employmentForUser((int) $managerUser->id));
        $this->assertSame([], app(EmploymentLifecycleDirectoryService::class)
            ->linkedUserIds((int) $managerEmployment->id, '2026-11-23'));
        $this->assertSame([], app(EloquentNoticeAudienceDirectory::class)
            ->userIdsForEmployments([(int) $managerEmployment->id], '2026-11-23'));
        $this->assertSame(
            [(int) $managerUser->id],
            app(EloquentEmploymentManagerDirectory::class)
                ->managerUserIdsForEmployment((int) $employeeEmployment->id, '2026-11-23'),
        );

        $case = app(CaseService::class)->create(
            principal: $principal,
            type: 'leave.request',
            subjectType: 'employment',
            subjectId: (int) $employeeEmployment->id,
            title: 'Synthetic leave request',
            payload: ['days' => 1],
            templateId: (int) $template->id,
            businessDate: '2026-11-23',
            submit: true,
        );

        $this->assertInstanceOf(CaseModel::class, $case);
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => (int) $case->id,
            'node_key' => 'approval',
            'assignee_user_id' => (int) $managerUser->id,
            'status' => 'PENDING',
        ]);

        // Re-running must not create a duplicate link or ambiguity.
        $this->artisan('people:seed-demo-approvers', [
            '--username' => 'demo.manager',
            '--as-of' => '2026-11-23',
        ])->assertSuccessful();
        $this->assertSame(
            1,
            EmploymentUserLink::query()->where('employment_id', (int) $managerEmployment->id)->count(),
        );
    }

    public function test_it_never_adds_a_second_link_to_an_already_linked_manager_employment(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('APPROVER-AMBIG-ORG');
        $managerEmployment = $scenario->employment($scenario->person(), 'E010');
        $managerAssignment = $scenario->assignment($managerEmployment, $org);
        $employeeEmployment = $scenario->employment($scenario->person(), 'E011');
        $scenario->assignment($employeeEmployment, $org, ['manager_assignment_id' => (int) $managerAssignment->id]);

        $existing = User::factory()->create(['username' => 'existing.manager', 'auth_version' => 1]);
        User::factory()->create(['username' => 'demo.manager', 'auth_version' => 1]);
        EmploymentUserLink::query()->create([
            'user_id' => (int) $existing->id,
            'employment_id' => (int) $managerEmployment->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'MANUAL',
        ]);

        $this->artisan('people:seed-demo-approvers', [
            '--username' => 'demo.manager',
            '--as-of' => '2026-11-23',
        ])->assertSuccessful();

        $links = EmploymentUserLink::query()->where('employment_id', (int) $managerEmployment->id)->get();
        $this->assertCount(1, $links);
        $this->assertSame((int) $existing->id, (int) $links->first()->user_id);
    }

    public function test_it_refuses_to_run_in_production(): void
    {
        $this->app['env'] = 'production';

        $this->artisan('people:seed-demo-approvers')->assertFailed();
    }
}
