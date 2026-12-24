<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Console;

use App\Modules\Reporting\Jobs\RunReportSubscriptionJob;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Modules\Reporting\Services\ReportSubscriptionService;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Turn every due subscription into exactly one occurrence and enqueue its run.
 * The schedule advances here, inside the same transaction that creates the
 * occurrence, so a crashed worker cannot strand the subscription.
 */
final class RunDueSubscriptionsCommand extends Command
{
    protected $signature = 'reporting:subscriptions:run-due {--limit=100}';

    protected $description = 'Create due report subscription occurrences and queue their execution';

    public function handle(
        ReportSubscriptionService $subscriptions,
        CompanyBusinessDate $businessDates,
        Clock $clock,
    ): int {
        $limit = max(1, (int) $this->option('limit'));
        $now = $clock->now();
        $asOf = $businessDates->today()->value();
        $dispatched = 0;

        $due = ReportSubscription::query()
            ->where('active', true)
            ->whereNotNull('next_run_at')
            ->where('next_run_at', '<=', $now)
            ->orderBy('id')
            ->limit($limit)
            ->get();

        foreach ($due as $candidate) {
            $executionId = DB::transaction(function () use ($candidate, $now, $asOf, $subscriptions): ?int {
                /** @var ReportSubscription|null $subscription */
                $subscription = ReportSubscription::query()
                    ->whereKey((int) $candidate->id)
                    ->lockForUpdate()
                    ->first();

                if ($subscription === null || ! (bool) $subscription->active) {
                    return null;
                }

                $nextRunAt = $subscription->getAttribute('next_run_at');

                if (! $nextRunAt instanceof CarbonImmutable || $nextRunAt->greaterThan($now)) {
                    return null;
                }

                $scheduledFor = $nextRunAt;

                /** @var ReportSubscriptionExecution $execution */
                $execution = ReportSubscriptionExecution::query()->firstOrCreate(
                    [
                        'subscription_id' => (int) $subscription->id,
                        'scheduled_for' => $scheduledFor,
                    ],
                    [
                        'recipient_user_id' => (int) $subscription->recipient_user_id,
                        'definition_code' => (string) $subscription->definition_code,
                        'as_of' => $asOf,
                        'filters_json' => (array) ($subscription->filters_json ?? []),
                        'status' => ReportSubscriptionExecution::STATUS_QUEUED,
                        'attempts' => 0,
                    ],
                );

                $subscription->forceFill([
                    'next_run_at' => $subscriptions->advanceNextRunAt(
                        $scheduledFor,
                        (string) $subscription->frequency,
                        $now,
                    ),
                ])->save();

                return (int) $execution->id;
            });

            if ($executionId === null) {
                continue;
            }

            RunReportSubscriptionJob::dispatch($executionId)->afterCommit();
            $dispatched++;
        }

        // A worker that died holding a lease must not hide the occurrence
        // forever; re-dispatch the same job, which re-claims an expired lease.
        $stale = ReportSubscriptionExecution::query()
            ->where('status', ReportSubscriptionExecution::STATUS_RUNNING)
            ->whereNotNull('lease_expires_at')
            ->where('lease_expires_at', '<', $now)
            ->orderBy('id')
            ->limit(max(0, $limit - $dispatched))
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        foreach ($stale as $executionId) {
            RunReportSubscriptionJob::dispatch($executionId)->afterCommit();
            $dispatched++;
        }

        $this->info(sprintf('Dispatched %d subscription execution(s).', $dispatched));

        return self::SUCCESS;
    }
}
