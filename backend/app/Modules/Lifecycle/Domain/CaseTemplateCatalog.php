<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Domain;

/**
 * Code-owned lifecycle approval templates. The definition schema is the same
 * closed schema Workflow validates; no script/SQL/BPMN is accepted.
 */
final class CaseTemplateCatalog
{
    /**
     * @return list<array{code:string,name:string,definition:array<string,mixed>,case_type:LifecycleCaseType}>
     */
    public function all(): array
    {
        $templates = [];

        foreach (LifecycleCaseType::cases() as $type) {
            $templates[] = [
                'code' => $type->templateCode(),
                'name' => $this->name($type),
                'case_type' => $type,
                'definition' => [
                    'nodes' => [
                        ['key' => 'start', 'name' => '开始', 'type' => 'START', 'sequence' => 1],
                        [
                            'key' => 'hr_review',
                            'name' => '人事审批',
                            'type' => 'APPROVAL',
                            'sequence' => 2,
                            'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'],
                            'required_count' => 1,
                            'sla_hours' => 48,
                        ],
                        ['key' => 'end', 'name' => '结束', 'type' => 'END', 'sequence' => 3],
                    ],
                    'effects' => [[
                        'type' => $type->effectType(),
                        'execution' => 'LOCAL',
                        'aggregate_type' => 'case',
                        'aggregate_id_field' => 'case_id',
                        'outbox_event_type' => 'lifecycle.'.strtolower($type->value).'.applied.v1',
                    ]],
                ],
            ];
        }

        return $templates;
    }

    private function name(LifecycleCaseType $type): string
    {
        return match ($type) {
            LifecycleCaseType::ONBOARDING => '员工入职',
            LifecycleCaseType::PROBATION_CONFIRM => '试用期转正',
            LifecycleCaseType::ASSIGNMENT_CHANGE => '岗位调动',
            LifecycleCaseType::TERMS_CHANGE => '雇佣条款变更',
            LifecycleCaseType::OFFBOARD => '员工离职',
            LifecycleCaseType::CONTRACT_RENEW => '合同续签',
            LifecycleCaseType::REHIRE => '员工返聘',
        };
    }
}
