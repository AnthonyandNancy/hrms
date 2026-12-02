<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * The single validity predicate for authority bindings. Bindings are written
 * with UTC day-boundary instants and evaluated against a UTC date, so the
 * window is half-open over the whole day: [dayStart, nextDayStart).
 *
 * A null valid_to is unbounded. A grant whose valid_to is exactly today
 * 00:00:00 is not effective today.
 */
final class BindingValidity
{
    public static function dayStart(string $businessDate): string
    {
        return $businessDate.' 00:00:00';
    }

    public static function nextDayStart(string $businessDate): string
    {
        return CarbonImmutable::parse($businessDate, 'UTC')->addDay()->toDateString().' 00:00:00';
    }

    /**
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * @param  Builder<TModel>  $query
     * @return Builder<TModel>
     */
    public static function whereActiveOn(Builder $query, string $businessDate): Builder
    {
        return $query
            ->where('valid_from', '<', self::nextDayStart($businessDate))
            ->where(static fn (Builder $validity): Builder => $validity
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>', self::dayStart($businessDate)));
    }

    public static function isActiveOn(string $validFrom, ?string $validTo, string $businessDate): bool
    {
        $fromDate = substr($validFrom, 0, 10);
        $toDate = $validTo === null ? null : substr($validTo, 0, 10);

        return $fromDate <= $businessDate
            && ($toDate === null || $businessDate < $toDate);
    }
}
