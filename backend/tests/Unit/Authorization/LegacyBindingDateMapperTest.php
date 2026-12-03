<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Shared\Authorization\BindingDateRange;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\LegacyBindingDateMapper;
use App\Shared\Authorization\LegacyDateMappingStatus;
use PHPUnit\Framework\TestCase;

final class LegacyBindingDateMapperTest extends TestCase
{
    public function test_non_midnight_end_that_expands_the_current_runtime_active_days_requires_review(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-12-01 00:00:00',
            '2026-12-02 09:15:00',
            false,
            '2026-11-30',
            '2026-12-03',
            LegacyBindingDateMapper::SEMANTICS_CURRENT_RUNTIME,
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_ACTIVE_DAYS_MISMATCH, $result->reasonCode);
    }

    public function test_non_midnight_timestamps_map_to_utc_calendar_days_and_match_the_old_predicate(): void
    {
        $mapper = new LegacyBindingDateMapper;

        $result = $mapper->map(
            '2026-11-24 18:45:00',
            '2026-11-26 09:15:00',
            false,
            '2026-11-23',
            '2026-11-28',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2026-11-24', 'valid_to_date' => '2026-11-27'], $result->range?->toStorage());
        $this->assertSame(LegacyBindingDateMapper::REASON_MAPPED_FINITE, $result->reasonCode);
        $this->assertLegacyActiveDaysMatch($result->range, '2026-11-24 18:45:00', '2026-11-26 09:15:00', '2026-11-23', '2026-11-28');
    }

    public function test_an_exact_midnight_end_is_excluded_from_the_candidate_range(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 07:00:00',
            '2026-11-26 00:00:00',
            false,
            '2026-11-23',
            '2026-11-27',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2026-11-24', 'valid_to_date' => '2026-11-26'], $result->range?->toStorage());
        $this->assertLegacyActiveDaysMatch($result->range, '2026-11-24 07:00:00', '2026-11-26 00:00:00', '2026-11-23', '2026-11-27');
    }

    public function test_equal_non_midnight_timestamps_preserve_the_old_active_day(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 12:00:00',
            '2026-11-24 12:00:00',
            false,
            '2026-11-23',
            '2026-11-25',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2026-11-24', 'valid_to_date' => '2026-11-25'], $result->range?->toStorage());
        $this->assertLegacyActiveDaysMatch($result->range, '2026-11-24 12:00:00', '2026-11-24 12:00:00', '2026-11-23', '2026-11-25');
    }

    public function test_equal_midnight_timestamps_require_review_instead_of_constructing_an_empty_range(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 00:00:00',
            '2026-11-24 00:00:00',
            false,
            '2026-11-23',
            '2026-11-25',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_EMPTY_RANGE, $result->reasonCode);
        $this->assertFalse(BindingValidity::isActiveOn('2026-11-24 00:00:00', '2026-11-24 00:00:00', '2026-11-24'));
        $this->assertLegacyActiveDaysMatch(null, '2026-11-24 00:00:00', '2026-11-24 00:00:00', '2026-11-23', '2026-11-25');
    }

    public function test_a_null_start_requires_review_with_a_stable_reason_code(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            null,
            '2026-11-26 00:00:00',
            false,
            '2026-11-23',
            '2026-11-28',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_MISSING_START, $result->reasonCode);
    }

    public function test_an_inverted_finite_end_requires_review_with_a_stable_reason_code(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 18:00:00',
            '2026-11-24 10:00:00',
            false,
            '2026-11-23',
            '2026-11-25',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_INVERTED_END, $result->reasonCode);
    }

    public function test_a_null_end_without_independent_null_source_evidence_requires_review(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 18:00:00',
            null,
            false,
            '2026-11-23',
            '2026-11-25',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_NULL_END_UNPROVEN, $result->reasonCode);
    }

    public function test_a_proven_null_end_maps_open_ended_only_when_old_days_match(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 18:00:00',
            null,
            true,
            '2026-11-23',
            '2026-11-27',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2026-11-24', 'valid_to_date' => null], $result->range?->toStorage());
        $this->assertSame(LegacyBindingDateMapper::REASON_MAPPED_PROVEN_NULL, $result->reasonCode);
        $this->assertLegacyActiveDaysMatch($result->range, '2026-11-24 18:00:00', null, '2026-11-23', '2026-11-27');
    }

    public function test_a_2038_sentinel_without_null_source_evidence_requires_review(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2026-11-24 18:00:00',
            '2038-01-19 03:14:06',
            false,
            '2026-11-23',
            '2026-11-27',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_SENTINEL_UNPROVEN, $result->reasonCode);
    }

    public function test_current_runtime_comparison_keeps_a_proven_finite_sentinel_end_finite(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2038-01-18 18:00:00',
            '2038-01-19 03:14:06',
            true,
            '2038-01-18',
            '2038-01-20',
            LegacyBindingDateMapper::SEMANTICS_CURRENT_RUNTIME,
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_ACTIVE_DAYS_MISMATCH, $result->reasonCode);
    }

    public function test_a_check_window_spanning_exactly_366_days_is_allowed(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2025-01-01 00:00:00',
            '2026-01-02 00:00:00',
            false,
            '2025-01-01',
            '2026-01-02',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2025-01-01', 'valid_to_date' => '2026-01-02'], $result->range?->toStorage());
        $this->assertLegacyActiveDaysMatch($result->range, '2025-01-01 00:00:00', '2026-01-02 00:00:00', '2025-01-01', '2026-01-02');
    }

    public function test_a_proven_null_source_with_2038_projection_maps_open_ended_before_cutoff(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2038-01-18 18:00:00',
            '2038-01-19 03:14:06',
            true,
            '2038-01-18',
            '2038-01-19',
        );

        $this->assertSame(LegacyDateMappingStatus::MAPPED, $result->status);
        $this->assertSame(['valid_from_date' => '2038-01-18', 'valid_to_date' => null], $result->range?->toStorage());
        $this->assertSame(LegacyBindingDateMapper::REASON_MAPPED_PROVEN_NULL, $result->reasonCode);
        $this->assertLegacyActiveDaysMatch($result->range, '2038-01-18 18:00:00', '2038-01-19 03:14:06', '2038-01-18', '2038-01-19');
    }

    public function test_a_proven_null_source_with_2038_projection_requires_review_past_cutoff(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '2038-01-18 18:00:00',
            '2038-01-19 03:14:06',
            true,
            '2038-01-18',
            '2038-01-20',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_ACTIVE_DAYS_MISMATCH, $result->reasonCode);
        $legacyActiveOn = static fn (string $date): bool => BindingValidity::nextDayStart($date) > '2038-01-18 18:00:00'
            && BindingValidity::dayStart($date) < '2038-01-19 03:14:06';
        $this->assertTrue($legacyActiveOn('2038-01-19'));
        $this->assertFalse($legacyActiveOn('2038-01-20'));
    }

    public function test_a_finite_end_on_the_last_supported_date_requires_review_when_ceil_is_unrepresentable(): void
    {
        $result = (new LegacyBindingDateMapper)->map(
            '9999-12-31 01:00:00',
            '9999-12-31 12:00:00',
            false,
            '9999-12-30',
            '9999-12-31',
        );

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $result->status);
        $this->assertNull($result->range);
        $this->assertSame(LegacyBindingDateMapper::REASON_RANGE_UNREPRESENTABLE, $result->reasonCode);
    }

    public function test_an_invalid_or_overwide_check_window_requires_review(): void
    {
        $mapper = new LegacyBindingDateMapper;

        $invalid = $mapper->map('2026-11-24 00:00:00', '2026-11-25 00:00:00', false, '2026-11-25', '2026-11-24');
        $overwide = $mapper->map('2026-11-24 00:00:00', '2026-11-25 00:00:00', false, '2025-01-01', '2026-01-03');

        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $invalid->status);
        $this->assertSame(LegacyBindingDateMapper::REASON_INVALID_CHECK_WINDOW, $invalid->reasonCode);
        $this->assertSame(LegacyDateMappingStatus::REVIEW_REQUIRED, $overwide->status);
        $this->assertSame(LegacyBindingDateMapper::REASON_CHECK_WINDOW_TOO_WIDE, $overwide->reasonCode);
    }

    private function assertLegacyActiveDaysMatch(
        ?BindingDateRange $range,
        string $legacyValidFrom,
        ?string $legacyValidTo,
        string $checkFrom,
        string $checkThrough,
    ): void {
        $date = $checkFrom;

        while (true) {
            $legacyEnd = $legacyValidTo ?? $checkThrough.' 23:59:59';
            $legacyIsActive = $legacyValidFrom < BindingValidity::nextDayStart($date)
                && $legacyEnd > BindingValidity::dayStart($date);
            $candidateIsActive = $range?->includesUtcDate($date) ?? false;

            $this->assertSame($legacyIsActive, $candidateIsActive, "Active-day mismatch for {$date}.");

            if ($date === $checkThrough) {
                break;
            }

            $date = (new \DateTimeImmutable($date, new \DateTimeZone('UTC')))->modify('+1 day')->format('Y-m-d');
        }
    }
}
