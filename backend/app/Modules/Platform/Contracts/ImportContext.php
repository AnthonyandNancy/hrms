<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

use App\Shared\Auth\AuthenticatedPrincipal;

/**
 * Immutable execution context bound to the authenticated actor. Import rows
 * never accept an actor id from the file or the client.
 */
final readonly class ImportContext
{
    public function __construct(
        public AuthenticatedPrincipal $principal,
        public int $jobId,
        public string $businessDate,
        public string $scopeHash,
        public string $mode = 'create',
    ) {}
}
