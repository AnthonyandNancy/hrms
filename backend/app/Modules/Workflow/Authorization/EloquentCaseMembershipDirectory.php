<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Authorization;

use App\Modules\Workflow\Domain\AssignedApprovalNode;
use App\Modules\Workflow\Enums\CaseStatus;
use App\Modules\Workflow\Enums\InstanceStatus;
use App\Modules\Workflow\Enums\TaskStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowTask;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;

/**
 * Production CASE-anchor membership adapter. A user is a case member when they
 * requested it or hold a task on it.
 */
final class EloquentCaseMembershipDirectory implements CaseMembershipDirectory
{
    public function assignedApprovalCaseIds(int $userId): array
    {
        $tasks = WorkflowTask::query()
            ->select(['workflow_tasks.case_id', 'workflow_tasks.node_key'])
            ->join('workflow_instances', 'workflow_instances.case_id', '=', 'workflow_tasks.case_id')
            ->whereColumn('workflow_instances.current_node_key', 'workflow_tasks.node_key')
            ->where('workflow_instances.status', InstanceStatus::RUNNING->value)
            ->where('workflow_tasks.status', TaskStatus::PENDING->value)
            ->where('workflow_tasks.assignee_user_id', $userId)
            ->whereHas('case', static fn ($query) => $query->whereIn('status', [CaseStatus::SUBMITTED->value, CaseStatus::IN_REVIEW->value]))
            ->with('case:id,template_snapshot_json')
            ->get();

        $caseIds = [];
        foreach ($tasks as $task) {
            $snapshot = $task->case->template_snapshot_json ?? [];
            foreach ((array) ($snapshot['nodes'] ?? []) as $node) {
                if (is_array($node) && ($node['key'] ?? null) === $task->node_key && AssignedApprovalNode::matches($snapshot['code'] ?? null, $node)) {
                    $caseIds[] = (int) $task->case_id;
                    break;
                }
            }
        }

        return $caseIds;
    }

    public function caseExists(int $caseId): bool
    {
        return CaseModel::query()->whereKey($caseId)->exists();
    }

    public function isMember(int $userId, int $caseId, string $capabilityCode): bool
    {
        $case = CaseModel::query()
            ->whereKey($caseId)
            ->first();

        if ($case === null) {
            return false;
        }

        if ((int) $case->requester_user_id === $userId) {
            return true;
        }

        return WorkflowTask::query()
            ->where('case_id', $caseId)
            ->where('assignee_user_id', $userId)
            ->exists();
    }

    /** @return list<int> */
    public function caseIdsForUser(int $userId, string $businessDate): array
    {
        $requested = CaseModel::query()
            ->where('requester_user_id', $userId)
            ->pluck('id')
            ->all();

        $assigned = WorkflowTask::query()
            ->where('assignee_user_id', $userId)
            ->pluck('case_id')
            ->all();

        return array_values(array_unique(array_map('intval', [...$requested, ...$assigned])));
    }
}
