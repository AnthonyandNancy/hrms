<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Domain;

/** Code-owned templates eligible for explicitly configured task-scoped approval. */
final class AssignedApprovalNode
{
    /** @param array<string, mixed> $node */
    public static function matches(mixed $templateCode, array $node): bool
    {
        if (($node['type'] ?? null) === 'APPROVAL'
            && ($node['key'] ?? null) === 'approval'
            && ($node['assignee_rule']['type'] ?? null) === 'MANAGER_OF_SUBJECT') {
            return in_array($templateCode, [
                'leave.request', 'attendance.correction', 'travel.request', 'overtime.request',
                'transfer.request', 'contract.renewal', 'onboarding.request', 'offboarding.request',
            ], true);
        }

        if (in_array($templateCode, [
            'lifecycle.assignment_change',
            'lifecycle.terms_change',
            'lifecycle.offboard',
            'lifecycle.contract_renew',
            'lifecycle.rehire',
        ], true)) {
            return ($node['key'] ?? null) === 'hr_review'
                && ($node['type'] ?? null) === 'APPROVAL'
                && ($node['assignee_rule']['type'] ?? null) === 'ROLE'
                && ($node['assignee_rule']['role_code'] ?? null) === 'HR_ADMIN';
        }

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
