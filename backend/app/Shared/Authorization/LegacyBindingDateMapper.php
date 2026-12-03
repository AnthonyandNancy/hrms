<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Shared\Time\BusinessDate;
use DateTimeImmutable;
use DateTimeZone;

final class LegacyBindingDateMapper
{
    public const REASON_MAPPED_FINITE = 'MAPPED_FINITE_RANGE';

    public const REASON_MAPPED_PROVEN_NULL = 'MAPPED_PROVEN_NULL_END';

    public const REASON_MISSING_START = 'NULL_START';

    public const REASON_INVALID_START = 'INVALID_START_TIMESTAMP';

    public const REASON_INVERTED_END = 'INVERTED_END';

    public const REASON_INVALID_END = 'INVALID_END_TIMESTAMP';

    public const REASON_NULL_END_UNPROVEN = 'NULL_END_UNPROVEN';

    public const REASON_SENTINEL_UNPROVEN = 'SENTINEL_WITHOUT_NULL_PROVENANCE';

    public const REASON_INVALID_CHECK_WINDOW = 'INVALID_CHECK_WINDOW';

    public const REASON_CHECK_WINDOW_TOO_WIDE = 'CHECK_WINDOW_OVER_366_DAYS';

    public const REASON_EMPTY_RANGE = 'EMPTY_TARGET_RANGE';

    public const REASON_RANGE_UNREPRESENTABLE = 'TARGET_RANGE_UNREPRESENTABLE';

    public const REASON_ACTIVE_DAYS_MISMATCH = 'ACTIVE_DAY_SET_MISMATCH';

    public const SEMANTICS_LEGACY_TIMESTAMP_OVERLAP = 'LEGACY_TIMESTAMP_OVERLAP';

    public const SEMANTICS_CURRENT_RUNTIME = 'CURRENT_RUNTIME';

    private const OPEN_END_SENTINEL = '2038-01-19 03:14:06';

    private const MAX_CHECK_WINDOW_DAYS = 366;

    public function map(
        ?string $legacyValidFrom,
        ?string $legacyValidTo,
        bool $sourceValidToIsNull,
        string $utcCheckFrom,
        string $utcCheckThrough,
        string $semantics = self::SEMANTICS_LEGACY_TIMESTAMP_OVERLAP,
    ): LegacyBindingDateMappingResult {
        $checkFrom = BusinessDate::tryFrom($utcCheckFrom);
        $checkThrough = BusinessDate::tryFrom($utcCheckThrough);

        if (! in_array($semantics, [self::SEMANTICS_LEGACY_TIMESTAMP_OVERLAP, self::SEMANTICS_CURRENT_RUNTIME], true)) {
            return $this->review(self::REASON_INVALID_CHECK_WINDOW);
        }

        if ($checkFrom === null || $checkThrough === null || $checkFrom->compareTo($checkThrough) > 0) {
            return $this->review(self::REASON_INVALID_CHECK_WINDOW);
        }

        $windowDays = (int) $checkFrom->parse($checkFrom->value())->diffInDays($checkThrough->parse($checkThrough->value()));

        if ($windowDays > self::MAX_CHECK_WINDOW_DAYS) {
            return $this->review(self::REASON_CHECK_WINDOW_TOO_WIDE);
        }

        if ($legacyValidFrom === null) {
            return $this->review(self::REASON_MISSING_START);
        }

        if ($legacyValidTo === null && ! $sourceValidToIsNull) {
            return $this->review(self::REASON_NULL_END_UNPROVEN);
        }

        if ($legacyValidTo !== null && $legacyValidTo === self::OPEN_END_SENTINEL && ! $sourceValidToIsNull) {
            return $this->review(self::REASON_SENTINEL_UNPROVEN);
        }

        $hasProvenNullEnd = $sourceValidToIsNull
            && ($legacyValidTo === null || $legacyValidTo === self::OPEN_END_SENTINEL);

        $start = $this->parseLegacyTimestamp($legacyValidFrom);

        if ($start === null) {
            return $this->review(self::REASON_INVALID_START);
        }

        $end = $legacyValidTo === null ? null : $this->parseLegacyTimestamp($legacyValidTo);

        if ($legacyValidTo !== null && $end === null) {
            return $this->review(self::REASON_INVALID_END);
        }

        if ($end !== null && $start > $end) {
            return $this->review(self::REASON_INVERTED_END);
        }

        if ($end !== null && $start === $end) {
            $startDay = substr($start, 0, 10);
            $endDay = substr($end, 0, 10);

            if ($startDay === $endDay) {
                if ($start === $startDay.' 00:00:00') {
                    return $this->review(self::REASON_EMPTY_RANGE);
                }

                if ($startDay === '9999-12-31') {
                    return $this->review(self::REASON_RANGE_UNREPRESENTABLE);
                }

                $candidate = new BindingDateRange($startDay, BusinessDate::from($startDay)->addDays(1)->value());

                return $this->verifyCandidate(
                    $candidate,
                    $start,
                    $end,
                    $utcCheckFrom,
                    $utcCheckThrough,
                    self::REASON_MAPPED_FINITE,
                    semantics: $semantics,
                );
            }
        }

        $validFromDate = substr($start, 0, 10);
        $validToDate = null;

        if ($end !== null && ! $hasProvenNullEnd) {
            $endDate = substr($end, 0, 10);
            $validToDate = $end === $endDate.' 00:00:00'
                ? $endDate
                : ($endDate === '9999-12-31' ? null : BusinessDate::from($endDate)->addDays(1)->value());

            if ($validToDate === null && $endDate === '9999-12-31') {
                return $this->review(self::REASON_RANGE_UNREPRESENTABLE);
            }

            if ($validFromDate >= $validToDate) {
                return $this->review(self::REASON_EMPTY_RANGE);
            }
        }

        $candidate = new BindingDateRange($validFromDate, $validToDate);
        $reasonCode = $hasProvenNullEnd
            ? self::REASON_MAPPED_PROVEN_NULL
            : self::REASON_MAPPED_FINITE;

        return $this->verifyCandidate(
            $candidate,
            $start,
            $semantics === self::SEMANTICS_CURRENT_RUNTIME
                ? $end
                : ($hasProvenNullEnd ? null : $end),
            $utcCheckFrom,
            $utcCheckThrough,
            $reasonCode,
            $end,
            $semantics,
        );
    }

    private function verifyCandidate(
        BindingDateRange $candidate,
        string $legacyValidFrom,
        ?string $legacyValidTo,
        string $utcCheckFrom,
        string $utcCheckThrough,
        string $mappedReasonCode,
        ?string $legacyProjectionEnd = null,
        string $semantics = self::SEMANTICS_LEGACY_TIMESTAMP_OVERLAP,
    ): LegacyBindingDateMappingResult {
        $date = $utcCheckFrom;

        while (true) {
            $legacyIsActive = $semantics === self::SEMANTICS_CURRENT_RUNTIME
                ? BindingValidity::isActiveOn($legacyValidFrom, $legacyValidTo, $date)
                : $this->legacyInstantIsActiveOn(
                    $legacyValidFrom,
                    $legacyProjectionEnd ?? $legacyValidTo ?? $utcCheckThrough.' 23:59:59',
                    $date,
                );
            $candidateIsActive = $candidate->includesUtcDate($date);

            if ($legacyIsActive !== $candidateIsActive) {
                return $this->review(self::REASON_ACTIVE_DAYS_MISMATCH);
            }

            if ($date === $utcCheckThrough) {
                break;
            }

            $date = BusinessDate::from($date)->addDays(1)->value();
        }

        return new LegacyBindingDateMappingResult(LegacyDateMappingStatus::MAPPED, $candidate, $mappedReasonCode);
    }

    private function legacyInstantIsActiveOn(string $validFrom, string $validTo, string $date): bool
    {
        return $validFrom < BindingValidity::nextDayStart($date)
            && $validTo > BindingValidity::dayStart($date);
    }

    private function parseLegacyTimestamp(string $timestamp): ?string
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $timestamp) !== 1) {
            return null;
        }

        $date = substr($timestamp, 0, 10);

        if (BusinessDate::tryFrom($date) === null) {
            return null;
        }

        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $timestamp, new DateTimeZone('UTC'));

        if ($parsed === false || $parsed->format('Y-m-d H:i:s') !== $timestamp) {
            return null;
        }

        return $timestamp;
    }

    private function review(string $reasonCode): LegacyBindingDateMappingResult
    {
        return new LegacyBindingDateMappingResult(LegacyDateMappingStatus::REVIEW_REQUIRED, null, $reasonCode);
    }
}
