<?php

declare(strict_types=1);

namespace Tests\Unit\Workflow;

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
        yield 'unsupported template' => ['lifecycle.transfer', $hrApproval, false];
        $managerApproval = ['key' => 'approval', 'type' => 'APPROVAL', 'assignee_rule' => ['type' => 'MANAGER_OF_SUBJECT']];
        foreach (['leave.request', 'attendance.correction', 'travel.request', 'overtime.request', 'transfer.request', 'contract.renewal', 'onboarding.request', 'offboarding.request'] as $code) {
            yield 'registered manager '.$code => [$code, $managerApproval, true];
        }
        foreach (['generic.approval', 'payroll.approval', 'unknown.manager'] as $code) {
            yield 'unsupported manager '.$code => [$code, $managerApproval, false];
        }
        yield 'wrong manager node' => ['leave.request', array_replace($managerApproval, ['key' => 'unregistered']), false];

    }
}
