<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\EffectHandler;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Domain\EffectResult;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Observability\OutboxRecorder;
use App\Shared\Time\Clock;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Applies one effect at a time. The caller decides whether this runs inside the
 * approval transaction; retries and due-scheduler runs call it with their own
 * transaction and row lock.
 */
final class EffectExecutor
{
    public const MAX_ATTEMPTS = 5;

    public function __construct(
        private readonly EffectRegistry $registry,
        private readonly Clock $clock,
        private readonly OutboxRecorder $outbox,
        private readonly AuditRecorder $audit,
        private readonly EffectProjectionService $projection,
    ) {}

    /**
     * Apply an already-persisted SCHEDULED effect.
     *
     * The effect row is locked FOR UPDATE so duplicate consumers serialize.
     * APPLIED and REVERSED are terminal and return without invoking a handler;
     * FAILED may be retried until MAX_ATTEMPTS. Handlers run in a savepoint, so
     * an exception discards all handler writes before FAILED is recorded.
     */
    public function apply(int $effectId, bool $allowFailedRetry = false): EffectResult
    {
        return DB::transaction(function () use ($effectId, $allowFailedRetry): EffectResult {
            $effect = $this->lockCaseThenEffect($effectId);

            if ($effect->status === EffectStatus::APPLIED) {
                return EffectResult::applied();
            }

            if ($effect->status === EffectStatus::REVERSED) {
                return EffectResult::reversed();
            }

            if ($effect->status === EffectStatus::FAILED) {
                if (! $allowFailedRetry) {
                    return new EffectResult(EffectStatus::FAILED);
                }

                if ($effect->attempts >= self::MAX_ATTEMPTS) {
                    $effect->forceFill(['requires_escalation' => true])->save();

                    return new EffectResult(EffectStatus::FAILED);
                }
            }

            if ($effect->status === EffectStatus::SCHEDULED && $effect->scheduled_for !== null) {
                $today = $this->clock->now()->toDateString();

                if ($effect->scheduled_for->toDateString() > $today) {
                    return EffectResult::scheduled();
                }
            }

            return $this->executeLocked($effect);
        });
    }

    /**
     * Execute while the caller holds the effect row lock. The handler runs in a
     * nested transaction = SQLite/MySQL SAVEPOINT. Any exception rolls back
     * handler writes, then FAILED/attempts are persisted in the outer scope.
     */
    public function executeLocked(Effect $effect): EffectResult
    {
        $handler = $this->registry->resolve($effect->effect_type);
        $now = $this->clock->now();

        // attempts increments only for an actual handler invocation.
        $effect->forceFill([
            'attempts' => $effect->attempts + 1,
            'failure_reason' => null,
        ])->save();

        try {
            $result = DB::transaction(fn (): EffectResult => $handler->apply($effect));
        } catch (Throwable $exception) {
            $this->recordFailure($effect, $exception, $now);

            return new EffectResult(EffectStatus::FAILED);
        }

        $this->recordSuccess($effect, $handler, $result, $now);

        return $result;
    }

    private function recordSuccess(Effect $effect, EffectHandler $handler, EffectResult $result, \Carbon\CarbonImmutable $now): void
    {
        $status = $result->status === EffectStatus::SCHEDULED || $result->status === EffectStatus::FAILED
            ? EffectStatus::SCHEDULED
            : EffectStatus::APPLIED;

        $effect->forceFill([
            'status' => $status,
            'applied_at' => $status === EffectStatus::APPLIED ? $now : null,
            'failed_at' => null,
            'failure_reason' => null,
            'requires_escalation' => false,
        ])->save();

        $this->publishOutboxFor($effect, $result);

        $effect->case?->refresh();
        $case = $effect->case;
        if ($case instanceof CaseModel) {
            $this->projection->refresh($case);
        }

        CaseEvent::query()->create([
            'case_id' => $effect->case_id,
            'event_type' => $status === EffectStatus::APPLIED ? 'effect.applied' : 'effect.scheduled',
            'actor_user_id' => null,
            'payload_json' => [
                'case_id' => $effect->case_id,
                'effect_id' => $effect->id,
                'effect_type' => $effect->effect_type,
                'status' => $status->value,
                'attempts' => $effect->attempts,
            ],
            'occurred_at' => $now,
        ]);
    }

    private function recordFailure(Effect $effect, Throwable $exception, \Carbon\CarbonImmutable $now): void
    {
        $failureReason = $this->normalizeFailureReason($exception);

        if ($failureReason === 'Effect execution failed.' && $exception instanceof \App\Shared\Exceptions\DomainException) {
            try {
                $details = $exception->details();
                $reason = $details['reason'] ?? null;
                $parts = [];

                $allowedReasons = [
                    'EMPLOYMENT_NOT_IN_PROBATION',
                    'MANAGER_NOT_ACTIVE',
                    'PROBATION_MAX_EXCEEDED',
                    'TERMS_EFFECTIVE_DATE_NOT_MONOTONIC',
                    'EMPLOYMENT_TERMINATED',
                    'CHANGE_TARGET_UNAVAILABLE',
                ];
                if (is_string($reason) && in_array($reason, $allowedReasons, true)) {
                    $parts[] = $reason;
                }

                $fields = $details['fields'] ?? null;
                $allowedFieldMessages = [
                    'effective_date' => [
                        'Probation confirmation must be after the hire date.',
                        'Probation confirmation exceeds the configured maximum.',
                    ],
                    'manager_assignment_id' => [
                        'The frozen manager assignment must remain a valid manager assignment on the assignment effective date.',
                    ],
                ];

                if (is_array($fields)) {
                    $fieldCount = 0;

                    foreach ($fields as $field => $fieldMessages) {
                        if (++$fieldCount > 8) {
                            break;
                        }

                        if (! is_string($field)
                            || ! array_key_exists($field, $allowedFieldMessages)
                            || ! is_array($fieldMessages)) {
                            continue;
                        }

                        $messageCount = 0;
                        foreach ($fieldMessages as $message) {
                            if (++$messageCount > 4) {
                                break;
                            }

                            if (is_string($message) && in_array($message, $allowedFieldMessages[$field], true)) {
                                $parts[] = $field.': '.$message;
                            }
                        }
                    }
                }

                if ($parts !== []) {
                    $failureReason = mb_substr(implode('; ', array_unique($parts)), 0, 999);
                }
            } catch (Throwable) {
                // Failure normalization must never interrupt the outer failure path.
            }
        }

        $effect->forceFill([
            'status' => EffectStatus::FAILED,
            'failed_at' => $now,
            'failure_reason' => $failureReason,
            'requires_escalation' => $effect->attempts >= self::MAX_ATTEMPTS,
        ])->save();

        $this->projection->refresh($effect->case);

        CaseEvent::query()->create([
            'case_id' => $effect->case_id,
            'event_type' => 'effect.failed',
            'actor_user_id' => null,
            'payload_json' => [
                'case_id' => $effect->case_id,
                'effect_id' => $effect->id,
                'effect_type' => $effect->effect_type,
                'status' => EffectStatus::FAILED->value,
                'attempts' => $effect->attempts,
                'requires_escalation' => $effect->requires_escalation,
            ],
            'occurred_at' => $now,
        ]);
    }

    private function normalizeFailureReason(Throwable $exception): string
    {
        if ($this->isUniqueConstraintViolation($exception)) {
            return 'EFFECT_UNIQUE_CONSTRAINT_CONFLICT';
        }

        return 'Effect execution failed.';
    }

    private function isUniqueConstraintViolation(Throwable $exception): bool
    {
        if (! $exception instanceof QueryException) {
            return false;
        }

        $code = (string) $exception->getCode();
        if (! in_array($code, ['1062', '23000', '23505'], true)) {
            return false;
        }

        $message = strtolower($exception->getMessage());

        return str_contains($message, 'unique') || str_contains($message, 'duplicate');
    }

    private function publishOutboxFor(Effect $effect, EffectResult $result): void
    {
        foreach ($result->outboxEvents as $event) {
            $this->outbox->record(
                eventType: (string) $event['event_type'],
                aggregateType: $effect->aggregate_type,
                aggregateId: $effect->aggregate_id,
                aggregateVersion: $effect->effect_seq,
                payload: $this->sanitizeOutboxPayload($effect, (array) $event['payload']),
            );
        }
    }

    /**
     * Force the outbox envelope to ID/version-only references. Effect handlers
     * cannot accidentally leak case payload fields into an integration event.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, int|string|null>
     */
    private function sanitizeOutboxPayload(Effect $effect, array $payload): array
    {
        $safe = [];

        foreach (['case_id', 'decision_id', 'effect_id', 'template_version', 'employment_id', 'aggregate_version', 'schema_version'] as $key) {
            if (array_key_exists($key, $payload)) {
                $value = $payload[$key];
                if (is_int($value) || is_string($value) || $value === null) {
                    $safe[$key] = $value;
                }
            }
        }

        $safe['case_id'] ??= $effect->case_id;
        $safe['effect_id'] ??= $effect->id;
        $safe['decision_id'] ??= $effect->decision_id;
        $safe['aggregate_version'] ??= $effect->effect_seq;

        return $safe;
    }

    /**
     * Apply one declared reverse effect behind an existing APPLIED effect.
     * The original effect remains immutable evidence; reversal is a separate
     * effect row linked through reversal_of_id. Terminal replays return the
     * existing REVERSED outcome without invoking the handler again.
     */
    public function reverse(
        int $effectId,
        string $reason = '',
        string $effectiveOn = '',
        ?int $actorUserId = null,
    ): EffectResult {
        return DB::transaction(function () use ($effectId, $reason, $effectiveOn, $actorUserId): EffectResult {
            $original = $this->lockCaseThenEffect($effectId);

            $existing = Effect::query()
                ->where('reversal_of_id', $original->id)
                ->first();

            if ($existing !== null) {
                if ($existing->status === EffectStatus::REVERSED) {
                    return EffectResult::reversed();
                }

                if ($existing->status !== EffectStatus::FAILED) {
                    return new EffectResult($existing->status);
                }

                // A failed reversal is retryable while the original effect is
                // still APPLIED. Never flip the original to REVERSED until the
                // reverse handler actually succeeds.
                $retried = $this->executeReversalLocked($existing, $actorUserId);
                if ($retried->status === EffectStatus::REVERSED) {
                    $original->forceFill(['status' => EffectStatus::REVERSED, 'updated_at' => $this->clock->now()])->save();
                    $this->projection->refresh($original->case);
                }

                return $retried;
            }

            if ($original->status !== EffectStatus::APPLIED) {
                throw new ConflictException('Only an applied effect can be reversed.', [
                    'reason' => 'EFFECT_NOT_REVERSIBLE',
                    'effect_id' => $original->id,
                    'status' => $original->status->value,
                ]);
            }

            $now = $this->clock->now();
            $effectSeq = ((int) Effect::query()
                ->where('effect_type', $original->effect_type)
                ->where('aggregate_id', $original->aggregate_id)
                ->max('effect_seq')) + 1;

            $reversalType = isset($original->payload_json['reverse_effect_type'])
                && is_string($original->payload_json['reverse_effect_type'])
                ? (string) $original->payload_json['reverse_effect_type']
                : $original->effect_type;

            /** @var Effect $reversal */
            $reversal = Effect::query()->firstOrCreate(
                ['reversal_of_id' => $original->id],
                [
                    'case_id' => $original->case_id,
                    'decision_id' => $original->decision_id,
                    'effect_type' => $reversalType,
                    'aggregate_type' => $original->aggregate_type,
                    'aggregate_id' => $original->aggregate_id,
                    'effect_seq' => $effectSeq,
                    'status' => EffectStatus::SCHEDULED,
                    'scheduled_for' => null,
                    'applied_at' => null,
                    'failed_at' => null,
                    'failure_reason' => null,
                    'attempts' => 0,
                    'reversal_of_id' => $original->id,
                    'payload_json' => [
                        ...((array) ($original->payload_json ?? [])),
                        'reversal_reason' => $reason,
                        'effective_on' => $effectiveOn,
                    ],
                    'requires_escalation' => false,
                ],
            );

            if (! $reversal->wasRecentlyCreated && $reversal->status === EffectStatus::REVERSED) {
                return EffectResult::reversed();
            }

            $result = $this->executeReversalLocked($reversal, $actorUserId);

            if ($result->status !== EffectStatus::REVERSED) {
                // The original stays APPLIED, and the reversal row remains
                // retryable. Returning FAILED would let business callers falsely
                // treat a revoked projection as committed.
                return $result;
            }

            $original->forceFill(['status' => EffectStatus::REVERSED, 'updated_at' => $now])->save();
            $this->projection->refresh($original->case);

            return $result;
        });
    }

    private function executeReversalLocked(Effect $effect, ?int $actorUserId = null): EffectResult
    {
        $handler = $this->registry->resolve($effect->effect_type);
        $now = $this->clock->now();

        $effect->forceFill([
            'attempts' => $effect->attempts + 1,
            'failure_reason' => null,
        ])->save();

        try {
            $result = DB::transaction(fn (): EffectResult => $handler->reverse($effect));
        } catch (Throwable $exception) {
            $this->recordFailure($effect, $exception, $now);

            return new EffectResult(EffectStatus::FAILED);
        }

        $effect->forceFill([
            'status' => EffectStatus::REVERSED,
            'applied_at' => $now,
            'failed_at' => null,
            'failure_reason' => null,
            'requires_escalation' => false,
        ])->save();

        CaseEvent::query()->create([
            'case_id' => $effect->case_id,
            'event_type' => 'effect.reversed',
            'actor_user_id' => $actorUserId,
            'payload_json' => [
                'case_id' => $effect->case_id,
                'effect_id' => $effect->id,
                'effect_type' => $effect->effect_type,
                'reversal_of_id' => $effect->reversal_of_id,
                'status' => EffectStatus::REVERSED->value,
                'effective_on' => $effect->payload_json['effective_on'] ?? null,
            ],
            'occurred_at' => $now,
        ]);

        $this->audit->record(
            $actorUserId,
            'workflow.effect.reversed',
            'workflow_effect',
            (int) $effect->id,
            after: [
                'case_id' => (int) $effect->case_id,
                'effect_id' => (int) $effect->id,
                'effect_type' => (string) $effect->effect_type,
                'reversal_of_id' => $effect->reversal_of_id !== null ? (int) $effect->reversal_of_id : null,
                'reason' => $effect->payload_json['reversal_reason'] ?? null,
                'effective_on' => $effect->payload_json['effective_on'] ?? null,
            ],
        );
        $this->outbox->record(
            eventType: 'workflow.effect.reversed.v1',
            aggregateType: (string) $effect->aggregate_type,
            aggregateId: (string) $effect->aggregate_id,
            aggregateVersion: (int) $effect->effect_seq,
            payload: [
                'case_id' => (int) $effect->case_id,
                'effect_id' => (int) $effect->id,
                'effect_type' => (string) $effect->effect_type,
                'reversal_of_id' => $effect->reversal_of_id !== null ? (int) $effect->reversal_of_id : null,
                'status' => EffectStatus::REVERSED->value,
            ],
        );

        return EffectResult::reversed();
    }

    /**
     * Retry a FAILED effect. Terminal effects are a no-op. Returns null when
     * the retry budget is exhausted and escalation was flagged.
     */
    public function retry(int $effectId, WorkflowPrincipal $principal, ?string $reason = null): EffectResult
    {
        return DB::transaction(function () use ($effectId, $principal, $reason): EffectResult {
            $effect = $this->lockCaseThenEffect($effectId);

            $this->authorizeEffect($principal);

            if ($effect->status === EffectStatus::APPLIED || $effect->status === EffectStatus::REVERSED) {
                return $effect->status === EffectStatus::APPLIED ? EffectResult::applied() : EffectResult::reversed();
            }

            if ($effect->status !== EffectStatus::FAILED) {
                throw new ConflictException('Only a failed effect can be retried.', [
                    'reason' => 'EFFECT_NOT_RETRYABLE',
                    'effect_id' => $effect->id,
                    'status' => $effect->status->value,
                ]);
            }

            if ($effect->attempts >= self::MAX_ATTEMPTS) {
                $effect->forceFill(['requires_escalation' => true])->save();

                throw new ConflictException('The effect has exhausted its retry budget.', [
                    'reason' => 'EFFECT_RETRY_EXHAUSTED',
                    'effect_id' => $effect->id,
                    'attempts' => $effect->attempts,
                ]);
            }

            $this->audit($principal, $effect, 'workflow.effect.retry_requested', $reason);

            return $this->executeLocked($effect);
        });
    }

    private function lockCaseThenEffect(int $effectId): Effect
    {
        $reference = Effect::query()->whereKey($effectId)->firstOrFail(['id', 'case_id']);
        $caseId = (int) $reference->case_id;
        CaseModel::query()->whereKey($caseId)->lockForUpdate()->firstOrFail();
        $effect = Effect::query()->whereKey($effectId)->lockForUpdate()->firstOrFail();

        if ((int) $effect->case_id !== $caseId) {
            throw new ConflictException('The effect case changed; retry the command.', [
                'reason' => 'EFFECT_CASE_CHANGED',
                'effect_id' => $effectId,
            ]);
        }

        return $effect;
    }

    private function authorizeEffect(WorkflowPrincipal $principal): void
    {
        if (! $principal->can('workflow.case.admin')) {
            throw NotFoundException::forResource();
        }
    }

    private function audit(WorkflowPrincipal $principal, Effect $effect, string $action, ?string $reason = null): void
    {
        $this->audit->record(
            actorUserId: $principal->userId,
            action: $action,
            aggregateType: 'effect',
            aggregateId: (string) $effect->id,
            metadata: [
                'case_id' => $effect->case_id,
                'effect_id' => $effect->id,
                'attempts' => $effect->attempts,
                'reason' => $reason,
            ],
        );
    }
}
