<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Shared\Authorization\BindingDateRange;
use App\Shared\Exceptions\ValidationException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class BindingDateRangeTest extends TestCase
{
    public function test_a_valid_iso_range_preserves_dates_and_exact_storage_keys(): void
    {
        $range = BindingDateRange::fromRequest('2026-11-24', '2026-12-01');

        $this->assertSame('2026-11-24', $range->validFrom);
        $this->assertSame('2026-12-01', $range->validTo);
        $this->assertSame([
            'valid_from_date' => '2026-11-24',
            'valid_to_date' => '2026-12-01',
        ], $range->toStorage());
    }

    public function test_a_half_open_range_includes_its_start_but_not_its_end(): void
    {
        $range = BindingDateRange::fromRequest('2026-11-24', '2026-11-25');

        $this->assertTrue($range->includesUtcDate('2026-11-24'));
        $this->assertFalse($range->includesUtcDate('2026-11-25'));
    }

    public function test_a_leap_day_range_can_cross_a_calendar_year_boundary(): void
    {
        $range = BindingDateRange::fromRequest('2024-02-29', '2025-01-01');

        $this->assertTrue($range->includesUtcDate('2024-02-29'));
        $this->assertTrue($range->includesUtcDate('2024-12-31'));
        $this->assertFalse($range->includesUtcDate('2025-01-01'));
    }

    public function test_date_semantics_do_not_depend_on_the_default_timezone(): void
    {
        $originalTimezone = date_default_timezone_get();
        date_default_timezone_set('Pacific/Kiritimati');

        try {
            $range = BindingDateRange::fromRequest('2026-11-24', '2026-11-25');

            $this->assertSame('2026-11-24', $range->validFrom);
            $this->assertTrue($range->includesUtcDate('2026-11-24'));
        } finally {
            date_default_timezone_set($originalTimezone);
        }
    }

    public function test_a_null_end_is_unbounded_and_stays_null_in_storage(): void
    {
        $range = BindingDateRange::fromRequest('2026-11-24', null);

        $this->assertSame([
            'valid_from_date' => '2026-11-24',
            'valid_to_date' => null,
        ], $range->toStorage());
        $this->assertTrue($range->includesUtcDate('9999-12-31'));
    }

    /**
     * @return array<string, array{mixed, mixed, string}>
     */
    public static function invalidRequestDates(): array
    {
        return [
            'impossible start date' => ['2026-02-30', '2026-03-01', 'valid_from'],
            'timestamp start' => ['2026-11-24T00:00:00Z', '2026-11-25', 'valid_from'],
            'RFC3339 start' => ['2026-11-24T00:00:00+08:00', '2026-11-25', 'valid_from'],
            'offset start' => ['2026-11-24+08:00', '2026-11-25', 'valid_from'],
            'whitespace start' => [' 2026-11-24', '2026-11-25', 'valid_from'],
            'non-string start' => [20261124, '2026-11-25', 'valid_from'],
            'impossible end date' => ['2026-02-28', '2026-02-30', 'valid_to'],
            'timestamp end' => ['2026-11-24', '2026-11-25T00:00:00Z', 'valid_to'],
            'offset end' => ['2026-11-24', '2026-11-25+08:00', 'valid_to'],
            'whitespace end' => ['2026-11-24', '2026-11-25 ', 'valid_to'],
            'non-string end' => ['2026-11-24', 20261125, 'valid_to'],
            'boolean end' => ['2026-11-24', false, 'valid_to'],
            'array start' => [[], '2026-11-25', 'valid_from'],
        ];
    }

    #[DataProvider('invalidRequestDates')]
    public function test_invalid_request_dates_are_rejected_with_field_details(
        mixed $validFrom,
        mixed $validTo,
        string $expectedField,
    ): void {
        try {
            BindingDateRange::fromRequest($validFrom, $validTo);
            self::fail('Invalid date inputs must be rejected.');
        } catch (ValidationException $exception) {
            $fields = $exception->details()['fields'];

            $this->assertSame([$expectedField], array_keys($fields));
            $this->assertNotEmpty($fields[$expectedField]);
            $this->assertIsString($fields[$expectedField][0]);
        }
    }

    /**
     * @return array<string, array{string, string}>
     */
    public static function invalidEndpointOrderings(): array
    {
        return [
            'equal endpoints' => ['2026-11-24', '2026-11-24'],
            'reversed endpoints' => ['2026-11-25', '2026-11-24'],
        ];
    }

    #[DataProvider('invalidEndpointOrderings')]
    public function test_end_must_be_after_start(string $validFrom, string $validTo): void
    {
        try {
            BindingDateRange::fromRequest($validFrom, $validTo);
            self::fail('The end date must be after the start date.');
        } catch (ValidationException $exception) {
            $this->assertSame(['valid_to'], array_keys($exception->details()['fields']));
        }
    }

    public function test_touching_ranges_do_not_overlap_but_ranges_sharing_a_day_do(): void
    {
        $range = BindingDateRange::fromRequest('2026-11-24', '2026-11-26');
        $touching = BindingDateRange::fromRequest('2026-11-26', '2026-11-27');
        $sharingDay = BindingDateRange::fromRequest('2026-11-25', '2026-11-27');

        $this->assertFalse($range->overlaps($touching));
        $this->assertTrue($range->overlaps($sharingDay));
    }

    public function test_the_constructor_rejects_an_invalid_start_date(): void
    {
        try {
            new BindingDateRange('2026-02-30', null);
            self::fail('An invalid start date must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertSame(['valid_from'], array_keys($exception->details()['fields']));
        }
    }
}
