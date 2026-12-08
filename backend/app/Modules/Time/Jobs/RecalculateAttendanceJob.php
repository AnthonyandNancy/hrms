<?php

declare(strict_types=1);

namespace App\Modules\Time\Jobs;

use App\Modules\Time\Services\AttendanceRecalculationService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Throwable;

final class RecalculateAttendanceJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    public int $timeout = 60;

    public bool $failOnTimeout = true;

    public readonly string $deliveryId;

    public function __construct(public readonly int $jobId)
    {
        $this->deliveryId = bin2hex(random_bytes(16));
    }

    public function handle(AttendanceRecalculationService $service): void
    {
        $service->run($this->jobId, $this->deliveryId);
    }

    public function failed(?Throwable $exception): void
    {
        app(AttendanceRecalculationService::class)->interrupted($this->jobId, $this->deliveryId);
    }
}
