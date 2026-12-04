<?php

declare(strict_types=1);

use App\Modules\IAM\Console\Commands\SyncCatalogCommand;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PageAdminService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Tests\Support\MySql84\RoleLockBarrier;

require __DIR__.'/../../../vendor/autoload.php';

$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$payload = json_decode((string) file_get_contents($argv[1]), true, 512, JSON_THROW_ON_ERROR);
$barrier = (string) $payload['barrier'];
$slot = (string) $payload['slot'];
$hold = $payload['hold'] ?? null;
$sharedCache = (bool) ($payload['shared_cache'] ?? false);
$connection = DB::connection();
$connectionId = (int) $connection->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
$cacheConnectionId = null;

if ($sharedCache) {
    config()->set([
        'database.connections.catalog_test_cache' => config('database.connections.mysql'),
        'cache.default' => 'database',
        'cache.stores.database.connection' => 'catalog_test_cache',
        'cache.stores.database.lock_connection' => 'catalog_test_cache',
        'iam.catalog.lock_ttl_seconds' => $payload['ttl'] ?? 30,
    ]);
    $cacheConnectionId = (int) DB::connection('catalog_test_cache')->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
}

RoleLockBarrier::announce($barrier, $slot.'.ready', [
    'connection_id' => $connectionId,
    'cache_connection_id' => $cacheConnectionId,
]);

$paused = false;
DB::listen(static function (QueryExecuted $query) use ($barrier, $slot, $hold, $sharedCache, &$paused): void {
    $sql = strtolower($query->sql);
    $guard = str_contains($sql, 'from '.chr(96).'iam_catalog_publication_guard'.chr(96)) && str_contains($sql, 'for update');
    $revision = str_contains($sql, 'from '.chr(96).'iam_catalog_revisions'.chr(96)) && str_contains($sql, 'for update');

    if ($sharedCache && $guard) {
        RoleLockBarrier::announce($barrier, $slot.'.guard', ['acquired' => true]);
    }

    if ($paused || ! (($hold === 'revision' && $revision) || ($hold === 'guard' && $guard))) {
        return;
    }

    $paused = true;
    RoleLockBarrier::announce($barrier, $slot.'.locked', ['table' => $guard ? 'iam_catalog_publication_guard' : 'iam_catalog_revisions']);
    RoleLockBarrier::waitFor($barrier, $slot.'.release', 40.0);
});

$expected = (int) $payload['expected'];
$reason = (string) $payload['reason'];

try {
    $result = match ($payload['action']) {
        'publish' => $app->make(SyncCatalogCommand::class)->publish($expected, $reason),
        'rollback' => $app->make(CatalogPublicationLock::class)->run(
            fn () => DB::transaction(function () use ($app, $expected, $reason, $payload, $barrier, $slot): never {
                $published = $app->make(PageAdminService::class)->sync($reason, false, (int) $payload['actor_id'], $expected);
                RoleLockBarrier::announce($barrier, $slot.'.locked', ['version' => $published['catalog_version']]);
                RoleLockBarrier::waitFor($barrier, $slot.'.release', 40.0);

                throw new LogicException('Synthetic catalog transaction rollback');
            }),
        ),
    };

    RoleLockBarrier::announce($barrier, $slot.'.result', $result);
} catch (Throwable $exception) {
    RoleLockBarrier::announce($barrier, $slot.'.result', [
        'status' => $exception instanceof LogicException && $exception->getMessage() === 'Synthetic catalog transaction rollback'
            ? 'rolled_back'
            : 'error',
        'error' => $exception->getMessage(),
        'class' => $exception::class,
    ]);
}
