<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Time\Contracts\AttendanceRecalculationDispatcher;
use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\AttendanceRecalculationJob;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Throwable;

final class AttendanceRecalculationService
{
    public const BATCH_SIZE = 100;

    private const LEASE_SECONDS = 180;

    private const DISPATCH_DEADLINE_SECONDS = 300;

    private const CAPABILITY = 'time.attendance.manage';

    private const AUDIT_AGGREGATE_TYPE = 'attendance_recalculation_job';

    private const AUDIT_REQUESTED = 'time.attendance.recalculation.requested';

    private const AUDIT_RETRIED = 'time.attendance.recalculation.retried';

    private const AUDIT_COMPLETED = 'time.attendance.recalculation.completed';

    private const AUDIT_FAILED = 'time.attendance.recalculation.failed';

    private const AUDIT_BLOCKED = 'time.attendance.recalculation.blocked';

    public function __construct(
        private readonly AttendanceCalculator $calculator,
        private readonly EmploymentDirectory $employments,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly Authorizer $authorizer,
        private readonly CompanyProfileReader $company,
        private readonly Clock $clock,
        private readonly AttendanceRecalculationDispatcher $dispatcher,
        private readonly PayrollFreezeGuard $freezeGuard,
        private readonly AuditRecorder $audit,
    ) {}

    /** @param array{month:string, employment_id?:int|null} $input
     * @return array<string,mixed>
     */
    public function request(array $input, Principal $principal): array
    {
        $from = $this->monthStart($input['month']);
        $to = $from->endOfMonth()->startOfDay();
        $employmentId = isset($input['employment_id']) ? (int) $input['employment_id'] : null;
        $this->authorizeRange($principal, $from->toDateString(), $to->toDateString(), $employmentId);
        $this->assertOpen($input['month']);
        $today = $this->companyToday();
        $isFuture = $from->toDateString() > $today;
        $hasCurrentBoundary = $to->toDateString() >= $today;
        $processableFrom = ($isFuture || $hasCurrentBoundary) ? null : $from->toDateString();
        $processableTo = ($isFuture || $hasCurrentBoundary) ? null : $to->toDateString();
        $notProcessed = $this->notProcessedRanges($from, $to, $today);
        $initialReason = $isFuture ? 'FUTURE_DATES' : ($hasCurrentBoundary ? 'CURRENT_DAY_BOUNDARY_REQUIRED' : null);
        $job = AttendanceRecalculationJob::query()->create([
            'month' => $input['month'], 'requested_from' => $from->toDateString(), 'requested_to' => $to->toDateString(),
            'processable_from' => $processableFrom, 'processable_to' => $processableTo,
            'employment_id' => $employmentId, 'requested_by' => $principal->userId(), 'requested_auth_version' => $principal->authVersion(),
            'status' => $initialReason === null ? 'QUEUED' : 'BLOCKED', 'failure_reason' => $initialReason,
            'cursor_date' => null, 'cursor_employment_id' => 0, 'processed_units' => 0, 'failed_units' => 0,
            'total_units' => $processableFrom !== null && $processableTo !== null ? $this->countUnits($processableFrom, $processableTo, $employmentId) : 0,
            'not_processed_json' => $notProcessed,
            'created_at' => $this->clock->now()->utc(), 'updated_at' => $this->clock->now()->utc(),
        ]);

        $this->recordAudit($principal->userId(), self::AUDIT_REQUESTED, $job, [
            'trigger' => 'REQUEST',
            'actor_auth_version' => $principal->authVersion(),
        ]);

        if ($initialReason === null) {
            $this->dispatchAfterCommit((int) $job->id);
        } else {
            $this->recordAudit($principal->userId(), self::AUDIT_BLOCKED, $job, [
                'trigger' => 'REQUEST_PRECONDITION',
                'actor_auth_version' => $principal->authVersion(),
            ]);
        }

        return $this->payload($job);
    }

    /** Rechecks request scope even when the idempotency wrapper will replay.
     * @param  array{month:string, employment_id?:int|null}  $input
     */
    public function authorizeRequest(array $input, Principal $principal): void
    {
        $from = $this->monthStart((string) $input['month']);
        $this->authorizeRange($principal, $from->toDateString(), $from->endOfMonth()->toDateString(), isset($input['employment_id']) ? (int) $input['employment_id'] : null);
    }

    /** @return array<string,mixed> */
    public function show(int $jobId, Principal $principal): array
    {
        $job = $this->authorizedJob($jobId, $principal);
        $this->expireInterrupted($job, $principal->userId());

        return $this->payload($job->refresh());
    }

    public function authorizeJob(int $jobId, Principal $principal): void
    {
        $this->authorizedJob($jobId, $principal);
    }

    /** @return array<string,mixed> */
    public function retry(int $jobId, Principal $principal): array
    {
        $job = $this->authorizedJob($jobId, $principal);
        $this->expireInterrupted($job, $principal->userId());
        if (! in_array((string) $job->status, ['FAILED', 'BLOCKED'], true)) {
            throw new ConflictException('Only a failed or blocked recalculation can be retried.', ['reason' => 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE']);
        }
        $reason = $this->identityFailure($this->workerPrincipal($job));
        if ($reason !== null) {
            $this->finishFailure($jobId, 'BLOCKED', $reason);
            throw new ConflictException('The original recalculation identity is no longer valid.', ['reason' => $reason]);
        }
        $this->authorizeRange($this->workerPrincipal($job), $job->requested_from->toDateString(), $job->requested_to->toDateString(), $job->employment_id);
        if ($job->processable_from === null) {
            throw new ConflictException('This request has no established processing boundary.', ['reason' => $job->failure_reason]);
        }
        $this->assertOpen((string) $job->month);
        $retried = DB::transaction(function () use ($jobId, $principal): ?AttendanceRecalculationJob {
            $job = AttendanceRecalculationJob::query()->whereKey($jobId)->lockForUpdate()->first();

            if ($job === null || ! in_array((string) $job->status, ['FAILED', 'BLOCKED'], true)) {
                return null;
            }

            $job->forceFill([
                'status' => 'QUEUED',
                'failure_reason' => null,
                'claim_token' => null,
                'claim_delivery_id' => null,
                'lease_expires_at' => null,
                'updated_at' => $this->clock->now()->utc(),
            ])->save();

            $this->recordAudit($principal->userId(), self::AUDIT_RETRIED, $job, [
                'trigger' => 'RETRY',
                'actor_auth_version' => $principal->authVersion(),
            ]);

            return $job;
        });

        if ($retried === null) {
            throw new ConflictException('Only a failed or blocked recalculation can be retried.', ['reason' => 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE']);
        }

        $this->dispatchAfterCommit($jobId);

        return $this->payload($retried);
    }

    public function run(int $jobId, ?string $deliveryId = null): void
    {
        $token = bin2hex(random_bytes(16));
        $now = $this->clock->now()->utc();
        $claimed = AttendanceRecalculationJob::query()->whereKey($jobId)
            ->where(function ($query) use ($now): void {
                $query->where('status', 'QUEUED')->orWhere(function ($expired) use ($now): void {
                    $expired->where('status', 'RUNNING')->where('lease_expires_at', '<=', $now);
                });
            })->update(['status' => 'RUNNING', 'claim_token' => $token, 'claim_delivery_id' => $deliveryId,
                'lease_expires_at' => $now->addSeconds(self::LEASE_SECONDS), 'failure_reason' => null, 'updated_at' => $now]);
        if ($claimed !== 1) {
            return;
        }
        try {
            for ($unit = 0; $unit < self::BATCH_SIZE; $unit++) {
                $continued = DB::transaction(function () use ($jobId, $token): bool {
                    $job = AttendanceRecalculationJob::query()->whereKey($jobId)->where('status', 'RUNNING')->where('claim_token', $token)->lockForUpdate()->first();
                    if ($job === null) {
                        return false;
                    }
                    $principal = $this->workerPrincipal($job);
                    $this->assertIdentity($principal);
                    $this->assertCapability($principal);
                    $next = $this->nextUnit($job);
                    if ($next === null) {
                        $this->complete($job, 'WORKER');

                        return false;
                    }
                    [$date, $employmentId] = $next;
                    $this->assertEmployment($principal, $employmentId, $date);
                    $this->freezeGuard->assertNotFrozen($employmentId, [(string) $job->month]);
                    $this->calculator->recalculate($employmentId, $date);
                    $job->forceFill(['cursor_date' => $date, 'cursor_employment_id' => $employmentId,
                        'processed_units' => (int) $job->processed_units + 1, 'cursor_offset' => (int) $job->processed_units + 1,
                        'lease_expires_at' => $this->clock->now()->utc()->addSeconds(self::LEASE_SECONDS), 'updated_at' => $this->clock->now()->utc()])->save();

                    return true;
                });
                if (! $continued) {
                    return;
                }
            }
            DB::transaction(function () use ($jobId, $token): void {
                $job = AttendanceRecalculationJob::query()->whereKey($jobId)->where('status', 'RUNNING')->where('claim_token', $token)->lockForUpdate()->first();
                if ($job === null) {
                    return;
                }
                $done = $this->nextUnit($job) === null;
                if ($done) {
                    $this->complete($job, 'WORKER_BATCH');
                } else {
                    $job->forceFill([
                        'status' => 'QUEUED',
                        'claim_token' => null,
                        'claim_delivery_id' => null,
                        'lease_expires_at' => null,
                        'updated_at' => $this->clock->now()->utc(),
                    ])->save();
                    $this->dispatchAfterCommit($jobId);
                }
            });
        } catch (ConflictException $exception) {
            $reason = (string) ($exception->details()['reason'] ?? 'RECALCULATION_BLOCKED');
            $this->finishFailure($jobId, 'BLOCKED', in_array($reason, ['REQUESTER_DISABLED', 'AUTH_VERSION_CHANGED', 'CAPABILITY_REVOKED', 'SCOPE_REVOKED', 'PERIOD_CLOSED', 'LEAVE_PERIOD_FROZEN'], true) ? $reason : 'RECALCULATION_BLOCKED', $token);
        } catch (NotFoundOrForbiddenException) {
            $this->finishFailure($jobId, 'BLOCKED', 'SCOPE_REVOKED', $token);
        } catch (Throwable $exception) {
            report($exception);
            $this->finishFailure($jobId, 'FAILED', 'RECALCULATION_FAILED', $token);
        }
    }

    public function interrupted(int $jobId, string $deliveryId): void
    {
        $this->transitionWithAudit(
            jobId: $jobId,
            scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($deliveryId): void {
                $query->where('status', 'RUNNING')->where('claim_delivery_id', $deliveryId);
            },
            attributes: [
                'status' => 'FAILED',
                'failure_reason' => 'WORKER_INTERRUPTED',
                'claim_token' => null,
                'claim_delivery_id' => null,
                'lease_expires_at' => null,
                'updated_at' => $this->clock->now()->utc(),
            ],
            action: self::AUDIT_FAILED,
            actorUserId: null,
            metadata: ['trigger' => 'WORKER_FAILURE_HOOK'],
        );
    }

    /** @return array<string,mixed> */
    public function payload(AttendanceRecalculationJob $job): array
    {
        return ['id' => (int) $job->id, 'month' => (string) $job->month, 'status' => (string) $job->status,
            'requestedFrom' => $job->requested_from->toDateString(), 'requestedTo' => $job->requested_to->toDateString(),
            'processableFrom' => $job->processable_from?->toDateString(), 'processableTo' => $job->processable_to?->toDateString(),
            'employmentId' => $job->employment_id, 'processedUnits' => (int) $job->processed_units, 'failedUnits' => (int) $job->failed_units,
            'totalUnits' => (int) $job->total_units, 'failureReason' => $job->failure_reason, 'notProcessed' => $job->not_processed_json ?? []];
    }

    private function complete(AttendanceRecalculationJob $job, string $trigger): void
    {
        $job->forceFill([
            'status' => 'COMPLETED',
            'claim_token' => null,
            'claim_delivery_id' => null,
            'lease_expires_at' => null,
            'failure_reason' => null,
            'updated_at' => $this->clock->now()->utc(),
        ])->save();

        $this->recordAudit(null, self::AUDIT_COMPLETED, $job, [
            'trigger' => $trigger,
        ]);
    }

    /** @return array<string,mixed> */
    private function auditSnapshot(AttendanceRecalculationJob $job): array
    {
        return [
            'status' => (string) $job->status,
            'month' => (string) $job->month,
            'employment_id' => $job->employment_id,
            'requested_from' => $job->requested_from->toDateString(),
            'requested_to' => $job->requested_to->toDateString(),
            'processable_from' => $job->processable_from?->toDateString(),
            'processable_to' => $job->processable_to?->toDateString(),
            'cursor_date' => $job->cursor_date?->toDateString(),
            'cursor_employment_id' => (int) $job->cursor_employment_id,
            'processed_units' => (int) $job->processed_units,
            'failed_units' => (int) $job->failed_units,
            'total_units' => (int) $job->total_units,
            'failure_reason' => $job->failure_reason === null ? null : (string) $job->failure_reason,
            'not_processed' => array_values((array) ($job->not_processed_json ?? [])),
        ];
    }

    /** @param array<string,mixed> $metadata */
    private function recordAudit(
        ?int $actorUserId,
        string $action,
        AttendanceRecalculationJob $job,
        array $metadata,
    ): void {
        $this->audit->record(
            actorUserId: $actorUserId,
            action: $action,
            aggregateType: self::AUDIT_AGGREGATE_TYPE,
            aggregateId: (int) $job->id,
            after: $this->auditSnapshot($job),
            metadata: [
                'requested_by' => (int) $job->requested_by,
                'requested_auth_version' => (int) $job->requested_auth_version,
                ...$metadata,
            ],
        );
    }

    /**
     * @param  \Closure(\Illuminate\Database\Eloquent\Builder<AttendanceRecalculationJob>): void  $scope
     * @param  array<string,mixed>  $attributes
     * @param  array<string,mixed>  $metadata
     */
    private function transitionWithAudit(
        int $jobId,
        \Closure $scope,
        array $attributes,
        string $action,
        ?int $actorUserId,
        array $metadata,
    ): bool {
        return DB::transaction(function () use ($jobId, $scope, $attributes, $action, $actorUserId, $metadata): bool {
            $query = AttendanceRecalculationJob::query()->whereKey($jobId);
            $scope($query);
            $changed = $query->update($attributes);

            if ($changed !== 1) {
                return false;
            }

            $job = AttendanceRecalculationJob::query()->whereKey($jobId)->firstOrFail();
            $this->recordAudit($actorUserId, $action, $job, $metadata);

            return true;
        });
    }

    private function dispatchAfterCommit(int $jobId): void
    {
        DB::afterCommit(function () use ($jobId): void {
            try {
                $this->dispatcher->dispatch($jobId);
            } catch (Throwable $exception) {
                report($exception);
                $this->transitionWithAudit(
                    jobId: $jobId,
                    scope: static function (\Illuminate\Database\Eloquent\Builder $query): void {
                        $query->where('status', 'QUEUED');
                    },
                    attributes: [
                        'status' => 'FAILED',
                        'failure_reason' => 'DISPATCH_FAILED',
                        'updated_at' => $this->clock->now()->utc(),
                    ],
                    action: self::AUDIT_FAILED,
                    actorUserId: null,
                    metadata: ['trigger' => 'DISPATCH_FAILED'],
                );
            }
        });
    }

    private function authorizedJob(int $id, Principal $principal): AttendanceRecalculationJob
    {
        $job = AttendanceRecalculationJob::query()->find($id);
        if ($job === null) {
            throw new NotFoundOrForbiddenException;
        }
        $this->authorizeRange($principal, $job->requested_from->toDateString(), $job->requested_to->toDateString(), $job->employment_id);

        return $job;
    }

    private function authorizeRange(Principal $principal, string $from, string $to, ?int $employmentId): void
    {
        if ($this->identityFailure($principal) !== null || ! $this->authorizer->permits($principal, self::CAPABILITY, $this->iamDate())) {
            throw new NotFoundOrForbiddenException;
        }
        $found = false;
        for ($date = $from; $date <= $to; $date = CarbonImmutable::parse($date, 'UTC')->addDay()->toDateString()) {
            foreach ($this->idsOn($date, $employmentId) as $id) {
                $found = true;
                $this->assertEmployment($principal, $id, $date, false);
            }
        }
        if ((! $found || $employmentId === null) && ! $this->authorizer->allows($principal, self::CAPABILITY, AnchorRef::company(), $this->iamDate())) {
            throw new NotFoundOrForbiddenException;
        }
        if (! $found && $employmentId !== null) {
            throw new NotFoundOrForbiddenException;
        }
    }

    private function assertEmployment(Principal $principal, int $id, string $date, bool $worker = true): void
    {
        $snapshot = $this->employments->snapshot($id, $date);
        $allowed = $snapshot !== null && ($this->authorizer->allows($principal, self::CAPABILITY, AnchorRef::company(), $this->iamDate())
            || ($snapshot->orgUnitId !== null && ($this->authorizer->allows($principal, self::CAPABILITY, AnchorRef::orgUnit($snapshot->orgUnitId), $this->iamDate())
                || $this->authorizer->allows($principal, self::CAPABILITY, AnchorRef::orgSubtree($snapshot->orgUnitId), $this->iamDate()))));
        if (! $allowed) {
            if ($worker) {
                throw new ConflictException('The employment is no longer authorized.', ['reason' => 'SCOPE_REVOKED']);
            }
            throw new NotFoundOrForbiddenException;
        }
    }

    private function assertIdentity(Principal $principal): void
    {
        $reason = $this->identityFailure($principal);
        if ($reason !== null) {
            throw new ConflictException('The original requester identity is no longer valid.', ['reason' => $reason]);
        }
    }

    private function identityFailure(Principal $principal): ?string
    {
        return ! $this->subjects->isEnabled($principal->userId()) ? 'REQUESTER_DISABLED'
            : ($principal->authVersion() <= 0 || $this->subjects->currentAuthVersion($principal->userId()) !== $principal->authVersion() ? 'AUTH_VERSION_CHANGED' : null);
    }

    private function assertCapability(Principal $principal): void
    {
        if (! $this->authorizer->permits($principal, self::CAPABILITY, $this->iamDate())) {
            throw new ConflictException('The requester capability is no longer authorized.', ['reason' => 'CAPABILITY_REVOKED']);
        }
    }

    private function assertOpen(string $month): void
    {
        if (AttendancePeriodClosure::query()->where('month', $month)->where('status', 'CLOSED')->exists()) {
            throw new ConflictException('The attendance month is closed.', ['reason' => 'PERIOD_CLOSED']);
        }
    }

    /** @return array{string,int}|null */
    private function nextUnit(AttendanceRecalculationJob $job): ?array
    {
        if ($job->processable_from === null || $job->processable_to === null) {
            return null;
        }
        $cursorDate = $job->cursor_date?->toDateString();
        for ($date = $cursorDate ?? $job->processable_from->toDateString(); $date <= $job->processable_to->toDateString(); $date = CarbonImmutable::parse($date, 'UTC')->addDay()->toDateString()) {
            foreach ($this->idsOn($date, $job->employment_id) as $id) {
                if ($date !== $cursorDate || $id > (int) $job->cursor_employment_id) {
                    return [$date, $id];
                }
            }
        }

        return null;
    }

    /** @return list<int> */
    private function idsOn(string $date, ?int $employmentId): array
    {
        $ids = array_values(array_unique(array_map('intval', $this->employments->activeEmploymentIds($date))));
        sort($ids, SORT_NUMERIC);

        return $employmentId === null ? $ids : array_values(array_filter($ids, static fn (int $id): bool => $id === $employmentId));
    }

    private function countUnits(string $from, string $to, ?int $employmentId): int
    {
        $count = 0;
        for ($date = $from; $date <= $to; $date = CarbonImmutable::parse($date, 'UTC')->addDay()->toDateString()) {
            $count += count($this->idsOn($date, $employmentId));
        }

        return $count;
    }

    private function workerPrincipal(AttendanceRecalculationJob $job): AttendanceRecalculationPrincipal
    {
        return new AttendanceRecalculationPrincipal((int) $job->requested_by, (int) $job->requested_auth_version);
    }

    private function finishFailure(int $id, string $status, string $reason, ?string $token = null): void
    {
        $action = $status === 'BLOCKED' ? self::AUDIT_BLOCKED : self::AUDIT_FAILED;

        $this->transitionWithAudit(
            jobId: $id,
            scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($token): void {
                if ($token !== null) {
                    $query->where('status', 'RUNNING')->where('claim_token', $token);
                } else {
                    $query->whereIn('status', ['FAILED', 'BLOCKED']);
                }
            },
            attributes: [
                'status' => $status,
                'failure_reason' => $reason,
                'failed_units' => DB::raw('failed_units + 1'),
                'claim_token' => null,
                'claim_delivery_id' => null,
                'lease_expires_at' => null,
                'updated_at' => $this->clock->now()->utc(),
            ],
            action: $action,
            actorUserId: null,
            metadata: ['trigger' => $token === null ? 'RETRY_PRECONDITION' : 'WORKER'],
        );
    }

    private function expireInterrupted(AttendanceRecalculationJob $job, int $observedBy): void
    {
        $now = $this->clock->now()->utc();

        $this->transitionWithAudit(
            jobId: (int) $job->id,
            scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($now): void {
                $query->where('status', 'RUNNING')->where('lease_expires_at', '<=', $now);
            },
            attributes: [
                'status' => 'FAILED',
                'failure_reason' => 'WORKER_INTERRUPTED',
                'claim_token' => null,
                'claim_delivery_id' => null,
                'lease_expires_at' => null,
                'updated_at' => $now,
            ],
            action: self::AUDIT_FAILED,
            actorUserId: null,
            metadata: ['trigger' => 'LEASE_EXPIRED', 'observed_by' => $observedBy],
        );

        $this->transitionWithAudit(
            jobId: (int) $job->id,
            scope: static function (\Illuminate\Database\Eloquent\Builder $query) use ($now): void {
                $query->where('status', 'QUEUED')
                    ->where('updated_at', '<=', $now->subSeconds(self::DISPATCH_DEADLINE_SECONDS));
            },
            attributes: [
                'status' => 'FAILED',
                'failure_reason' => 'DISPATCH_UNCONFIRMED',
                'updated_at' => $now,
            ],
            action: self::AUDIT_FAILED,
            actorUserId: null,
            metadata: ['trigger' => 'DISPATCH_UNCONFIRMED', 'observed_by' => $observedBy],
        );

        $job->refresh();
    }

    private function companyToday(): string
    {
        return $this->clock->today($this->company->current()->timezone)->toDateString();
    }

    /** @return list<string> */
    private function notProcessedRanges(CarbonImmutable $from, CarbonImmutable $to, string $today): array
    {
        if ($from->toDateString() > $today || $to->toDateString() >= $today) {
            return [$from->toDateString().'~'.$to->toDateString()];
        }

        return [];
    }

    private function iamDate(): string
    {
        return $this->clock->now()->utc()->toDateString();
    }

    private function monthStart(string $month): CarbonImmutable
    {
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) !== 1 || substr($month, 0, 4) === '0000') {
            throw new ValidationException(['month' => ['The month must be a real calendar month in YYYY-MM format.']]);
        }

        return CarbonImmutable::parse($month.'-01', 'UTC');
    }
}
