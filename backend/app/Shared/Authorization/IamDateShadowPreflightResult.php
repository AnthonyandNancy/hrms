<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

final readonly class IamDateShadowPreflightResult
{
    public const STATUS_READY = 'READY_FOR_BACKFILL';

    public const STATUS_REVIEW_REQUIRED = 'REVIEW_REQUIRED';

    public const STATUS_BLOCKED = 'BLOCKED';

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  array<string, mixed>  $report
     * @param  list<array{table: string, reason_code: string, count: int}>  $blockers
     */
    public function __construct(
        public string $status,
        public array $rows,
        public array $report,
        public array $blockers,
    ) {}

    public function isReady(): bool
    {
        return $this->status === self::STATUS_READY;
    }
}
