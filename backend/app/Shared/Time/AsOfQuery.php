<?php

declare(strict_types=1);

namespace App\Shared\Time;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;

/**
 * Centralises the temporal predicates used by effective-dated read models.
 * Business code must not hand-roll whereDate() comparisons.
 */
final class AsOfQuery
{
    /**
     * @param  Builder<*>  $query
     * @return Builder<*>
     */
    public static function whereValidOn(Builder $query, BusinessDate|string $on, string $fromColumn = 'valid_from', string $toColumn = 'valid_to'): Builder
    {
        $date = $on instanceof BusinessDate ? $on->value() : BusinessDate::from($on)->value();

        return $query
            ->where(function (Builder $builder) use ($fromColumn, $toColumn, $date): void {
                $builder->where($fromColumn, '<=', $date)
                    ->where($toColumn, '>', $date);
            });
    }

    /**
     * Exclude rows that were archived on the supplied company business date.
     *
     * Archive history lives in `employment_archive_periods` as append-only
     * half-open intervals: `archived_from <= $on AND (archived_to IS NULL OR
     * archived_to > $on)`. Restoring closes an interval, so a past `as_of` can
     * still observe that the employment was archived on that day.
     */
    public static function whereNotArchivedOn(
        QueryBuilder $query,
        BusinessDate|string $on,
        string $employmentColumn = 'employments.id',
        string $archiveTable = 'employment_archive_periods',
    ): QueryBuilder {
        $date = $on instanceof BusinessDate ? $on->value() : BusinessDate::from($on)->value();

        return $query->whereNotExists(function (QueryBuilder $sub) use ($date, $employmentColumn, $archiveTable): void {
            $sub->selectRaw('1')
                ->from($archiveTable.' as archive_periods')
                ->whereColumn('archive_periods.employment_id', $employmentColumn)
                ->where('archive_periods.archived_from', '<=', $date)
                ->where(function (QueryBuilder $inner) use ($date): void {
                    $inner->whereNull('archive_periods.archived_to')
                        ->orWhere('archive_periods.archived_to', '>', $date);
                });
        });
    }

    /**
     * Filter to rows that the system knew at the supplied UTC instant. A row
     * superseded exactly at known_at is no longer known (half-open).
     *
     * @param  Builder<*>  $query
     * @return Builder<*>
     */
    public static function whereKnownAt(Builder $query, CarbonImmutable $knownAt, string $recordedColumn = 'recorded_at', string $supersededColumn = 'superseded_at'): Builder
    {
        $timestamp = $knownAt->utc()->format('Y-m-d H:i:s.u');

        return $query
            ->where($recordedColumn, '<=', $timestamp)
            ->where(function (Builder $builder) use ($supersededColumn, $timestamp): void {
                $builder->whereNull($supersededColumn)
                    ->orWhere($supersededColumn, '>', $timestamp);
            });
    }
}
