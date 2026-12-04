<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\IamCatalogPublicationGuard;
use App\Shared\Exceptions\ConflictException;
use Closure;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * The cache lease bounds contention. The guard row serializes revision writers
 * until their database transaction ends, including across cache lease owners.
 */
final class CatalogPublicationLock
{
    public const KEY = 'iam:catalog-publication';

    /** @var array<int, string> */
    private array $executionByConnection = [];

    public function run(Closure $callback): mixed
    {
        $fiber = \Fiber::getCurrent();
        $execution = $fiber === null ? 'main' : 'fiber:'.spl_object_id($fiber);
        $connection = DB::connection();
        $connectionId = spl_object_id($connection);
        $activeExecution = $this->executionByConnection[$connectionId] ?? null;

        if ($activeExecution === $execution) {
            return $callback();
        }

        if ($activeExecution !== null) {
            throw new ConflictException(
                'The IAM catalog is being published; retry shortly.',
                ['reason' => 'CATALOG_PUBLICATION_BUSY'],
            );
        }

        $this->executionByConnection[$connectionId] = $execution;

        try {
            $lock = Cache::lock(
                self::KEY,
                max(1, (int) config('iam.catalog.lock_ttl_seconds', 60)),
            );

            return $lock->block(
                max(0, (int) config('iam.catalog.lock_wait_seconds', 10)),
                $callback,
            );
        } catch (LockTimeoutException $exception) {
            throw new ConflictException(
                'The IAM catalog is being published; retry shortly.',
                ['reason' => 'CATALOG_PUBLICATION_BUSY'],
                $exception,
            );
        } finally {
            unset($this->executionByConnection[$connectionId]);
        }
    }

    public function lockRevisionWriter(): void
    {
        $connection = DB::connection();
        if ($connection->transactionLevel() === 0) {
            throw new LogicException('IAM catalog publication requires an active write transaction.');
        }

        $guard = IamCatalogPublicationGuard::on($connection->getName())
            ->whereKey(1)
            ->lockForUpdate()
            ->first();

        if ($guard === null) {
            throw new ConflictException(
                'The IAM catalog publication guard is unavailable.',
                ['reason' => 'CATALOG_PUBLICATION_UNAVAILABLE'],
            );
        }
    }
}
