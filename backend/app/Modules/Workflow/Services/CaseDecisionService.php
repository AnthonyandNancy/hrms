<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\CaseDecisionPort;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Modules\Workflow\Enums\DecisionAction;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowDelegation;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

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
        private readonly CaseMembershipDirectory $memberships,
    ) {}

    public function pendingCaseIds(int $userId, array $caseTypes): array
    {
        $principal = $this->principalFor($userId);
        $today = $this->clock->now()->utc()->toDateString();

        if ($caseTypes === [] || ! $this->authorizer->permits($this->requestPrincipal->resolve(), 'workflow.case.decide', $today)) {
            return [];
        }

        $assigneeIds = [$principal->userId, ...WorkflowDelegation::query()
            ->where('proxy_user_id', $principal->userId)
            ->where('active', true)
            ->whereNull('revoked_at')
            ->where('valid_from', '<=', $today)
            ->where('valid_to', '>=', $today)
            ->pluck('principal_user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all()];
        $candidateIds = [];
        foreach (array_unique($assigneeIds) as $assigneeId) {
            $candidateIds = [...$candidateIds, ...$this->memberships->assignedApprovalCaseIds($assigneeId)];
        }

        $cases = CaseModel::query()->whereKey(array_unique($candidateIds))->whereIn('type', $caseTypes)
            ->with('instance')->orderBy('id')->get();
        $caseIds = [];
        foreach ($cases as $case) {
            $context = $this->decisions->approvalContext($principal, $case, true);
            if ($context['can_decide'] && ! $context['requires_reason']) {
                $caseIds[] = (int) $case->id;
            }
        }

        return $caseIds;
    }

    public function approvalContext(int $userId, int $caseId, ?string $overrideDomainCapability = null): array
    {
        $principal = $this->principalFor($userId);
        $case = CaseModel::query()->whereKey($caseId)->with('instance')->first();

        if ($case === null) {
            return ['can_decide' => false, 'can_admin_override' => false, 'requires_reason' => false];
        }

        $authorized = $this->authorizer->permits(
            $this->requestPrincipal->resolve(), 'workflow.case.decide', $this->clock->now()->utc()->toDateString(),
        );

        return $this->decisions->approvalContext($principal, $case, $authorized, $overrideDomainCapability);
    }

    public function decideMany(
        int $userId,
        array $caseIds,
        string $action,
        string $comment,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): array {
        $this->principalFor($userId);

        return DB::transaction(function () use ($userId, $caseIds, $action, $comment, $reason, $overrideDomainCapability): array {
            $caseIds = array_values(array_unique($caseIds));
            sort($caseIds, SORT_NUMERIC);
            $cases = CaseModel::query()->whereKey($caseIds)->orderBy('id')->lockForUpdate()->get();

            if ($cases->count() !== count($caseIds)) {
                throw new NotFoundOrForbiddenException;
            }

            $results = [];
            foreach ($cases as $case) {
                $results[(int) $case->id] = $this->decide(
                    $userId, (int) $case->id, $action, $comment, (string) $case->business_date, $reason, $overrideDomainCapability,
                );
            }

            return $results;
        });
    }

    public function decide(
        int $userId,
        int $caseId,
        string $action,
        string $comment,
        string $businessDate,
        ?string $reason = null,
        ?string $overrideDomainCapability = null,
    ): array {
        $principal = $this->principalFor($userId);
        $requestPrincipal = $this->requestPrincipal->resolve();
        $today = $this->clock->now()->utc()->toDateString();
        $caseAuthorized = $this->authorizer->allows(
            $requestPrincipal,
            'workflow.case.decide',
            new AnchorRef(AnchorType::CASE, $caseId),
            $today,
        );

        $case = CaseModel::query()->whereKey($caseId)->with('instance')->first();
        $capabilityAuthorized = $this->authorizer->permits($requestPrincipal, 'workflow.case.decide', $today);
        $domainAuthorized = $overrideDomainCapability === 'time.travel.approve'
            && $case !== null
            && $case->type === 'TRAVEL_REQUEST'
            && $this->authorizer->permits($requestPrincipal, 'time.travel.approve', $today)
            && $capabilityAuthorized;
        $taskContext = $case === null ? null : $this->decisions->approvalContext($principal, $case, $capabilityAuthorized);

        if (! $capabilityAuthorized || (! $caseAuthorized && ! $domainAuthorized
            && ! ($taskContext !== null && $taskContext['can_decide'] && ! $taskContext['requires_reason']))) {
            throw new NotFoundOrForbiddenException;
        }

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
            overrideDomainCapability: $overrideDomainCapability,
        );

        return [
            'case_id' => (int) $case->id,
            'case_status' => $case->status->value,
            'effect_status' => $case->effect_status->value,
        ];
    }

    private function principalFor(int $userId): WorkflowPrincipal
    {
        $principal = $this->principals->resolve();

        if ($principal === null || $principal->userId !== $userId
            || $this->requestPrincipal->resolve()->userId() !== $userId) {
            throw new ConflictException('The workflow principal does not match the request actor.', [
                'reason' => 'WORKFLOW_PRINCIPAL_MISMATCH',
            ]);
        }

        return $principal;
    }
}
