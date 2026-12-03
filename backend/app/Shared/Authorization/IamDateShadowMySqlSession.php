<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use Illuminate\Database\Connection;
use PDO;
use Throwable;

/** @internal IAM DATE shadow preflight/backfill connection guard. */
final class IamDateShadowMySqlSession
{
    /** @return array{driver: string, database: string, session_time_zone: ?string, transaction_isolation: ?string} */
    public static function details(Connection $connection, ?PDO $pdo = null): array
    {
        $driver = $connection->getDriverName();
        $details = [
            'driver' => $driver,
            'database' => basename(str_replace('\\', '/', (string) $connection->getDatabaseName())),
            'session_time_zone' => null,
            'transaction_isolation' => null,
        ];

        if ($driver !== 'mysql') {
            return $details;
        }

        try {
            $statement = ($pdo ?? $connection->getPdo())->query(
                'SELECT @@session.time_zone AS session_time_zone, @@session.transaction_isolation AS transaction_isolation',
            );
            $row = $statement === false ? false : $statement->fetch(PDO::FETCH_OBJ);
            $details['session_time_zone'] = is_object($row) && isset($row->session_time_zone)
                ? (string) $row->session_time_zone
                : null;
            $details['transaction_isolation'] = is_object($row) && isset($row->transaction_isolation)
                ? (string) $row->transaction_isolation
                : null;
        } catch (Throwable) {
            $details['session_time_zone'] = 'UNREADABLE';
            $details['transaction_isolation'] = 'UNREADABLE';
        }

        return $details;
    }

    /** @param array<string, mixed> $details
     * @return array{table: string, reason_code: string, count: int}|null
     */
    public static function blocker(array $details): ?array
    {
        if (($details['driver'] ?? null) !== 'mysql') {
            return null;
        }

        $timeZone = $details['session_time_zone'] ?? null;
        $isolation = $details['transaction_isolation'] ?? null;

        if (! is_string($timeZone) || ! is_string($isolation) || $timeZone === 'UNREADABLE' || $isolation === 'UNREADABLE') {
            return ['table' => 'session', 'reason_code' => 'MYSQL_SESSION_UNREADABLE', 'count' => 1];
        }
        if (! in_array(strtoupper($timeZone), ['+00:00', 'UTC'], true)) {
            return ['table' => 'session', 'reason_code' => 'MYSQL_SESSION_NOT_UTC', 'count' => 1];
        }
        if (strtoupper($isolation) !== 'REPEATABLE-READ') {
            return ['table' => 'session', 'reason_code' => 'MYSQL_SESSION_NOT_REPEATABLE_READ', 'count' => 1];
        }

        return null;
    }

    /** @return PDO|array{table: string, reason_code: string, count: int}|null Null denotes the synthetic non-MySQL path. */
    public static function prepare(Connection $connection): PDO|array|null
    {
        if ($connection->getDriverName() !== 'mysql') {
            return null;
        }

        try {
            if ($connection->transactionLevel() > 0) {
                return ['table' => 'session', 'reason_code' => 'MYSQL_TRANSACTION_ALREADY_ACTIVE', 'count' => 1];
            }
            $pdo = $connection->getPdo();
            if (! $pdo instanceof PDO) {
                return self::unreadable();
            }
            if ($pdo->inTransaction()) {
                return ['table' => 'session', 'reason_code' => 'MYSQL_TRANSACTION_ALREADY_ACTIVE', 'count' => 1];
            }

            $blocker = self::blocker(self::details($connection, $pdo));
            if ($blocker !== null) {
                return $blocker;
            }
            if ($pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ') === false) {
                return self::unreadable();
            }

            return $pdo;
        } catch (Throwable) {
            return self::unreadable();
        }
    }

    /** @return array{table: string, reason_code: string, count: int} */
    public static function unreadable(): array
    {
        return ['table' => 'session', 'reason_code' => 'MYSQL_SESSION_UNREADABLE', 'count' => 1];
    }

    /** @return array{table: string, reason_code: string, count: int}|null */
    public static function transactionContextBlocker(Connection $connection, ?PDO $expectedPdo): ?array
    {
        if ($connection->getDriverName() !== 'mysql') {
            return null;
        }

        if (! $expectedPdo instanceof PDO || $connection->transactionLevel() !== 1
            || $connection->getPdo() !== $expectedPdo
            || ! $expectedPdo->inTransaction()) {
            return ['table' => 'session', 'reason_code' => 'MYSQL_TRANSACTION_CONTEXT_UNVERIFIED', 'count' => 1];
        }

        return null;
    }
}
