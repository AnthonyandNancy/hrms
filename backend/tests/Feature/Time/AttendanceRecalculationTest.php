<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\Capability;
use App\Modules\Organization\Contracts\CompanyProfileInfo;
use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Time\Contracts\AttendanceRecalculationDispatcher;
use App\Modules\Time\Contracts\EmploymentSnapshot;
use App\Modules\Time\Contracts\PayrollPeriodLockReader;
use App\Modules\Time\Jobs\RecalculateAttendanceJob;
use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\AttendanceRecalculationJob;
use App\Modules\Time\Models\PunchRecord;
use App\Modules\Time\Services\AttendanceRecalculationService;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\BindingGrant;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Observability\AuditRecorder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\Support\TestPrincipal;
use Tests\Support\Time\TimeTestCase;
use Tests\Support\Time\TimeTestFixtures;

final class AttendanceRecalculationTest extends TimeTestCase
{
    private RecalculationSubjectState $subjects;

    private RecalculationBindings $bindings;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock->set('2026-12-07T09:00:00Z');
        $this->subjects = new RecalculationSubjectState;
        $this->bindings = new RecalculationBindings;
        $this->app->instance(AccessSubjectStateDirectory::class, $this->subjects);
        $this->app->instance(PayrollPeriodLockReader::class, new class implements PayrollPeriodLockReader
        {
            public function isFrozen(int $employmentId, string $period): bool
            {
                return false;
            }
        });
        $this->app->instance(AuthorityBindingRepository::class, $this->bindings);
        $this->app->instance(OrganizationScopeDirectory::class, new class implements OrganizationScopeDirectory
        {
            public function orgUnitExists(int $orgUnitId): bool
            {
                return in_array($orgUnitId, [10, 20], true);
            }

            public function orgUnitAncestors(int $orgUnitId): array
            {
                return [$orgUnitId];
            }

            public function descendantOrgUnitIds(int $orgUnitId): array
            {
                return [$orgUnitId];
            }
        });
        $this->app->instance(CompanyProfileReader::class, new class implements CompanyProfileReader
        {
            public function current(): CompanyProfileInfo
            {
                return new CompanyProfileInfo('Synthetic Company', 'SG', 'Asia/Singapore', 'SGD');
            }
        });
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->calendar('Asia/Singapore');
        $this->assignShift(1, $this->shift());
        $this->principal();
    }

    public function test_http_dispatches_the_real_worker_and_duplicate_delivery_preserves_hash_and_rule(): void
    {
        $this->punch('2026-11-02', '01:00:00', 'in');
        $this->punch('2026-11-02', '10:00:00', 'out');
        $response = $this->submit()->assertAccepted();
        $id = (int) $response->json('data.id');
        $this->assertSame('COMPLETED', AttendanceRecalculationJob::query()->findOrFail($id)->status);
        $job = AttendanceRecalculationJob::query()->findOrFail($id);
        $this->assertSame(7, $job->requested_auth_version);
        $this->assertSame(30, AttendanceDay::query()->count());
        $this->assertDatabaseHas('attendance_days', ['employment_id' => 1, 'business_date' => '2026-11-02', 'worked_minutes' => 480]);
        $day = AttendanceDay::query()->where('business_date', '2026-11-02')->firstOrFail();
        $hash = $day->source_hash;
        $version = $day->rule_version;
        $this->deliver($id);
        $this->assertSame($hash, $day->fresh()->source_hash);
        $this->assertSame($version, $day->fresh()->rule_version);
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk()->assertJsonPath('data.status', 'COMPLETED');
    }

    public function test_recalculation_audits_requested_and_completed_boundaries_once(): void
    {
        Queue::fake();

        $response = $this->submit()->assertAccepted();
        $id = (int) $response->json('data.id');
        $this->assertSame(
            ['time.attendance.recalculation.requested'],
            $this->recalculationAuditActions($id),
        );

        $this->deliver($id);
        $this->deliver($id);

        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.completed',
        ], array_column($audits, 'action'));
        $this->assertSame(10, $audits[0]['actor_user_id']);
        $this->assertNull($audits[1]['actor_user_id']);
        $this->assertSame('USER', $audits[0]['actor_type']);
        $this->assertSame('SYSTEM', $audits[1]['actor_type']);
        $this->assertSame($response->json('request_id'), $audits[0]['request_id']);
        $this->assertSame('COMPLETED', $audits[1]['after']['status']);
        $this->assertSame(30, $audits[1]['after']['processed_units']);
        $this->assertSame(0, $audits[1]['after']['failed_units']);
        $this->assertSame(30, $audits[1]['after']['total_units']);
        $this->assertSame('WORKER', $audits[1]['metadata']['trigger']);
        $this->assertSame(10, $audits[1]['metadata']['requested_by']);
        $this->assertSame(7, $audits[1]['metadata']['requested_auth_version']);
    }

    public function test_same_key_replays_one_job_changed_payload_conflicts_and_missing_key_is_rejected(): void
    {
        Queue::fake();
        $first = $this->submit(key: 'same-key')->assertAccepted();
        $id = (int) $first->json('data.id');
        $this->submit(key: 'same-key')->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data.id', $first->json('data.id'));
        $this->submit(month: '2026-10', key: 'same-key')->assertConflict()->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        $this->submit(key: '')->assertUnprocessable()->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');
        $this->assertSame(
            ['time.attendance.recalculation.requested'],
            $this->recalculationAuditActions($id),
        );
        $this->assertDatabaseCount('attendance_recalculation_jobs', 1);
        Queue::assertPushed(RecalculateAttendanceJob::class, 1);
        $this->assertDatabaseCount('idempotency_keys', 1);
    }

    public function test_disabled_requester_and_changed_auth_version_block_without_renewing_original_identity(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->subjects->enabled = false;
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 0, 'REQUESTER_DISABLED');
        $this->subjects->enabled = true;
        $this->subjects->version = 8;
        $this->principal(8);
        $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'AUTH_VERSION_CHANGED');
        $this->assertJob($id, 'BLOCKED', 0, 'REQUESTER_DISABLED');
        $this->assertSame(7, AttendanceRecalculationJob::query()->findOrFail($id)->requested_auth_version);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], $this->recalculationAuditActions($id));
        $this->assertDatabaseCount('attendance_days', 0);
    }

    public function test_retry_identity_drift_cannot_mutate_completed_job(): void
    {
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->deliver($id);
        $this->subjects->version = 8;
        $this->principal(8);
        $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE');
        $this->assertJob($id, 'COMPLETED', 30);
    }

    public function test_retry_identity_drift_cannot_mutate_active_running_job(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        AttendanceRecalculationJob::query()->findOrFail($id)->forceFill([
            'status' => 'RUNNING', 'claim_token' => 'active', 'lease_expires_at' => $this->clock->now()->addMinute(),
        ])->save();
        $this->subjects->version = 8;
        $this->principal(8);
        $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE');
        $this->assertJob($id, 'RUNNING', 0);
    }

    public function test_submit_show_and_retry_recheck_object_scope_without_actor_capability_shortcuts(): void
    {
        Queue::fake();
        $this->employmentInOrg(1, 10);
        $this->employmentInOrg(2, 20);
        $this->bindings->orgId = 10;
        $this->submit(employmentId: 2)->assertNotFound();
        $id = (int) $this->submit(key: 'scoped-job')->assertAccepted()->json('data.id');
        $this->bindings->orgId = 20;
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertNotFound();
        $this->retry($id)->assertNotFound();
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 0, 'SCOPE_REVOKED');
        $this->bindings->orgId = 10;
        $this->bindings->capability = false;
        $this->submit(key: 'no-cap')->assertForbidden();
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertForbidden();
        $this->retry($id)->assertForbidden();
    }

    public function test_frozen_payroll_period_blocks_before_first_unit(): void
    {
        Queue::fake();
        $this->app->instance(PayrollPeriodLockReader::class, new class implements PayrollPeriodLockReader
        {
            public function isFrozen(int $employmentId, string $period): bool
            {
                return true;
            }
        });
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 0, 'LEAVE_PERIOD_FROZEN');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($audits, 'action'));
        $this->assertSame('LEAVE_PERIOD_FROZEN', $audits[1]['after']['failure_reason']);
        $this->assertSame(0, $audits[1]['after']['processed_units']);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseHas('attendance_recalculation_jobs', ['id' => $id, 'cursor_offset' => 0]);
    }

    public function test_midmonth_current_request_is_blocked_without_dispatch_or_facts(): void
    {
        Queue::fake();
        $this->clock->set('2026-12-07T01:00:00Z');
        $response = $this->submit(month: '2026-12', key: 'midmonth-current')->assertAccepted();
        $id = (int) $response->json('data.id');
        $this->assertJob($id, 'BLOCKED', 0, 'CURRENT_DAY_BOUNDARY_REQUIRED');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($audits, 'action'));
        $this->assertSame('CURRENT_DAY_BOUNDARY_REQUIRED', $audits[1]['after']['failure_reason']);
        $this->assertSame(['2026-12-01~2026-12-31'], $audits[1]['after']['not_processed']);
        $this->assertSame('REQUEST_PRECONDITION', $audits[1]['metadata']['trigger']);
        $this->assertSame(['2026-12-01~2026-12-31'], $response->json('data.notProcessed'));
        Queue::assertNothingPushed();
        $this->assertDatabaseCount('attendance_days', 0);
    }

    public function test_stale_queued_job_becomes_observable_dispatch_failure_and_can_retry(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->clock->advanceSeconds(301);
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk()->assertJsonPath('data.status', 'FAILED')->assertJsonPath('data.failureReason', 'DISPATCH_UNCONFIRMED');
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
        ], $this->recalculationAuditActions($id));
        $this->assertSame('DISPATCH_UNCONFIRMED', $this->recalculationAudits($id)[1]['metadata']['trigger']);
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk();
        $this->assertCount(2, $this->recalculationAudits($id));
        $this->retry($id)->assertAccepted();
        $this->assertDatabaseHas('attendance_recalculation_jobs', ['id' => $id, 'status' => 'QUEUED']);
    }

    public function test_capability_revoked_between_units_preserves_committed_progress(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        AttendanceDay::saved(function (): void {
            $this->bindings->capability = false;
        });
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 1, 'CAPABILITY_REVOKED');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($audits, 'action'));
        $this->assertSame('CAPABILITY_REVOKED', $audits[1]['after']['failure_reason']);
        $this->assertSame(1, $audits[1]['after']['processed_units']);
        $this->assertDatabaseCount('attendance_days', 1);
    }

    public function test_scope_revoked_between_units_preserves_committed_progress(): void
    {
        Queue::fake();
        $this->employmentInOrg(1, 10);
        $this->bindings->orgId = 10;
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        AttendanceDay::saved(function (): void {
            $this->bindings->orgId = 20;
        });
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 1, 'SCOPE_REVOKED');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($audits, 'action'));
        $this->assertSame('SCOPE_REVOKED', $audits[1]['after']['failure_reason']);
        $this->assertSame(1, $audits[1]['after']['processed_units']);
        $this->assertDatabaseCount('attendance_days', 1);
    }

    public function test_disabled_capability_at_execution_blocks_without_facts(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        Capability::query()->whereKey('time.attendance.manage')->update(['state' => 'DISABLED']);
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 0, 'CAPABILITY_REVOKED');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($audits, 'action'));
        $this->assertSame('CAPABILITY_REVOKED', $audits[1]['after']['failure_reason']);
        $this->assertSame(0, $audits[1]['after']['processed_units']);
        $this->assertDatabaseCount('attendance_days', 0);
    }

    public function test_daily_active_population_handles_joining_and_leaving_midmonth(): void
    {
        $this->people->add(TimeTestFixtures::employment(1, validTo: '2026-11-16'));
        $this->people->add(TimeTestFixtures::employment(2, validFrom: '2026-11-16'));
        $id = (int) $this->submit(employmentId: null)->assertAccepted()->json('data.id');
        $this->assertJob($id, 'COMPLETED', 30);
        $this->assertSame(15, AttendanceDay::query()->where('employment_id', 1)->count());
        $this->assertSame(15, AttendanceDay::query()->where('employment_id', 2)->count());
        $this->assertDatabaseMissing('attendance_days', ['employment_id' => 1, 'business_date' => '2026-11-16']);
        $this->assertDatabaseMissing('attendance_days', ['employment_id' => 2, 'business_date' => '2026-11-15']);
    }

    public function test_fact_and_cursor_commit_atomically_and_retry_does_not_redo_committed_units(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $fail = true;
        AttendanceRecalculationJob::saving(function (AttendanceRecalculationJob $job) use (&$fail): void {
            if ($fail && (int) $job->processed_units === 2) {
                $fail = false;
                throw new RuntimeException('SQLSTATE secret password private-file.php');
            }
        });
        $this->deliver($id);
        $this->assertJob($id, 'FAILED', 1, 'RECALCULATION_FAILED');
        $audits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
        ], array_column($audits, 'action'));
        $failedAudit = $audits[1];
        $this->assertSame('time.attendance.recalculation.failed', $failedAudit['action']);
        $this->assertSame('RECALCULATION_FAILED', $failedAudit['after']['failure_reason']);
        $this->assertSame(1, $failedAudit['after']['processed_units']);
        $serialized = json_encode($failedAudit['after'], JSON_THROW_ON_ERROR)
            .json_encode($failedAudit['metadata'], JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('SQLSTATE', $serialized);
        $this->assertStringNotContainsString('password', $serialized);
        $this->assertStringNotContainsString('private-file', $serialized);
        $this->assertDatabaseCount('attendance_days', 1);
        $this->assertDatabaseMissing('attendance_days', ['business_date' => '2026-11-02']);
        $this->punch('2026-11-01', '01:00:00', 'after-commit-in');
        $this->punch('2026-11-01', '10:00:00', 'after-commit-out');
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk()->assertDontSee('SQLSTATE')->assertDontSee('private-file');
        $this->retry($id)->assertAccepted();
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
            'time.attendance.recalculation.retried',
        ], $this->recalculationAuditActions($id));
        $this->deliver($id);
        $this->assertJob($id, 'COMPLETED', 30);
        $retriedAudits = $this->recalculationAudits($id);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
            'time.attendance.recalculation.retried',
            'time.attendance.recalculation.completed',
        ], array_column($retriedAudits, 'action'));
        $this->assertSame(1, $retriedAudits[3]['after']['failed_units']);
        $this->assertSame('RETRY', $retriedAudits[2]['metadata']['trigger']);
        $this->assertSame(10, $retriedAudits[2]['actor_user_id']);
        $this->assertDatabaseHas('attendance_days', ['business_date' => '2026-11-01', 'worked_minutes' => 0]);
        $this->assertDatabaseCount('attendance_days', 30);
    }

    public function test_closed_midrun_preserves_progress_and_retry_remains_blocked(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        AttendanceDay::saved(function (): void {
            $this->closePeriod();
        });
        $this->deliver($id);
        $this->assertJob($id, 'BLOCKED', 1, 'PERIOD_CLOSED');
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], $this->recalculationAuditActions($id));
        $this->assertSame('PERIOD_CLOSED', $this->recalculationAudits($id)[1]['after']['failure_reason']);
        $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'PERIOD_CLOSED');
        $this->assertSame(1, AttendanceRecalculationJob::query()->findOrFail($id)->processed_units);
    }

    public function test_rejected_retry_does_not_append_recalculation_audit(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->deliver($id);

        $before = $this->recalculationAuditActions($id);
        $this->retry($id)->assertConflict()->assertJsonPath('data.reason', 'ATTENDANCE_RECALCULATION_NOT_RETRYABLE');

        $this->assertSame($before, $this->recalculationAuditActions($id));
    }

    public function test_audit_failure_rolls_back_request_and_idempotency_reservation(): void
    {
        Queue::fake();
        $inner = $this->app->make(AuditRecorder::class);
        $failing = new FailingRecalculationAuditRecorder($inner);
        $this->app->instance(AuditRecorder::class, $failing);
        $failing->fail = true;

        $this->submit(key: 'audit-request-rollback')->assertStatus(500);

        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        $this->assertDatabaseCount('idempotency_keys', 0);
        $failing->fail = false;
    }

    public function test_audit_failure_rolls_back_completion_but_preserves_committed_progress(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $inner = $this->app->make(AuditRecorder::class);
        $failing = new FailingRecalculationAuditRecorder($inner);
        $this->app->instance(AuditRecorder::class, $failing);

        $failing->fail = true;

        try {
            $this->deliver($id);
            $this->fail('Expected audit persistence to abort the terminal transition.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Synthetic audit failure.', $exception->getMessage());
        }

        $this->assertJob($id, 'RUNNING', 30);
        $this->assertSame(
            ['time.attendance.recalculation.requested'],
            $this->recalculationAuditActions($id),
        );

        $failing->fail = false;
        $this->clock->advanceSeconds(181);
        $this->deliver($id);

        $this->assertJob($id, 'COMPLETED', 30);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.completed',
        ], $this->recalculationAuditActions($id));
    }

    public function test_duplicate_delivery_cannot_claim_an_active_worker(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $nested = false;
        AttendanceDay::saved(function () use ($id, &$nested): void {
            if (! $nested) {
                $nested = true;
                $this->deliver($id);
            }
        });
        $this->deliver($id);
        $this->deliver($id);
        $this->assertJob($id, 'COMPLETED', 30);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.completed',
        ], $this->recalculationAuditActions($id));
        $this->assertDatabaseCount('attendance_days', 30);
    }

    public function test_dispatch_failure_survives_command_commit_and_explicit_retry_dispatches_once(): void
    {
        Queue::fake();
        $this->app->instance(AttendanceRecalculationDispatcher::class, new class implements AttendanceRecalculationDispatcher
        {
            public function dispatch(int $jobId): void
            {
                throw new RuntimeException('private broker credential');
            }
        });
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->assertJob($id, 'FAILED', 0, 'DISPATCH_FAILED');
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
        ], $this->recalculationAuditActions($id));
        $this->assertSame('DISPATCH_FAILED', $this->recalculationAudits($id)[1]['after']['failure_reason']);
        $this->assertDatabaseCount('idempotency_keys', 1);
        $this->getJson('/v1/time/attendance/recalculations/'.$id)->assertOk()->assertDontSee('credential');
        $this->app->forgetInstance(AttendanceRecalculationDispatcher::class);
        $this->retry($id)->assertAccepted();
        $this->retry($id)->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        Queue::assertPushed(RecalculateAttendanceJob::class, 1);
        $this->deliver($id);
        $this->assertJob($id, 'COMPLETED', 30);
        $this->bindings->capability = false;
        $this->retry($id)->assertForbidden();
        Queue::assertPushed(RecalculateAttendanceJob::class, 1);
    }

    public function test_after_commit_dispatch_waits_for_business_commit_and_rollback_sends_nothing(): void
    {
        Queue::fake();
        DB::beginTransaction();
        $this->submit()->assertAccepted();
        Queue::assertNothingPushed();
        DB::rollBack();
        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        Queue::assertNothingPushed();
    }

    public function test_expired_worker_lease_and_failed_hook_allow_retry(): void
    {
        Queue::fake();
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        AttendanceRecalculationJob::query()->findOrFail($id)->forceFill(['status' => 'RUNNING', 'claim_token' => 'interrupted', 'lease_expires_at' => $this->clock->now()->subSecond()])->save();
        $this->deliver($id);
        $this->assertJob($id, 'COMPLETED', 30);
        $id2 = (int) $this->submit(key: 'failure-hook')->assertAccepted()->json('data.id');
        $delivery = new RecalculateAttendanceJob($id2);
        AttendanceRecalculationJob::query()->findOrFail($id2)->forceFill(['status' => 'RUNNING', 'claim_token' => 'timeout', 'claim_delivery_id' => $delivery->deliveryId, 'lease_expires_at' => $this->clock->now()->addMinute()])->save();
        $delivery->failed(new RuntimeException('private timeout stack'));
        $this->assertJob($id2, 'FAILED', 0, 'WORKER_INTERRUPTED');
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.failed',
        ], $this->recalculationAuditActions($id2));
        $this->assertSame('WORKER_INTERRUPTED', $this->recalculationAudits($id2)[1]['after']['failure_reason']);
        $this->retry($id2)->assertAccepted();
        $this->deliver($id2);
        $this->assertJob($id2, 'COMPLETED', 30);
    }

    public function test_company_timezone_current_day_and_future_ranges_are_explicit(): void
    {
        $this->clock->set('2026-11-30T16:30:00Z');
        $id = (int) $this->submit()->assertAccepted()->json('data.id');
        $this->assertJob($id, 'COMPLETED', 30);
        $current = $this->submit(month: '2026-12', key: 'current-month')->assertAccepted();
        $this->assertJob((int) $current->json('data.id'), 'BLOCKED', 0, 'CURRENT_DAY_BOUNDARY_REQUIRED');
        $this->assertSame(['2026-12-01~2026-12-31'], $current->json('data.notProcessed'));
        $future = $this->submit(month: '2027-01', key: 'future-month')->assertAccepted();
        $this->assertJob((int) $future->json('data.id'), 'BLOCKED', 0, 'FUTURE_DATES');
        $this->assertSame(['2027-01-01~2027-01-31'], $future->json('data.notProcessed'));
        $futureId = (int) $future->json('data.id');
        $futureAudits = $this->recalculationAudits($futureId);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.blocked',
        ], array_column($futureAudits, 'action'));
        $this->assertSame('FUTURE_DATES', $futureAudits[1]['after']['failure_reason']);
        $this->assertSame(['2027-01-01~2027-01-31'], $futureAudits[1]['after']['not_processed']);
        $this->assertSame(0, AttendanceDay::query()->where('business_date', '>=', '2026-12-01')->count());
    }

    public function test_closed_month_is_rejected_without_job_or_period_lock_side_effect(): void
    {
        Queue::fake();
        $this->closePeriod();
        $this->submit()->assertConflict()->assertJsonPath('data.reason', 'PERIOD_CLOSED');
        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        $this->assertDatabaseCount('time_period_locks', 0);
        Queue::assertNothingPushed();
    }

    public function test_large_month_uses_bounded_batches_and_date_employment_cursor(): void
    {
        Queue::fake();
        foreach (range(2, 5) as $id) {
            $this->people->add(TimeTestFixtures::employment($id));
        }
        $id = (int) $this->submit(employmentId: null)->assertAccepted()->json('data.id');
        $this->deliver($id);
        $this->assertSame(
            ['time.attendance.recalculation.requested'],
            $this->recalculationAuditActions($id),
        );
        $job = AttendanceRecalculationJob::query()->findOrFail($id);
        $this->assertSame('QUEUED', $job->status);
        $this->assertSame(100, $job->processed_units);
        $this->assertSame('2026-11-20', $job->cursor_date->toDateString());
        $this->assertSame(5, $job->cursor_employment_id);
        $this->deliver($id);
        $this->assertJob($id, 'COMPLETED', 150);
        $this->assertSame([
            'time.attendance.recalculation.requested',
            'time.attendance.recalculation.completed',
        ], $this->recalculationAuditActions($id));
        $this->assertDatabaseCount('attendance_days', 150);
    }

    private function principal(int $version = 7): void
    {
        $principal = new TestPrincipal(userId: 10, employmentId: 1, authVersion: $version);
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
    }

    /**
     * @return list<array{
     *   action:string,
     *   actor_user_id:int|null,
     *   actor_type:string,
     *   request_id:string|null,
     *   after:array<string,mixed>,
     *   metadata:array<string,mixed>
     * }>
     */
    private function recalculationAudits(int $id): array
    {
        $rows = DB::table('audit_events')
            ->where('aggregate_type', 'attendance_recalculation_job')
            ->where('aggregate_id', (string) $id)
            ->orderBy('id')
            ->get()
            ->map(static function (object $row): array {
                return [
                    'action' => (string) $row->action,
                    'actor_user_id' => $row->actor_user_id === null ? null : (int) $row->actor_user_id,
                    'actor_type' => (string) $row->actor_type,
                    'request_id' => $row->request_id === null ? null : (string) $row->request_id,
                    'after' => (array) json_decode((string) $row->after_json, true, flags: JSON_THROW_ON_ERROR),
                    'metadata' => (array) json_decode((string) $row->metadata_json, true, flags: JSON_THROW_ON_ERROR),
                ];
            })
            ->all();

        return array_values($rows);
    }

    /** @return list<string> */
    private function recalculationAuditActions(int $id): array
    {
        return array_map(
            static fn (array $event): string => (string) $event['action'],
            $this->recalculationAudits($id),
        );
    }

    /** @return TestResponse<\Illuminate\Http\JsonResponse> */
    private function submit(string $month = '2026-11', ?int $employmentId = 1, string $key = 'recalculate'): TestResponse
    {
        return $this->postJson('/v1/time/attendance/recalculate', ['month' => $month, 'employment_id' => $employmentId], ['Idempotency-Key' => $key]);
    }

    /** @return TestResponse<\Illuminate\Http\JsonResponse> */
    private function retry(int $id, ?string $key = null): TestResponse
    {
        return $this->postJson('/v1/time/attendance/recalculations/'.$id.'/retry', [], ['Idempotency-Key' => $key ?? 'retry-'.$id]);
    }

    private function deliver(int $id): void
    {
        (new RecalculateAttendanceJob($id))->handle(app(AttendanceRecalculationService::class));
    }

    private function assertJob(int $id, string $status, int $processed, ?string $reason = null): void
    {
        $job = AttendanceRecalculationJob::query()->findOrFail($id);
        $this->assertSame($status, $job->status);
        $this->assertSame($processed, $job->processed_units);
        $this->assertSame($reason, $job->failure_reason);
    }

    private function employmentInOrg(int $id, int $org): void
    {
        $this->people->add(new EmploymentSnapshot($id, $id, 'SYNTH-'.$id, '2020-01-01', '9999-12-31', '2020-01-01', orgUnitId: $org));
    }

    private function closePeriod(): void
    {
        AttendancePeriodClosure::query()->updateOrCreate(['month' => '2026-11'], ['status' => 'CLOSED', 'closed_by' => 10, 'closed_at' => $this->clock->now()]);
    }

    private function punch(string $date, string $time, string $suffix): void
    {
        PunchRecord::query()->create(['employment_id' => 1, 'punched_at_utc' => $date.'T'.$time.'Z', 'source' => 'IMPORT', 'raw_payload_hash' => hash('sha256', $date.$suffix), 'created_at' => $this->clock->now()]);
    }
}

final class RecalculationSubjectState implements AccessSubjectStateDirectory
{
    public bool $enabled = true;

    public int $version = 7;

    public function currentAuthVersion(int $userId): int
    {
        return $this->version;
    }

    public function isEnabled(int $userId): bool
    {
        return $this->enabled;
    }
}

final class RecalculationBindings implements AuthorityBindingRepository
{
    public bool $capability = true;

    public ?int $orgId = null;

    public function effectiveBindings(int $principalId, string $capabilityCode, int $authVersion, string $businessDate): array
    {
        if (! $this->capability || $capabilityCode !== 'time.attendance.manage') {
            return [];
        }

        return [new BindingGrant(1, $principalId, $capabilityCode, $this->orgId === null ? AnchorType::COMPANY : AnchorType::ORG_UNIT, $this->orgId, FieldProfile::P2_SENSITIVE, '2020-01-01', null, $authVersion, 'SYNTHETIC_TEST')];
    }
}

final class FailingRecalculationAuditRecorder implements AuditRecorder
{
    public bool $fail = false;

    public function __construct(private readonly AuditRecorder $inner) {}

    public function record(
        ?int $actorUserId,
        string $action,
        string $aggregateType,
        int|string $aggregateId,
        array $before = [],
        array $after = [],
        array $metadata = [],
    ): void {
        if ($this->fail) {
            throw new RuntimeException('Synthetic audit failure.');
        }

        $this->inner->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
    }
}
