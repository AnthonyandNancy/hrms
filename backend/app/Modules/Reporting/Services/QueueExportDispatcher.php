<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Reporting\Contracts\ExportDispatcher;
use App\Modules\Reporting\Jobs\GenerateExportJob;
use App\Modules\Reporting\Models\ExportJob;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;

final class QueueExportDispatcher implements ExportDispatcher
{
    public function dispatch(int $exportJobId): void
    {
        DB::afterCommit(function () use ($exportJobId): void {
            try {
                Queue::push(new GenerateExportJob($exportJobId));
            } catch (\Throwable $exception) {
                $this->markDispatchFailed($exportJobId, $exception);

                throw $exception;
            }
        });
    }

    /**
     * Persist an observable terminal dispatch failure. The row is already
     * QUEUED and committed, so lock it and append the reason in the existing
     * audit trail. ExportJobRunner accepts FAILED jobs, which is the explicit
     * recovery path when the caller requeues/re-runs the export.
     */
    private function markDispatchFailed(int $exportJobId, \Throwable $exception): void
    {
        try {
            DB::transaction(function () use ($exportJobId, $exception): void {
                /** @var ExportJob|null $job */
                $job = ExportJob::query()->whereKey($exportJobId)->lockForUpdate()->first();

                if ($job === null || (string) $job->status !== 'QUEUED') {
                    return;
                }

                $reason = 'DISPATCH_FAILED';
                $message = mb_substr($exception->getMessage(), 0, 1000);
                $trail = (array) ($job->audit_trail_json ?? []);
                $trail[] = [
                    'action' => 'reporting.export.dispatch_failed',
                    'reason' => $reason,
                    'message' => $message,
                    'at' => now('UTC')->toIso8601ZuluString(),
                ];

                $job->forceFill([
                    'status' => 'FAILED',
                    'failure_reason' => $reason.': '.$message,
                    'audit_trail_json' => $trail,
                ])->save();
            });
        } catch (\Throwable $persistFailure) {
            Log::error('Export dispatch failure could not be persisted.', [
                'export_job_id' => $exportJobId,
                'dispatch_error' => $exception->getMessage(),
                'persist_error' => $persistFailure->getMessage(),
            ]);
        }
    }
}
