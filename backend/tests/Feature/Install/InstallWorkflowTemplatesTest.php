<?php

declare(strict_types=1);

namespace Tests\Feature\Install;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowTemplate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

final class InstallWorkflowTemplatesTest extends TestCase
{
    use RefreshDatabase;

    private const INSTALL_OPTIONS = [
        '--company-code' => 'TEST-WORKFLOWS',
        '--company-name' => '流程安装测试有限公司',
        '--admin-username' => 'workflow-installer',
        '--admin-email' => 'workflow-installer@example.test',
        '--admin-password' => 'Install!2026Synthetic',
    ];

    public function test_first_install_publishes_the_five_chinese_workflow_defaults(): void
    {
        $expected = [
            'employee.profile.change' => ['员工资料变更', '人事审批', 48, [[
                'type' => 'people.employee.change.apply',
                'execution' => 'LOCAL',
                'aggregate_type' => 'employee_change_request',
                'aggregate_id_field' => 'case_id',
                'outbox_event_type' => 'people.employee.change.applied.v1',
            ]]],
            'notice.approval' => ['公告审批', '公告审核', 24, []],
            'talent.requisition' => ['招聘需求审批', '招聘审核', null, [[
                'type' => 'talent.requisition.approve',
                'execution' => 'LOCAL',
                'aggregate_type' => 'case',
                'aggregate_id_field' => 'case_id',
            ]]],
            'talent.offer' => ['录用审批', '招聘审核', null, [[
                'type' => 'talent.offer.approve',
                'execution' => 'LOCAL',
                'aggregate_type' => 'case',
                'aggregate_id_field' => 'case_id',
            ]]],
            'talent.performance_appeal' => ['绩效申诉', '申诉审核', null, [[
                'type' => 'workflow.noop',
                'execution' => 'LOCAL',
                'aggregate_type' => 'case',
                'aggregate_id_field' => 'case_id',
            ]]],
        ];
        $this->assertDatabaseCount('workflow_templates', 0);

        $exit = Artisan::call('hrms:install', self::INSTALL_OPTIONS);

        $this->assertSame(0, $exit, Artisan::output());
        $templates = WorkflowTemplate::query()->whereIn('code', array_keys($expected))->get();
        $this->assertEqualsCanonicalizing(array_keys($expected), $templates->pluck('code')->all());

        foreach ($templates as $template) {
            $code = $template->code;
            [$name, $approvalName, $slaHours, $effects] = $expected[$code];
            $nodes = $template->definition_json['nodes'];

            $this->assertSame($name, $template->name, $code);
            $this->assertSame('PUBLISHED', $template->status, $code);
            $this->assertSame(1, $template->version, $code);
            $this->assertSame(['start', 'hr_review', 'end'], array_column($nodes, 'key'), $code);
            $this->assertSame(['开始', $approvalName, '结束'], array_column($nodes, 'name'), $code);
            $this->assertSame(['START', 'APPROVAL', 'END'], array_column($nodes, 'type'), $code);
            $this->assertSame([1, 2, 3], array_column($nodes, 'sequence'), $code);
            $this->assertEquals(['type' => 'ROLE', 'role_code' => 'HR_ADMIN'], $nodes[1]['assignee_rule'], $code);
            $this->assertSame(1, $nodes[1]['required_count'], $code);
            $this->assertSame($slaHours, $nodes[1]['sla_hours'] ?? null, $code);
            $this->assertEquals($effects, $template->definition_json['effects'], $code);
        }

        $this->assertDatabaseCount('cases', 0);
    }

    public function test_install_preserves_an_existing_published_template_and_its_case_snapshot(): void
    {
        Role::query()->create(['code' => 'HR_ADMIN', 'name' => '人事管理员', 'purpose' => 'Synthetic legacy fixture']);
        $requester = User::factory()->create([
            'username' => 'legacy-requester',
            'email' => 'legacy-requester@example.test',
        ]);
        $code = 'notice.approval';
        $gateway = app(WorkflowCaseGateway::class);
        $templateId = $gateway->ensureTemplate($code, 'Notice approval', [
            'nodes' => [
                ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                [
                    'key' => 'hr_review',
                    'name' => 'Notice review',
                    'type' => 'APPROVAL',
                    'sequence' => 2,
                    'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'],
                    'required_count' => 1,
                    'sla_hours' => 24,
                ],
                ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 3],
            ],
            'effects' => [],
        ]);
        $caseRecord = $gateway->createCase(
            requesterUserId: $requester->id,
            type: 'NOTICE_APPROVAL',
            subjectType: 'notice',
            subjectId: 1,
            title: 'Synthetic legacy notice',
            payload: ['notice_id' => 1],
            templateCode: $code,
            businessDate: '2026-11-24',
            submit: false,
        );
        $case = CaseModel::query()->findOrFail($caseRecord->id);
        $snapshot = $case->template_snapshot_json;
        $template = WorkflowTemplate::query()->findOrFail($templateId);
        $attributes = $template->getAttributes();

        $exit = Artisan::call('hrms:install', self::INSTALL_OPTIONS);

        $this->assertSame(0, $exit, Artisan::output());
        $this->assertSame(1, WorkflowTemplate::query()->where('code', $code)->count());
        $this->assertSame($attributes, $template->refresh()->getAttributes());
        $this->assertSame('Notice approval', $snapshot['name']);
        $this->assertSame($snapshot, $case->refresh()->template_snapshot_json);
    }
}
