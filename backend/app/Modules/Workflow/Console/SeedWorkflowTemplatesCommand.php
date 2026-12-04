<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Console;

use App\Modules\Workflow\Services\TemplateService;
use Illuminate\Console\Command;

/**
 * Idempotent demo workflow catalog. Definitions stay deliberately minimal:
 * published templates for the seven documented HR flows with no arbitrary
 * script, SQL or BPMN.
 */
final class SeedWorkflowTemplatesCommand extends Command
{
    protected $signature = 'workflow:seed-templates';

    protected $description = 'Create idempotent reference workflow templates for the company';

    public function handle(TemplateService $templates): int
    {
        $seeded = 0;

        foreach ($this->definitions() as $definition) {
            $existing = \App\Modules\Workflow\Models\WorkflowTemplate::query()
                ->where('code', $definition['code'])
                ->where('version', $definition['version'])
                ->exists();

            $templates->create(0, $definition);

            if (! $existing) {
                $seeded++;
            }
        }

        $this->info("Seeded {$seeded} workflow template(s) for the company.");

        return self::SUCCESS;
    }

    /**
     * Leave approval must run the real Time effect. Every other reference
     * template keeps the explicit no-op until its owning module wires one.
     *
     * @return list<array<string, mixed>>
     */
    private function effectsFor(string $code): array
    {
        if ($code === 'leave.request') {
            return [[
                'type' => 'time.leave.apply',
                'execution' => 'LOCAL',
                'aggregate_type' => 'case',
                'aggregate_id_field' => 'case_id',
                'reverse_effect_type' => 'time.leave.reverse',
                'outcome_effect_type' => 'time.leave.pending.release',
            ]];
        }

        return [[
            'type' => 'workflow.noop',
            'execution' => 'LOCAL',
            'aggregate_type' => 'case',
            'aggregate_id_field' => 'case_id',
        ]];
    }

    /**
     * @return array<string, mixed>
     */
    private function payrollApprovalDefinition(): array
    {
        return [
            'nodes' => [
                ['key' => 'start', 'name' => '开始', 'type' => 'START', 'sequence' => 1],
                [
                    'key' => 'approve',
                    'name' => '薪资审批人',
                    'type' => 'APPROVAL',
                    'sequence' => 2,
                    'assignee_rule' => ['type' => 'CASE_MEMBER', 'role' => 'APPROVER'],
                    'required_count' => 1,
                ],
                ['key' => 'end', 'name' => '结束', 'type' => 'END', 'sequence' => 3],
            ],
            'effects' => [[
                'type' => 'workflow.payroll.publish',
                'aggregate_type' => 'payroll_run',
                'aggregate_id_field' => 'subject_id',
                'execution' => 'LOCAL',
            ]],
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function definitions(): array
    {
        // Keep this list aligned with CaseTemplateCatalog: every case type a
        // business module can open must have a published template here, and an
        // unmapped type must stay unresolvable rather than fall back.
        $templates = [
            'leave.request' => ['请假申请', '主管审批'],
            'attendance.correction' => ['考勤更正申请', '主管审批'],
            'travel.request' => ['出差申请', '主管审批'],
            'overtime.request' => ['加班申请', '主管审批'],
            'transfer.request' => ['调动申请', '人事审批'],
            'contract.renewal' => ['合同续签申请', '人事审批'],
            'onboarding.request' => ['入职申请', '人事审批'],
            'offboarding.request' => ['离职申请', '人事审批'],
            'payroll.approval' => ['薪资审批', '薪资审批人'],
            'generic.approval' => ['通用审批', '审批人'],
        ];

        $definitions = [];

        foreach ($templates as $code => [$name, $approvalName]) {
            $definitions[] = [
                'code' => $code,
                'name' => $name,
                'version' => in_array($code, ['leave.request', 'payroll.approval'], true) ? 2 : 1,
                'status' => 'PUBLISHED',
                'definition' => $code === 'payroll.approval'
                    ? $this->payrollApprovalDefinition()
                    : [
                        'nodes' => [
                            ['key' => 'start', 'name' => '开始', 'type' => 'START', 'sequence' => 1],
                            [
                                'key' => 'approval',
                                'name' => $approvalName,
                                'type' => 'APPROVAL',
                                'sequence' => 2,
                                'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT'],
                                'required_count' => 1,
                                'sla_hours' => 24,
                            ],
                            ['key' => 'end', 'name' => '结束', 'type' => 'END', 'sequence' => 3],
                        ],
                        'effects' => $this->effectsFor((string) $code),
                    ],
            ];
        }

        return $definitions;
    }
}
