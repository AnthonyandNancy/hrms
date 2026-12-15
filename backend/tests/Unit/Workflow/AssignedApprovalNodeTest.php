<?php

declare(strict_types=1);

namespace Tests\Unit\Workflow;

use App\Modules\Lifecycle\Domain\CaseTemplateCatalog;
use App\Modules\Workflow\Domain\AssignedApprovalNode;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class AssignedApprovalNodeTest extends TestCase
{
    /** @param array<string, mixed> $node */
    #[DataProvider('lifecycleApprovalNodes')]
    public function test_lifecycle_hr_admin_approval_nodes_support_assigned_case_authority(
        string $templateCode,
        array $node,
        bool $expected,
    ): void {
        $this->assertSame($expected, AssignedApprovalNode::matches($templateCode, $node));
    }

    /** @return iterable<string, array{string, array<string, mixed>, bool}> */
    public static function lifecycleApprovalNodes(): iterable
    {
        $hrApproval = [
            'key' => 'hr_review',
            'type' => 'APPROVAL',
            'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'],
        ];

        yield 'onboarding' => ['lifecycle.onboarding', $hrApproval, true];
        yield 'probation confirmation' => ['lifecycle.probation_confirm', $hrApproval, true];
        yield 'assignment change' => ['lifecycle.assignment_change', $hrApproval, true];
        yield 'terms change' => ['lifecycle.terms_change', $hrApproval, true];
        yield 'offboard' => ['lifecycle.offboard', $hrApproval, true];
        yield 'contract renewal' => ['lifecycle.contract_renew', $hrApproval, true];
        yield 'rehire' => ['lifecycle.rehire', $hrApproval, true];
        yield 'unsupported template' => ['lifecycle.transfer', $hrApproval, false];
        yield 'contract renewal wrong key' => ['lifecycle.contract_renew', array_replace($hrApproval, ['key' => 'approval']), false];
        yield 'contract renewal wrong type' => ['lifecycle.contract_renew', array_replace($hrApproval, ['type' => 'CC']), false];
        yield 'rehire wrong key' => ['lifecycle.rehire', array_replace($hrApproval, ['key' => 'approval']), false];
        yield 'rehire wrong type' => ['lifecycle.rehire', array_replace($hrApproval, ['type' => 'CC']), false];
        yield 'rehire wrong role' => ['lifecycle.rehire', array_replace($hrApproval, [
            'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_SPECIALIST'],
        ]), false];
        yield 'contract renewal manager rule' => ['lifecycle.contract_renew', [
            'key' => 'hr_review',
            'type' => 'APPROVAL',
            'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT'],
        ], false];
        $managerApproval = ['key' => 'approval', 'type' => 'APPROVAL', 'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT']];
        foreach (['leave.request', 'attendance.correction', 'travel.request', 'overtime.request', 'transfer.request', 'contract.renewal', 'onboarding.request', 'offboarding.request'] as $code) {
            yield 'registered manager '.$code => [$code, $managerApproval, true];
        }
        foreach (['generic.approval', 'payroll.approval', 'unknown.manager'] as $code) {
            yield 'unsupported manager '.$code => [$code, $managerApproval, false];
        }
        yield 'wrong manager node' => ['leave.request', array_replace($managerApproval, ['key' => 'unregistered']), false];

    }

    public function test_real_seeded_lifecycle_template_definitions_match_the_assigned_approval_whitelist(): void
    {
        $catalog = new CaseTemplateCatalog;
        $codes = [];

        foreach ($catalog->all() as $template) {
            $code = (string) $template['code'];
            $codes[] = $code;
            $nodes = (array) ($template['definition']['nodes'] ?? []);
            $hrNodes = array_values(array_filter(
                $nodes,
                static fn (array $node): bool => ($node['key'] ?? null) === 'hr_review',
            ));

            $this->assertCount(1, $hrNodes, $code.' must define exactly one hr_review node.');
            $this->assertTrue(
                AssignedApprovalNode::matches($code, $hrNodes[0]),
                $code.' seeded hr_review node must be eligible for assigned-case authority.',
            );
        }

        $this->assertContains('lifecycle.contract_renew', $codes);
        $this->assertContains('lifecycle.rehire', $codes);
    }
}
