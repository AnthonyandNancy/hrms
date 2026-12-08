<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Contracts\AttendanceRecalculationDispatcher;
use App\Modules\Time\Jobs\RecalculateAttendanceJob;
use Illuminate\Support\Facades\Queue;

/** Called by the service only after the durable business command commits. */
final class QueueAttendanceRecalculationDispatcher implements AttendanceRecalculationDispatcher
{
    public function dispatch(int $jobId): void
    {
        Queue::push(new RecalculateAttendanceJob($jobId));
    }
}
