<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use Carbon\CarbonImmutable;
use DateTimeZone;
use InvalidArgumentException;

/**
 * Pure company-local recurrence policy. Stored instants stay UTC; the original
 * civil date and time remain the anchor so short months never move later
 * occurrences permanently.
 */
final class ReportSchedulePolicy
{
    /** @var list<string> */
    public const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY'];

    /**
     * @return array{anchor_local_date: string, anchor_local_time: string}
     */
    public function capture(CarbonImmutable $nowUtc, string $timezone): array
    {
        $local = $nowUtc->setTimezone(new DateTimeZone($timezone));

        return [
            'anchor_local_date' => $local->format('Y-m-d'),
            'anchor_local_time' => $local->format('H:i:s'),
        ];
    }

    public function nextAfter(
        string $anchorDate,
        string $anchorTime,
        string $frequency,
        CarbonImmutable $afterUtc,
        string $timezone,
    ): CarbonImmutable {
        $afterUtc = $afterUtc->utc();

        for ($period = 1; $period <= 20000; $period++) {
            $candidate = $this->occurrence($anchorDate, $anchorTime, $frequency, $period, $timezone);

            if ($candidate->greaterThan($afterUtc)) {
                return $candidate;
            }
        }

        throw new InvalidArgumentException('The subscription anchor is too far in the past to calculate a future occurrence.');
    }

    /**
     * @return array{skipped: list<CarbonImmutable>, due: CarbonImmutable|null, next: CarbonImmutable}
     */
    public function dueWindow(
        string $anchorDate,
        string $anchorTime,
        string $frequency,
        CarbonImmutable $cursorUtc,
        CarbonImmutable $nowUtc,
        string $timezone,
    ): array {
        $nowUtc = $nowUtc->utc();
        $cursorUtc = $cursorUtc->utc();
        $next = $cursorUtc;
        $due = [];

        for ($step = 0; $step <= 20000 && ! $next->greaterThan($nowUtc); $step++) {
            $due[] = $next;
            $next = $this->nextAfter($anchorDate, $anchorTime, $frequency, $next, $timezone);
        }

        $latest = $due === [] ? null : $due[array_key_last($due)];
        array_pop($due);

        return ['skipped' => $due, 'due' => $latest, 'next' => $next];
    }

    public function periodKey(string $plannedLocalDate, string $frequency): string
    {
        $date = CarbonImmutable::createFromFormat('!Y-m-d', $plannedLocalDate);

        return match ($frequency) {
            'DAILY' => $date->format('Y-m-d'),
            'WEEKLY' => $date->format('o-\WW'),
            'MONTHLY' => $date->format('Y-m'),
            'QUARTERLY' => sprintf('%04d-Q%d', $date->year, intdiv($date->month - 1, 3) + 1),
            default => throw new InvalidArgumentException("Unsupported report frequency {$frequency}."),
        };
    }

    private function occurrence(
        string $anchorDate,
        string $anchorTime,
        string $frequency,
        int $period,
        string $timezone,
    ): CarbonImmutable {
        if (! in_array($frequency, self::FREQUENCIES, true)) {
            throw new InvalidArgumentException("Unsupported report frequency {$frequency}.");
        }

        $anchor = CarbonImmutable::createFromFormat('!Y-m-d', $anchorDate, new DateTimeZone($timezone));
        $date = match ($frequency) {
            'DAILY' => $anchor->addDays($period),
            'WEEKLY' => $anchor->addWeeks($period),
            'MONTHLY' => $anchor->addMonthsNoOverflow($period),
            'QUARTERLY' => $anchor->addMonthsNoOverflow($period * 3),
        };
        [$hour, $minute, $second] = array_map('intval', explode(':', $anchorTime));

        return $date->setTime($hour, $minute, $second)->utc();
    }
}
