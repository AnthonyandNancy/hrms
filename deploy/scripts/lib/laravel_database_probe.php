<?php

declare(strict_types=1);

/*
 * Read-only first-install verification of Laravel's effective write PDO.
 * This is invoked only by `docker compose run --no-deps` using php-app's image.
 */
try {
    $basePath = dirname(__DIR__, 3).'/backend';
    require $basePath.'/vendor/autoload.php';

    $app = require $basePath.'/bootstrap/app.php';
    $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

    if ($app->configurationIsCached()) {
        throw new RuntimeException('cached configuration is not allowed for the database probe');
    }

    $connectionName = (string) config('database.default');
    $connectionConfig = config("database.connections.{$connectionName}");

    if (! is_array($connectionConfig)
        || ($connectionConfig['driver'] ?? null) !== 'mysql'
        || ($connectionConfig['host'] ?? null) !== 'mysql'
        || (string) ($connectionConfig['port'] ?? '') !== '3306'
        || ! is_string($connectionConfig['database'] ?? null)
        || $connectionConfig['database'] === ''
        || ($connectionConfig['url'] ?? null) !== null && $connectionConfig['url'] !== ''
        || ($connectionConfig['unix_socket'] ?? null) !== null && $connectionConfig['unix_socket'] !== '') {
        throw new RuntimeException('effective Laravel connection does not match the pinned MySQL target');
    }

    $connection = $app['db']->connection($connectionName);
    $pdo = $connection->getPdo();

    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql') {
        throw new RuntimeException('effective Laravel PDO is not MySQL');
    }

    $statement = $pdo->query('SELECT DATABASE() AS database_name, @@server_uuid AS server_uuid');
    $server = $statement->fetch(PDO::FETCH_ASSOC);
    $statement->closeCursor();

    $actualDatabase = $server['database_name'] ?? null;
    $serverUuid = $server['server_uuid'] ?? null;

    if (! is_string($actualDatabase)
        || $actualDatabase === ''
        || ! is_string($serverUuid)
        || ! preg_match('/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/', $serverUuid)) {
        throw new RuntimeException('effective Laravel PDO returned incomplete identity metadata');
    }

    printf(
        "%s\t%s\t%s\t%s\t%s\t%s\n",
        $connectionConfig['driver'],
        $connectionConfig['host'],
        $connectionConfig['port'],
        $connectionConfig['database'],
        $actualDatabase,
        $serverUuid,
    );
} catch (Throwable) {
    fwrite(STDERR, "DATABASE_PROBE_FAILED: effective Laravel write target could not be verified.\n");
    exit(1);
}
