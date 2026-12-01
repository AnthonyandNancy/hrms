<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\BusinessDate;

final readonly class BindingDateRange
{
    public function __construct(public string $validFrom, public ?string $validTo)
    {
        $from = self::parseDate($validFrom, 'valid_from');
        $to = $validTo === null ? null : self::parseDate($validTo, 'valid_to');

        if ($to !== null && $from->compareTo($to) >= 0) {
            throw new ValidationException(['valid_to' => ['The end date must be after the start date.']]);
        }
    }

    public static function fromRequest(mixed $validFrom, mixed $validTo): self
    {
        if (! is_string($validFrom)) {
            throw new ValidationException(['valid_from' => ['The start date must be a string in YYYY-MM-DD format.']]);
        }

        if ($validTo !== null && ! is_string($validTo)) {
            throw new ValidationException(['valid_to' => ['The end date must be null or a string in YYYY-MM-DD format.']]);
        }

        return new self($validFrom, $validTo);
    }

    public function includesUtcDate(string $utcDate): bool
    {
        $date = BusinessDate::from($utcDate);
        $from = BusinessDate::from($this->validFrom);
        $to = $this->validTo === null ? null : BusinessDate::from($this->validTo);

        return $date->compareTo($from) >= 0 && ($to === null || $date->isBefore($to));
    }

    public function overlaps(self $other): bool
    {
        $from = BusinessDate::from($this->validFrom);
        $otherFrom = BusinessDate::from($other->validFrom);
        $to = $this->validTo === null ? null : BusinessDate::from($this->validTo);
        $otherTo = $other->validTo === null ? null : BusinessDate::from($other->validTo);

        return ($otherTo === null || $from->isBefore($otherTo))
            && ($to === null || $otherFrom->isBefore($to));
    }

    /**
     * @return array{valid_from_date: string, valid_to_date: ?string}
     */
    public function toStorage(): array
    {
        return [
            'valid_from_date' => $this->validFrom,
            'valid_to_date' => $this->validTo,
        ];
    }

    private static function parseDate(string $date, string $field): BusinessDate
    {
        $businessDate = BusinessDate::tryFrom($date);

        if ($businessDate === null) {
            throw new ValidationException([$field => ['Dates must use a real YYYY-MM-DD calendar date.']]);
        }

        return $businessDate;
    }
}
