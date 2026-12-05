<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Domain;

/** Code-owned templates eligible for explicitly configured task-scoped approval. */
final class AssignedApprovalNode
{
    /** @param array<string, mixed> $node */
    public static function matches(mixed $templateCode, array $node): bool
    {
        return in_array($templateCode, [
            'lifecycle.onboarding',
            'lifecycle.probation_confirm',
            'talent.requisition',
            'notice.approval',
            'talent.offer',
            'talent.performance_appeal',
            'employee.profile.change',
        ], true)
            && ($node['type'] ?? null) === 'APPROVAL'
            && ($node['assignee_rule']['type'] ?? null) === 'ROLE'
            && ($node['assignee_rule']['role_code'] ?? null) === 'HR_ADMIN';
    }
}
