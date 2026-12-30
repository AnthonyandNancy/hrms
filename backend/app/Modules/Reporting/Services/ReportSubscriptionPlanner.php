<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Modules\Reporting\Models\ReportSubscriptionSkip;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Converts a due subscription cursor into durable business facts. Queue
 * dispatch happens only after this transaction commits and may be retried.
 */
final class ReportSubscriptionPlanner
{
    public function __construct(
        private readonly ReportSchedulePolicy $schedule,
        private readonly CompanyProfileReader $profiles,
        private readonly Clock $clock,
    ) {}

    public function planDue(int $subscriptionId): ?int
    {
        return DB::transaction(function () use ($subscriptionId): ?int {
            /** @var ReportSubscription|null $subscription */
            $subscription = ReportSubscription::query()
                ->whereKey($subscriptionId)
                ->lockForUpdate()
                ->first();
            $now = $this->clock->now();
            $cursor = $subscription?->getAttribute('next_run_at');

            if ($subscription === null
                || ! (bool) $subscription->active
                || ! $cursor instanceof CarbonImmutable
                || $cursor->greaterThan($now)) {
                return null;
            }

            $timezone = $this->profiles->current()->timezone;
            $anchor = $this->anchor($subscription, $timezone);

            if ($subscription->schedule_timezone !== null
                && (string) $subscription->schedule_timezone !== $timezone) {
                $subscription->forceFill([
                    'anchor_local_date' => $anchor['date'],
                    'anchor_local_time' => $anchor['time'],
                    'schedule_timezone' => $timezone,
                    'next_run_at' => $this->schedule->nextAfter(
                        $anchor['date'],
                        $anchor['time'],
                        (string) $subscription->frequency,
                        $now,
                        $timezone,
                    ),
                ])->save();

                return null;
            }

            $window = $this->schedule->dueWindow(
                $anchor['date'],
                $anchor['time'],
                (string) $subscription->frequency,
                $cursor,
                $now,
                $timezone,
            );

            if ($window['skipped'] !== []) {
                ReportSubscriptionSkip::query()->create([
                    'subscription_id' => (int) $subscription->id,
                    'schedule_revision' => (int) $subscription->schedule_revision,
                    'skipped_from' => $window['skipped'][0],
                    'skipped_until' => $window['skipped'][array_key_last($window['skipped'])],
                    'occurrences' => count($window['skipped']),
                    'reason' => 'SCHEDULER_WINDOW_MISSED',
                    'observed_at' => $now,
                ]);
            }

            $executionId = null;

            if ($window['due'] instanceof CarbonImmutable) {
                $plannedLocalDate = $window['due']->setTimezone(new \DateTimeZone($timezone))->format('Y-m-d');
                $execution = ReportSubscriptionExecution::query()->firstOrCreate(
                    [
                        'subscription_id' => (int) $subscription->id,
                        'scheduled_for' => $window['due'],
                    ],
                    [
                        'period_key' => $this->schedule->periodKey($plannedLocalDate, (string) $subscription->frequency),
                        'schedule_revision' => (int) $subscription->schedule_revision,
                        'config_revision' => null,
                        'recipient_user_id' => (int) $subscription->recipient_user_id,
                        'definition_code' => (string) $subscription->definition_code,
                        'as_of' => $plannedLocalDate,
                        'planned_business_date' => $plannedLocalDate,
                        'schedule_timezone' => $timezone,
                        'filters_json' => (array) ($subscription->filters_json ?? []),
                        'status' => ReportSubscriptionExecution::STATUS_QUEUED,
                        'attempts' => 0,
                        'notification_state' => 'NOT_DUE',
                    ],
                );
                $executionId = (int) $execution->id;
            }

            $subscription->forceFill([
                'anchor_local_date' => $anchor['date'],
                'anchor_local_time' => $anchor['time'],
                'schedule_timezone' => $timezone,
                'next_run_at' => $window['next'],
            ])->save();

            return $executionId;
        });
    }

    /**
     * @return array{date: string, time: string}
     */
    private function anchor(ReportSubscription $subscription, string $timezone): array
    {
        if (is_string($subscription->anchor_local_date) && is_string($subscription->anchor_local_time)) {
            return ['date' => $subscription->anchor_local_date, 'time' => $subscription->anchor_local_time];
        }

        $source = $subscription->getAttribute('next_run_at');

        if (! $source instanceof CarbonImmutable) {
            $source = $this->clock->now();
        }

        $captured = $this->schedule->capture($source, $timezone);

        return [
            'date' => $captured['anchor_local_date'],
            'time' => $captured['anchor_local_time'],
        ];
    }
}
