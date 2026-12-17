<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\CaseDecisionPort;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Modules\Workflow\Enums\DecisionAction;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;

/**
 * Workflow-owned implementation of the narrow decision port. Business modules
 * can advance a case decision without importing Workflow models or services.
 * Authorization and assignee checks remain inside DecisionService.
 */
final class CaseDecisionService implements CaseDecisionPort
{
    public function __construct(
        private readonly WorkflowPrincipalResolver $principals,
        private readonly DecisionService $decisions,
        private readonly PrincipalResolver $requestPrincipal,
        private readonly Authorizer $authorizer,
        private readonly Clock $clock,
    ) {}

    public function decide(
        int $userId,
        int $caseId,
        string $action,
        string $comment,
        string $businessDate,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): array {
        $principal = $this->principals->resolve();

        if ($principal === null || $principal->userId !== $userId) {
            throw new ConflictException('The workflow principal does not match the request actor.', [
                'reason' => 'WORKFLOW_PRINCIPAL_MISMATCH',
            ]);
        }

        $requestPrincipal = $this->requestPrincipal->resolve();
        $today = $this->clock->now()->utc()->toDateString();
        $direct = $this->authorizer->allows(
            $requestPrincipal,
            'workflow.case.decide',
            new AnchorRef(AnchorType::CASE, $caseId),
            $today,
        );

        if (! $direct) {
            if ($overrideDomainCapability !== 'time.travel.approve') {
                throw new NotFoundOrForbiddenException;
            }

            $travelCase = CaseModel::query()->whereKey($caseId)->first();
            $eligible = $travelCase !== null
                && $travelCase->type === 'TRAVEL_REQUEST'
                && $this->authorizer->permits($requestPrincipal, 'time.travel.approve', $today)
                && $this->authorizer->permits($requestPrincipal, 'workflow.case.decide', $today);

            if (! $eligible) {
                throw new NotFoundOrForbiddenException;
            }

            if (! is_string($reason) || mb_strlen(trim($reason)) < 10) {
                throw new ValidationException(
                    ['reason' => ['A travel approval override requires a reason of at least 10 characters.']],
                    'A travel approval override requires a reason of at least 10 characters.',
                    ['reason' => 'TRAVEL_APPROVAL_REASON_REQUIRED'],
                );
            }
        }

        $effectiveOverrideCapability = $direct ? null : $overrideDomainCapability;

        $decision = DecisionAction::tryFrom(strtoupper($action));

        if ($decision === null) {
            throw new ValidationException(
                ['action' => ['The decision action is not supported.']],
                'The given data was invalid.',
                ['reason' => 'WORKFLOW_DECISION_ACTION_INVALID'],
            );
        }

        $case = $this->decisions->decide(
            principal: $principal,
            caseId: $caseId,
            action: $decision,
            comment: $comment,
            targetUserId: null,
            reason: $reason,
            overrideDomainCapability: $effectiveOverrideCapability,
        );

        return [
            'case_id' => (int) $case->id,
            'case_status' => $case->status->value,
            'effect_status' => $case->effect_status->value,
            'business_date' => $businessDate,
        ];
    }
}
