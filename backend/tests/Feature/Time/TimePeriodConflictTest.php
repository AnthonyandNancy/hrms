<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\PayrollPeriodLockReader;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeavePolicyVersion;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Models\OvertimePolicyVersion;
use App\Modules\Time\Models\OvertimeRequest;
use App\Modules\Time\Services\BusinessCalendar;
use App\Modules\Time\Services\LeaveAccountService;
use App\Modules\Time\Services\LeaveApprovalService;
use App\Modules\Time\Services\LeaveLedgerService;
use App\Modules\Time\Services\LeaveRequestService;
use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Time\Services\TravelService;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Services\EffectExecutor;
use App\Shared\Exceptions\ConflictException;
use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\Time\FakeEmploymentDirectory;
use Tests\Support\Time\FakeTimeActorResolver;
use Tests\Support\Time\TimeTestFixtures;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

/** Real Time commands and Workflow effects retain the original conflict states. */
final class TimePeriodConflictTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    private FakeTimeActorResolver $timeActors;

    protected function setUp(): void
    {
        parent::setUp();
        $this->bootWorkflow();
        $this->clock->setNow(\Carbon\CarbonImmutable::parse('2026-12-10T09:00:00Z'));
        $this->artisan('workflow:seed-templates')->assertSuccessful();
        $people = new FakeEmploymentDirectory;
        $people->add(TimeTestFixtures::employment(1));
        $people->add(TimeTestFixtures::employment(2));
        $this->app->instance(EmploymentDirectory::class, $people);
        $this->timeActors = new FakeTimeActorResolver;
        $this->app->instance(TimeActorResolver::class, $this->timeActors);
        $assignees = $this->app->make(AssigneeDirectory::class);
        self::assertInstanceOf(FakeAssigneeDirectory::class, $assignees);
        $assignees->managers['employment:1'] = 20;
        app(BusinessCalendar::class)->configure('Asia/Shanghai', [1, 2, 3, 4, 5], 480);
        $this->app->instance(PayrollPeriodLockReader::class, new class implements PayrollPeriodLockReader
        {
            public function isFrozen(int $employmentId, string $period): bool
            {
                return false;
            }
        });
        $this->switchActor(10);
    }

    #[DataProvider('blockingTravelFacts')]
    public function test_travel_submission_rejects_each_original_state_without_business_writes(string $kind, string $state, string $reason): void
    {
        $this->conflictFact($kind, $state);
        $before = $this->businessCounts();
        $response = $this->postJson('/v1/travel/requests', $this->travelInput(), ['Idempotency-Key' => 'conflict-travel-submit'])
            ->assertConflict()->assertJsonPath('data.reason', $reason);
        if ($kind !== 'TRAVEL') {
            $response->assertJsonPath('data.conflict_type', $kind);
        }
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('nonBlockingTravelFacts')]
    public function test_travel_submission_keeps_terminal_facts_and_pending_overtime_allowed(string $kind, string $state): void
    {
        $this->conflictFact($kind, $state);
        $before = $this->businessCounts();
        $this->postJson('/v1/travel/requests', $this->travelInput(), ['Idempotency-Key' => 'conflict-travel-allowed'])->assertCreated();
        $before['cases']++;
        $before['business_trip_records']++;
        $before['time_period_locks']++;
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('blockingTravelFacts')]
    public function test_travel_change_reuses_submission_conflicts_and_creates_no_case(string $kind, string $state, string $reason): void
    {
        $travel = $this->pendingTravel('2026-12-01', '2026-12-02');
        $this->conflictFact($kind, $state);
        $before = $this->businessCounts();
        $response = $this->postJson('/v1/travel/requests/'.$travel['travel_id'].'/change', [
            ...$this->travelInput(), 'reason' => 'Synthetic schedule change.',
        ], ['Idempotency-Key' => 'conflict-travel-change'])->assertConflict()->assertJsonPath('data.reason', $reason);
        if ($kind !== 'TRAVEL') {
            $response->assertJsonPath('data.conflict_type', $kind);
        }
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('blockingTravelFacts')]
    public function test_initial_travel_effect_rechecks_current_facts_then_retries_once(string $kind, string $state, string $reason): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $fact = $this->conflictFact($kind, $state);
        $before = $this->businessCounts();
        $caseId = (int) $travel['case_id'];
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'conflict-travel-effect')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertConflictReason(fn () => app(TravelService::class)->applyDecidedCase($caseId, 20), $reason);
        self::assertSame($before, $this->businessCounts());
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'PENDING_APPROVAL']);
        $this->retireConflict($fact, $kind);
        $this->retryEffect($caseId);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'APPROVED']);
        $this->assertDatabaseCount('travel_attendance_links', 1);
    }

    #[DataProvider('blockingTravelFacts')]
    public function test_change_effect_rechecks_proposed_facts_and_preserves_original_link(string $kind, string $state, string $reason): void
    {
        $travel = $this->approvedTravel();
        $this->switchActor(10);
        $change = app(TravelService::class)->requestChange(1, (int) $travel['travel_id'], [
            ...$this->travelInput(), 'reason' => 'Synthetic proposed change.',
        ], 10);
        $fact = $this->conflictFact($kind, $state);
        $before = $this->businessCounts();
        $caseId = (int) $change['case_id'];
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'conflict-change-effect')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertConflictReason(fn () => app(TravelService::class)->applyDecidedCase($caseId, 20), $reason);
        self::assertSame($before, $this->businessCounts());
        $this->assertDatabaseHas('travel_request_changes', ['case_id' => $caseId, 'status' => 'PENDING']);
        $this->assertDatabaseHas('travel_attendance_links', ['travel_id' => $travel['travel_id'], 'from_date' => '2026-12-01', 'to_date' => '2026-12-02']);
        $this->retireConflict($fact, $kind);
        $this->retryEffect($caseId);
        $this->assertDatabaseHas('travel_request_changes', ['case_id' => $caseId, 'status' => 'APPLIED']);
        $this->assertDatabaseHas('travel_attendance_links', ['travel_id' => $travel['travel_id'], 'from_date' => '2026-12-08', 'to_date' => '2026-12-09', 'source_case_id' => $caseId]);
        $this->assertDatabaseCount('travel_attendance_links', 1);
    }

    public function test_change_excludes_its_own_approved_range(): void
    {
        $travel = $this->approvedTravel();
        $this->switchActor(10);
        $change = app(TravelService::class)->requestChange(1, (int) $travel['travel_id'], [
            ...$this->travelInput('2026-12-01', '2026-12-03'), 'reason' => 'Synthetic own range extension.',
        ], 10);
        $this->switchActor(20);
        $this->decideThroughApi((int) $change['case_id'], 'conflict-change-self')->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'to_date' => '2026-12-03']);
        $this->assertDatabaseCount('travel_attendance_links', 1);
    }

    public function test_change_checks_the_closed_original_month_before_creating_a_case(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $this->closeMonth('2026-12');
        $before = $this->businessCounts();
        $this->postJson('/v1/travel/requests/'.$travel['travel_id'].'/change', [
            ...$this->travelInput('2027-01-05', '2027-01-06'), 'reason' => 'Synthetic cross month change.',
        ], ['Idempotency-Key' => 'conflict-change-old-closed'])->assertConflict()
            ->assertJsonPath('data.reason', 'PERIOD_CLOSED')->assertJsonPath('data.period', '2026-12');
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('changeDecisions')]
    public function test_change_effect_checks_proposed_month_even_when_rejecting(string $action): void
    {
        $travel = $this->approvedTravel();
        $this->switchActor(10);
        $change = app(TravelService::class)->requestChange(1, (int) $travel['travel_id'], [
            ...$this->travelInput('2027-01-05', '2027-01-06'), 'reason' => 'Synthetic future change.',
        ], 10);
        $this->closeMonth('2027-01');
        $this->clock->setNow(\Carbon\CarbonImmutable::parse('2027-01-10T09:00:00Z'));
        $before = $this->businessCounts();
        $this->switchActor(20);
        if ($action === 'REJECT') {
            $this->decideThroughApi((int) $change['case_id'], 'conflict-change-new-closed', $action)
                ->assertConflict()->assertJsonPath('data.reason', 'OUTCOME_EFFECT_FAILED');
            $this->assertDatabaseHas('cases', ['id' => $change['case_id'], 'status' => 'SUBMITTED', 'effect_status' => 'NONE']);
            $this->assertDatabaseMissing('decisions', ['case_id' => $change['case_id']]);
            $this->assertDatabaseMissing('effects', ['case_id' => $change['case_id']]);
            CaseModel::query()->whereKey($change['case_id'])->update(['status' => 'REJECTED']);
        } else {
            $this->decideThroughApi((int) $change['case_id'], 'conflict-change-new-closed', $action)
                ->assertOk()->assertJsonPath('data.effect_status', 'FAILED');
        }
        $this->assertConflictReason(fn () => app(TravelService::class)->applyDecidedCase((int) $change['case_id'], 20), 'PERIOD_CLOSED');
        self::assertSame($before, $this->businessCounts());
        $this->assertDatabaseHas('travel_request_changes', ['case_id' => $change['case_id'], 'status' => 'PENDING']);
    }

    public function test_change_rolls_back_when_discovered_range_changes_before_owner_lock(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $before = $this->businessCounts();
        $changed = false;
        DB::listen(static function (QueryExecuted $query) use ($travel, &$changed): void {
            if (! $changed && str_contains(strtolower($query->sql), 'select') && str_contains(strtolower($query->sql), '"cases"')) {
                $changed = true;
                BusinessTripRecord::query()->whereKey($travel['travel_id'])->update(['from_date' => '2026-11-30']);
            }
        });
        try {
            $this->postJson('/v1/travel/requests/'.$travel['travel_id'].'/change', [
                ...$this->travelInput(), 'reason' => 'Synthetic retry guard.',
            ], ['Idempotency-Key' => 'conflict-change-stale'])->assertConflict()->assertJsonPath('data.reason', 'TRAVEL_REQUEST_CHANGED');
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }
        self::assertTrue($changed);
        self::assertSame($before, $this->businessCounts());
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'from_date' => '2026-12-08']);
    }

    public function test_change_rejects_a_root_case_with_another_subject_before_writing(): void
    {
        $travel = $this->pendingTravel('2026-12-01', '2026-12-02');
        CaseModel::query()->whereKey($travel['case_id'])->update(['subject_id' => 2]);
        $before = $this->businessCounts();
        $this->postJson('/v1/travel/requests/'.$travel['travel_id'].'/change', [
            ...$this->travelInput(), 'reason' => 'Synthetic subject mismatch.',
        ], ['Idempotency-Key' => 'conflict-change-subject'])->assertConflict()->assertJsonPath('data.reason', 'TRAVEL_CASE_SUBJECT_MISMATCH');
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('activeTravelStates')]
    public function test_overtime_submission_rejects_active_travel_at_inclusive_endpoint_without_case(string $state): void
    {
        $this->overtimePolicy();
        $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->postJson('/v1/time/overtime/requests', [
            'employment_id' => 1, 'business_date' => '2026-12-09', 'declared_minutes' => 90, 'reason' => 'Synthetic travel overtime conflict.',
        ], ['Idempotency-Key' => 'conflict-overtime-submit'])->assertConflict()->assertJsonPath('data.reason', 'ACTIVE_TRAVEL_CONFLICT');
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('activeTravelStates')]
    public function test_overtime_effect_rechecks_travel_then_retry_does_not_confirm_or_settle(string $state): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-09', 90, 'Synthetic pending overtime.', 10);
        $fact = $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->switchActor(20);
        $this->decideThroughApi((int) $request->case_id, 'conflict-overtime-effect')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertConflictReason(fn () => app(OvertimeRequestService::class)->applyDecidedCase((int) $request->case_id, 20), 'ACTIVE_TRAVEL_CONFLICT');
        self::assertSame($before, $this->businessCounts());
        self::assertSame('SUBMITTED', $request->refresh()->status);
        $this->retireConflict($fact, 'TRAVEL');
        $this->retryEffect((int) $request->case_id);
        self::assertSame('APPROVED', $request->refresh()->status);
        self::assertNull($request->confirmed_minutes);
        self::assertNull($request->policy_snapshot_json);
        $this->assertDatabaseCount('overtime_records', 0);
        $this->assertDatabaseCount('overtime_settlements', 0);
    }

    #[DataProvider('activeTravelStates')]
    public function test_confirmation_rechecks_travel_before_record_or_snapshot_writes(string $state): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-09', 90, 'Synthetic approved overtime.', 10);
        $this->switchActor(20);
        $this->decideThroughApi((int) $request->case_id, 'conflict-overtime-approve')->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');
        $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->postJson('/v1/time/overtime/requests/'.$request->id.'/confirm', ['confirmed_minutes' => 60], [
            'Idempotency-Key' => 'conflict-overtime-confirm',
        ])->assertConflict()->assertJsonPath('data.reason', 'ACTIVE_TRAVEL_CONFLICT');
        self::assertSame($before, $this->businessCounts());
        self::assertSame('APPROVED', $request->refresh()->status);
        self::assertNull($request->confirmed_minutes);
        self::assertNull($request->policy_snapshot_json);
    }

    #[DataProvider('activeTravelStates')]
    public function test_leave_preview_reports_active_travel_without_durable_locks_or_business_writes(string $state): void
    {
        $this->leaveFixture();
        $beforePreview = $this->businessCounts();
        $this->postJson('/v1/time/leave/preview', $this->leaveInput())->assertOk()->assertJsonPath('data.conflicts', []);
        self::assertSame($beforePreview, $this->businessCounts());
        $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->postJson('/v1/time/leave/preview', $this->leaveInput())->assertOk()
            ->assertJsonPath('data.conflicts.0.code', 'ACTIVE_TRAVEL_CONFLICT')->assertJsonPath('data.conflicts.0.severity', 'BLOCKING');
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('activeTravelStates')]
    public function test_leave_submission_rechecks_active_travel_after_an_earlier_clear_preview(string $state): void
    {
        $this->leaveFixture();
        $this->postJson('/v1/time/leave/preview', $this->leaveInput())->assertOk()->assertJsonPath('data.conflicts', []);
        $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->postJson('/v1/time/leave/requests', $this->leaveInput(), ['Idempotency-Key' => 'conflict-leave-submit'])
            ->assertConflict()->assertJsonPath('data.reason', 'ACTIVE_TRAVEL_CONFLICT');
        self::assertSame($before, $this->businessCounts());
    }

    #[DataProvider('activeTravelStates')]
    public function test_leave_effect_rechecks_travel_and_failure_keeps_the_reservation(string $state): void
    {
        $this->leaveFixture();
        $leave = app(LeaveRequestService::class)->request(1, 10, 'SYN-CONFLICT', '2026-12-09', '2026-12-09', false, 'Synthetic pending leave.');
        $caseId = (int) $leave['case_id'];
        $fact = $this->conflictFact('TRAVEL', $state);
        $before = $this->businessCounts();
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'conflict-leave-effect')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertConflictReason(fn () => app(LeaveApprovalService::class)->applyApprovedCase($caseId, 20), 'ACTIVE_TRAVEL_CONFLICT');
        self::assertSame($before, $this->businessCounts());
        $this->assertDatabaseHas('leave_request_projections', ['case_id' => $caseId, 'state' => 'SUBMITTED']);
        $this->assertDatabaseMissing('leave_ledger_entries', ['case_id' => $caseId, 'account' => 'CONSUME']);
        $this->assertDatabaseMissing('leave_ledger_entries', ['case_id' => $caseId, 'account' => 'RELEASE']);
        $this->retireConflict($fact, 'TRAVEL');
        $this->retryEffect($caseId);
        $this->assertDatabaseHas('leave_request_projections', ['case_id' => $caseId, 'state' => 'APPROVED']);
        self::assertSame(1, DB::table('leave_ledger_entries')->where('case_id', $caseId)->where('account', 'CONSUME')->count());
    }

    #[DataProvider('pendingSettlementsWithActiveTravel')]
    public function test_pending_settlement_releases_the_hold_despite_active_travel(string $travelState, string $targetState): void
    {
        $this->leaveFixture();
        $leave = app(LeaveRequestService::class)->request(1, 10, 'SYN-CONFLICT', '2026-12-09', '2026-12-09', false, 'Synthetic pending settlement.');
        $caseId = (int) $leave['case_id'];
        $travel = $this->conflictFact('TRAVEL', $travelState);
        $travelBefore = $travel->refresh()->getRawOriginal();
        $reserve = LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->firstOrFail();
        $reserveBefore = $reserve->getRawOriginal();
        $before = $this->businessCounts();

        try {
            $result = app(LeaveApprovalService::class)->settlePendingCase($caseId, $targetState, 20);
        } catch (ConflictException $exception) {
            self::fail('Pure pending settlement must release the hold; received '.($exception->details()['reason'] ?? 'UNKNOWN').'.');
        }

        self::assertSame([
            'case_id' => $caseId, 'state' => $targetState, 'released_minutes' => 480, 'replayed' => false,
        ], $result);
        $this->assertDatabaseHas('leave_request_projections', ['case_id' => $caseId, 'state' => $targetState]);
        $release = LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->sole();
        self::assertSame(480, (int) $release->quantity_minutes);
        self::assertSame('LEAVE_REQUEST', $release->source_type);
        self::assertSame((string) $caseId, $release->source_id);
        self::assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->whereIn('account', ['CONSUME', 'REVERSE'])->count());
        self::assertSame(0, (int) LeaveLedgerEntry::query()->where('case_id', $caseId)->whereIn('account', ['RESERVE', 'RELEASE'])->sum('quantity_minutes'));
        self::assertSame($reserveBefore, $reserve->refresh()->getRawOriginal());
        self::assertSame($travelBefore, $travel->refresh()->getRawOriginal());
        $before['leave_ledger_entries']++;
        self::assertSame($before, $this->businessCounts());
        self::assertSame(1, DB::table('audit_events')->where('action', 'time.leave.request.pending_settled')->count());

        $replay = app(LeaveApprovalService::class)->settlePendingCase($caseId, $targetState, 20);

        self::assertSame([
            'case_id' => $caseId, 'state' => $targetState, 'released_minutes' => 0, 'replayed' => true,
        ], $replay);
        self::assertSame($before, $this->businessCounts());
        self::assertSame(1, DB::table('audit_events')->where('action', 'time.leave.request.pending_settled')->count());
        self::assertSame($travelBefore, $travel->refresh()->getRawOriginal());
    }

    #[DataProvider('inactiveTravelStates')]
    public function test_reverse_checks_allow_terminal_travel_without_adding_overtime_leave_exclusion(string $state): void
    {
        $this->overtimePolicy();
        $this->leaveFixture();
        $this->conflictFact('TRAVEL', $state);
        app(OvertimeRequestService::class)->apply(1, '2026-12-09', 60, 'Synthetic allowed overtime.', 10);
        app(LeaveRequestService::class)->request(1, 10, 'SYN-CONFLICT', '2026-12-09', '2026-12-09', false, 'Synthetic allowed leave.');
        $this->assertDatabaseCount('overtime_requests', 1);
        $this->assertDatabaseCount('leave_request_projections', 1);
        self::assertSame(2, CaseModel::query()->count());
    }

    public function test_reverse_checks_allow_the_day_after_active_travel(): void
    {
        $this->overtimePolicy();
        $this->leaveFixture();
        $this->conflictFact('TRAVEL', 'APPROVED');
        app(OvertimeRequestService::class)->apply(1, '2026-12-10', 60, 'Synthetic adjacent overtime.', 10);
        app(LeaveRequestService::class)->request(1, 10, 'SYN-CONFLICT', '2026-12-10', '2026-12-10', false, 'Synthetic adjacent leave.');
        $this->assertDatabaseCount('overtime_requests', 1);
        $this->assertDatabaseCount('leave_request_projections', 1);
    }

    /** @return array<string, array{string, string, string}> */
    public static function blockingTravelFacts(): array
    {
        return [
            'pending travel' => ['TRAVEL', 'PENDING_APPROVAL', 'TRAVEL_OVERLAP'],
            'approved travel' => ['TRAVEL', 'APPROVED', 'TRAVEL_OVERLAP'],
            'submitted leave' => ['LEAVE', 'SUBMITTED', 'TRAVEL_TIME_CONFLICT'],
            'approved leave' => ['LEAVE', 'APPROVED', 'TRAVEL_TIME_CONFLICT'],
            'consumed leave' => ['LEAVE', 'CONSUMED', 'TRAVEL_TIME_CONFLICT'],
            'approved overtime' => ['OVERTIME', 'APPROVED', 'TRAVEL_TIME_CONFLICT'],
            'confirmed overtime' => ['OVERTIME', 'CONFIRMED', 'TRAVEL_TIME_CONFLICT'],
            'worked attendance' => ['ATTENDANCE', 'NORMAL', 'TRAVEL_TIME_CONFLICT'],
        ];
    }

    /** @return array<string, array{string, string}> */
    public static function nonBlockingTravelFacts(): array
    {
        return [
            'rejected travel' => ['TRAVEL', 'REJECTED'], 'cancelled travel' => ['TRAVEL', 'CANCELLED'],
            'completed travel' => ['TRAVEL', 'COMPLETED'], 'rejected leave' => ['LEAVE', 'REJECTED'],
            'cancelled leave' => ['LEAVE', 'CANCELLED'], 'revoked leave' => ['LEAVE', 'REVOKED'],
            'returned leave' => ['LEAVE', 'RETURNED'], 'withdrawn leave' => ['LEAVE', 'WITHDRAWN'],
            'rejected overtime' => ['OVERTIME', 'REJECTED'], 'cancelled overtime' => ['OVERTIME', 'CANCELLED'],
            'submitted overtime' => ['OVERTIME', 'SUBMITTED'], 'attendance without work' => ['ATTENDANCE', 'ABSENT'],
        ];
    }

    /** @return array<string, array{string}> */
    public static function activeTravelStates(): array
    {
        return ['pending' => ['PENDING_APPROVAL'], 'approved' => ['APPROVED']];
    }

    /** @return array<string, array{string, string}> */
    public static function pendingSettlementsWithActiveTravel(): array
    {
        return [
            'pending travel rejected leave' => ['PENDING_APPROVAL', 'REJECTED'],
            'pending travel withdrawn leave' => ['PENDING_APPROVAL', 'WITHDRAWN'],
            'pending travel returned leave' => ['PENDING_APPROVAL', 'RETURNED'],
            'approved travel rejected leave' => ['APPROVED', 'REJECTED'],
            'approved travel withdrawn leave' => ['APPROVED', 'WITHDRAWN'],
            'approved travel returned leave' => ['APPROVED', 'RETURNED'],
        ];
    }

    /** @return array<string, array{string}> */
    public static function inactiveTravelStates(): array
    {
        return ['rejected' => ['REJECTED'], 'cancelled' => ['CANCELLED'], 'completed' => ['COMPLETED']];
    }

    /** @return array<string, array{string}> */
    public static function changeDecisions(): array
    {
        return ['approve' => ['APPROVE'], 'reject' => ['REJECT']];
    }

    private function conflictFact(string $kind, string $state): Model
    {
        return match ($kind) {
            'TRAVEL' => BusinessTripRecord::query()->create([
                'employment_id' => 1, 'from_date' => '2026-12-09', 'to_date' => '2026-12-09',
                'destination' => 'Synthetic competing city', 'purpose' => 'Synthetic competing trip.',
                'status' => $state, 'created_at' => $this->clock->now(),
            ]),
            'LEAVE' => LeaveRequestProjection::query()->create([
                'employment_id' => 1, 'actor_user_id' => 10, 'leave_type_id' => (int) $this->leaveFixture()->id,
                'case_id' => 900001, 'from_date' => '2026-12-09', 'to_date' => '2026-12-09',
                'minutes' => 480, 'state' => $state,
            ]),
            'OVERTIME' => OvertimeRequest::query()->create([
                'employment_id' => 1, 'business_date' => '2026-12-09', 'declared_minutes' => 60,
                'confirmed_minutes' => $state === 'CONFIRMED' ? 60 : null, 'status' => $state,
                'reason' => 'Synthetic competing overtime.', 'recorded_at' => $this->clock->now(),
            ]),
            'ATTENDANCE' => AttendanceDay::query()->create([
                'employment_id' => 1, 'business_date' => '2026-12-09', 'scheduled_minutes' => 480,
                'worked_minutes' => $state === 'NORMAL' ? 30 : 0, 'overtime_minutes' => 0,
                'status' => $state, 'rule_version' => 'SYN-CONFLICT', 'source_hash' => str_repeat('c', 64),
                'calculated_at' => $this->clock->now(),
            ]),
            default => throw new \LogicException('Unknown synthetic conflict kind.'),
        };
    }

    private function retireConflict(Model $fact, string $kind): void
    {
        $fact->forceFill(match ($kind) {
            'TRAVEL', 'OVERTIME' => ['status' => 'CANCELLED'],
            'LEAVE' => ['state' => 'REVOKED'], 'ATTENDANCE' => ['worked_minutes' => 0],
            default => throw new \LogicException('Unknown synthetic conflict kind.'),
        })->save();
    }

    /** @return array<string, mixed> */
    private function travelInput(string $from = '2026-12-08', string $to = '2026-12-09'): array
    {
        return ['employment_id' => 1, 'from_date' => $from, 'to_date' => $to,
            'destination' => 'Synthetic destination', 'purpose' => 'Synthetic conflict regression.'];
    }

    /** @return array<string, mixed> */
    private function leaveInput(): array
    {
        return ['employment_id' => 1, 'leaveTypeCode' => 'SYN-CONFLICT', 'startDate' => '2026-12-09',
            'endDate' => '2026-12-09', 'halfDay' => false, 'reason' => 'Synthetic leave conflict regression.'];
    }

    /** @return array<string, mixed> */
    private function pendingTravel(string $from, string $to): array
    {
        return app(TravelService::class)->openRequest(1, $this->travelInput($from, $to), 10);
    }

    /** @return array<string, mixed> */
    private function approvedTravel(): array
    {
        $travel = $this->pendingTravel('2026-12-01', '2026-12-02');
        $this->switchActor(20);
        $this->decideThroughApi((int) $travel['case_id'], 'conflict-original-approve')->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');

        return $travel;
    }

    private function closeMonth(string $month): void
    {
        AttendancePeriodClosure::query()->create(['month' => $month, 'status' => AttendancePeriodClosure::STATUS_CLOSED,
            'closed_at' => $this->clock->now(), 'closed_by' => 10]);
    }

    private function leaveFixture(): LeaveType
    {
        $type = LeaveType::query()->create([
            'code' => 'SYN-CONFLICT', 'name' => 'Synthetic conflict leave', 'is_statutory' => false,
            'is_annual' => false, 'unit' => 'DAY', 'annual_entitlement_days' => '10.00',
            'requires_attachment' => false, 'allow_negative' => false, 'status' => 'ACTIVE',
            'legal_basis' => 'SYNTHETIC-CONFLICT-TEST', 'created_at' => $this->clock->now(),
        ]);
        LeavePolicyVersion::query()->create([
            'leave_type_id' => (int) $type->id, 'version' => 1, 'status' => 'PUBLISHED',
            'effective_from' => '2026-01-01', 'effective_to' => '9999-12-31',
            'applies_to_json' => ['scope' => 'COMPANY'], 'accrual_json' => ['mode' => 'ANNUAL_FIXED', 'minutes_per_year' => 4800],
            'payroll_treatment' => 'PAID', 'min_notice_days' => 0, 'allow_half_day' => true,
            'published_at' => $this->clock->now(), 'published_by' => 10, 'created_at' => $this->clock->now(),
        ]);
        app(LeaveAccountService::class)->ensureAccount(1, (int) $type->id, '2026-01-01');
        app(LeaveLedgerService::class)->grant(1, (int) $type->id, 4800, '2026-01-01', 'ACCRUAL', 'SYN-CONFLICT-2026', 'Synthetic opening grant.');

        return $type;
    }

    private function overtimePolicy(): void
    {
        OvertimePolicyVersion::query()->create([
            'version' => 1, 'status' => OvertimePolicyVersion::STATUS_PUBLISHED,
            'effective_from' => '2026-01-01', 'effective_to' => '2026-12-31',
            'time_unit_minutes' => 30, 'multiplier' => '1.500000', 'statutory_holiday_multiplier' => '3.000000',
            'allow_pay' => true, 'allow_timeoff' => true, 'allocation' => 'EMPLOYEE_CHOICE', 'rounding' => 'HALF_UP',
            'legal_basis' => 'Synthetic conflict overtime policy', 'published_at' => $this->clock->now(),
            'published_by' => 10, 'created_at' => $this->clock->now(),
        ]);
    }

    /** @return array<string, int> */
    private function businessCounts(): array
    {
        $counts = [];
        foreach (['cases', 'business_trip_records', 'travel_request_changes', 'travel_attendance_links', 'leave_accounts',
            'leave_request_projections', 'leave_ledger_entries', 'overtime_requests', 'overtime_records',
            'overtime_settlements', 'timeoff_ledger_entries', 'attendance_days', 'time_period_locks'] as $table) {
            $counts[$table] = DB::table($table)->count();
        }

        return $counts;
    }

    private function assertConflictReason(Closure $operation, string $reason): void
    {
        try {
            $operation();
            self::fail('The owning Time command must reject the current conflict.');
        } catch (ConflictException $exception) {
            self::assertSame($reason, $exception->details()['reason'] ?? null);
        }
    }

    private function retryEffect(int $caseId): void
    {
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        app(EffectExecutor::class)->retry((int) $effect->id, $this->principalResolver->resolve());
        app(EffectExecutor::class)->apply((int) $effect->id);
        self::assertSame(EffectStatus::APPLIED, $effect->refresh()->status);
        self::assertSame(2, (int) $effect->attempts);
    }

    private function switchActor(int $userId): void
    {
        $capabilities = ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'workflow.case.admin',
            'time.travel.read', 'time.travel.request', 'time.travel.approve', 'time.overtime.read', 'time.overtime.request',
            'time.overtime.confirm', 'time.overtime.manage', 'time.leave.read', 'time.leave.request',
            'time.leave.request.cancel', 'time.leave.admin'];
        $this->actAs($userId, $capabilities);
        $this->timeActors->setActor(TimeTestFixtures::actor(userId: $userId, employmentId: null, scope: 'COMPANY', capabilities: $capabilities));
    }
}
