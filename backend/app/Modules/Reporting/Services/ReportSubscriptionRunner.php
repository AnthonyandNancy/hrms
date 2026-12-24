<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Reporting\Contracts\ReportSubscriptionNotifier;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Executes one stored occurrence. Claiming is lease-based so two workers can
 * never run the same occurrence; the report run and the execution status commit
 * together, and notification happens only after that commit.
 */
final class ReportSubscriptionRunner
{
    private const LEASE_SECONDS = 150;

    public function __construct(
        private readonly ReportService $reports,
        private readonly ReportSubscriptionService $subscriptions,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly ReportSubscriptionNotifier $notifier,
        private readonly Clock $clock,
    ) {}

    public function run(int $executionId): void
    {
        $claim = $this->claim($executionId);

        if ($claim === null) {
            return;
        }

        if ($claim['notify_only']) {
            $this->notify($executionId, $claim['recipient_user_id']);

            return;
        }

        $outcome = $this->execute($executionId, $claim['token']);

        if ($outcome === null) {
            return;
        }

        $this->notify($executionId, $outcome);
    }

    /**
     * @return array{token: string, notify_only: bool, recipient_user_id: int}|null
     */
    private function claim(int $executionId): ?array
    {
        return DB::transaction(function () use ($executionId): ?array {
            /** @var ReportSubscriptionExecution|null $execution */
            $execution = ReportSubscriptionExecution::query()
                ->whereKey($executionId)
                ->lockForUpdate()
                ->first();

            if ($execution === null) {
                return null;
            }

            $now = $this->clock->now();
            $recipientUserId = (int) $execution->recipient_user_id;

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_COMPLETED) {
                // The report succeeded but the inbox notification did not land.
                // Re-enter only the delivery step; the report is never re-run.
                return $this->hasNotification($execution)
                    ? null
                    : ['token' => '', 'notify_only' => true, 'recipient_user_id' => $recipientUserId];
            }

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_CANCELLED) {
                return null;
            }

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_RUNNING) {
                $lease = $execution->lease_expires_at;

                if ($lease instanceof CarbonImmutable && $lease->isFuture()) {
                    return null;
                }
            }

            $token = Str::random(64);

            $execution->forceFill([
                'status' => ReportSubscriptionExecution::STATUS_RUNNING,
                'attempts' => (int) $execution->attempts + 1,
                'worker_token' => $token,
                'lease_expires_at' => $now->addSeconds(self::LEASE_SECONDS),
                'failure_reason' => null,
                'started_at' => $execution->started_at ?? $now,
            ])->save();

            return ['token' => $token, 'notify_only' => false, 'recipient_user_id' => $recipientUserId];
        });
    }

    /**
     * Run the report and record the outcome. Returns the recipient to notify
     * after commit, or null when the occurrence produced nothing to deliver.
     */
    private function execute(int $executionId, string $token): ?int
    {
        try {
            return DB::transaction(function () use ($executionId, $token): ?int {
                /** @var ReportSubscriptionExecution $execution */
                $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->firstOrFail();

                /** @var ReportSubscription|null $subscription */
                $subscription = ReportSubscription::query()
                    ->whereKey((int) $execution->subscription_id)
                    ->lockForUpdate()
                    ->first();

                /** @var ReportSubscriptionExecution $locked */
                $locked = ReportSubscriptionExecution::query()
                    ->whereKey($executionId)
                    ->lockForUpdate()
                    ->firstOrFail();

                if ((string) $locked->worker_token !== $token
                    || (string) $locked->status !== ReportSubscriptionExecution::STATUS_RUNNING) {
                    return null;
                }

                $now = $this->clock->now();

                if ($subscription === null
                    || (int) $subscription->recipient_user_id !== (int) $locked->recipient_user_id) {
                    $this->finish($locked, ReportSubscriptionExecution::STATUS_CANCELLED, null, null, $now);

                    return null;
                }

                if (! (bool) $subscription->active) {
                    $this->finish($locked, ReportSubscriptionExecution::STATUS_CANCELLED, null, null, $now);

                    return null;
                }

                if (! $this->subscriptions->recipientAuthorizedForStoredSubscription($subscription)) {
                    $this->finish($locked, ReportSubscriptionExecution::STATUS_FAILED, null, 'RECIPIENT_NOT_AUTHORIZED', $now);

                    return null;
                }

                $recipientUserId = (int) $subscription->recipient_user_id;
                $result = $this->reports->run(
                    new ReportSubscriptionPrincipal(
                        $recipientUserId,
                        $this->subjects->currentAuthVersion($recipientUserId),
                    ),
                    (string) $subscription->definition_code,
                    $locked->as_of instanceof \Carbon\CarbonInterface ? $locked->as_of->format('Y-m-d') : substr((string) $locked->as_of, 0, 10),
                    (array) ($subscription->filters_json ?? []),
                );

                $subscription->forceFill(['last_run_at' => $now])->save();

                $locked->forceFill([
                    'status' => ReportSubscriptionExecution::STATUS_COMPLETED,
                    'report_run_id' => (int) $result['runId'],
                    'definition_code' => (string) $subscription->definition_code,
                    'filters_json' => (array) ($subscription->filters_json ?? []),
                    'completed_at' => $now,
                    'worker_token' => null,
                    'lease_expires_at' => null,
                    'failure_reason' => null,
                ])->save();

                return $recipientUserId;
            });
        } catch (\Throwable $exception) {
            $this->markFailed($executionId, $token, mb_substr($exception->getMessage() === '' ? 'EXECUTION_FAILED' : $exception->getMessage(), 0, 255));

            return null;
        }
    }

    private function notify(int $executionId, int $recipientUserId): void
    {
        $notificationId = $this->notifier->notifyReady($recipientUserId, $executionId);

        if ($notificationId <= 0) {
            return;
        }

        ReportSubscriptionExecution::query()
            ->whereKey($executionId)
            ->whereNull('notification_id')
            ->update([
                'notification_id' => $notificationId,
                'updated_at' => $this->clock->now(),
            ]);
    }

    private function finish(
        ReportSubscriptionExecution $execution,
        string $status,
        ?int $reportRunId,
        ?string $failureReason,
        CarbonImmutable $now,
    ): void {
        $execution->forceFill([
            'status' => $status,
            'report_run_id' => $reportRunId,
            'failure_reason' => $failureReason,
            'completed_at' => $now,
            'worker_token' => null,
            'lease_expires_at' => null,
        ])->save();
    }

    private function markFailed(int $executionId, string $token, string $message): void
    {
        DB::transaction(function () use ($executionId, $token, $message): void {
            /** @var ReportSubscriptionExecution|null $execution */
            $execution = ReportSubscriptionExecution::query()
                ->whereKey($executionId)
                ->lockForUpdate()
                ->first();

            if ($execution === null
                || (string) $execution->worker_token !== $token
                || (string) $execution->status !== ReportSubscriptionExecution::STATUS_RUNNING) {
                return;
            }

            $this->finish(
                $execution,
                ReportSubscriptionExecution::STATUS_FAILED,
                null,
                mb_substr($message === '' ? 'EXECUTION_FAILED' : $message, 0, 255),
                $this->clock->now(),
            );
        });
    }

    private function hasNotification(ReportSubscriptionExecution $execution): bool
    {
        return $execution->notification_id !== null && (int) $execution->notification_id > 0;
    }
}
