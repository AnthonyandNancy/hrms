<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Platform\Contracts\IdempotencyRunner;
use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Time\Models\AttendanceCorrection;
use App\Modules\Time\Models\AttendanceDay;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Throwable;

final class AttendanceCorrectionService
{
    public function __construct(
        private readonly WorkflowCasePort $workflow,
        private readonly Clock $clock,
        private readonly AttendanceCalculator $calculator,
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly IdempotencyRunner $idempotency,
    ) {}

    /**
     * Submitting a correction opens a Case. Raw punches are never edited; the
     * corrected set is stored only on the correction and used by recalculation.
     *
     * @param  list<string>  $correctedPunches
     */
    public function request(
        int $employmentId,
        string $businessDate,
        int $requestedBy,
        string $reason,
        array $correctedPunches,
        ?string $idempotencyKey = null,
    ): AttendanceCorrection {
        BusinessDate::parse($businessDate);

        if (trim($reason) === '') {
            throw new ValidationException(['reason' => ['A correction reason is required.']]);
        }

        foreach ($correctedPunches as $punch) {
            try {
                CarbonImmutable::parse($punch, 'UTC');
            } catch (Throwable) {
                throw new ValidationException(['corrected_punches' => ['Each punch must be an ISO-8601 UTC timestamp.']]);
            }
        }

        $execute = function () use ($employmentId, $businessDate, $requestedBy, $reason, $correctedPunches): AttendanceCorrection {
            $existing = AttendanceCorrection::query()
                ->where('employment_id', $employmentId)
                ->where('business_date', $businessDate)
                ->whereNull('applied_at')
                ->first();

            if ($existing !== null) {
                throw new ConflictException(
                    'A pending attendance correction already exists for this day.',
                    ['reason' => 'CORRECTION_ALREADY_PENDING', 'correction_id' => $existing->id],
                );
            }

            return $this->freezeGuard->withOpenPeriods([substr($businessDate, 0, 7)], function () use ($employmentId, $businessDate, $requestedBy, $reason, $correctedPunches): AttendanceCorrection {
                $caseId = $this->workflow->createCase(
                    requesterUserId: $requestedBy,
                    type: 'ATTENDANCE_CORRECTION',
                    subjectType: 'employment',
                    subjectId: $employmentId,
                    payload: [
                        'employment_id' => $employmentId,
                        'business_date' => $businessDate,
                        'reason' => $reason,
                        'corrected_punches' => $correctedPunches,
                    ],
                    businessDate: $businessDate,
                );

                return AttendanceCorrection::query()->create([
                    'employment_id' => $employmentId,
                    'business_date' => $businessDate,
                    'requested_by' => $requestedBy,
                    'reason' => $reason,
                    'corrected_punches_json' => $correctedPunches,
                    'case_id' => $caseId,
                    'created_at' => $this->clock->now(),
                ]);
            });
        };

        $idempotencyKey = trim((string) $idempotencyKey);
        if ($idempotencyKey === '') {
            return DB::transaction($execute);
        }

        $result = $this->idempotency->run(
            principalId: $requestedBy,
            scope: 'TIME:ATTENDANCE_CORRECTION:REQUEST',
            key: $idempotencyKey,
            payload: [
                'employment_id' => $employmentId,
                'business_date' => $businessDate,
                'reason' => $reason,
                'corrected_punches' => $correctedPunches,
            ],
            operation: function () use ($execute): array {
                $correction = $execute();

                return [
                    'http_status' => 200,
                    'body' => [
                        'accepted' => true,
                        'requestNo' => 'COR-'.str_pad((string) $correction->case_id, 6, '0', STR_PAD_LEFT),
                        'caseId' => (int) $correction->case_id,
                        'correctionId' => (int) $correction->id,
                        'businessDate' => $correction->business_date->format('Y-m-d'),
                    ],
                    'resource_type' => 'attendance_correction',
                    'resource_id' => (string) $correction->id,
                ];
            },
        );

        $correction = AttendanceCorrection::query()->findOrFail((int) ($result->body['correctionId'] ?? 0));
        $correction->setAttribute('_idempotency_replayed', $result->replayed);

        return $correction;
    }

    /**
     * @return array{applied: bool, business_date: string, attendance_status: string, replayed: bool}
     */
    public function applyEffect(int $caseId): array
    {
        return DB::transaction(function () use ($caseId): array {
            $case = $this->workflow->case($caseId);

            if ($case === null) {
                throw new ConflictException('The correction case was not found.');
            }

            $correction = AttendanceCorrection::query()
                ->where('case_id', $caseId)
                ->lockForUpdate()
                ->first();

            if ($correction === null) {
                throw new ConflictException('The attendance correction was not found.');
            }

            if ($case->type !== 'ATTENDANCE_CORRECTION' || $case->subjectType !== 'employment'
                || $case->subjectId !== (int) $correction->employment_id
                || (int) ($case->payload['employment_id'] ?? 0) !== (int) $correction->employment_id) {
                throw new ConflictException('The attendance case does not match its correction.', [
                    'reason' => 'CORRECTION_CASE_SUBJECT_MISMATCH', 'case_id' => $caseId,
                ]);
            }

            if (! $case->isApproved()) {
                throw new ConflictException('The attendance correction has not been approved.');
            }

            if ($correction->applied_at !== null) {
                $day = AttendanceDay::query()
                    ->where('employment_id', $correction->employment_id)
                    ->where('business_date', $correction->business_date->format('Y-m-d'))
                    ->first();

                return [
                    'applied' => true,
                    'business_date' => $correction->business_date->format('Y-m-d'),
                    'attendance_status' => (string) ($day->status ?? 'INCOMPLETE'),
                    'replayed' => true,
                ];
            }

            $this->freezeGuard->lockAndAssertOpen($correction->business_date->format('Y-m'));
            $correction->forceFill(['applied_at' => $this->clock->now()])->save();
            $day = $this->calculator->recalculate(
                (int) $correction->employment_id,
                $correction->business_date->format('Y-m-d'),
            );

            return [
                'applied' => true,
                'business_date' => $day->business_date->format('Y-m-d'),
                'attendance_status' => $day->status,
                'replayed' => false,
            ];
        });
    }
}
