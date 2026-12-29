<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Contracts;

/**
 * Narrow command port for business modules that create or withdraw cases.
 * Callers never depend on Workflow models, CaseService or template internals.
 */
interface CaseCommandPort
{
    /**
     * Lock existing command cases in the caller's transaction before domain locks.
     *
     * @param  list<int>  $caseIds
     */
    public function lockCasesForCommand(WorkflowPrincipal $principal, array $caseIds, ?string $authorizingCapability = null): void;

    /**
     * @param  array<string, mixed>  $payload
     * @return array{id: int, case_no: string, status: string, effect_status: string, template_id: int|null}
     */
    public function open(
        WorkflowPrincipal $principal,
        string $type,
        string $subjectType,
        ?int $subjectId,
        string $title,
        array $payload,
        string $businessDate,
        bool $submit = true,
    ): array;

    /**
     * Record one immutable Workflow Decision and return the resulting case
     * application/effect state. Business modules never flip approval status
     * themselves; this is the only cross-module decision command.
     *
     * @return array{case_id: int, application_status: string, effect_status: string}
     */
    public function decide(
        WorkflowPrincipal $principal,
        int $caseId,
        string $action,
        string $comment,
        ?string $reason = null,
    ): array;

    /**
     * Withdraw a case owned by the same requester. Idempotent when the case is
     * already withdrawn.
     *
     * @return array{id: int, case_no: string, status: string, effect_status: string}
     */
    public function withdraw(
        WorkflowPrincipal $principal,
        int $caseId,
        string $reason,
        ?string $authorizingCapability = null,
    ): array;

    /**
     * @param  list<int>  $caseIds
     * @return list<array{id: int, case_no: string, status: string, effect_status: string}>
     */
    public function withdrawMany(WorkflowPrincipal $principal, array $caseIds, string $reason, ?string $authorizingCapability = null): array;

    /**
     * Prepare only the persisted travel root outcome's true pending dependents.
     * Both phases require the same caller transaction.
     *
     * @param  list<int>  $childCaseIds
     * @return array{actor_user_id: int|null, reason: string}
     */
    public function prepareTravelWithdrawalOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): array;

    /** @param list<int> $childCaseIds */
    public function withdrawTravelDependentsForOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): void;

    /**
     * Apply the case's declared reverse effect(s) to already-applied effects.
     * Idempotent: terminal REVERSED effects return their existing result.
     *
     * @return array{case_id: int, effect_status: string, reversed: int}
     */
    public function reverseEffect(
        WorkflowPrincipal $principal,
        int $caseId,
        string $reason,
        string $effectiveOn,
        ?string $authorizingCapability = null,
    ): array;

    /**
     * @return array{id: int, case_no: string, title: string, status: string, effect_status: string, requester_user_id: int, type: string, subject_type: string, subject_id: int|null, payload: array<string, mixed>, business_date: string, submitted_at: string|null, current_node: string|null, due_at: string|null}|null
     */
    public function find(int $caseId): ?array;

    /**
     * @param  list<int>  $caseIds
     * @return array<int, string>
     */
    public function statusById(array $caseIds, string $subjectType): array;

    /**
     * Read final decision and effect facts without executing a business command.
     *
     * @param  list<int>  $caseIds
     * @return array<int, array<string, mixed>> Results keyed by case ID, with nullable projection_issue.
     */
    public function resultsById(array $caseIds, string $subjectType): array;
}
