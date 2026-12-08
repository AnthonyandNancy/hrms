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

    public function __construct(
        private readonly AttendanceCalculator $calculator,
        private readonly EmploymentDirectory $employments,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly Authorizer $authorizer,
        private readonly CompanyProfileReader $company,
        private readonly Clock $clock,
        private readonly AttendanceRecalculationDispatcher $dispatcher,
        private readonly PayrollFreezeGuard $freezeGuard,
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
        if ($initialReason === null) {
            $this->dispatchAfterCommit((int) $job->id);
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
        $this->expireInterrupted($job);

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
        $this->expireInterrupted($job);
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
        $changed = AttendanceRecalculationJob::query()->whereKey($jobId)->whereIn('status', ['FAILED', 'BLOCKED'])->update([
            'status' => 'QUEUED', 'failure_reason' => null, 'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null,
            'updated_at' => $this->clock->now()->utc(),
        ]);
        if ($changed !== 1) {
            throw new ConflictException('Only a failed or blocked recalculation can be retried.', ['reason' => 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE']);
        }
        $this->dispatchAfterCommit($jobId);

        return $this->payload($job->refresh());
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
                        $job->forceFill(['status' => 'COMPLETED', 'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null, 'failure_reason' => null])->save();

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
                $job->forceFill(['status' => $done ? 'COMPLETED' : 'QUEUED', 'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null])->save();
                if (! $done) {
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
        AttendanceRecalculationJob::query()->whereKey($jobId)->where('status', 'RUNNING')->where('claim_delivery_id', $deliveryId)
            ->update(['status' => 'FAILED', 'failure_reason' => 'WORKER_INTERRUPTED', 'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null, 'updated_at' => $this->clock->now()->utc()]);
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

    private function dispatchAfterCommit(int $jobId): void
    {
        DB::afterCommit(function () use ($jobId): void {
            try {
                $this->dispatcher->dispatch($jobId);
            } catch (Throwable $exception) {
                report($exception);
                AttendanceRecalculationJob::query()->whereKey($jobId)->where('status', 'QUEUED')->update([
                    'status' => 'FAILED', 'failure_reason' => 'DISPATCH_FAILED', 'updated_at' => $this->clock->now()->utc(),
                ]);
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
        $query = AttendanceRecalculationJob::query()->whereKey($id);
        if ($token !== null) {
            $query->where('status', 'RUNNING')->where('claim_token', $token);
        } else {
            $query->whereIn('status', ['FAILED', 'BLOCKED']);
        }
        $query->update(['status' => $status, 'failure_reason' => $reason, 'failed_units' => DB::raw('failed_units + 1'),
            'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null, 'updated_at' => $this->clock->now()->utc()]);
    }

    private function expireInterrupted(AttendanceRecalculationJob $job): void
    {
        $now = $this->clock->now()->utc();
        AttendanceRecalculationJob::query()->whereKey($job->id)->where('status', 'RUNNING')->where('lease_expires_at', '<=', $now)
            ->update(['status' => 'FAILED', 'failure_reason' => 'WORKER_INTERRUPTED', 'claim_token' => null, 'claim_delivery_id' => null, 'lease_expires_at' => null, 'updated_at' => $now]);
        AttendanceRecalculationJob::query()->whereKey($job->id)->where('status', 'QUEUED')->where('updated_at', '<=', $now->subSeconds(self::DISPATCH_DEADLINE_SECONDS))
            ->update(['status' => 'FAILED', 'failure_reason' => 'DISPATCH_UNCONFIRMED', 'updated_at' => $now]);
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
