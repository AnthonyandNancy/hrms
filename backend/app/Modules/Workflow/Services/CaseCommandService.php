<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Enums\CaseStatus;
use App\Modules\Workflow\Enums\DecisionAction;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Database\DatabaseTransactionRecord;
use Illuminate\Database\DatabaseTransactionsManager;
use Illuminate\Support\Facades\DB;

/**
 * Workflow-owned implementation of the business-module case command port. The
 * template is resolved by case type so callers never need to know template ids.
 */
final class CaseCommandService implements CaseCommandPort
{
    /** @var array<string, array{transaction: DatabaseTransactionRecord, child_case_ids: list<int>}> */
    private array $preparedTravelWithdrawals = [];

    public function __construct(
        private readonly CaseService $cases,
        private readonly DecisionService $decisions,
        private readonly CaseQueryService $queries,
    ) {}

    public function lockCasesForCommand(WorkflowPrincipal $principal, array $caseIds, ?string $authorizingCapability = null): void
    {
        if ($caseIds === []) {
            return;
        }

        if (DB::transactionLevel() < 1) {
            throw new \LogicException('Case command locks require the caller transaction.');
        }

        $caseIds = array_values(array_unique($caseIds));
        sort($caseIds, SORT_NUMERIC);
        $cases = CaseModel::query()
            ->whereKey($caseIds)
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        if ($cases->count() !== count($caseIds)) {
            throw NotFoundException::forResource();
        }

        foreach ($cases as $case) {
            if ((int) $case->requester_user_id !== $principal->userId
                && ! $principal->can('workflow.case.admin')
                && ($authorizingCapability === null || ! $principal->can($authorizingCapability))) {
                throw NotFoundException::forResource();
            }
        }
    }

    public function open(
        WorkflowPrincipal $principal,
        string $type,
        string $subjectType,
        ?int $subjectId,
        string $title,
        array $payload,
        string $businessDate,
        bool $submit = true,
    ): array {
        $templateCode = CaseTemplateCatalog::templateCodeFor($type);

        $template = $templateCode === null ? null : WorkflowTemplate::query()
            ->where('code', $templateCode)
            ->where('status', 'PUBLISHED')
            ->orderByDesc('version')
            ->first();

        if ($template === null) {
            throw new ValidationException(
                ['type' => ['No published workflow template exists for this case type.']],
                'No published workflow template exists for this case type.',
            );
        }

        $case = $this->cases->create(
            principal: $principal,
            type: $type,
            subjectType: $subjectType,
            subjectId: $subjectId,
            title: $title,
            payload: $payload,
            templateId: (int) $template->id,
            businessDate: $businessDate,
            submit: $submit,
        );

        return $this->summary($case);
    }

    public function decide(
        WorkflowPrincipal $principal,
        int $caseId,
        string $action,
        string $comment,
        ?string $reason = null,
    ): array {
        $decision = DecisionAction::tryFrom(strtoupper($action));

        if ($decision === null || ! in_array($decision, [DecisionAction::APPROVE, DecisionAction::REJECT], true)) {
            throw new ValidationException(
                ['action' => ['Only APPROVE or REJECT decisions are supported for business work items.']],
                'The decision action is not supported.',
            );
        }

        $case = $this->decisions->decide(
            principal: $principal,
            caseId: $caseId,
            action: $decision,
            comment: $comment,
            targetUserId: null,
            reason: $reason,
        );

        $data = $this->queries->detail($principal, (int) $case->id);

        return [
            'case_id' => (int) $case->id,
            'application_status' => (string) $data['application_status'],
            'effect_status' => (string) $data['effect_status'],
        ];
    }

    public function withdraw(
        WorkflowPrincipal $principal,
        int $caseId,
        string $reason,
        ?string $authorizingCapability = null,
    ): array {
        $case = CaseModel::query()
            ->whereKey($caseId)
            ->first();

        $authorized = $case !== null && (
            (int) $case->requester_user_id === $principal->userId
            || ($authorizingCapability !== null && $principal->can($authorizingCapability))
        );

        if (! $authorized) {
            throw NotFoundException::forResource();
        }

        if (in_array((string) $case->status->value, ['WITHDRAWN', 'CANCELLED'], true)) {
            return $this->summary($case);
        }

        $withdrawn = $this->cases->withdraw($principal, $case, $reason, $authorizingCapability);

        return $this->summary($withdrawn);
    }

    public function withdrawMany(WorkflowPrincipal $principal, array $caseIds, string $reason, ?string $authorizingCapability = null): array
    {
        return DB::transaction(function () use ($principal, $caseIds, $reason, $authorizingCapability): array {
            $caseIds = array_values(array_unique($caseIds));
            sort($caseIds, SORT_NUMERIC);
            $cases = CaseModel::query()->whereKey($caseIds)->orderBy('id')->lockForUpdate()->get();
            if ($cases->count() !== count($caseIds)) {
                throw NotFoundException::forResource();
            }
            foreach ($cases as $case) {
                if ((int) $case->requester_user_id !== $principal->userId
                    && ($authorizingCapability === null || ! $principal->can($authorizingCapability))) {
                    throw NotFoundException::forResource();
                }
                if (! in_array($case->status, [CaseStatus::WITHDRAWN, CaseStatus::CANCELLED], true)) {
                    $this->cases->assertWithdrawable($case);
                }
            }

            $results = [];
            foreach ($caseIds as $caseId) {
                $results[] = $this->withdraw($principal, $caseId, $reason, $authorizingCapability);
            }

            return $results;
        });
    }

    public function prepareTravelWithdrawalOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): array
    {
        $transaction = $this->travelOutcomeTransaction();
        [$root, $event] = $this->travelWithdrawalSource($source);
        $childCaseIds = $this->travelChildIds($source->caseId, $childCaseIds);
        $children = CaseModel::query()->whereKey($childCaseIds)->orderBy('id')->get();
        if ($travelId < 1 || $children->count() !== count($childCaseIds)) {
            throw $this->invalidTravelDependents();
        }
        foreach ($children as $child) {
            $this->assertTravelWithdrawalChild($root, $child, $travelId);
        }

        $children = CaseModel::query()->whereKey($childCaseIds)->orderBy('id')->lockForUpdate()->get();
        foreach ($children as $child) {
            $this->assertTravelWithdrawalChild($root, $child, $travelId);
        }
        $pendingIds = CaseModel::query()->where('type', 'TRAVEL_REQUEST')->where('subject_type', 'employment')
            ->where('subject_id', $root->subject_id)->where('id', '>', $root->id)
            ->where('payload_json->change', true)->where('payload_json->travel_id', $travelId)
            ->whereIn('status', [CaseStatus::DRAFT->value, CaseStatus::SUBMITTED->value, CaseStatus::IN_REVIEW->value])
            ->orderBy('id')->pluck('id')->map(static fn ($id): int => (int) $id)->all();
        if ($pendingIds !== $childCaseIds) {
            throw $this->invalidTravelDependents();
        }

        $key = $source->effectId.':'.$travelId;
        $this->preparedTravelWithdrawals[$key] = ['transaction' => $transaction, 'child_case_ids' => $childCaseIds];
        $forget = function () use ($key, $transaction): void {
            if (($this->preparedTravelWithdrawals[$key]['transaction'] ?? null) === $transaction) {
                unset($this->preparedTravelWithdrawals[$key]);
            }
        };
        DB::afterCommit($forget);
        DB::afterRollBack($forget);

        return ['actor_user_id' => $event->actor_user_id, 'reason' => $this->withdrawalReason($event)];
    }

    public function withdrawTravelDependentsForOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): void
    {
        $transaction = $this->travelOutcomeTransaction();
        $key = $source->effectId.':'.$travelId;
        $prepared = $this->preparedTravelWithdrawals[$key] ?? null;
        $childCaseIds = $this->travelChildIds($source->caseId, $childCaseIds);
        if ($prepared === null || $prepared['transaction'] !== $transaction || $prepared['child_case_ids'] !== $childCaseIds) {
            throw $this->invalidTravelDependents();
        }
        [$root, $event] = $this->travelWithdrawalSource($source);
        $children = CaseModel::query()->whereKey($childCaseIds)->orderBy('id')->get();
        if ($children->count() !== count($childCaseIds)) {
            throw $this->invalidTravelDependents();
        }
        foreach ($children as $child) {
            $this->assertTravelWithdrawalChild($root, $child, $travelId);
        }
        foreach ($children as $child) {
            $this->cases->withdrawTravelDependentForOutcome($child, $event->actor_user_id, $this->withdrawalReason($event));
        }
        unset($this->preparedTravelWithdrawals[$key]);
    }

    /** @return array{CaseModel, CaseEvent} */
    private function travelWithdrawalSource(DomainEffectCommand $source): array
    {
        $effect = Effect::query()->whereKey($source->effectId)->first();
        $root = CaseModel::query()->whereKey($source->caseId)->first();
        $declared = false;
        foreach ((array) ($root?->template_snapshot_json['effects'] ?? []) as $spec) {
            if (is_array($spec) && ($spec['outcome_effect_type'] ?? null) === 'time.travel.apply') {
                $declared = true;
            }
        }
        if ($effect === null || $root === null || (int) $effect->case_id !== $source->caseId
            || $effect->effect_type !== 'time.travel.apply' || $effect->aggregate_type !== 'case'
            || $effect->aggregate_id !== (string) $source->caseId || $effect->reversal_of_id !== null
            || ! in_array($effect->status, [EffectStatus::SCHEDULED, EffectStatus::FAILED], true)
            || $effect->decision_id !== null || $source->decisionId !== $effect->decision_id || $source->decisionAction !== null
            || $source->effectType !== $effect->effect_type || $source->aggregateType !== $effect->aggregate_type
            || $source->aggregateId !== $effect->aggregate_id || $source->effectSeq !== (int) $effect->effect_seq
            || $source->payload !== (array) $effect->payload_json
            || (int) ($effect->payload_json['case_id'] ?? 0) !== (int) $root->id
            || (int) ($effect->payload_json['template_version'] ?? 0) !== (int) $root->template_version
            || ($effect->payload_json['case_payload'] ?? null) !== (array) $root->payload_json
            || $root->type !== 'TRAVEL_REQUEST' || $root->subject_type !== 'employment' || (int) $root->subject_id < 1
            || (int) ($root->payload_json['employment_id'] ?? 0) !== (int) $root->subject_id
            || ($root->payload_json['change'] ?? false) === true
            || ! in_array($root->status, [CaseStatus::WITHDRAWN, CaseStatus::CANCELLED], true) || ! $declared) {
            throw new ConflictException('The travel withdrawal requires its exact persisted Workflow outcome.', [
                'reason' => 'TRAVEL_WITHDRAWAL_SOURCE_INVALID',
            ]);
        }
        $event = CaseEvent::query()->where('case_id', $source->caseId)
            ->where('event_type', $root->status === CaseStatus::WITHDRAWN ? 'case.withdrawn' : 'case.cancelled')
            ->orderBy('id')->first();
        if ($event === null || (int) ($event->payload_json['case_id'] ?? 0) !== $source->caseId) {
            throw new ConflictException('The travel withdrawal has no persisted owner terminal event.', [
                'reason' => 'TRAVEL_WITHDRAWAL_SOURCE_INVALID',
            ]);
        }

        return [$root, $event];
    }

    /**
     * @param  list<int>  $childCaseIds
     * @return list<int>
     */
    private function travelChildIds(int $rootCaseId, array $childCaseIds): array
    {
        $unique = array_values(array_unique($childCaseIds));
        sort($unique, SORT_NUMERIC);
        if (count($unique) !== count($childCaseIds)) {
            throw $this->invalidTravelDependents();
        }
        foreach ($unique as $childCaseId) {
            if ($childCaseId <= $rootCaseId) {
                throw $this->invalidTravelDependents();
            }
        }

        return $unique;
    }

    private function assertTravelWithdrawalChild(CaseModel $root, CaseModel $child, int $travelId): void
    {
        if ($child->type !== 'TRAVEL_REQUEST' || $child->subject_type !== 'employment'
            || (int) $child->subject_id !== (int) $root->subject_id
            || (int) ($child->payload_json['employment_id'] ?? 0) !== (int) $root->subject_id
            || ($child->payload_json['change'] ?? false) !== true
            || (int) ($child->payload_json['travel_id'] ?? 0) !== $travelId
            || (int) $child->id <= (int) $root->id
            || ! in_array($child->status, [CaseStatus::DRAFT, CaseStatus::SUBMITTED, CaseStatus::IN_REVIEW], true)) {
            throw $this->invalidTravelDependents();
        }
        $this->cases->assertWithdrawable($child);
    }

    private function invalidTravelDependents(): ConflictException
    {
        return new ConflictException('The pending travel dependencies changed; retry the command.', [
            'reason' => 'TRAVEL_WITHDRAWAL_DEPENDENTS_INVALID',
        ]);
    }

    private function withdrawalReason(CaseEvent $event): string
    {
        return (string) ($event->payload_json['comment'] ?? $event->payload_json['reason'] ?? '');
    }

    private function travelOutcomeTransaction(): DatabaseTransactionRecord
    {
        if (DB::transactionLevel() < 1) {
            throw new \LogicException('Travel outcome phases require the caller transaction.');
        }
        /** @var DatabaseTransactionsManager $transactions */
        $transactions = app('db.transactions');
        $transaction = $transactions->getPendingTransactions()->firstWhere('connection', DB::connection()->getName());
        if (! $transaction instanceof DatabaseTransactionRecord) {
            throw new \LogicException('Travel outcome phases require the caller transaction.');
        }

        return $transaction;
    }

    /**
     * @return array{case_id: int, effect_status: string, reversed: int}
     */
    public function reverseEffect(
        WorkflowPrincipal $principal,
        int $caseId,
        string $reason,
        string $effectiveOn,
        ?string $authorizingCapability = null,
    ): array {
        return DB::transaction(function () use ($principal, $caseId, $reason, $effectiveOn, $authorizingCapability): array {
            $case = CaseModel::query()
                ->whereKey($caseId)
                ->lockForUpdate()
                ->first();

            if ($case === null) {
                throw NotFoundException::forResource();
            }

            if ((int) $case->requester_user_id !== $principal->userId
                && ! $principal->can('workflow.case.admin')
                && ($authorizingCapability === null || ! $principal->can($authorizingCapability))) {
                throw NotFoundException::forResource();
            }

            $effects = Effect::query()
                ->where('case_id', $caseId)
                ->whereNull('reversal_of_id')
                ->where('status', EffectStatus::APPLIED->value)
                ->orderBy('id')
                ->get();

            if ($effects->isEmpty()) {
                return [
                    'case_id' => $caseId,
                    'effect_status' => $case->effect_status->value,
                    'reversed' => 0,
                ];
            }

            $reversed = 0;

            foreach ($effects as $effect) {
                $result = app(EffectExecutor::class)->reverse((int) $effect->id, $reason, $effectiveOn, $principal->userId);

                if ($result->status !== EffectStatus::REVERSED) {
                    throw new ConflictException('The Workflow effect reversal failed and remains retryable.', [
                        'reason' => 'EFFECT_REVERSAL_FAILED',
                        'effect_id' => (int) $effect->id,
                        'effect_type' => (string) $effect->effect_type,
                        'effect_status' => $result->status->value,
                    ]);
                }

                $reversed++;
            }

            $case->refresh();

            return [
                'case_id' => $caseId,
                'effect_status' => $case->effect_status->value,
                'reversed' => $reversed,
            ];
        });
    }

    public function statusById(array $caseIds, string $subjectType): array
    {
        if ($caseIds === []) {
            return [];
        }

        return CaseModel::query()
            ->whereKey($caseIds)
            ->where('subject_type', $subjectType)
            ->get(['id', 'status'])
            ->mapWithKeys(static fn (CaseModel $case): array => [(int) $case->id => $case->status->value])
            ->all();
    }

    public function resultsById(array $caseIds, string $subjectType): array
    {
        $caseIds = array_values(array_unique(array_filter($caseIds, static fn (int $id): bool => $id > 0)));

        if ($caseIds === []) {
            return [];
        }

        $cases = CaseModel::query()->whereKey($caseIds)->orderBy('id')
            ->get(['id', 'type', 'subject_type', 'subject_id', 'case_no', 'status', 'effect_status']);
        $subjectCaseIds = $cases->filter(static fn (CaseModel $case): bool => $case->subject_type === $subjectType)
            ->map(static fn (CaseModel $case): int => (int) $case->id)->all();
        $decisions = Decision::query()->whereIn('case_id', $subjectCaseIds)
            ->whereIn('action', [DecisionAction::APPROVE->value, DecisionAction::REJECT->value])
            ->orderByDesc('id')->get(['id', 'case_id', 'action', 'actor_user_id', 'decided_at'])->groupBy('case_id');
        $effects = Effect::query()->whereIn('case_id', $subjectCaseIds)
            ->where('effect_type', 'people.employee.change.apply')->whereNull('reversal_of_id')
            ->orderBy('id')->get(['id', 'case_id', 'decision_id', 'status', 'failure_reason', 'attempts', 'requires_escalation'])
            ->keyBy('case_id');
        $results = [];

        foreach ($cases as $case) {
            $action = match ($case->status) {
                CaseStatus::APPROVED => DecisionAction::APPROVE,
                CaseStatus::REJECTED => DecisionAction::REJECT,
                default => null,
            };
            $decision = $action === null ? null : $decisions->get((int) $case->id)?->first(
                static fn (Decision $candidate): bool => $candidate->action === $action,
            );
            $effect = $effects->get((int) $case->id);
            $issue = null;

            if ($case->subject_type === $subjectType) {
                if ($action !== null && $decision === null) {
                    $issue = 'CHANGE_DECISION_MISSING';
                } elseif ($effect !== null && ($decision === null || $effect->decision_id !== (int) $decision->id)) {
                    $issue = 'CHANGE_DECISION_MISMATCH';
                }
            }

            $results[(int) $case->id] = [
                'case_id' => (int) $case->id,
                'type' => $case->type,
                'subject_type' => $case->subject_type,
                'subject_id' => $case->subject_id,
                'case_no' => $case->case_no,
                'status' => $case->status->value,
                'effect_status' => $effect?->status->value ?? $case->effect_status->value,
                'decision_id' => $decision !== null ? (int) $decision->id : null,
                'decided_by' => $decision?->actor_user_id,
                'decided_at' => $decision?->decided_at->toIso8601ZuluString(),
                'effect_failure_reason' => $effect?->failure_reason,
                'effect_attempts' => $effect?->attempts,
                'effect_requires_escalation' => $effect?->requires_escalation,
                'projection_issue' => $issue,
            ];
        }

        return $results;
    }

    public function find(int $caseId): ?array
    {
        $case = CaseModel::query()
            ->whereKey($caseId)
            ->first();

        if ($case === null) {
            return null;
        }

        $case->loadMissing(['instance', 'tasks']);
        $pending = $case->tasks->firstWhere('status', \App\Modules\Workflow\Enums\TaskStatus::PENDING);

        return [
            'id' => (int) $case->id,
            'case_no' => (string) $case->case_no,
            'title' => (string) $case->title,
            'status' => $case->status->value,
            'effect_status' => $case->effect_status->value,
            'requester_user_id' => (int) $case->requester_user_id,
            'type' => (string) $case->type,
            'subject_type' => (string) $case->subject_type,
            'subject_id' => $case->subject_id !== null ? (int) $case->subject_id : null,
            'payload' => (array) $case->payload_json,
            'business_date' => (string) $case->business_date,
            'submitted_at' => $case->submitted_at?->toIso8601ZuluString(),
            'current_node' => $case->instance?->current_node_key,
            'due_at' => $pending?->due_at?->toIso8601ZuluString(),
        ];
    }

    /**
     * @return array{id: int, case_no: string, status: string, effect_status: string, template_id: int|null}
     */
    private function summary(CaseModel $case): array
    {
        return [
            'id' => (int) $case->id,
            'case_no' => (string) $case->case_no,
            'status' => $case->status->value,
            'effect_status' => $case->effect_status->value,
            'template_id' => $case->template_id !== null ? (int) $case->template_id : null,
        ];
    }
}
