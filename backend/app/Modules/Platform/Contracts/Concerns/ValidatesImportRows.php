<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts\Concerns;

use App\Modules\Platform\Contracts\ImportRowException;

/**
 * Shared strict scalar parsing for domain import handlers. Template values are
 * untrusted strings: dates are ISO-only and money is converted to integer
 * minor units without a float ever entering the calculation.
 */
trait ValidatesImportRows
{
    /**
     * @param  array<string, string>  $row
     */
    protected function requiredString(array $row, string $key, string $label, int $max = 0): string
    {
        $value = trim((string) ($row[$key] ?? ''));

        if ($value === '') {
            throw new ImportRowException('REQUIRED_FIELD', $key, "{$label}为必填项。");
        }

        if ($max > 0 && mb_strlen($value) > $max) {
            throw new ImportRowException('FIELD_TOO_LONG', $key, "{$label}不能超过 {$max} 个字符。");
        }

        return $value;
    }

    /**
     * @param  array<string, string>  $row
     */
    protected function optionalString(array $row, string $key, string $label, int $max = 0): ?string
    {
        $value = trim((string) ($row[$key] ?? ''));

        if ($value === '') {
            return null;
        }

        if ($max > 0 && mb_strlen($value) > $max) {
            throw new ImportRowException('FIELD_TOO_LONG', $key, "{$label}不能超过 {$max} 个字符。");
        }

        return $value;
    }

    /**
     * @param  array<string, string>  $row
     */
    protected function requiredDate(array $row, string $key, string $label): string
    {
        $value = $this->requiredString($row, $key, $label);

        if (! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $matches)
            || ! checkdate((int) $matches[2], (int) $matches[3], (int) $matches[1])) {
            throw new ImportRowException('INVALID_DATE', $key, "{$label}必须是有效日期（YYYY-MM-DD）。");
        }

        return $value;
    }

    /**
     * @param  array<string, string>  $row
     */
    protected function optionalDate(array $row, string $key, string $label): ?string
    {
        if (trim((string) ($row[$key] ?? '')) === '') {
            return null;
        }

        return $this->requiredDate($row, $key, $label);
    }

    /**
     * @param  array<string, string>  $row
     * @param  list<string>  $allowed
     */
    protected function requiredEnum(array $row, string $key, string $label, array $allowed): string
    {
        $value = strtoupper($this->requiredString($row, $key, $label));

        if (! in_array($value, $allowed, true)) {
            throw new ImportRowException('INVALID_ENUM', $key, "{$label}必须是以下值之一：".implode('、', $allowed).'。');
        }

        return $value;
    }

    /**
     * @param  array<string, string>  $row
     * @param  list<string>  $allowed
     */
    protected function optionalEnum(array $row, string $key, string $label, array $allowed): ?string
    {
        if (trim((string) ($row[$key] ?? '')) === '') {
            return null;
        }

        return $this->requiredEnum($row, $key, $label, $allowed);
    }

    /**
     * @param  array<string, string>  $row
     */
    protected function optionalInteger(array $row, string $key, string $label, int $min = 0, ?int $max = null): ?int
    {
        $value = trim((string) ($row[$key] ?? ''));

        if ($value === '') {
            return null;
        }

        if (! preg_match('/^\d+$/', $value)) {
            throw new ImportRowException('INVALID_INTEGER', $key, "{$label}必须是非负整数。");
        }

        $number = (int) $value;

        if ($number < $min || ($max !== null && $number > $max)) {
            throw new ImportRowException('OUT_OF_RANGE', $key, "{$label}超出允许范围。");
        }

        return $number;
    }

    /**
     * Convert a decimal string with at most two fractional digits into integer
     * minor units. No float operation is used.
     *
     * @param  array<string, string>  $row
     */
    protected function optionalMoneyMinor(array $row, string $key, string $label): ?int
    {
        $value = str_replace([',', ' '], '', trim((string) ($row[$key] ?? '')));

        if ($value === '') {
            return null;
        }

        if (! preg_match('/^(\d{1,15})(?:\.(\d{1,2}))?$/', $value, $matches)) {
            throw new ImportRowException('INVALID_MONEY', $key, "{$label}必须是最多两位小数的非负金额。");
        }

        $whole = (int) $matches[1];
        $fraction = str_pad($matches[2] ?? '0', 2, '0');

        if ($whole > intdiv(PHP_INT_MAX, 100)) {
            throw new ImportRowException('OUT_OF_RANGE', $key, "{$label}超出允许范围。");
        }

        return ($whole * 100) + (int) $fraction;
    }

    /**
     * @param  array<string, string>  $row
     */
    protected function optionalBoolean(array $row, string $key, string $label): bool
    {
        $value = mb_strtoupper(trim((string) ($row[$key] ?? '')));

        if ($value === '') {
            return false;
        }

        if (in_array($value, ['是', 'Y', 'YES', 'TRUE', '1'], true)) {
            return true;
        }

        if (in_array($value, ['否', 'N', 'NO', 'FALSE', '0'], true)) {
            return false;
        }

        throw new ImportRowException('INVALID_BOOLEAN', $key, "{$label}必须是“是”或“否”。");
    }
}
