<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

final readonly class IamDateShadowBackfillResult
{
    public const STATUS_BACKFILLED = 'BACKFILLED';

    public const STATUS_BLOCKED = 'BLOCKED';

    /**
     * @param  array<string, int>  $writtenCounts
     * @param  array<string, string>  $sourceHashes
     * @param  list<array{table: string, reason_code: string, count: int}>  $blockers
     */
    public function __construct(
        public string $status,
        public array $writtenCounts,
        public array $sourceHashes,
        public array $blockers = [],
    ) {}

    public function isBackfilled(): bool
    {
        return $this->status === self::STATUS_BACKFILLED;
    }
}
