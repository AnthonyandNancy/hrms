<?php

declare(strict_types=1);

namespace App\Modules\Time\Contracts;

interface AttendanceRecalculationDispatcher
{
    public function dispatch(int $jobId): void;
}
