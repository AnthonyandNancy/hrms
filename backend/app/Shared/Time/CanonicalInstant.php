<?php

declare(strict_types=1);

namespace App\Shared\Time;

use App\Shared\Exceptions\ValidationException;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use DateTimeInterface;

/**
 * Canonical API instant values must carry an explicit UTC offset or Z.
 *
 * Stored model values may be DateTimeInterface instances; those are already
 * parsed by Eloquent and are normalized to UTC without reinterpreting them.
 */
final class CanonicalInstant
{
    private const PATTERN = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/D';

    public static function isValid(mixed $value): bool
    {
        if (! is_string($value) || preg_match(self::PATTERN, $value) !== 1) {
            return false;
        }

        $normalized = str_ends_with($value, 'Z')
            ? substr($value, 0, -1).'+00:00'
            : $value;
        $format = str_contains($normalized, '.')
            ? '!Y-m-d\\TH:i:s.uP'
            : '!Y-m-d\\TH:i:sP';
        $parsed = DateTimeImmutable::createFromFormat($format, $normalized);
        $errors = DateTimeImmutable::getLastErrors();

        return $parsed !== false
            && ($errors === false || ($errors['warning_count'] === 0 && $errors['error_count'] === 0));
    }

    public static function parse(mixed $value, string $field): CarbonImmutable
    {
        if ($value instanceof DateTimeInterface) {
            return CarbonImmutable::instance($value)->utc();
        }

        if (! self::isValid($value)) {
            throw new ValidationException([
                $field => ['The '.$field.' field must be an RFC3339 instant with an explicit UTC offset or Z.'],
            ]);
        }

        return CarbonImmutable::parse((string) $value)->utc();
    }
}
