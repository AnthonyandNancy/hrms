<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Shared\Exceptions\ConflictException;
use Closure;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;

/**
 * Process-wide serialization for IAM catalog publications and page mutations.
 *
 * The cache lock covers first publication (where no revision row exists yet)
 * and is re-entrant so PageAdminService::sync can call the shared command
 * publish path without acquiring a second lock.
 */
final class CatalogPublicationLock
{
    public const KEY = 'iam:catalog-publication';

    private int $depth = 0;

    public function run(Closure $callback): mixed
    {
        if ($this->depth > 0) {
            $this->depth++;

            try {
                return $callback();
            } finally {
                $this->depth--;
            }
        }

        $lock = Cache::lock(
            self::KEY,
            max(1, (int) config('iam.catalog.lock_ttl_seconds', 60)),
        );

        try {
            return $lock->block(
                max(0, (int) config('iam.catalog.lock_wait_seconds', 10)),
                function () use ($callback): mixed {
                    $this->depth = 1;

                    try {
                        return $callback();
                    } finally {
                        $this->depth = 0;
                    }
                },
            );
        } catch (LockTimeoutException $exception) {
            throw new ConflictException(
                'The IAM catalog is being published; retry shortly.',
                ['reason' => 'CATALOG_PUBLICATION_BUSY'],
                $exception,
            );
        }
    }
}
