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
    public static function dayStart(string $utcDate): string
    {
        return $utcDate.' 00:00:00';
    }

    public static function nextDayStart(string $utcDate): string
    {
        return CarbonImmutable::parse($utcDate, 'UTC')->addDay()->toDateString().' 00:00:00';
    }

    /**
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * @param  Builder<TModel>  $query
     * @return Builder<TModel>
     */
    public static function whereActiveOn(Builder $query, string $utcDate): Builder
    {
        return $query
            ->where('valid_from', '<', self::nextDayStart($utcDate))
            ->where(static fn (Builder $validity): Builder => $validity
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>=', self::nextDayStart($utcDate)));
    }

    public static function isActiveOn(string $validFrom, ?string $validTo, string $utcDate): bool
    {
        $fromDate = substr($validFrom, 0, 10);
        $toDate = $validTo === null ? null : substr($validTo, 0, 10);

        return $fromDate <= $utcDate
            && ($toDate === null || $utcDate < $toDate);
    }

    /**
     * A role expiry is a calendar date whose first invalid day is the stored
     * date. Legacy TIMESTAMP values are interpreted by their UTC date; the
     * date shadow cutover will replace this storage without changing runtime
     * semantics.
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * @param  Builder<TModel>  $query
     * @return Builder<TModel>
     */
    public static function whereRoleActiveOn(
        Builder $query,
        string $utcDate,
        string $expiresAtColumn = 'expires_at',
    ): Builder {
        return $query->where(static fn (Builder $expiry): Builder => $expiry
            ->whereNull($expiresAtColumn)
            ->orWhere($expiresAtColumn, '>=', self::nextDayStart($utcDate)));
    }

    public static function isRoleActiveOn(mixed $expiresAt, string $utcDate): bool
    {
        if ($expiresAt === null) {
            return true;
        }

        $expiryDate = $expiresAt instanceof \DateTimeInterface
            ? $expiresAt->format('Y-m-d')
            : substr((string) $expiresAt, 0, 10);

        return $expiryDate > $utcDate;
    }
}
