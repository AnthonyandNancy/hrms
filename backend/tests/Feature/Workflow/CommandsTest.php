<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

class CommandsTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();

        $this->artisan('iam:sync-catalog', ['--reason' => 'Workflow command authorization fixture'])
            ->assertSuccessful();
    }

    public function test_missing_assignee_rolls_back_creation_and_allows_reusing_the_submission_key(): void
    {
        $this->bootWorkflow();
        $template = $this->createTemplate(definition: $this->singleApprovalDefinition(assigneeRuleType: 'MANAGER_OF_SUBJECT'));
        $payload = [
            'type' => 'leave.request',
            'subject_type' => 'employment',
            'subject_id' => 100,
            'title' => 'Synthetic leave request',
            'payload' => ['days' => 2],
            'template_id' => $template->id,
            'business_date' => '2026-11-23',
            'submit' => true,
        ];
        $headers = ['Idempotency-Key' => 'create-case-with-manager'];
        $this->postJson('/v1/cases', $payload, $headers)
            ->assertConflict()
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED')
            ->assertJsonStructure(['request_id'])
            ->assertJsonMissingPath('data.fields');
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_instances', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);

        $this->postJson('/v1/cases', array_replace($payload, ['title' => '']), [
            'Idempotency-Key' => 'invalid-create-case',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => ['title']]]);

        $assignees = app(AssigneeDirectory::class);
        $this->assertInstanceOf(FakeAssigneeDirectory::class, $assignees);
        $assignees->managers['employment:100'] = 20;

        $created = $this->postJson('/v1/cases', $payload, $headers)->assertCreated();
        $this->postJson('/v1/cases', $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.id', $created->json('data.id'));
        $this->assertDatabaseCount('cases', 1);
        $this->assertDatabaseCount('workflow_tasks', 1);
    }

    public function test_missing_assignee_for_the_next_node_rolls_back_the_decision(): void
    {
        $this->bootWorkflow();
        $definition = $this->singleApprovalDefinition();
        $definition['nodes'][2]['sequence'] = 4;
        $definition['nodes'][] = [
            'key' => 'second_approval',
            'name' => 'Second approval',
            'type' => 'APPROVAL',
            'sequence' => 3,
            'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT'],
            'required_count' => 1,
        ];
        $case = $this->submittedCaseForIndependentApprover($this->createTemplate(definition: $definition));

        $this->decideThroughApi($case->id, 'advance-case-to-next-node')
            ->assertConflict()
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED')
            ->assertJsonStructure(['request_id']);
        $this->assertDatabaseCount('decisions', 0);
        $this->assertDatabaseCount('workflow_tasks', 1);
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $case->id,
            'node_key' => 'manager_approval',
            'status' => 'PENDING',
        ]);
        $this->assertDatabaseHas('workflow_instances', [
            'case_id' => $case->id,
            'current_node_key' => 'manager_approval',
        ]);

        $assignees = app(AssigneeDirectory::class);
        $this->assertInstanceOf(FakeAssigneeDirectory::class, $assignees);
        $assignees->managers['employment:100'] = 10;
        $this->decideThroughApi($case->id, 'advance-case-to-next-node')->assertSuccessful();
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseHas('workflow_tasks', [
            'case_id' => $case->id,
            'node_key' => 'second_approval',
            'status' => 'PENDING',
        ]);
    }

    public function test_seed_templates_is_idempotent_and_creates_the_document_flows(): void
    {
        $this->artisan('workflow:seed-templates')->assertSuccessful();
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        // Ten codes include the Time-owned attendance.correction, travel.request
        // and overtime.request workflows.
        $this->assertSame(10, WorkflowTemplate::query()->count());

        foreach ([
            'leave.request',
            'attendance.correction',
            'travel.request',
            'overtime.request',
            'transfer.request',
            'contract.renewal',
            'onboarding.request',
            'offboarding.request',
            'payroll.approval',
            'generic.approval',
        ] as $code) {
            $this->assertDatabaseHas('workflow_templates', [
                'code' => $code,
                'version' => in_array($code, ['leave.request', 'payroll.approval', 'travel.request', 'overtime.request', 'attendance.correction'], true) ? 2 : 1,
                'status' => 'PUBLISHED',
            ]);
        }

        $leave = WorkflowTemplate::query()->where('code', 'leave.request')->where('version', 2)->firstOrFail();
        $this->assertSame('请假申请', $leave->name);
        $this->assertSame('开始', $leave->definition_json['nodes'][0]['name']);
        $this->assertSame('主管审批', $leave->definition_json['nodes'][1]['name']);
        $this->assertSame('结束', $leave->definition_json['nodes'][2]['name']);

        $payroll = WorkflowTemplate::query()->where('code', 'payroll.approval')->where('version', 2)->firstOrFail();
        $this->assertSame('薪资审批', $payroll->name);
        $this->assertSame('薪资审批人', $payroll->definition_json['nodes'][1]['name']);

        $this->assertSame('通用审批', WorkflowTemplate::query()->where('code', 'generic.approval')->value('name'));
        $this->assertSame('审批人', WorkflowTemplate::query()->where('code', 'generic.approval')->firstOrFail()->definition_json['nodes'][1]['name']);
    }

    public function test_seed_adds_leave_template_v2_over_an_existing_v1_noop(): void
    {
        $templates = app(\App\Modules\Workflow\Services\TemplateService::class);
        $templates->create(0, [
            'code' => 'leave.request',
            'name' => 'Leave request',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition' => [
                'nodes' => [
                    ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                    ['key' => 'approval', 'name' => 'Approval', 'type' => 'APPROVAL', 'sequence' => 2, 'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT'], 'required_count' => 1],
                    ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 3],
                ],
                'effects' => [[
                    'type' => 'workflow.noop',
                    'execution' => 'LOCAL',
                    'aggregate_type' => 'case',
                    'aggregate_id_field' => 'case_id',
                ]],
            ],
        ]);

        $this->artisan('workflow:seed-templates')->assertSuccessful();

        $v1 = WorkflowTemplate::query()->where('code', 'leave.request')->where('version', 1)->firstOrFail();
        $v2 = WorkflowTemplate::query()->where('code', 'leave.request')->where('version', 2)->firstOrFail();
        $this->assertSame('workflow.noop', (string) ($v1->definition_json['effects'][0]['type'] ?? ''));
        $this->assertSame('time.leave.apply', (string) ($v2->definition_json['effects'][0]['type'] ?? ''));
        $this->assertSame('time.leave.pending.release', (string) ($v2->definition_json['effects'][0]['outcome_effect_type'] ?? ''));
    }

    public function test_workflow_check_fails_when_an_approved_case_has_no_effect_rows(): void
    {
        $this->bootWorkflow();

        CaseModel::query()->create([
            'case_no' => 'CASE-BAD-0001',
            'type' => 'leave.request',
            'subject_type' => 'employment',
            'subject_id' => 100,
            'title' => 'Broken approval without effect',
            'payload_json' => [],
            'status' => 'APPROVED',
            'effect_status' => 'NONE',
            'requester_user_id' => 10,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => [],
            'business_date' => '2026-11-23',
            'submitted_at' => now('UTC'),
            'closed_at' => now('UTC'),
        ]);

        $this->artisan('workflow:check')->assertFailed();
    }

    public function test_workflow_check_passes_for_completed_approval_with_effect_rows(): void
    {
        $this->bootWorkflow();
        $template = $this->createTemplate([], [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                ['type' => 'workflow.noop', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id'],
            ],
        ]);
        $case = $this->submittedCaseForIndependentApprover($template);
        $this->decideThroughApi($case->id, 'check-key-1')->assertSuccessful();

        $this->artisan('workflow:check')->assertSuccessful();
    }

    public function test_workflow_check_does_not_fail_for_approved_but_pending_scheduled_effects(): void
    {
        $this->bootWorkflow();
        $template = $this->createTemplate([], [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                [
                    'type' => 'workflow.noop',
                    'execution' => 'SCHEDULED',
                    'scheduled_for' => '2026-12-01',
                    'aggregate_type' => 'case',
                    'aggregate_id_field' => 'case_id',
                ],
            ],
        ]);
        $case = $this->submittedCaseForIndependentApprover($template);
        $this->decideThroughApi($case->id, 'check-scheduled-key-1')->assertSuccessful();

        $this->assertSame(1, Effect::query()->where('case_id', $case->id)->count());
        $this->artisan('workflow:check')->assertSuccessful();
    }

    public function test_withdraw_many_preflights_all_cases_then_executes_unique_ids_in_ascending_order(): void
    {
        $this->bootWorkflow();
        $template = $this->createTemplate();
        $first = $this->submittedCase($template);
        $later = $this->submittedCase($template);
        $owner = app(CaseCommandPort::class);
        $principal = $this->principalResolver->resolve();
        $this->assertNotNull($principal);
        foreach (['unauthorized', 'approved'] as $invalidLaterCase) {
            $later->forceFill($invalidLaterCase === 'unauthorized' ? ['requester_user_id' => 99] : ['requester_user_id' => 10, 'status' => 'APPROVED'])->save();
            $writes = [];
            DB::listen(static function (QueryExecuted $query) use (&$writes): void {
                if (preg_match('/^(insert|update|delete)\b/i', $query->sql) === 1) {
                    $writes[] = $query->sql;
                }
            });
            try {
                $owner->withdrawMany($principal, [(int) $later->id, (int) $first->id, (int) $first->id], 'Synthetic batch withdrawal.');
                $this->fail('Every later case must pass original authorization and withdrawability before any write.');
            } catch (NotFoundException|ConflictException $exception) {
                $this->assertSame($invalidLaterCase === 'unauthorized' ? NotFoundException::class : ConflictException::class, $exception::class);
            } finally {
                DB::getEventDispatcher()?->forget(QueryExecuted::class);
            }
            $this->assertSame([], $writes);
            $this->assertDatabaseHas('cases', ['id' => $first->id, 'status' => 'SUBMITTED']);
            $this->assertDatabaseMissing('case_events', ['case_id' => $first->id, 'event_type' => 'case.withdrawn']);
            $this->assertDatabaseCount('effects', 0);
        }
        $later->forceFill(['status' => 'SUBMITTED'])->save();
        $result = $owner->withdrawMany($principal, [(int) $later->id, (int) $first->id, (int) $first->id], 'Synthetic batch withdrawal.');
        $this->assertSame([(int) $first->id, (int) $later->id], array_column($result, 'id'));
        $this->assertSame([(int) $first->id, (int) $later->id], \App\Modules\Workflow\Models\CaseEvent::query()
            ->where('event_type', 'case.withdrawn')->orderBy('id')->pluck('case_id')->all());
        $this->assertDatabaseMissing('workflow_tasks', ['status' => 'PENDING']);
        $this->assertDatabaseHas('cases', ['id' => $first->id, 'status' => 'WITHDRAWN']);
        $this->assertDatabaseHas('cases', ['id' => $later->id, 'status' => 'WITHDRAWN']);
    }
}
