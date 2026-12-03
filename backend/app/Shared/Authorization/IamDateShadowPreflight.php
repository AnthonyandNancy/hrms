<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use App\Shared\Time\BusinessDate;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Read-only inventory for the additive IAM DATE shadow columns.
 *
 * The preflight returns aggregate, non-PII output for operators while keeping
 * the source row identity internal for the explicit-manifest backfill service.
 * It never writes source TIMESTAMP or shadow DATE values.
 */
final class IamDateShadowPreflight
{
    private const SHADOW_COLUMNS = [
        'user_roles' => ['valid_from_date', 'valid_to_date'],
        'authority_bindings' => ['valid_from_date', 'valid_to_date'],
        'roles' => ['expires_at_date'],
    ];

    private const OPEN_END_SENTINEL = '2038-01-19 03:14:06';

    public function __construct(private readonly LegacyBindingDateMapper $mapper) {}

    public function run(): IamDateShadowPreflightResult
    {
        $connection = DB::connection();
        $pdo = IamDateShadowMySqlSession::prepare($connection);
        if (is_array($pdo)) {
            return $this->transactionBlocked($connection, $pdo);
        }

        $startingLevel = $connection->transactionLevel();
        $startedTransaction = false;
        try {
            return $connection->transaction(function (Connection $transaction) use ($pdo, &$startedTransaction): IamDateShadowPreflightResult {
                $startedTransaction = true;
                $contextBlocker = IamDateShadowMySqlSession::transactionContextBlocker($transaction, $pdo);
                if ($contextBlocker !== null) {
                    return $this->transactionBlocked($transaction, $contextBlocker);
                }
                $session = IamDateShadowMySqlSession::details($transaction, $pdo);
                $sessionBlocker = IamDateShadowMySqlSession::blocker($session);
                if ($sessionBlocker !== null) {
                    return $this->transactionBlocked($transaction, $sessionBlocker);
                }

                return $this->inspect($transaction, $pdo);
            }, 3);
        } catch (Throwable) {
            if ($startedTransaction && $connection->transactionLevel() > $startingLevel) {
                $connection->rollBack($startingLevel);
            }

            return $this->transactionBlocked($connection, IamDateShadowMySqlSession::unreadable());
        }
    }

    /** @param array{table: string, reason_code: string, count: int} $blocker */
    private function transactionBlocked(Connection $connection, array $blocker): IamDateShadowPreflightResult
    {
        return $this->result([], [
            'driver' => $connection->getDriverName(),
            'database' => basename(str_replace('\\', '/', (string) $connection->getDatabaseName())),
            'session_time_zone' => null,
            'transaction_isolation' => null,
            'schema_ready' => false,
            'shadow_columns' => [],
            'source_ranges' => [],
            'row_counts' => ['user_roles' => 0, 'authority_bindings' => 0, 'roles' => 0],
            'disposition_counts' => [],
            'normalized_collision_count' => 0,
        ], [$blocker], IamDateShadowPreflightResult::STATUS_BLOCKED);
    }

    private function inspect(Connection $connection, ?\PDO $pdo): IamDateShadowPreflightResult
    {
        $session = IamDateShadowMySqlSession::details($connection, $pdo);
        $sessionBlocker = IamDateShadowMySqlSession::blocker($session);
        if ($sessionBlocker !== null) {
            return $this->result(
                rows: [],
                report: [
                    ...$session,
                    'schema_ready' => false,
                    'shadow_columns' => [],
                    'source_ranges' => [],
                    'row_counts' => ['user_roles' => 0, 'authority_bindings' => 0, 'roles' => 0],
                    'disposition_counts' => [],
                    'normalized_collision_count' => 0,
                ],
                blockers: [$sessionBlocker],
                status: IamDateShadowPreflightResult::STATUS_BLOCKED,
            );
        }

        $schemaState = $this->shadowSchemaState($connection);
        if (in_array(false, $schemaState, true)) {
            $missing = array_keys(array_filter($schemaState, static fn (bool $exists): bool => ! $exists));

            return $this->result(
                rows: [],
                report: [
                    ...$session,
                    'schema_ready' => false,
                    'shadow_columns' => $schemaState,
                    'source_ranges' => [],
                    'row_counts' => ['user_roles' => 0, 'authority_bindings' => 0, 'roles' => 0],
                    'disposition_counts' => [],
                    'normalized_collision_count' => 0,
                ],
                blockers: [[
                    'table' => 'schema',
                    'reason_code' => 'MISSING_SHADOW_COLUMNS',
                    'count' => count($missing),
                ]],
                status: IamDateShadowPreflightResult::STATUS_BLOCKED,
            );
        }

        $rows = [];
        $dispositions = [];
        $blockers = [];
        $sourceRanges = [];
        $rowCounts = [];

        $userRoles = $connection->table('user_roles')->orderBy('id')->get();
        $rowCounts['user_roles'] = $userRoles->count();
        $sourceRanges['user_roles'] = $this->range(
            $userRoles->pluck('valid_from')->all(),
            $userRoles->pluck('valid_to')->all(),
        );
        foreach ($userRoles as $source) {
            $source = (array) $source;
            $mapping = $this->mapRange($source);
            $rows[] = $this->rangeRow('user_roles', 'id', $source, $mapping);
            $this->recordDisposition($dispositions, 'user_roles', $mapping['reason_code']);
            if (! $mapping['mapped']) {
                $this->recordDisposition($blockers, 'user_roles', $mapping['reason_code']);
            }
        }

        $authorityBindings = $connection->table('authority_bindings')->orderBy('id')->get();
        $rowCounts['authority_bindings'] = $authorityBindings->count();
        $sourceRanges['authority_bindings'] = $this->range(
            $authorityBindings->pluck('valid_from')->all(),
            $authorityBindings->pluck('valid_to')->all(),
        );
        foreach ($authorityBindings as $source) {
            $source = (array) $source;
            $mapping = $this->mapRange($source);
            $rows[] = $this->rangeRow('authority_bindings', 'id', $source, $mapping);
            $this->recordDisposition($dispositions, 'authority_bindings', $mapping['reason_code']);
            if (! $mapping['mapped']) {
                $this->recordDisposition($blockers, 'authority_bindings', $mapping['reason_code']);
            }
        }

        $roles = $connection->table('roles')->orderBy('code')->get();
        $rowCounts['roles'] = $roles->count();
        $sourceRanges['roles'] = $this->range($roles->pluck('expires_at')->all(), []);
        foreach ($roles as $source) {
            $source = (array) $source;
            $mapping = $this->mapRoleExpiry($source);
            $rows[] = [
                'table' => 'roles',
                'key_column' => 'code',
                'source_key' => (string) $source['code'],
                'source_hash' => IamDateShadowManifestEntry::sourceHash('roles', $source),
                'mapped' => $mapping['mapped'],
                'reason_code' => $mapping['reason_code'],
                'valid_from_date' => null,
                'valid_to_date' => null,
                'expires_at_date' => $mapping['expires_at_date'],
            ];
            $this->recordDisposition($dispositions, 'roles', $mapping['reason_code']);
            if (! $mapping['mapped']) {
                $this->recordDisposition($blockers, 'roles', $mapping['reason_code']);
            }
        }

        $collisionCount = $this->recordNormalizedCollisions($rows, $blockers);
        ksort($dispositions);
        ksort($sourceRanges);

        return $this->result(
            rows: $rows,
            report: [
                ...$session,
                'schema_ready' => true,
                'shadow_columns' => $schemaState,
                'source_ranges' => $sourceRanges,
                'row_counts' => $rowCounts,
                'disposition_counts' => $dispositions,
                'normalized_collision_count' => $collisionCount,
            ],
            blockers: $this->normalizeBlockers($blockers),
            status: $blockers === []
                ? IamDateShadowPreflightResult::STATUS_READY
                : IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED,
        );
    }

    /**
     * @param  array<string, mixed>  $source
     * @return array{mapped: bool, reason_code: string, valid_from_date: ?string, valid_to_date: ?string}
     */
    private function mapRange(array $source): array
    {
        $legacyFrom = isset($source['valid_from']) ? (string) $source['valid_from'] : null;
        $legacyTo = isset($source['valid_to']) ? (string) $source['valid_to'] : null;
        $sourceNull = $source['valid_to'] === null;
        if ($legacyTo === self::OPEN_END_SENTINEL && ! $sourceNull) {
            return $this->reviewRange(LegacyBindingDateMapper::REASON_SENTINEL_UNPROVEN);
        }

        $fromDate = $legacyFrom === null ? null : $this->datePart($legacyFrom);
        $toDate = $legacyTo === null ? null : $this->datePart($legacyTo);

        if ($legacyFrom === null || $fromDate === null) {
            return $this->reviewRange(LegacyBindingDateMapper::REASON_INVALID_START);
        }
        if ($legacyTo !== null && $toDate === null) {
            return $this->reviewRange(LegacyBindingDateMapper::REASON_INVALID_END);
        }

        try {
            $checkFrom = BusinessDate::from($fromDate)->addDays(-1)->value();
            $checkThrough = $toDate === null
                ? BusinessDate::from($fromDate)->addDays(31)->value()
                : BusinessDate::from($toDate)->addDays(1)->value();
        } catch (Throwable) {
            return $this->reviewRange(LegacyBindingDateMapper::REASON_INVALID_CHECK_WINDOW);
        }

        $mapping = $this->mapper->map(
            $legacyFrom,
            $legacyTo,
            $sourceNull,
            $checkFrom,
            $checkThrough,
            LegacyBindingDateMapper::SEMANTICS_CURRENT_RUNTIME,
        );

        if ($mapping->status !== LegacyDateMappingStatus::MAPPED || $mapping->range === null) {
            return $this->reviewRange($mapping->reasonCode);
        }

        return [
            'mapped' => true,
            'reason_code' => $mapping->reasonCode,
            'valid_from_date' => $mapping->range->validFrom,
            'valid_to_date' => $mapping->range->validTo,
        ];
    }

    /**
     * @param  array<string, mixed>  $source
     * @return array{mapped: bool, reason_code: string, expires_at_date: ?string}
     */
    private function mapRoleExpiry(array $source): array
    {
        $expiresAt = $source['expires_at'] === null ? null : (string) $source['expires_at'];

        if ($expiresAt === null) {
            return ['mapped' => true, 'reason_code' => 'MAPPED_OPEN_END', 'expires_at_date' => null];
        }
        if ($expiresAt === self::OPEN_END_SENTINEL) {
            return ['mapped' => false, 'reason_code' => 'SENTINEL_WITHOUT_NULL_PROVENANCE', 'expires_at_date' => null];
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $expiresAt) !== 1
            || $this->datePart($expiresAt) === null) {
            return ['mapped' => false, 'reason_code' => 'INVALID_ROLE_EXPIRY_TIMESTAMP', 'expires_at_date' => null];
        }
        if (substr($expiresAt, 11) !== '00:00:00') {
            return ['mapped' => false, 'reason_code' => 'ROLE_EXPIRY_NON_MIDNIGHT_REQUIRES_APPROVAL', 'expires_at_date' => null];
        }

        return [
            'mapped' => true,
            'reason_code' => 'MAPPED_ROLE_EXPIRY_DATE',
            'expires_at_date' => substr($expiresAt, 0, 10),
        ];
    }

    /**
     * @param  array<string, mixed>  $source
     * @param  array{mapped: bool, reason_code: string, valid_from_date: ?string, valid_to_date: ?string}  $mapping
     * @return array<string, mixed>
     */
    private function rangeRow(string $table, string $keyColumn, array $source, array $mapping): array
    {
        return [
            'table' => $table,
            'key_column' => $keyColumn,
            'source_key' => (string) $source[$keyColumn],
            'source_hash' => IamDateShadowManifestEntry::sourceHash($table, $source),
            'mapped' => $mapping['mapped'],
            'reason_code' => $mapping['reason_code'],
            'valid_from_date' => $mapping['valid_from_date'],
            'valid_to_date' => $mapping['valid_to_date'],
            'expires_at_date' => null,
            'identity' => $this->normalizedIdentity($table, $source, $mapping),
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  array<string, int>  $blockers
     */
    private function recordNormalizedCollisions(array $rows, array &$blockers): int
    {
        $seen = [];
        $collisions = 0;

        foreach ($rows as $row) {
            if (! (bool) ($row['mapped'] ?? false) || ! isset($row['identity'])) {
                continue;
            }

            $identity = (string) $row['identity'];
            if (isset($seen[$identity])) {
                $collisions++;
                $this->recordDisposition($blockers, (string) $row['table'], 'NORMALIZED_UNIQUE_KEY_COLLISION');
            } else {
                $seen[$identity] = true;
            }
        }

        return $collisions;
    }

    /**
     * @param  array<string, mixed>  $source
     * @param  array{mapped: bool, reason_code: string, valid_from_date: ?string, valid_to_date: ?string}  $mapping
     */
    private function normalizedIdentity(string $table, array $source, array $mapping): ?string
    {
        if (! $mapping['mapped']) {
            return null;
        }

        if ($table === 'user_roles') {
            return implode('|', [
                (string) $source['user_id'],
                (string) $source['role_code'],
                (string) $source['auth_version'],
                (string) $source['binding_key'],
                (string) $mapping['valid_from_date'],
                $mapping['valid_to_date'] ?? 'NULL',
            ]);
        }

        if ($table === 'authority_bindings') {
            return implode('|', [
                (string) $source['principal_id'],
                (string) $source['capability_code'],
                (string) $source['anchor_type'],
                (string) $source['anchor_key'],
                (string) $source['auth_version'],
                (string) $source['source_binding_key'],
                (string) $mapping['valid_from_date'],
            ]);
        }

        return null;
    }

    /** @return array<string, bool> */
    private function shadowSchemaState(Connection $connection): array
    {
        $state = [];
        foreach (self::SHADOW_COLUMNS as $table => $columns) {
            foreach ($columns as $column) {
                $state[$table.'.'.$column] = $connection->getSchemaBuilder()->hasTable($table)
                    && $connection->getSchemaBuilder()->hasColumn($table, $column);
            }
        }

        return $state;
    }

    /**
     * @param  list<mixed>  $from
     * @param  list<mixed>  $to
     * @return array{from: string|null, to: string|null}
     */
    private function range(array $from, array $to): array
    {
        $from = array_values(array_filter(array_map(
            static fn (mixed $value): ?string => $value === null ? null : (string) $value,
            $from,
        ), static fn (?string $value): bool => $value !== null));
        $to = array_values(array_filter(array_map(
            static fn (mixed $value): ?string => $value === null ? null : (string) $value,
            $to,
        ), static fn (?string $value): bool => $value !== null));

        return [
            'from' => $from === [] ? null : min($from),
            'to' => $to === [] ? null : max($to),
        ];
    }

    private function datePart(string $timestamp): ?string
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $timestamp) !== 1) {
            return null;
        }

        $date = substr($timestamp, 0, 10);

        return BusinessDate::tryFrom($date) === null ? null : $date;
    }

    /** @return array{mapped: false, reason_code: string, valid_from_date: null, valid_to_date: null} */
    private function reviewRange(string $reasonCode): array
    {
        return [
            'mapped' => false,
            'reason_code' => $reasonCode,
            'valid_from_date' => null,
            'valid_to_date' => null,
        ];
    }

    /** @param array<string, int> $counts */
    private function recordDisposition(array &$counts, string $table, string $reasonCode): void
    {
        $key = $table.'|'.$reasonCode;
        $counts[$key] = ($counts[$key] ?? 0) + 1;
    }

    /**
     * @param  array<string, int>  $blockers
     * @return list<array{table: string, reason_code: string, count: int}>
     */
    private function normalizeBlockers(array $blockers): array
    {
        $rows = [];
        foreach ($blockers as $key => $count) {
            [$table, $reasonCode] = explode('|', $key, 2);
            $rows[] = ['table' => $table, 'reason_code' => $reasonCode, 'count' => $count];
        }
        usort($rows, static fn (array $left, array $right): int => [$left['table'], $left['reason_code']] <=> [$right['table'], $right['reason_code']]);

        return $rows;
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  array<string, mixed>  $report
     * @param  list<array{table: string, reason_code: string, count: int}>  $blockers
     */
    private function result(
        array $rows,
        array $report,
        array $blockers,
        string $status,
    ): IamDateShadowPreflightResult {
        $report['status'] = $status;
        $report['blocker_count'] = array_sum(array_column($blockers, 'count'));
        $report['blockers'] = $blockers;

        return new IamDateShadowPreflightResult($status, $rows, $report, $blockers);
    }
}
