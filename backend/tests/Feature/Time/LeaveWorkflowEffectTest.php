<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\PayrollInputDirectory;
use App\Modules\Time\Contracts\PayrollPeriodLockReader;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeavePolicyVersion;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Models\TimePayrollFactRow;
use App\Modules\Time\Models\TimePayrollFactVersion;
use App\Modules\Time\Services\BusinessCalendar;
use App\Modules\Time\Services\LeaveAccountService;
use App\Modules\Time\Services\LeaveBalanceService;
use App\Modules\Time\Services\LeaveLedgerService;
use App\Modules\Time\Services\LeavePolicyService;
use App\Modules\Time\Services\LeaveRequestService;
use App\Modules\Time\Services\TimeFactVersionService;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\EffectHandler;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Domain\EffectResult;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Services\EffectExecutor;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\Time\FakeEmploymentDirectory;
use Tests\Support\Time\FakeTimeActorResolver;
use Tests\Support\Time\TimeTestFixtures;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

/**
 * T07: leave approval and reversal are real Workflow domain effects.
 *
 * The cases below are opened and approved through the production Time ->
 * Workflow adapter and the real DecisionService. No test calls
 * LeaveApprovalService directly; its only entry point here is time.leave.apply.
 */
final class LeaveWorkflowEffectTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        $this->bootWorkflow();
        $this->clock->setNow(\Carbon\CarbonImmutable::parse('2026-12-10T09:00:00Z'));
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        /** @var FakeAssigneeDirectory $assignees */
        $assignees = $this->app->make(AssigneeDirectory::class);
        $assignees->managers['employment:1'] = 20;

        app(BusinessCalendar::class)->configure('Asia/Shanghai', [1, 2, 3, 4, 5], 480);
        $this->bindOpenPayrollPeriods();
    }

    public function test_real_workflow_approval_posts_exactly_one_consume_through_the_domain_effect(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);

        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-08', '2026-12-08');

        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame('time.leave.apply', $effect->effect_type);
        $this->assertSame(EffectStatus::APPLIED, $effect->status);

        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertDatabaseHas('leave_ledger_entries', [
            'case_id' => $caseId,
            'account' => 'CONSUME',
            'quantity_minutes' => -480,
            'source_type' => 'LEAVE_REQUEST',
        ]);
        $this->assertSame('APPROVED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
    }

    public function test_replaying_the_decision_and_effect_does_not_duplicate_consumption(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);

        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();

        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-approve-'.$caseId)->assertOk();
        $this->decideThroughApi($caseId, 'leave-approve-'.$caseId)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        app(EffectExecutor::class)->apply((int) $effect->id);
        app(EffectExecutor::class)->apply((int) $effect->id);

        $this->assertSame(1, Effect::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
        $this->assertSame(-480, (int) LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'CONSUME')
            ->value('quantity_minutes'));
    }

    public function test_revoke_writes_one_reverse_and_payroll_net_drops_to_zero_on_replay(): void
    {
        $type = $this->leaveType('UNPAID');
        $this->policy((int) $type->id, 'UNPAID');
        $this->fundAccount($type);

        $caseId = $this->requestLeave((int) $type->id, 'UNPAID', '2026-12-08', '2026-12-08');

        $directory = $this->app->make(PayrollInputDirectory::class);
        $before = $directory->attendanceForPeriod(1, '2026-12');
        $this->assertNotNull($before);
        $this->assertSame(480, $before->unpaidLeaveMinutes);
        $this->assertSame(0, $before->paidLeaveMinutes);

        $this->actAs(20);
        $first = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Synthetic management revocation.',
            revoke: true,
            managerOverride: true,
        );
        $this->assertSame('REVOKED', $first['state']);
        $this->assertSame(480, $first['reversed_minutes']);
        $this->assertSame(0, $first['released_minutes']);

        $replay = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Synthetic management revocation replay.',
            revoke: true,
            managerOverride: true,
        );
        $this->assertTrue($replay['replayed']);
        $this->assertSame(1, LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'REVERSE')
            ->where('source_type', 'LEAVE_REVOKE')
            ->count());
        $this->assertSame(480, (int) LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'REVERSE')
            ->value('quantity_minutes'));

        $after = $directory->attendanceForPeriod(1, '2026-12');
        $this->assertNotNull($after);
        $this->assertSame(0, $after->unpaidLeaveMinutes);
        $this->assertSame(0, $after->paidLeaveMinutes);

        $applyEffect = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.leave.apply')
            ->firstOrFail();
        $reversalEffect = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.leave.reverse')
            ->firstOrFail();
        $this->assertSame((int) $applyEffect->id, (int) $reversalEffect->reversal_of_id);
        $this->assertSame('Synthetic management revocation.', (string) ($reversalEffect->payload_json['reversal_reason'] ?? ''));
        $this->assertDatabaseHas('audit_events', ['action' => 'workflow.effect.reversed']);
        $this->assertDatabaseHas('outbox_events', ['event_type' => 'workflow.effect.reversed.v1']);
        $this->getJson("/v1/cases/{$caseId}")
            ->assertOk()
            ->assertJsonPath('data.effects.1.reversal_of_id', (int) $applyEffect->id)
            ->assertJsonPath('data.effects.1.reversal_reason', 'Synthetic management revocation.');
    }

    public function test_failed_reverse_handler_keeps_original_effect_and_time_projection_approved_then_retry_succeeds(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-08', '2026-12-08');
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        $workingRegistry = $this->app->make(EffectRegistry::class);

        $failing = new class implements EffectHandler
        {
            public function supports(string $effectType): bool
            {
                return $effectType === 'time.leave.reverse';
            }

            public function apply(Effect $effect): EffectResult
            {
                throw new \RuntimeException('Synthetic apply failure.');
            }

            public function reverse(Effect $effect): EffectResult
            {
                throw new \RuntimeException('Synthetic reverse handler failure.');
            }
        };
        $this->bindEffectHandler($failing, 'time.leave.reverse');

        $this->actAs(20);
        try {
            app(LeaveRequestService::class)->cancel(
                caseId: $caseId,
                actorUserId: 20,
                reason: 'Synthetic reversal failure.',
                revoke: true,
                managerOverride: true,
            );
            $this->fail('A failed Workflow reversal must abort Time revocation.');
        } catch (ConflictException $exception) {
            $this->assertContains(
                $exception->details()['reason'] ?? '',
                ['EFFECT_REVERSAL_FAILED', 'PERIOD_CLOSED'],
            );
        }

        $this->assertSame(EffectStatus::APPLIED, Effect::query()->whereKey($effect->id)->firstOrFail()->status);
        $this->assertSame('APPROVED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame(0, LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'REVERSE')
            ->count());
        $this->assertDatabaseCount('effects', 1);

        $this->app->instance(EffectRegistry::class, $workingRegistry);
        $retry = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Synthetic reversal retry.',
            revoke: true,
            managerOverride: true,
        );

        $this->assertSame('REVOKED', $retry['state']);
        $this->assertSame(480, $retry['reversed_minutes']);
        $this->assertSame(EffectStatus::REVERSED, Effect::query()->whereKey($effect->id)->firstOrFail()->status);
        $this->assertSame(1, LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'REVERSE')
            ->count());
        $this->assertDatabaseCount('effects', 2);
    }

    public function test_partial_and_unpaid_policies_enter_payroll_from_first_class_treatment_columns(): void
    {
        $partial = $this->leaveType('PARTIAL_CARE');
        $partialPolicyId = $this->policy((int) $partial->id, 'PARTIAL', 500_000);
        $this->fundAccount($partial);
        $this->requestLeave((int) $partial->id, 'PARTIAL_CARE', '2026-12-07', '2026-12-07');

        $unpaid = $this->leaveType('UNPAID_FAMILY');
        $this->policy((int) $unpaid->id, 'UNPAID');
        $this->fundAccount($unpaid);
        $this->requestLeave((int) $unpaid->id, 'UNPAID_FAMILY', '2026-12-08', '2026-12-08');

        $stored = LeavePolicyVersion::query()->whereKey($partialPolicyId)->firstOrFail();
        $this->assertSame('PARTIAL', strtoupper((string) $stored->getAttribute('payroll_treatment')));
        $this->assertSame(500_000, (int) $stored->getAttribute('paid_ratio_scaled'));

        $input = $this->app->make(PayrollInputDirectory::class)->attendanceForPeriod(1, '2026-12');
        $this->assertNotNull($input);
        $this->assertSame(240, $input->paidLeaveMinutes);
        $this->assertSame(720, $input->unpaidLeaveMinutes);
    }

    public function test_unresolved_policy_blocks_submission_before_a_case_is_created(): void
    {
        $type = $this->leaveType('UNRESOLVED_CARE');
        $this->policy((int) $type->id, null);
        $this->fundAccount($type);

        $this->actAs(10);
        try {
            app(LeaveRequestService::class)->request(
                employmentId: 1,
                userId: 10,
                leaveTypeCode: 'UNRESOLVED_CARE',
                fromDate: '2026-12-08',
                toDate: '2026-12-08',
                halfDay: false,
                reason: 'Unresolved treatment must be blocked.',
            );
            $this->fail('Unresolved payroll treatment must block submission.');
        } catch (ConflictException $exception) {
            $this->assertSame('LEAVE_PAYROLL_TREATMENT_UNRESOLVED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(0, CaseModel::query()->where('type', 'LEAVE_REQUEST')->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->where('source_type', 'LEAVE_REQUEST')->count());
    }

    public function test_revoke_of_an_approved_leave_in_a_closed_month_returns_period_closed(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-08', '2026-12-08');

        AttendancePeriodClosure::query()->create([
            'month' => '2026-12',
            'status' => AttendancePeriodClosure::STATUS_CLOSED,
            'closed_by' => 10,
            'closed_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);

        $this->actAs(20);

        try {
            app(LeaveRequestService::class)->cancel(
                caseId: $caseId,
                actorUserId: 20,
                reason: 'Synthetic closed-month revocation.',
                revoke: true,
                managerOverride: true,
            );
            $this->fail('A closed Time month must reject leave revocation.');
        } catch (ConflictException $exception) {
            $this->assertSame('PERIOD_CLOSED', $exception->details()['reason'] ?? null);
            $this->assertSame('2026-12', $exception->details()['period'] ?? null);
        }

        $this->assertSame(0, LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'REVERSE')
            ->count());
        $this->assertSame('APPROVED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
    }

    public function test_cross_month_projection_and_closed_fact_rows_do_not_double_count_net_minutes(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);

        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-30', '2027-01-04');

        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());

        app(TimeFactVersionService::class)->close('2026-12', 10);
        app(TimeFactVersionService::class)->close('2027-01', 10);

        $december = $this->leaveFactMinutes('2026-12');
        $january = $this->leaveFactMinutes('2027-01');

        $this->assertSame([480, 480], $december);
        $this->assertSame([480, 480], $january);
        $this->assertSame(1920, array_sum($december) + array_sum($january));
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
    }

    public function test_rejecting_a_pending_leave_releases_the_reservation_and_settles_projection(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-08', '2026-12-08');

        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->count());
        $this->assertSame('SUBMITTED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));

        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-reject-'.$caseId, 'REJECT', ['comment' => 'Synthetic rejection.'])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'REJECTED');

        $this->assertSame('REJECTED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertSame(480, (int) LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'RELEASE')
            ->value('quantity_minutes'));
        $this->assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
        $this->assertDatabaseHas('effects', [
            'case_id' => $caseId,
            'effect_type' => 'time.leave.pending.release',
            'status' => 'APPLIED',
        ]);
    }

    public function test_returning_a_pending_leave_releases_the_reservation_without_changing_workflow_to_withdrawn(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');

        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-return-'.$caseId, 'RETURN', ['comment' => 'Need more evidence.'])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'SUBMITTED');

        $this->assertSame('RETURNED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
    }

    public function test_withdrawing_a_pending_leave_releases_the_reservation(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-10', '2026-12-10');

        $this->actAs(10);
        $this->postJson("/v1/cases/{$caseId}/withdraw", [
            'comment' => 'Synthetic withdrawal.',
        ], ['Idempotency-Key' => 'leave-withdraw-'.$caseId])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'WITHDRAWN');

        $this->assertSame('WITHDRAWN', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'CONSUME')->count());
    }

    #[DataProvider('effectiveLeaveStatesAndDates')]
    public function test_approved_or_consumed_leave_rejects_explicit_false_without_business_changes(string $state, string $leaveDate): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', $leaveDate, $leaveDate);
        if ($state === 'CONSUMED') {
            LeaveRequestProjection::query()->where('case_id', $caseId)->update(['state' => $state]);
        }
        $this->actAsLeaveRequester();
        $before = $this->pendingWorkflowSnapshot();
        $balanceBefore = app(LeaveBalanceService::class)->forType(1, (int) $type->id, $leaveDate);
        $payload = ['reason' => 'Synthetic explicit non-revocation rejection.', 'revoke' => false];
        $key = 'leave-explicit-false-'.$state.'-'.$leaveDate;

        foreach ([$key, $key, $key.'-new'] as $attemptKey) {
            $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, ['Idempotency-Key' => $attemptKey])
                ->assertConflict()
                ->assertJsonPath('data.reason', 'LEAVE_REVOCATION_REQUIRED')
                ->assertJsonPath('data.state', $state);
            $this->assertSame($before, $this->pendingWorkflowSnapshot());
            $this->assertSame($balanceBefore, app(LeaveBalanceService::class)->forType(1, (int) $type->id, $leaveDate));
        }
    }

    #[DataProvider('cancelFlags')]
    public function test_pending_cancellation_follows_server_state_and_reports_its_workflow_release(?bool $revoke): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        $reserve = LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->firstOrFail();
        $reserveBefore = $this->ledgerSnapshot($reserve);
        $this->actAsLeaveRequester();
        $payload = ['reason' => 'Synthetic server-selected pending cancellation.'];
        if ($revoke !== null) {
            $payload['revoke'] = $revoke;
        }
        $key = 'leave-server-selected-pending-'.$caseId;

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, ['Idempotency-Key' => $key])
            ->assertOk()->assertJsonPath('data.state', 'CANCELLED')
            ->assertJsonPath('data.applicationStatus', 'WITHDRAWN')
            ->assertJsonPath('data.releasedMinutes', 480)->assertJsonPath('data.reversedMinutes', 0)
            ->assertJsonPath('data.replayed', false);

        $this->assertPendingRelease($caseId);
        $this->assertSame($reserveBefore, $this->ledgerSnapshot($reserve->refresh()));
        $this->assertSame(1, DB::table('audit_events')->where('action', 'time.leave.request.cancelled')
            ->where('aggregate_id', (string) $caseId)->count());
        $beforeReplay = $this->pendingWorkflowSnapshot();

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, ['Idempotency-Key' => $key])
            ->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data.releasedMinutes', 480);
        $sameKeyReplay = $this->pendingWorkflowSnapshot();
        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, ['Idempotency-Key' => $key.'-new'])
            ->assertOk()->assertJsonPath('data.state', 'CANCELLED')
            ->assertJsonPath('data.releasedMinutes', 0)->assertJsonPath('data.reversedMinutes', 0)
            ->assertJsonPath('data.replayed', true);
        $newKeyReplay = $this->pendingWorkflowSnapshot();
        $this->assertSame($beforeReplay, $sameKeyReplay);
        $this->assertSame($beforeReplay, $newKeyReplay);
    }

    public function test_cancellation_reports_no_release_when_workflow_already_returned_the_hold(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-return-before-cancel-'.$caseId, 'RETURN', ['comment' => 'Synthetic returned hold.'])
            ->assertOk();
        $beforeRows = LeaveLedgerEntry::query()->where('case_id', $caseId)->orderBy('id')->get()
            ->map(fn (LeaveLedgerEntry $entry): array => $this->ledgerSnapshot($entry))->all();
        $this->actAsLeaveRequester();

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", [
            'reason' => 'Synthetic cancellation of a returned request.', 'revoke' => false,
        ], ['Idempotency-Key' => 'leave-returned-cancel-'.$caseId])
            ->assertOk()->assertJsonPath('data.state', 'CANCELLED')
            ->assertJsonPath('data.applicationStatus', 'WITHDRAWN')
            ->assertJsonPath('data.releasedMinutes', 0)->assertJsonPath('data.reversedMinutes', 0);

        $this->assertSame($beforeRows, LeaveLedgerEntry::query()->where('case_id', $caseId)->orderBy('id')->get()
            ->map(fn (LeaveLedgerEntry $entry): array => $this->ledgerSnapshot($entry))->all());
    }

    #[DataProvider('terminalLeaveStatesAndFlags')]
    public function test_terminal_leave_cancellation_replays_without_projection_ledger_or_audit_changes(string $terminalState, ?bool $revoke): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        if ($terminalState === 'REVOKED') {
            $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
            $this->actAs(20);
            app(LeaveRequestService::class)->cancel($caseId, 20, 'Synthetic terminal revocation.', revoke: true, managerOverride: true);
            $this->actAsLeaveRequester();
        } else {
            $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
            $this->actAsLeaveRequester();
            if ($terminalState === 'WITHDRAWN') {
                $this->postJson("/v1/cases/{$caseId}/withdraw", ['comment' => 'Synthetic terminal withdrawal.'],
                    ['Idempotency-Key' => 'leave-terminal-withdraw-'.$caseId])->assertOk();
            } else {
                $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", [
                    'reason' => 'Synthetic terminal cancellation.', 'revoke' => false,
                ], ['Idempotency-Key' => 'leave-terminal-cancel-'.$caseId])->assertOk();
            }
        }
        $this->assertSame($terminalState, (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $before = $this->pendingWorkflowSnapshot();
        $payload = ['reason' => 'Synthetic terminal command replay.'];
        if ($revoke !== null) {
            $payload['revoke'] = $revoke;
        }
        $key = 'leave-terminal-replay-'.$caseId;

        foreach ([$key, $key, $key.'-new'] as $attemptKey) {
            $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, ['Idempotency-Key' => $attemptKey])
                ->assertOk()->assertJsonPath('data.state', $terminalState)
                ->assertJsonPath('data.releasedMinutes', 0)->assertJsonPath('data.reversedMinutes', 0)
                ->assertJsonPath('data.replayed', true);
            $this->assertSame($before, $this->pendingWorkflowSnapshot());
        }
    }

    /** @return array<string, array{string, string}> */
    public static function effectiveLeaveStatesAndDates(): array
    {
        return [
            'approved today' => ['APPROVED', '2026-12-10'],
            'approved future' => ['APPROVED', '2026-12-15'],
            'consumed today' => ['CONSUMED', '2026-12-10'],
            'consumed future' => ['CONSUMED', '2026-12-15'],
        ];
    }

    /** @return array<string, array{bool|null}> */
    public static function cancelFlags(): array
    {
        return ['omitted' => [null], 'false' => [false], 'true' => [true]];
    }

    /** @return array<string, array{string, bool|null}> */
    public static function terminalLeaveStatesAndFlags(): array
    {
        return [
            'withdrawn omitted' => ['WITHDRAWN', null],
            'withdrawn false' => ['WITHDRAWN', false],
            'withdrawn true' => ['WITHDRAWN', true],
            'revoked omitted' => ['REVOKED', null],
            'revoked false' => ['REVOKED', false],
            'revoked true' => ['REVOKED', true],
            'cancelled omitted' => ['CANCELLED', null],
            'cancelled false' => ['CANCELLED', false],
            'cancelled true' => ['CANCELLED', true],
        ];
    }

    #[DataProvider('pendingOutcomesWithActiveTravel')]
    public function test_real_workflow_pending_outcomes_release_the_hold_despite_active_travel(
        string $travelState,
        string $action,
        string $workflowState,
        string $timeState,
    ): void {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        $travel = $this->activeTravel($travelState);
        $travelBefore = $travel->getRawOriginal();
        $reserve = LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->firstOrFail();
        $reserveBefore = $this->ledgerSnapshot($reserve);
        $key = 'leave-active-travel-'.$action.'-'.$caseId;
        $comment = 'Synthetic pending leave closure with active travel.';

        $this->actAs($action === 'WITHDRAW' ? 10 : 20);
        if ($action === 'WITHDRAW') {
            $this->postJson("/v1/cases/{$caseId}/withdraw", ['comment' => $comment], ['Idempotency-Key' => $key])
                ->assertOk()->assertJsonPath('data.application_status', $workflowState);
        } else {
            $this->decideThroughApi($caseId, $key, $action, ['comment' => $comment])
                ->assertOk()->assertJsonPath('data.application_status', $workflowState);
        }

        $this->assertSame($timeState, (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertPendingRelease($caseId);
        $this->assertSame($reserveBefore, $this->ledgerSnapshot($reserve->refresh()));
        $this->assertSame($travelBefore, $travel->refresh()->getRawOriginal());
        $effect = Effect::query()->where('case_id', $caseId)->where('effect_type', 'time.leave.pending.release')->firstOrFail();
        $this->assertSame(EffectStatus::APPLIED, $effect->status);
        $this->assertSame(1, (int) $effect->attempts);
        $beforeReplay = $this->pendingWorkflowSnapshot();

        if ($action === 'WITHDRAW') {
            $this->postJson("/v1/cases/{$caseId}/withdraw", ['comment' => $comment], ['Idempotency-Key' => $key])->assertOk();
        } else {
            $this->decideThroughApi($caseId, $key, $action, ['comment' => $comment])->assertOk();
        }
        app(EffectExecutor::class)->apply((int) $effect->id);

        $this->assertSame($beforeReplay, $this->pendingWorkflowSnapshot());
    }

    #[DataProvider('activeTravelStates')]
    public function test_real_adapter_pending_cancellation_releases_the_hold_despite_active_travel(string $travelState): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        $travel = $this->activeTravel($travelState);
        $travelBefore = $travel->getRawOriginal();
        $this->actAsLeaveRequester();
        $payload = ['reason' => 'Synthetic pending cancellation with active travel.', 'revoke' => false];
        $headers = ['Idempotency-Key' => 'leave-cancel-active-travel-'.$caseId];

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, $headers)
            ->assertOk()->assertJsonPath('data.state', 'CANCELLED')
            ->assertJsonPath('data.applicationStatus', 'WITHDRAWN')
            ->assertJsonPath('data.releasedMinutes', 480)->assertJsonPath('data.reversedMinutes', 0);

        $this->assertSame('CANCELLED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame('WITHDRAWN', CaseModel::query()->findOrFail($caseId)->status->value);
        $this->assertPendingRelease($caseId);
        $this->assertSame($travelBefore, $travel->refresh()->getRawOriginal());
        $effect = Effect::query()->where('case_id', $caseId)->where('effect_type', 'time.leave.pending.release')->firstOrFail();
        $this->assertSame(EffectStatus::APPLIED, $effect->status);
        $beforeReplay = $this->pendingWorkflowSnapshot();

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", $payload, $headers)
            ->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data.state', 'CANCELLED');
        $replay = app(LeaveRequestService::class)->cancel($caseId, 10, (string) $payload['reason'], revoke: false);
        $this->assertSame([
            'case_id' => $caseId, 'state' => 'CANCELLED', 'released_minutes' => 0,
            'reversed_minutes' => 0, 'replayed' => true,
        ], $replay);
        app(EffectExecutor::class)->apply((int) $effect->id);

        $this->assertSame($beforeReplay, $this->pendingWorkflowSnapshot());
    }

    #[DataProvider('closedPendingCancellationPeriods')]
    public function test_real_adapter_pending_cancellation_preserves_period_closed_and_rolls_back(string $closedMonth): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2027-01-04', '2027-01-04');
        $this->actAsLeaveRequester();
        AttendancePeriodClosure::query()->create([
            'month' => $closedMonth, 'status' => AttendancePeriodClosure::STATUS_CLOSED,
            'closed_by' => 10, 'closed_at' => $this->clock->now(),
        ]);
        $before = $this->pendingWorkflowSnapshot();

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", [
            'reason' => 'Synthetic closed-period pending cancellation.', 'revoke' => false,
        ], ['Idempotency-Key' => 'leave-pending-closed-'.$closedMonth])
            ->assertConflict()->assertJsonPath('data.reason', 'PERIOD_CLOSED')->assertJsonPath('data.period', $closedMonth);

        $this->assertSame($before, $this->pendingWorkflowSnapshot());
        $this->assertSame('SUBMITTED', CaseModel::query()->findOrFail($caseId)->status->value);
        $this->assertSame('SUBMITTED', (string) LeaveRequestProjection::query()->where('case_id', $caseId)->value('state'));
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->whereIn('account', ['RELEASE', 'CONSUME', 'REVERSE'])->count());
    }

    public function test_real_adapter_pending_cancellation_preserves_the_outcome_error_when_periods_are_open(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-09', '2026-12-09');
        LeaveRequestProjection::query()->where('case_id', $caseId)->update(['state' => 'REJECTED']);
        $this->actAsLeaveRequester();
        $before = $this->pendingWorkflowSnapshot();

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", [
            'reason' => 'Synthetic nonpending projection cancellation.', 'revoke' => false,
        ], ['Idempotency-Key' => 'leave-pending-open-outcome-error'])
            ->assertConflict()->assertJsonPath('data.reason', 'OUTCOME_EFFECT_FAILED');

        $this->assertSame($before, $this->pendingWorkflowSnapshot());
    }

    /** @return array<string, array{string, string, string, string}> */
    public static function pendingOutcomesWithActiveTravel(): array
    {
        return [
            'pending travel rejected leave' => ['PENDING_APPROVAL', 'REJECT', 'REJECTED', 'REJECTED'],
            'pending travel returned leave' => ['PENDING_APPROVAL', 'RETURN', 'SUBMITTED', 'RETURNED'],
            'pending travel withdrawn leave' => ['PENDING_APPROVAL', 'WITHDRAW', 'WITHDRAWN', 'WITHDRAWN'],
            'approved travel rejected leave' => ['APPROVED', 'REJECT', 'REJECTED', 'REJECTED'],
            'approved travel returned leave' => ['APPROVED', 'RETURN', 'SUBMITTED', 'RETURNED'],
            'approved travel withdrawn leave' => ['APPROVED', 'WITHDRAW', 'WITHDRAWN', 'WITHDRAWN'],
        ];
    }

    /** @return array<string, array{string}> */
    public static function activeTravelStates(): array
    {
        return ['pending' => ['PENDING_APPROVAL'], 'approved' => ['APPROVED']];
    }

    /** @return array<string, array{string}> */
    public static function closedPendingCancellationPeriods(): array
    {
        return ['request month' => ['2027-01'], 'posting month' => ['2026-12']];
    }

    public function test_attendance_admin_can_cancel_another_users_pending_leave_with_the_narrow_time_capability(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-11', '2026-12-11');

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'time.leave.admin']);
        $result = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Attendance admin pending cancellation.',
            revoke: false,
            managerOverride: true,
        );

        $this->assertSame('CANCELLED', $result['state']);
        $this->assertSame('WITHDRAWN', CaseModel::query()->whereKey($caseId)->firstOrFail()->status->value);
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
    }

    public function test_attendance_admin_can_revoke_another_users_approved_leave_with_the_narrow_time_capability(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-14', '2026-12-14');

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'time.leave.admin']);
        $result = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Attendance admin approved revocation.',
            revoke: true,
            managerOverride: true,
        );

        $this->assertSame('REVOKED', $result['state']);
        $this->assertSame(EffectStatus::REVERSED, Effect::query()->where('case_id', $caseId)->where('effect_type', 'time.leave.apply')->firstOrFail()->status);
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'REVERSE')->count());
    }

    public function test_pending_leave_reserve_and_release_use_the_company_business_date(): void
    {
        $this->clock->setNow(\Carbon\CarbonImmutable::parse('2026-12-10T23:30:00Z'));
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);
        $caseId = $this->pendingLeave((int) $type->id, 'ANNUAL', '2026-12-08', '2026-12-08');

        $this->assertSame('2026-12-11', substr((string) LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'RESERVE')
            ->value('business_date'), 0, 10));

        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-reject-timezone-'.$caseId, 'REJECT', ['comment' => 'Timezone rejection.'])
            ->assertOk();

        $this->assertSame('2026-12-11', substr((string) LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('account', 'RELEASE')
            ->value('business_date'), 0, 10));
    }

    public function test_future_leave_revocation_clears_current_and_future_usage_and_records_one_request_audit(): void
    {
        $type = $this->leaveType('ANNUAL');
        $this->policy((int) $type->id, 'PAID');
        $this->fundAccount($type);

        $caseId = $this->requestLeave((int) $type->id, 'ANNUAL', '2026-12-15', '2026-12-15');

        $approvedRows = LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->orderBy('id')
            ->get()
            ->map(fn (LeaveLedgerEntry $entry): array => $this->ledgerSnapshot($entry))
            ->all();

        $this->assertSame([
            ['RESERVE', -480, '2026-12-10', '2026-12-10', 'LEAVE_REQUEST'],
            ['RELEASE', 480, '2026-12-15', '2026-12-15', 'LEAVE_REQUEST'],
            ['CONSUME', -480, '2026-12-15', '2026-12-15', 'LEAVE_REQUEST'],
        ], array_map(static fn (array $row): array => [
            $row['account'],
            $row['quantity_minutes'],
            $row['business_date'],
            $row['effective_on'],
            $row['source_type'],
        ], $approvedRows));

        $this->actAs(20);
        $revoked = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Synthetic future leave revocation.',
            revoke: true,
            managerOverride: true,
        );

        $this->assertSame('REVOKED', $revoked['state']);
        $this->assertSame(480, $revoked['reversed_minutes']);
        $this->assertSame(0, $revoked['released_minutes']);

        $afterRows = LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->orderBy('id')
            ->get();

        $this->assertCount(4, $afterRows);
        $this->assertSame($approvedRows, $afterRows
            ->take(3)
            ->map(fn (LeaveLedgerEntry $entry): array => $this->ledgerSnapshot($entry))
            ->all());

        $reverse = $afterRows->last();
        $this->assertSame('REVERSE', (string) $reverse->account);
        $this->assertSame(480, (int) $reverse->quantity_minutes);
        $this->assertSame('2026-12-10', $reverse->business_date->format('Y-m-d'));
        $this->assertSame('2026-12-10', $reverse->effective_on->format('Y-m-d'));
        $this->assertSame('LEAVE_REVOKE', (string) $reverse->source_type);
        $this->assertSame(2, LeaveLedgerEntry::query()
            ->where('case_id', $caseId)
            ->where('effective_on', '2026-12-15')
            ->count());

        $balances = app(LeaveBalanceService::class);
        $today = $balances->forType(1, (int) $type->id, '2026-12-10');
        $this->assertSame(0, $today['pending']);
        $this->assertSame(0, $today['effective_consumed']);
        $this->assertSame(4800, $today['balance']);
        $this->assertSame(4800, $today['available']);
        $this->assertSame(480, $today['reserved']);
        $this->assertSame(0, $today['consumed']);
        $this->assertSame(480, $today['reversed']);

        $leaveDate = $balances->forType(1, (int) $type->id, '2026-12-15');
        $this->assertSame(0, $leaveDate['pending']);
        $this->assertSame(0, $leaveDate['effective_consumed']);
        $this->assertSame(4800, $leaveDate['balance']);
        $this->assertSame(4800, $leaveDate['available']);
        $this->assertSame(480, $leaveDate['reserved']);
        $this->assertSame(480, $leaveDate['consumed']);
        $this->assertSame(480, $leaveDate['released']);
        $this->assertSame(480, $leaveDate['reversed']);

        $this->assertSame(1, DB::table('audit_events')
            ->where('action', 'time.leave.request.revoked')
            ->where('aggregate_type', 'leave_request')
            ->where('aggregate_id', (string) $caseId)
            ->count());

        $workflowReversedForCase = DB::table('audit_events')
            ->where('action', 'workflow.effect.reversed')
            ->get()
            ->filter(static function (object $row) use ($caseId): bool {
                $after = json_decode((string) $row->after_json, true);

                return is_array($after) && (int) ($after['case_id'] ?? 0) === $caseId;
            })
            ->count();
        $this->assertSame(1, $workflowReversedForCase);

        $replay = app(LeaveRequestService::class)->cancel(
            caseId: $caseId,
            actorUserId: 20,
            reason: 'Synthetic future leave revocation replay.',
            revoke: true,
            managerOverride: true,
        );
        $this->assertTrue($replay['replayed']);
        $this->assertSame(4, LeaveLedgerEntry::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, DB::table('audit_events')
            ->where('action', 'time.leave.request.revoked')
            ->where('aggregate_type', 'leave_request')
            ->where('aggregate_id', (string) $caseId)
            ->count());
    }

    /**
     * @return array{
     *     id: int,
     *     account: string,
     *     quantity_minutes: int,
     *     business_date: string,
     *     effective_on: string,
     *     source_type: string
     * }
     */
    private function ledgerSnapshot(LeaveLedgerEntry $entry): array
    {
        return [
            'id' => (int) $entry->id,
            'account' => (string) $entry->account,
            'quantity_minutes' => (int) $entry->quantity_minutes,
            'business_date' => $entry->business_date->format('Y-m-d'),
            'effective_on' => $entry->effective_on->format('Y-m-d'),
            'source_type' => (string) $entry->source_type,
        ];
    }

    private function activeTravel(string $state): BusinessTripRecord
    {
        return BusinessTripRecord::query()->create([
            'employment_id' => 1, 'from_date' => '2026-12-09', 'to_date' => '2026-12-09',
            'destination' => 'Synthetic competing city', 'purpose' => 'Synthetic pending leave closure regression.',
            'status' => $state, 'created_at' => $this->clock->now(),
        ])->refresh();
    }

    private function assertPendingRelease(int $caseId): void
    {
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RESERVE')->count());
        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertSame(480, (int) LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->value('quantity_minutes'));
        $this->assertSame(0, LeaveLedgerEntry::query()->where('case_id', $caseId)->whereIn('account', ['CONSUME', 'REVERSE'])->count());
        $this->assertSame(0, (int) LeaveLedgerEntry::query()->where('case_id', $caseId)->whereIn('account', ['RESERVE', 'RELEASE'])->sum('quantity_minutes'));
        $this->assertSame(1, DB::table('audit_events')->where('action', 'time.leave.request.pending_settled')->count());
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function pendingWorkflowSnapshot(): array
    {
        $snapshot = [];
        foreach (['cases', 'workflow_instances', 'workflow_tasks', 'case_members', 'decisions', 'case_events', 'effects',
            'leave_accounts', 'leave_request_projections', 'leave_ledger_entries', 'time_period_locks', 'audit_events',
            'business_trip_records', 'travel_attendance_links', 'attendance_days'] as $table) {
            $snapshot[$table] = DB::table($table)->orderBy('id')->get()->map(static fn (object $row): array => (array) $row)->all();
        }

        return $snapshot;
    }

    private function actAsLeaveRequester(): void
    {
        $capabilities = ['workflow.case.read', 'workflow.case.create', 'time.leave.request.cancel'];
        $this->actAs(10, $capabilities);
        $people = new FakeEmploymentDirectory;
        $people->add(TimeTestFixtures::employment(1));
        $this->app->instance(EmploymentDirectory::class, $people);
        $actors = new FakeTimeActorResolver;
        $actors->setActor(TimeTestFixtures::actor(userId: 10, employmentId: null, scope: 'COMPANY', capabilities: $capabilities));
        $this->app->instance(TimeActorResolver::class, $actors);
    }

    private function leaveType(string $code): LeaveType
    {
        return LeaveType::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'is_statutory' => false,
            'is_annual' => $code === 'ANNUAL',
            'unit' => 'DAY',
            'annual_entitlement_days' => '10.00',
            'requires_attachment' => false,
            'allow_negative' => false,
            'expiry_rule_json' => null,
            'legal_basis' => 'SYNTHETIC-TEST',
            'status' => 'ACTIVE',
            'version' => 1,
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
    }

    private function policy(int $leaveTypeId, ?string $treatment, ?int $ratio = null): int
    {
        $payload = [
            'leave_type_id' => $leaveTypeId,
            'effective_from' => '2026-01-01',
            'effective_to' => '9999-12-31',
            'accrual' => ['mode' => 'ANNUAL_FIXED', 'minutes_per_year' => 4800],
            'min_notice_days' => 0,
            'allow_half_day' => true,
        ];

        if ($treatment !== null) {
            $payload['payroll_treatment'] = $treatment;
        }

        if ($ratio !== null) {
            $payload['paid_ratio_scaled'] = $ratio;
        }

        return (int) app(LeavePolicyService::class)->append($payload, 10)['id'];
    }

    private function fundAccount(LeaveType $type): void
    {
        app(LeaveAccountService::class)->ensureAccount(1, (int) $type->id, '2026-01-01');
        app(LeaveLedgerService::class)->grant(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 4800,
            businessDate: '2026-01-01',
            sourceType: 'ACCRUAL',
            sourceId: '2026',
            reason: 'Synthetic opening grant.',
        );
    }

    private function pendingLeave(int $typeId, string $code, string $from, string $to): int
    {
        $this->actAs(10);
        $result = app(LeaveRequestService::class)->request(
            employmentId: 1,
            userId: 10,
            leaveTypeCode: $code,
            fromDate: $from,
            toDate: $to,
            halfDay: false,
            reason: 'Synthetic pending T07 leave.',
        );

        return (int) $result['case_id'];
    }

    private function requestLeave(int $typeId, string $code, string $from, string $to): int
    {
        $this->actAs(10);
        $result = app(LeaveRequestService::class)->request(
            employmentId: 1,
            userId: 10,
            leaveTypeCode: $code,
            fromDate: $from,
            toDate: $to,
            halfDay: false,
            reason: 'Synthetic T07 workflow leave.',
        );

        $caseId = (int) $result['case_id'];
        $this->actAs(20);
        $this->decideThroughApi($caseId, 'leave-approve-'.$caseId)->assertOk();
        $this->assertSame(EffectStatus::APPLIED, Effect::query()->where('case_id', $caseId)->firstOrFail()->status);

        return $caseId;
    }

    private function bindOpenPayrollPeriods(): void
    {
        $this->app->instance(PayrollPeriodLockReader::class, new class implements PayrollPeriodLockReader
        {
            public function isFrozen(int $employmentId, string $period): bool
            {
                return false;
            }
        });
    }

    /**
     * @return list<int>
     */
    private function leaveFactMinutes(string $period): array
    {
        $versionId = (int) TimePayrollFactVersion::query()
            ->where('period', $period)
            ->where('status', TimePayrollFactVersion::STATUS_CLOSED)
            ->value('id');

        return TimePayrollFactRow::query()
            ->where('fact_version_id', $versionId)
            ->where('source_type', 'LEAVE_REQUEST')
            ->orderBy('business_date')
            ->get()
            ->map(static fn (TimePayrollFactRow $row): int => (int) $row->paid_leave_minutes)
            ->all();
    }
}
