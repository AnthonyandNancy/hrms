<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Reporting\Contracts\ReportSubscriptionNotifier;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionAttempt;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Claims one occurrence attempt, freezes the subscription configuration that is
 * effective at that boundary, and records report and inbox outcomes separately.
 */
final class ReportSubscriptionRunner
{
    private const LEASE_SECONDS = 150;

    private const MAX_AUTO_ATTEMPTS = 3;

    private const MAX_NOTIFICATION_ATTEMPTS = 3;

    public function __construct(
        private readonly ReportService $reports,
        private readonly ReportSubscriptionService $subscriptions,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly ReportSubscriptionNotifier $notifier,
        private readonly ReportSubscriptionExecutionPolicy $policy,
        private readonly Clock $clock,
    ) {}

    public function run(int $executionId): void
    {
        $claim = $this->claim($executionId);

        if ($claim === null) {
            return;
        }

        if ($claim['notify_only']) {
            $this->notify($executionId);

            return;
        }

        if ($this->execute($executionId, $claim)) {
            $this->notify($executionId);
        }
    }

    /**
     * @return array{attempt_id: int, token: string, notify_only: bool, authorized: bool, recipient_user_id: int, as_of: string, definition_code: string, filters: array<string, mixed>}|null
     */
    private function claim(int $executionId): ?array
    {
        return DB::transaction(function () use ($executionId): ?array {
            $execution = ReportSubscriptionExecution::query()
                ->whereKey($executionId)
                ->lockForUpdate()
                ->first();

            if ($execution === null || (string) $execution->status === ReportSubscriptionExecution::STATUS_CANCELLED) {
                return null;
            }

            $now = $this->clock->now();

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_COMPLETED) {
                if ((string) $execution->notification_state === 'CREATED') {
                    return null;
                }

                $successful = ReportSubscriptionAttempt::query()
                    ->where('execution_id', $executionId)
                    ->where('status', ReportSubscriptionAttempt::STATUS_COMPLETED)
                    ->orderByDesc('attempt_no')
                    ->first();

                if ($successful === null) {
                    return null;
                }

                return [
                    'attempt_id' => (int) $successful->id,
                    'token' => '',
                    'notify_only' => true,
                    'authorized' => true,
                    'recipient_user_id' => (int) $successful->recipient_user_id,
                    'as_of' => (string) $execution->planned_business_date,
                    'definition_code' => (string) $successful->definition_code,
                    'filters' => (array) $successful->filters_json,
                ];
            }

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_FAILED) {
                return null;
            }

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_WAITING_RETRY
                && $execution->next_attempt_at instanceof CarbonImmutable
                && $execution->next_attempt_at->isFuture()) {
                return null;
            }

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_RUNNING) {
                if ($execution->lease_expires_at instanceof CarbonImmutable && $execution->lease_expires_at->isFuture()) {
                    return null;
                }

                $this->failExpiredLease($execution, $now);

                return null;
            }

            $subscription = ReportSubscription::query()
                ->whereKey((int) $execution->subscription_id)
                ->lockForUpdate()
                ->first();

            if ($subscription === null
                || ! (bool) $subscription->active
                || (int) $subscription->schedule_revision !== (int) $execution->schedule_revision) {
                $execution->forceFill([
                    'status' => ReportSubscriptionExecution::STATUS_CANCELLED,
                    'completed_at' => $now,
                ])->save();

                return null;
            }

            $attemptNo = (int) ReportSubscriptionAttempt::query()
                ->where('execution_id', $executionId)
                ->max('attempt_no') + 1;
            $trigger = match (true) {
                $execution->status === ReportSubscriptionExecution::STATUS_WAITING_RETRY => ReportSubscriptionAttempt::TRIGGER_AUTO_RETRY,
                $attemptNo > 1 => ReportSubscriptionAttempt::TRIGGER_MANUAL_RETRY,
                default => ReportSubscriptionAttempt::TRIGGER_INITIAL,
            };
            $definition = $this->reports->definition((string) $subscription->definition_code);
            $token = Str::random(64);
            $plannedDate = $execution->planned_business_date instanceof \Carbon\CarbonInterface
                ? $execution->planned_business_date->format('Y-m-d')
                : substr((string) ($execution->planned_business_date ?? $execution->as_of), 0, 10);
            $filters = (array) ($subscription->filters_json ?? []);
            $recipientUserId = (int) $subscription->recipient_user_id;
            $definitionCode = (string) $definition['code'];
            $authorized = $this->subscriptions->recipientAuthorizedForStoredSubscription($subscription);

            /** @var ReportSubscriptionAttempt $attempt */
            $attempt = ReportSubscriptionAttempt::query()->create([
                'execution_id' => $executionId,
                'attempt_no' => $attemptNo,
                'trigger' => $trigger,
                'config_revision' => (int) $subscription->config_revision,
                'recipient_user_id' => $recipientUserId,
                'definition_code' => $definitionCode,
                'definition_version' => isset($definition['catalog_version']) ? (int) $definition['catalog_version'] : null,
                'as_of' => $plannedDate,
                'filters_json' => $filters,
                'status' => ReportSubscriptionAttempt::STATUS_RUNNING,
                'worker_token' => $token,
                'lease_expires_at' => $now->addSeconds(self::LEASE_SECONDS),
                'started_at' => $now,
            ]);

            $execution->forceFill([
                'status' => ReportSubscriptionExecution::STATUS_RUNNING,
                'config_revision' => (int) $subscription->config_revision,
                'recipient_user_id' => $recipientUserId,
                'definition_code' => $definitionCode,
                'as_of' => $plannedDate,
                'filters_json' => $filters,
                'attempts' => (int) $execution->attempts + 1,
                'worker_token' => $token,
                'lease_expires_at' => $now->addSeconds(self::LEASE_SECONDS),
                'next_attempt_at' => null,
                'failure_class' => null,
                'failure_reason' => null,
                'started_at' => $execution->started_at ?? $now,
            ])->save();

            return [
                'attempt_id' => (int) $attempt->id,
                'token' => $token,
                'notify_only' => false,
                'authorized' => $authorized,
                'recipient_user_id' => $recipientUserId,
                'as_of' => $plannedDate,
                'definition_code' => $definitionCode,
                'filters' => $filters,
            ];
        });
    }

    /**
     * @param  array{attempt_id: int, token: string, notify_only: bool, authorized: bool, recipient_user_id: int, as_of: string, definition_code: string, filters: array<string, mixed>}  $claim
     */
    private function execute(int $executionId, array $claim): bool
    {
        try {
            if (! $claim['authorized']) {
                throw new AuthorizationException('RECIPIENT_NOT_AUTHORIZED');
            }

            $result = $this->reports->run(
                new ReportSubscriptionPrincipal(
                    $claim['recipient_user_id'],
                    $this->subjects->currentAuthVersion($claim['recipient_user_id']),
                ),
                $claim['definition_code'],
                $claim['as_of'],
                $claim['filters'],
            );

            DB::transaction(function () use ($executionId, $claim, $result): void {
                $attempt = ReportSubscriptionAttempt::query()->whereKey($claim['attempt_id'])->lockForUpdate()->first();
                $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->lockForUpdate()->first();

                if ($attempt === null
                    || $execution === null
                    || (string) $attempt->worker_token !== $claim['token']
                    || (string) $attempt->status !== ReportSubscriptionAttempt::STATUS_RUNNING) {
                    return;
                }

                $now = $this->clock->now();
                $empty = (int) ($result['totalRows'] ?? 0) === 0;

                $attempt->forceFill([
                    'status' => ReportSubscriptionAttempt::STATUS_COMPLETED,
                    'report_run_id' => (int) $result['runId'],
                    'completed_at' => $now,
                    'worker_token' => null,
                    'lease_expires_at' => null,
                ])->save();
                $execution->forceFill([
                    'status' => ReportSubscriptionExecution::STATUS_COMPLETED,
                    'report_run_id' => (int) $result['runId'],
                    'result_kind' => $empty
                        ? ReportSubscriptionExecution::RESULT_EMPTY
                        : ReportSubscriptionExecution::RESULT_DATA,
                    'completed_at' => $now,
                    'worker_token' => null,
                    'lease_expires_at' => null,
                    'notification_state' => 'PENDING',
                    'notification_attempts' => 0,
                    'notification_next_attempt_at' => null,
                    'failure_class' => null,
                    'failure_reason' => null,
                ])->save();
                ReportSubscription::query()
                    ->whereKey((int) $execution->subscription_id)
                    ->update(['last_run_at' => $now, 'updated_at' => $now]);
            });

            return true;
        } catch (Throwable $exception) {
            $this->markAttemptFailed($executionId, $claim, $exception);

            return false;
        }
    }

    /**
     * @param  array{attempt_id: int, token: string, notify_only: bool, authorized: bool, recipient_user_id: int, as_of: string, definition_code: string, filters: array<string, mixed>}  $claim
     */
    private function markAttemptFailed(int $executionId, array $claim, Throwable $exception): void
    {
        $class = $this->policy->classify($exception);

        DB::transaction(function () use ($executionId, $claim, $exception, $class): void {
            $attempt = ReportSubscriptionAttempt::query()->whereKey($claim['attempt_id'])->lockForUpdate()->first();
            $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->lockForUpdate()->first();

            if ($attempt === null
                || $execution === null
                || (string) $attempt->worker_token !== $claim['token']
                || (string) $attempt->status !== ReportSubscriptionAttempt::STATUS_RUNNING) {
                return;
            }

            $now = $this->clock->now();
            $reason = $this->policy->reason($exception, 'EXECUTION_FAILED');
            $attempt->forceFill([
                'status' => ReportSubscriptionAttempt::STATUS_FAILED,
                'failure_class' => $class,
                'failure_reason' => $reason,
                'completed_at' => $now,
                'worker_token' => null,
                'lease_expires_at' => null,
            ])->save();

            $this->finishFailedExecution($execution, $class, $reason, $now);
        });
    }

    private function failExpiredLease(ReportSubscriptionExecution $execution, CarbonImmutable $now): void
    {
        $attempt = ReportSubscriptionAttempt::query()
            ->where('execution_id', (int) $execution->id)
            ->where('status', ReportSubscriptionAttempt::STATUS_RUNNING)
            ->lockForUpdate()
            ->first();

        if ($attempt !== null) {
            $attempt->forceFill([
                'status' => ReportSubscriptionAttempt::STATUS_FAILED,
                'failure_class' => ReportSubscriptionExecutionPolicy::CLASS_TEMPORARY,
                'failure_reason' => 'WORKER_LEASE_EXPIRED',
                'completed_at' => $now,
                'worker_token' => null,
                'lease_expires_at' => null,
            ])->save();
        }

        $this->finishFailedExecution($execution, ReportSubscriptionExecutionPolicy::CLASS_TEMPORARY, 'WORKER_LEASE_EXPIRED', $now);
    }

    private function finishFailedExecution(
        ReportSubscriptionExecution $execution,
        string $class,
        string $reason,
        CarbonImmutable $now,
    ): void {
        $automaticAttempts = ReportSubscriptionAttempt::query()
            ->where('execution_id', (int) $execution->id)
            ->whereIn('trigger', [ReportSubscriptionAttempt::TRIGGER_INITIAL, ReportSubscriptionAttempt::TRIGGER_AUTO_RETRY])
            ->count();
        $willRetry = $class === ReportSubscriptionExecutionPolicy::CLASS_TEMPORARY
            && $automaticAttempts < self::MAX_AUTO_ATTEMPTS;

        $execution->forceFill([
            'status' => $willRetry
                ? ReportSubscriptionExecution::STATUS_WAITING_RETRY
                : ReportSubscriptionExecution::STATUS_FAILED,
            'next_attempt_at' => $willRetry
                ? $this->policy->retryAt($now, max(1, $automaticAttempts))
                : null,
            'failure_class' => $class,
            'failure_reason' => $reason,
            'completed_at' => $willRetry ? null : $now,
            'worker_token' => null,
            'lease_expires_at' => null,
        ])->save();
    }

    private function notify(int $executionId): void
    {
        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->first();

        if ($execution === null || (string) $execution->status !== ReportSubscriptionExecution::STATUS_COMPLETED) {
            return;
        }

        $attempt = ReportSubscriptionAttempt::query()
            ->where('execution_id', $executionId)
            ->where('status', ReportSubscriptionAttempt::STATUS_COMPLETED)
            ->orderByDesc('attempt_no')
            ->first();

        if ($attempt === null || (int) $execution->notification_id > 0) {
            return;
        }

        try {
            $notificationId = $this->notifier->notifyReady((int) $attempt->recipient_user_id, $executionId);

            if ($notificationId <= 0) {
                throw new \RuntimeException('NOTIFICATION_NOT_CREATED');
            }

            ReportSubscriptionExecution::query()->whereKey($executionId)->update([
                'notification_id' => $notificationId,
                'notification_state' => 'CREATED',
                'notification_next_attempt_at' => null,
                'updated_at' => $this->clock->now(),
            ]);
        } catch (Throwable) {
            DB::transaction(function () use ($executionId): void {
                $locked = ReportSubscriptionExecution::query()->whereKey($executionId)->lockForUpdate()->first();

                if ($locked === null || (int) $locked->notification_id > 0) {
                    return;
                }

                $attempts = (int) $locked->notification_attempts + 1;
                $willRetry = $attempts < self::MAX_NOTIFICATION_ATTEMPTS;
                $locked->forceFill([
                    'notification_state' => $willRetry ? 'RETRY_WAIT' : 'FAILED',
                    'notification_attempts' => $attempts,
                    'notification_next_attempt_at' => $willRetry
                        ? $this->policy->retryAt($this->clock->now(), $attempts)
                        : null,
                ])->save();
            });
        }
    }
}
