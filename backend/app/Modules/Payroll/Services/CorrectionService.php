<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Enums\PayrollRunType;
use App\Modules\Payroll\Models\PayrollRun;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

final class CorrectionService
{
    public function __construct(
        private readonly SnapshotService $snapshots,
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * Create a correction run tied to the original. Input is re-snapshotted;
     * calculation is delta-only against the original plus all prior published
     * corrections. YTD is applied when this correction is published.
     */
    public function create(int $originalRunId, int $actorUserId, string $period, string $reason): PayrollRun
    {
        if (mb_strlen(trim($reason)) < 10) {
            throw new ValidationException(['reason' => ['A correction reason of at least 10 characters is required.']]);
        }

        try {
            return DB::transaction(function () use ($originalRunId, $actorUserId, $period, $reason): PayrollRun {
                $original = PayrollRun::query()
                    ->whereKey($originalRunId)
                    ->lockForUpdate()
                    ->first();

                if ($original === null) {
                    throw new \App\Shared\Exceptions\NotFoundOrForbiddenException;
                }

                $status = $original->status instanceof PayrollRunStatus
                    ? $original->status
                    : PayrollRunStatus::from((string) $original->status);

                if (! in_array($status, [PayrollRunStatus::PUBLISHED, PayrollRunStatus::PAID, PayrollRunStatus::CLOSED], true)) {
                    throw new ConflictException('Corrections start from a published, paid or closed original run.', [
                        'reason' => 'ORIGINAL_NOT_PUBLISHED',
                        'status' => $status->value,
                    ]);
                }

                $correctionPeriod = $this->periodDetails($period);

                $priorCorrections = PayrollRun::query()
                    ->where('correction_of_run_id', $originalRunId)
                    ->where('run_type', PayrollRunType::CORRECTION->value)
                    ->where('correction_status', 'OPEN')
                    ->whereIn('status', [
                        PayrollRunStatus::PUBLISHED->value,
                        PayrollRunStatus::PAID->value,
                        PayrollRunStatus::CLOSED->value,
                    ])
                    ->orderBy('correction_sequence')
                    ->orderBy('id')
                    ->get();
                $baseline = $priorCorrections->isEmpty() ? (int) $original->id : (int) $priorCorrections->last()->id;

                $existing = PayrollRun::query()
                    ->where('correction_of_run_id', $originalRunId)
                    ->where('period', $period)
                    ->where('run_type', PayrollRunType::CORRECTION->value)
                    ->where('correction_status', 'OPEN')
                    ->whereNotIn('status', [PayrollRunStatus::CANCELLED->value])
                    ->first();

                if ($existing !== null) {
                    return $existing;
                }

                $run = PayrollRun::query()->create([
                    'scheme_id' => $original->scheme_id,
                    'period' => $period,
                    'earning_period_start' => $original->earning_period_start,
                    'earning_period_end' => $original->earning_period_end,
                    'posting_period' => $correctionPeriod['posting'],
                    'pay_date' => $correctionPeriod['pay_date'],
                    'cutoff_at' => $this->clock->now(),
                    'status' => PayrollRunStatus::DRAFT,
                    'run_type' => PayrollRunType::CORRECTION,
                    'correction_of_run_id' => $originalRunId,
                    'correction_baseline_run_id' => (int) $baseline,
                    'correction_sequence' => $priorCorrections->count() + 1,
                    'correction_status' => 'OPEN',
                    'prior_correction_ids_json' => $priorCorrections->pluck('id')->map(static fn (mixed $id): int => (int) $id)->all(),
                    'prepared_by' => $actorUserId,
                    'rule_version' => $original->rule_version,
                    'snapshot_version' => 1,
                ]);

                $this->audit->record(
                    actorUserId: $actorUserId,
                    action: 'payroll.correction.created',
                    aggregateType: 'payroll_run',
                    aggregateId: (int) $run->id,
                    after: [
                        'correction_of_run_id' => $originalRunId,
                        'correction_baseline_run_id' => (int) $baseline,
                        'correction_sequence' => $priorCorrections->count() + 1,
                        'correction_status' => 'OPEN',
                        'prior_correction_ids' => $priorCorrections->pluck('id')->map(static fn (mixed $id): int => (int) $id)->all(),
                        'period' => $period,
                        'reason' => $reason,
                    ],
                );

                // The contract requires corrections to be references to original
                // employment rows, not a fresh population. Build the same set.
                $this->snapshots->lockForCorrection($run, $actorUserId);

                return $run->refresh();
            });
        } catch (UniqueConstraintViolationException) {
            $existing = PayrollRun::query()
                ->where('correction_of_run_id', $originalRunId)
                ->where('period', $period)
                ->where('run_type', PayrollRunType::CORRECTION->value)
                ->where('correction_status', 'OPEN')
                ->whereNotIn('status', [PayrollRunStatus::CANCELLED->value])
                ->first();

            throw new ConflictException('A correction run already exists for this period.', [
                'reason' => 'PAYROLL_CORRECTION_ALREADY_EXISTS',
                ...($existing !== null ? ['run_id' => (int) $existing->id] : []),
            ]);
        }
    }

    /**
     * Void a correction that has not been published/paid. This changes only the
     * independent correction state; the run status and any financial facts are
     * left untouched so a later correction for the same period can be created.
     */
    public function voidUnpaid(int $correctionRunId, int $actorUserId, string $reason): PayrollRun
    {
        $reason = trim($reason);
        if (mb_strlen($reason) < 10) {
            throw new ValidationException(['reason' => ['A correction void reason of at least 10 characters is required.']]);
        }

        return DB::transaction(function () use ($correctionRunId, $actorUserId, $reason): PayrollRun {
            $run = PayrollRun::query()->whereKey($correctionRunId)->lockForUpdate()->first();
            if ($run === null) {
                throw new \App\Shared\Exceptions\NotFoundOrForbiddenException;
            }
            $type = $run->run_type instanceof PayrollRunType ? $run->run_type : PayrollRunType::from((string) $run->run_type);
            if ($type !== PayrollRunType::CORRECTION) {
                throw new ConflictException('Only a correction run can be voided.', ['reason' => 'NOT_CORRECTION_RUN']);
            }
            if ((string) ($run->correction_status ?? 'OPEN') === 'VOID') {
                return $run;
            }
            $status = $run->status instanceof PayrollRunStatus ? $run->status : PayrollRunStatus::from((string) $run->status);
            if (! $status->isPrePublish()) {
                throw new ConflictException('Only an unpaid, unpublished correction can be voided.', [
                    'reason' => 'CORRECTION_NOT_VOIDABLE',
                    'status' => $status->value,
                ]);
            }

            $run->forceFill([
                'correction_status' => 'VOID',
                'correction_voided_at' => $this->clock->now(),
                'correction_void_reason' => $reason,
            ])->save();

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'payroll.correction.voided',
                aggregateType: 'payroll_run',
                aggregateId: (int) $run->id,
                after: ['reason' => $reason, 'correction_of_run_id' => $run->correction_of_run_id],
            );

            return $run->refresh();
        });
    }

    /**
     * @return array{from: string, to: string, posting: string, pay_date: string}
     */
    private function periodDetails(string $period): array
    {
        if (preg_match('/^(\d{4})-(\d{2})$/', $period, $matches) !== 1) {
            throw new ValidationException(['period' => ['The correction period must be YYYY-MM.']]);
        }

        $year = (int) $matches[1];
        $month = (int) $matches[2];
        $start = sprintf('%04d-%02d-01', $year, $month);
        $end = date('Y-m-t', strtotime($start));

        return [
            'from' => $start,
            'to' => (string) $end,
            'posting' => $period,
            'pay_date' => (string) $end,
        ];
    }
}
