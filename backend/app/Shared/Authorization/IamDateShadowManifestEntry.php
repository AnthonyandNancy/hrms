<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Shared\Time\BusinessDate;
use InvalidArgumentException;

final readonly class IamDateShadowManifestEntry
{
    private const TABLES = ['user_roles', 'authority_bindings', 'roles'];

    public function __construct(
        public string $table,
        public string $sourceKey,
        public string $sourceHash,
        public ?string $validFromDate,
        public ?string $validToDate,
        public ?string $expiresAtDate,
    ) {
        if (! in_array($table, self::TABLES, true)) {
            throw new InvalidArgumentException("Unsupported IAM date shadow table: {$table}");
        }

        if ($sourceKey === '') {
            throw new InvalidArgumentException('IAM date shadow manifest source key must not be empty.');
        }

        if (preg_match('/^[a-f0-9]{64}$/', $sourceHash) !== 1) {
            throw new InvalidArgumentException('IAM date shadow manifest source hash must be a SHA-256 hex digest.');
        }

        foreach ([$validFromDate, $validToDate, $expiresAtDate] as $date) {
            if ($date !== null && BusinessDate::tryFrom($date) === null) {
                throw new InvalidArgumentException('IAM date shadow manifest target values must be calendar dates.');
            }
        }

        if (in_array($table, ['user_roles', 'authority_bindings'], true) && $validFromDate === null) {
            throw new InvalidArgumentException("{$table} manifest entries require valid_from_date.");
        }

        if ($table === 'roles' && ($validFromDate !== null || $validToDate !== null)) {
            throw new InvalidArgumentException('Role manifest entries only carry expires_at_date.');
        }
    }

    /** @param array<string, mixed> $source */
    public static function sourceHash(string $table, array $source): string
    {
        $fields = match ($table) {
            'user_roles' => ['id', 'user_id', 'role_code', 'valid_from', 'valid_to', 'auth_version', 'binding_key'],
            'authority_bindings' => [
                'id',
                'principal_id',
                'capability_code',
                'anchor_type',
                'anchor_key',
                'valid_from',
                'valid_to',
                'auth_version',
                'source_binding_key',
            ],
            'roles' => ['code', 'expires_at'],
            default => throw new InvalidArgumentException("Unsupported IAM date shadow table: {$table}"),
        };

        $normalised = [];
        foreach ($fields as $field) {
            $value = $source[$field] ?? null;
            $normalised[$field] = is_scalar($value) || $value === null ? $value : (string) $value;
        }

        return hash('sha256', json_encode(
            ['table' => $table, 'source' => $normalised],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE,
        ));
    }
}
