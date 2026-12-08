<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Enums\DecisionAction;
use App\Shared\Exceptions\ConflictException;

/** Object separation applies to direct, delegated and administrator decisions. */
final class WorkflowDecisionGuard
{
    public function allowsApproval(int $requesterUserId, int $actorUserId, ?int $representedUserId = null): bool
    {
        return $requesterUserId !== $actorUserId
            && $requesterUserId !== ($representedUserId ?? $actorUserId);
    }

    public function assertAllowed(DecisionAction $action, int $requesterUserId, int $actorUserId, ?int $representedUserId = null): void
    {
        if ($action === DecisionAction::APPROVE && ! $this->allowsApproval($requesterUserId, $actorUserId, $representedUserId)) {
            throw new ConflictException('A requester cannot approve their own case.', ['reason' => 'SELF_APPROVAL_FORBIDDEN']);
        }
    }
}
