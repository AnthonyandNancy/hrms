<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use PHPUnit\Framework\TestCase;
use Throwable;

final class MySql84ConnectionTest extends TestCase
{
    public function test_runner_has_php_84_and_required_extensions(): void
    {
        $this->assertSame('8.4', PHP_MAJOR_VERSION.'.'.PHP_MINOR_VERSION);
        $this->assertTrue(extension_loaded('pdo_mysql'), 'pdo_mysql must be loaded in the MySQL runner.');
        $this->assertTrue(extension_loaded('pdo_sqlite'), 'pdo_sqlite must be loaded in the MySQL runner.');
        $this->assertTrue(extension_loaded('pcntl'), 'pcntl must be loaded in the MySQL runner.');
    }

    public function test_runner_connects_to_mysql_84_run_scoped_database_with_utc_repeatable_read(): void
    {
        $pdo = MySql84Environment::connect();
        $details = MySql84Environment::assertCompatibleServer($pdo);

        $this->assertMatchesRegularExpression('/^8\.4\.[0-9]+/', $details['version']);
        $this->assertSame(MySql84Environment::expectedDatabaseFor(MySql84Environment::runId()), $details['database']);
        $this->assertContains(strtoupper($details['session_time_zone']), ['UTC', '+00:00']);
        $this->assertSame('REPEATABLE-READ', $details['transaction_isolation']);
        $this->assertSame('REPEATABLE-READ', $details['global_transaction_isolation']);
    }

    public function test_two_connections_share_the_database_but_observe_distinct_sessions(): void
    {
        $first = MySql84Environment::connect();
        $second = MySql84Environment::connect();

        $firstId = (int) $first->query('SELECT CONNECTION_ID()')->fetchColumn();
        $secondId = (int) $second->query('SELECT CONNECTION_ID()')->fetchColumn();

        $this->assertGreaterThan(0, $firstId);
        $this->assertGreaterThan(0, $secondId);
        $this->assertNotSame($firstId, $secondId);
        $this->assertSame(MySql84Environment::database(), (string) $first->query('SELECT DATABASE()')->fetchColumn());
        $this->assertSame(MySql84Environment::database(), (string) $second->query('SELECT DATABASE()')->fetchColumn());
    }

    public function test_two_connections_observe_repeatable_read_snapshot_and_isolated_row_visibility(): void
    {
        $first = MySql84Environment::connect();
        $second = MySql84Environment::connect();
        $table = 'v27_mysql84_connection_probe';

        try {
            $first->exec(sprintf(
                'CREATE TABLE %s (id INT NOT NULL PRIMARY KEY, marker VARCHAR(32) NOT NULL) ENGINE=InnoDB',
                $table,
            ));
            $first->exec(sprintf("INSERT INTO %s (id, marker) VALUES (1, 'initial')", $table));

            $first->beginTransaction();
            $this->assertSame(1, (int) $first->query(sprintf('SELECT COUNT(*) FROM %s', $table))->fetchColumn());

            $second->exec(sprintf("INSERT INTO %s (id, marker) VALUES (2, 'concurrent')", $table));

            $this->assertSame(
                1,
                (int) $first->query(sprintf('SELECT COUNT(*) FROM %s', $table))->fetchColumn(),
                'REPEATABLE READ must keep the first transaction snapshot stable after the second connection commits.',
            );

            $first->commit();

            $this->assertSame(2, (int) $first->query(sprintf('SELECT COUNT(*) FROM %s', $table))->fetchColumn());
        } finally {
            if ($first->inTransaction()) {
                $first->rollBack();
            }

            try {
                $second->exec(sprintf('DROP TABLE IF EXISTS %s', $table));
            } catch (Throwable) {
                // Preserve the original assertion/connection failure.
            }
        }
    }
}
