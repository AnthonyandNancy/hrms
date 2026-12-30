<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\Reporting\Services\ReportSchedulePolicy;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

final class ReportSubscriptionSchedulePolicyTest extends TestCase
{
    public function test_monthly_anchor_returns_to_the_original_day_after_a_short_month(): void
    {
        $policy = new ReportSchedulePolicy;
        $january = CarbonImmutable::parse('2027-01-31T03:15:00Z');
        $february = $policy->nextAfter('2027-01-31', '11:15:00', 'MONTHLY', $january, 'Asia/Shanghai');

        $this->assertSame('2027-02-28T03:15:00+00:00', $february->toIso8601String());
        $this->assertSame(
            '2027-03-31T03:15:00+00:00',
            $policy->nextAfter('2027-01-31', '11:15:00', 'MONTHLY', $february, 'Asia/Shanghai')->toIso8601String(),
        );
    }

    public function test_quarterly_anchor_preserves_its_original_month_and_day(): void
    {
        $policy = new ReportSchedulePolicy;
        $next = $policy->nextAfter(
            '2026-11-30',
            '09:00:00',
            'QUARTERLY',
            CarbonImmutable::parse('2026-11-30T01:00:00Z'),
            'Asia/Shanghai',
        );

        $this->assertSame('2027-02-28T01:00:00+00:00', $next->toIso8601String());
    }

    public function test_dst_gap_runs_at_the_first_valid_local_instant(): void
    {
        $policy = new ReportSchedulePolicy;
        $next = $policy->nextAfter(
            '2026-03-07',
            '02:30:00',
            'DAILY',
            CarbonImmutable::parse('2026-03-07T07:30:00Z'),
            'America/New_York',
        );

        $this->assertSame('2026-03-08T07:30:00+00:00', $next->toIso8601String());
    }

    public function test_due_window_keeps_all_missed_instants_and_executes_only_the_latest(): void
    {
        $policy = new ReportSchedulePolicy;
        $window = $policy->dueWindow(
            '2027-01-01',
            '09:00:00',
            'DAILY',
            CarbonImmutable::parse('2027-01-01T01:00:00Z'),
            CarbonImmutable::parse('2027-01-04T01:00:00Z'),
            'Asia/Shanghai',
        );

        $this->assertCount(3, $window['skipped']);
        $this->assertSame('2027-01-04T01:00:00+00:00', $window['due']?->toIso8601String());
        $this->assertSame('2027-01-05T01:00:00+00:00', $window['next']->toIso8601String());
    }
}
