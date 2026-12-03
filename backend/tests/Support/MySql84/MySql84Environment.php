<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use PDO;
use RuntimeException;

/**
 * Fail-closed environment and connection checks for the isolated MySQL 8.4
 * acceptance stack.
 *
 * The runner must never fall back to a developer database. In particular, the
 * database name is derived from an explicit run id and the host is restricted
 * to the Compose service name on the run-scoped network.
 */
final class MySql84Environment
{
    public const RUN_ID_ENV = 'V27_MYSQL84_RUN_ID';

    public const DATABASE_ENV = 'DB_DATABASE';

    public const DATABASE_PREFIX = 'v27_iam_mysql84_test_';

    public const RUN_ID_PATTERN = '/^[a-z0-9]{16,32}$/';

    /**
     * @return array{version: string, database: string, session_time_zone: string, transaction_isolation: string, global_transaction_isolation: string, connection_id: int}
     */
    public static function assertRunnerEnvironment(): array
    {
        $runId = self::runId();
        $expectedDatabase = self::expectedDatabaseFor($runId);
        $database = self::required(self::DATABASE_ENV);

        if ($database !== $expectedDatabase) {
            throw new RuntimeException(sprintf(
                'MySQL 8.4 runner database mismatch: expected %s, got %s',
                $expectedDatabase,
                $database,
            ));
        }

        if (strcasecmp($database, 'factoryhr') === 0 || ! str_starts_with($database, self::DATABASE_PREFIX)) {
            throw new RuntimeException('MySQL 8.4 runner refused a non-run-scoped database name.');
        }

        if (self::required('DB_CONNECTION') !== 'mysql') {
            throw new RuntimeException('MySQL 8.4 runner requires DB_CONNECTION=mysql.');
        }

        if (self::required('DB_HOST') !== 'mysql') {
            throw new RuntimeException('MySQL 8.4 runner requires the isolated Compose host DB_HOST=mysql.');
        }

        if (self::required('DB_PORT') !== '3306') {
            throw new RuntimeException('MySQL 8.4 runner requires DB_PORT=3306.');
        }

        if (self::required('APP_TIMEZONE') !== 'UTC') {
            throw new RuntimeException('MySQL 8.4 runner requires APP_TIMEZONE=UTC.');
        }

        $pdo = self::connect();
        $details = self::assertCompatibleServer($pdo);
        $factoryhrSchemas = (int) $pdo->query(
            "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = 'factoryhr'",
        )->fetchColumn();

        if ($factoryhrSchemas !== 0) {
            throw new RuntimeException('MySQL 8.4 runner is connected to a server that exposes the factoryhr database.');
        }

        return $details;
    }

    public static function runId(): string
    {
        $runId = self::required(self::RUN_ID_ENV);

        if (preg_match(self::RUN_ID_PATTERN, $runId) !== 1) {
            throw new RuntimeException('V27_MYSQL84_RUN_ID must be 16-32 lowercase alphanumeric characters.');
        }

        return $runId;
    }

    public static function expectedDatabaseFor(string $runId): string
    {
        return self::DATABASE_PREFIX.$runId;
    }

    public static function connect(?string $database = null): PDO
    {
        $database ??= self::database();
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            self::required('DB_HOST'),
            self::required('DB_PORT'),
            $database,
        );

        return new PDO($dsn, self::required('DB_USERNAME'), self::required('DB_PASSWORD'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_TIMEOUT => 10,
        ]);
    }

    /**
     * @return array{version: string, database: string, session_time_zone: string, transaction_isolation: string, global_transaction_isolation: string, connection_id: int}
     */
    public static function assertCompatibleServer(PDO $pdo): array
    {
        $row = $pdo->query(
            'SELECT VERSION() AS version, DATABASE() AS database_name, '
            .'@@session.time_zone AS session_time_zone, '
            .'@@session.transaction_isolation AS transaction_isolation, '
            .'@@global.transaction_isolation AS global_transaction_isolation, '
            .'CONNECTION_ID() AS connection_id',
        )->fetch();

        if (! is_array($row)) {
            throw new RuntimeException('MySQL 8.4 runner could not read its server identity.');
        }

        $details = [
            'version' => (string) $row['version'],
            'database' => (string) $row['database_name'],
            'session_time_zone' => (string) $row['session_time_zone'],
            'transaction_isolation' => (string) $row['transaction_isolation'],
            'global_transaction_isolation' => (string) $row['global_transaction_isolation'],
            'connection_id' => (int) $row['connection_id'],
        ];

        if (preg_match('/^8\.4\.[0-9]+/', $details['version']) !== 1) {
            throw new RuntimeException(sprintf('Expected MySQL 8.4.x, got %s.', $details['version']));
        }

        if ($details['database'] !== self::database()) {
            throw new RuntimeException(sprintf(
                'Connected to unexpected database %s; expected run-scoped database %s.',
                $details['database'],
                self::database(),
            ));
        }

        if (! in_array(strtoupper($details['session_time_zone']), ['UTC', '+00:00'], true)) {
            throw new RuntimeException(sprintf(
                'Expected UTC session time zone, got %s.',
                $details['session_time_zone'],
            ));
        }

        if ($details['transaction_isolation'] !== 'REPEATABLE-READ') {
            throw new RuntimeException(sprintf(
                'Expected REPEATABLE-READ transaction isolation, got %s.',
                $details['transaction_isolation'],
            ));
        }

        if ($details['global_transaction_isolation'] !== 'REPEATABLE-READ') {
            throw new RuntimeException(sprintf(
                'Expected global REPEATABLE-READ transaction isolation, got %s.',
                $details['global_transaction_isolation'],
            ));
        }

        if ($details['connection_id'] < 1) {
            throw new RuntimeException('MySQL 8.4 runner did not receive a server connection id.');
        }

        return $details;
    }

    public static function database(): string
    {
        $runId = self::runId();
        $expected = self::expectedDatabaseFor($runId);
        $database = self::required(self::DATABASE_ENV);

        if ($database !== $expected) {
            throw new RuntimeException(sprintf(
                'Refusing to connect: DB_DATABASE=%s does not match run id %s (expected %s).',
                $database,
                $runId,
                $expected,
            ));
        }

        return $database;
    }

    public static function required(string $name): string
    {
        $value = getenv($name);

        if ($value === false || trim($value) === '') {
            throw new RuntimeException(sprintf('Required MySQL 8.4 runner environment variable %s is missing.', $name));
        }

        return $value;
    }
}
