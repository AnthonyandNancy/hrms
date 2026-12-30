<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Console;

use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Reporting\Jobs\RunReportSubscriptionJob;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Modules\Reporting\Services\ReportSubscriptionPlanner;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;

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
        ReportSubscriptionPlanner $planner,
        Clock $clock,
        CompanyProfileReader $profiles,
    ): int {
        $limit = max(1, (int) $this->option('limit'));
        $now = $clock->now();
        $timezone = $profiles->current()->timezone;
        $dispatched = 0;

        $due = ReportSubscription::query()
            ->where('active', true)
            ->whereNotNull('next_run_at')
            ->where(function ($query) use ($now, $timezone): void {
                $query->where('next_run_at', '<=', $now)
                    ->orWhereNull('schedule_timezone')
                    ->orWhere('schedule_timezone', '!=', $timezone);
            })
            ->orderBy('id')
            ->limit($limit)
            ->get();

        $planned = [];

        foreach ($due as $candidate) {
            $executionId = $planner->planDue((int) $candidate->id);
            if ($executionId === null) {
                continue;
            }

            $planned[] = $executionId;
            RunReportSubscriptionJob::dispatch($executionId)->afterCommit();
            $dispatched++;
        }

        $recoverable = ReportSubscriptionExecution::query()
            ->where(function ($query) use ($now): void {
                $query->where(function ($queued) use ($now): void {
                    $queued->where('status', ReportSubscriptionExecution::STATUS_QUEUED)
                        ->where('attempts', 0)
                        ->where('updated_at', '<=', $now->subMinutes(2));
                })->orWhere(function ($retry) use ($now): void {
                    $retry->where('status', ReportSubscriptionExecution::STATUS_WAITING_RETRY)
                        ->where('next_attempt_at', '<=', $now);
                })->orWhere(function ($notification) use ($now): void {
                    $notification->where('status', ReportSubscriptionExecution::STATUS_COMPLETED)
                        ->where('notification_state', 'RETRY_WAIT')
                        ->where('notification_next_attempt_at', '<=', $now);
                });
            })
            ->when($planned !== [], static fn ($query) => $query->whereNotIn('id', $planned))
            ->orderBy('id')
            ->limit(max(0, $limit - $dispatched))
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        foreach ($recoverable as $executionId) {
            ReportSubscriptionExecution::query()->whereKey($executionId)->update([
                'next_attempt_at' => null,
                'notification_next_attempt_at' => null,
                'updated_at' => $now,
            ]);
            RunReportSubscriptionJob::dispatch($executionId)->afterCommit();
            $dispatched++;
        }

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
