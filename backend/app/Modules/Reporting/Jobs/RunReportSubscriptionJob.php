<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Jobs;

use App\Modules\Reporting\Services\ReportSubscriptionRunner;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Executes one subscription occurrence. Retries only re-enter the runner,
 * which never writes a second ReportRun for the same execution.
 */
final class RunReportSubscriptionJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(public readonly int $executionId) {}

    public function handle(ReportSubscriptionRunner $runner): void
    {
        $runner->run($this->executionId);
    }
}
