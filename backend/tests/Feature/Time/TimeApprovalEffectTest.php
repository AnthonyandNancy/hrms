<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\OvertimePayrollRunAssignment;
use App\Modules\Time\Contracts\PayrollPeriodLockReader;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\OvertimePolicyVersion;
use App\Modules\Time\Models\PunchRecord;
use App\Modules\Time\Models\ShiftAssignment;
use App\Modules\Time\Models\ShiftTemplate;
use App\Modules\Time\Models\TravelAttendanceLink;
use App\Modules\Time\Models\TravelRequestChange;
use App\Modules\Time\Services\AttendanceCalculator;
use App\Modules\Time\Services\AttendanceCorrectionService;
use App\Modules\Time\Services\BusinessCalendar;
use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Time\Services\PunchService;
use App\Modules\Time\Services\TravelService;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Services\CaseService;
use App\Modules\Workflow\Services\DomainEffectHandlerAdapter;
use App\Modules\Workflow\Services\EffectExecutor;
use App\Modules\Workflow\Services\EffectService;
use App\Modules\Workflow\Services\TemplateService;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionMethod;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\Time\FakeEmploymentDirectory;
use Tests\Support\Time\FakeTimeActorResolver;
use Tests\Support\Time\TimeTestFixtures;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

/** Real Time -> Workflow decision -> owning domain effect regressions. */
final class TimeApprovalEffectTest extends TestCase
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
        $assignees->managers['employment:2'] = 30;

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

    public function test_generic_travel_approval_applies_the_initial_case_once_and_creates_a_calendar_link(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $caseId = (int) $travel['case_id'];

        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-travel-approve')
            ->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travel['travel_id'],
            'case_id' => $caseId,
            'status' => 'APPROVED',
        ]);
        $this->assertDatabaseHas('travel_attendance_links', [
            'travel_id' => $travel['travel_id'],
            'source_case_id' => $caseId,
            'status' => TravelAttendanceLink::STATUS_ACTIVE,
            'from_date' => '2026-12-08',
            'to_date' => '2026-12-09',
        ]);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseCount('punch_records', 0);

        $this->replayDecisionAndEffect($caseId, 'time-effect-travel-approve', 'time.travel.apply');
        $this->assertDatabaseCount('travel_attendance_links', 1);
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(1, $this->auditCount('time.travel.attendance_linked', (int) $travel['travel_id']));
    }

    public function test_generic_overtime_approval_only_applies_the_decision_and_does_not_confirm_or_settle(): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-08', 120, 'Synthetic overtime.', 10);
        $caseId = (int) $request->case_id;

        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-overtime-approve')
            ->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertDatabaseHas('overtime_requests', [
            'id' => $request->id,
            'status' => 'APPROVED',
            'declared_minutes' => 120,
            'confirmed_minutes' => null,
            'overtime_record_id' => null,
            'policy_version_id' => null,
            'policy_snapshot_json' => null,
        ]);
        $this->assertDatabaseCount('overtime_records', 0);
        $this->assertDatabaseCount('overtime_settlements', 0);
        $this->assertDatabaseCount('timeoff_ledger_entries', 0);

        $this->replayDecisionAndEffect($caseId, 'time-effect-overtime-approve', 'time.overtime.apply');
        $this->assertSame(1, $this->auditCount('time.overtime.decided', (int) $request->id));

        $confirmed = $this->postJson("/v1/time/overtime/requests/{$request->id}/confirm", [
            'confirmed_minutes' => 90,
        ], ['Idempotency-Key' => 'time-effect-overtime-confirm'])->assertOk();
        $recordId = (int) $confirmed->json('data.overtime_record_id');
        app(OvertimePayrollRunAssignment::class)->assignToRun(1, '2026-12', [$recordId]);
        $this->assertGreaterThan(0, $recordId);
        $this->assertDatabaseCount('overtime_records', 1);
        $this->assertDatabaseCount('overtime_settlements', 0);
        $this->postJson("/v1/overtime/records/{$recordId}/settlements", [
            'method' => 'PAY', 'reason' => 'Synthetic independent settlement.',
        ], ['Idempotency-Key' => 'time-effect-overtime-settle'])->assertCreated();
        $this->assertDatabaseCount('overtime_settlements', 1);
        app(OvertimeRequestService::class)->applyDecidedCase($caseId, 20);
        $this->assertSame('CONFIRMED', $request->refresh()->status);
        $this->assertSame(120, (int) $request->declared_minutes);
        $this->assertSame(90, (int) $request->confirmed_minutes);
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, Effect::query()->where('case_id', $caseId)->count());
    }

    public function test_generic_correction_approval_reuses_apply_effect_without_rewriting_raw_punches(): void
    {
        $this->assignDayShift();
        app(PunchService::class)->record(1, '2026-12-08T01:10:00Z', 'DEVICE', 'synthetic-late-in', 'SYN-DEVICE', '+08:00');
        app(PunchService::class)->record(1, '2026-12-08T10:00:00Z', 'DEVICE', 'synthetic-out', 'SYN-DEVICE', '+08:00');
        $before = app(AttendanceCalculator::class)->recalculate(1, '2026-12-08');
        $this->assertSame(10, (int) $before->late_minutes);
        $rawBefore = PunchRecord::query()->orderBy('id')->get()->map->getAttributes()->all();

        $correction = app(AttendanceCorrectionService::class)->request(
            employmentId: 1,
            businessDate: '2026-12-08',
            requestedBy: 10,
            reason: 'Synthetic device correction.',
            correctedPunches: ['2026-12-08T01:00:00Z', '2026-12-08T10:00:00Z'],
        );
        $caseId = (int) $correction->case_id;

        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-correction-approve')
            ->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertNotNull($correction->refresh()->applied_at);
        $day = AttendanceDay::query()->where('employment_id', 1)->where('business_date', '2026-12-08')->firstOrFail();
        $this->assertSame(0, (int) $day->late_minutes);
        $this->assertSame(0, (int) $day->absence_minutes);
        $this->assertSame(480, (int) $day->worked_minutes);
        $appliedAt = $correction->applied_at;
        $dayAfter = $day->getAttributes();

        $this->clock->setNow($this->clock->now()->addHour());
        $this->replayDecisionAndEffect($caseId, 'time-effect-correction-approve', 'time.attendance.correction.apply');
        $replay = app(AttendanceCorrectionService::class)->applyEffect($caseId);
        $this->assertTrue($replay['replayed']);
        $this->assertEquals($appliedAt, $correction->refresh()->applied_at);
        $this->assertSame($dayAfter, $day->refresh()->getAttributes());
        $this->assertSame($rawBefore, PunchRecord::query()->orderBy('id')->get()->map->getAttributes()->all());
    }

    public function test_generic_travel_rejection_does_not_create_a_calendar_link(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $caseId = (int) $travel['case_id'];
        $this->switchActor(20);

        $this->decideThroughApi($caseId, 'time-effect-travel-reject', 'REJECT')->assertOk();

        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'REJECTED']);
        $this->assertDatabaseCount('travel_attendance_links', 0);
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        app(EffectExecutor::class)->apply((int) $effect->id);
        $this->assertSame('time.travel.apply', $effect->effect_type);
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
    }

    public function test_generic_overtime_rejection_keeps_confirmation_and_settlement_unavailable(): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-08', 120, 'Synthetic rejection.', 10);
        $caseId = (int) $request->case_id;
        $this->switchActor(20);

        $this->decideThroughApi($caseId, 'time-effect-overtime-reject', 'REJECT')->assertOk();

        $this->assertDatabaseHas('overtime_requests', ['id' => $request->id, 'status' => 'REJECTED', 'confirmed_minutes' => null]);
        $this->postJson("/v1/time/overtime/requests/{$request->id}/confirm", [
            'confirmed_minutes' => 90,
        ], ['Idempotency-Key' => 'time-effect-rejected-confirm'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'OVERTIME_REQUEST_NOT_APPROVED');
        $this->assertDatabaseCount('overtime_records', 0);
        $this->assertDatabaseCount('overtime_settlements', 0);
    }

    public function test_generic_change_approval_uses_its_own_case_and_replay_cannot_overwrite_a_later_change(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $travelId = (int) $travel['travel_id'];
        $initialCaseId = (int) $travel['case_id'];
        $this->switchActor(20);
        $this->postJson("/v1/travel/requests/{$travelId}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-change-initial',
        ])->assertOk();
        $this->switchActor(10);
        $change = $this->travelChange($travelId, '2026-12-11', '2026-12-12');
        $changeCaseId = (int) $change['case_id'];

        $this->switchActor(20);
        $this->decideThroughApi($changeCaseId, 'time-effect-change-approve')->assertOk();

        $this->assertDatabaseHas('business_trip_records', [
            'id' => $travelId, 'case_id' => $initialCaseId, 'status' => 'APPROVED',
            'from_date' => '2026-12-11', 'to_date' => '2026-12-12',
        ]);
        $this->assertDatabaseHas('travel_request_changes', ['case_id' => $changeCaseId, 'status' => TravelRequestChange::STATUS_APPLIED]);
        $this->assertDatabaseHas('travel_attendance_links', [
            'travel_id' => $travelId, 'source_case_id' => $changeCaseId,
            'from_date' => '2026-12-11', 'to_date' => '2026-12-12',
        ]);
        $this->replayDecisionAndEffect($changeCaseId, 'time-effect-change-approve', 'time.travel.apply');

        $this->switchActor(10);
        $later = $this->travelChange($travelId, '2026-12-14', '2026-12-15');
        $this->switchActor(20);
        $this->decideThroughApi((int) $later['case_id'], 'time-effect-change-later')->assertOk();
        app(TravelService::class)->applyDecidedCase($changeCaseId, 20);
        app(TravelService::class)->applyDecidedCase($initialCaseId, 20);

        $this->assertDatabaseHas('travel_attendance_links', [
            'travel_id' => $travelId, 'source_case_id' => (int) $later['case_id'],
            'from_date' => '2026-12-14', 'to_date' => '2026-12-15',
        ]);
        $this->assertDatabaseCount('travel_attendance_links', 1);
        $this->assertSame(2, $this->auditCount('time.travel.change_applied', $travelId));
        $this->assertSame(3, $this->auditCount('time.travel.decided', $travelId));
    }

    public function test_generic_rejected_change_preserves_the_initial_approved_trip_and_link(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $travelId = (int) $travel['travel_id'];
        $initialCaseId = (int) $travel['case_id'];
        $this->switchActor(20);
        $this->postJson("/v1/travel/requests/{$travelId}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-reject-change-initial',
        ])->assertOk();
        $tripBefore = BusinessTripRecord::query()->findOrFail($travelId)->getAttributes();
        $linkBefore = TravelAttendanceLink::query()->where('travel_id', $travelId)->firstOrFail()->getAttributes();
        $this->switchActor(10);
        $change = $this->travelChange($travelId, '2026-12-11', '2026-12-12');

        $this->switchActor(20);
        $this->decideThroughApi((int) $change['case_id'], 'time-effect-change-reject', 'REJECT')->assertOk();

        $this->assertDatabaseHas('travel_request_changes', ['case_id' => $change['case_id'], 'status' => TravelRequestChange::STATUS_REJECTED]);
        $this->assertSame($tripBefore, BusinessTripRecord::query()->findOrFail($travelId)->getAttributes());
        $this->assertSame($linkBefore, TravelAttendanceLink::query()->where('travel_id', $travelId)->firstOrFail()->getAttributes());
        $this->assertSame(1, Decision::query()->where('case_id', $initialCaseId)->count());
    }

    public function test_specialized_approvals_share_the_effect_application_without_duplicate_owner_audit(): void
    {
        $this->overtimePolicy();
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-10', 120, 'Synthetic dedicated approval.', 10);
        $this->switchActor(20);

        $this->postJson("/v1/travel/requests/{$travel['travel_id']}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-dedicated-travel',
        ])->assertOk();
        $this->postJson("/v1/travel/requests/{$travel['travel_id']}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-dedicated-travel',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->postJson("/v1/time/overtime/requests/{$request->id}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-dedicated-overtime',
        ])->assertOk();

        $this->assertSame('time.travel.apply', Effect::query()->where('case_id', $travel['case_id'])->value('effect_type'));
        $this->assertSame('time.overtime.apply', Effect::query()->where('case_id', $request->case_id)->value('effect_type'));
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(1, $this->auditCount('time.travel.attendance_linked', (int) $travel['travel_id']));
        $this->assertSame(1, $this->auditCount('time.overtime.decided', (int) $request->id));
        $this->assertDatabaseCount('decisions', 2);
        $this->assertDatabaseCount('effects', 2);
        $this->assertDatabaseCount('overtime_records', 0);
    }

    public function test_new_template_versions_preserve_existing_noop_rows_and_case_snapshots(): void
    {
        $old = [];
        foreach (['travel.request', 'overtime.request', 'attendance.correction'] as $code) {
            $template = WorkflowTemplate::query()->where('code', $code)->where('version', 1)->first()
                ?? app(TemplateService::class)->create(0, [
                    'code' => $code, 'name' => 'Synthetic old '.$code, 'version' => 1, 'status' => 'PUBLISHED',
                    'definition' => $this->singleApprovalDefinition([[
                        'type' => 'workflow.noop', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id',
                    ]], 'USER', ['user_id' => 20]),
                ]);
            $old[] = [$template, $template->refresh()->getAttributes()];
        }

        $case = app(CaseService::class)->create(
            principal: $this->principalResolver->resolve(),
            type: 'TRAVEL_REQUEST', subjectType: 'employment', subjectId: 1,
            title: 'Synthetic immutable old travel case',
            payload: ['employment_id' => 1, 'from_date' => '2026-12-08', 'to_date' => '2026-12-09'],
            templateId: (int) $old[0][0]->id, businessDate: '2026-12-08', submit: true,
        );
        $trip = BusinessTripRecord::query()->create([
            'case_id' => $case->id, 'employment_id' => 1,
            'from_date' => '2026-12-08', 'to_date' => '2026-12-09', 'status' => 'PENDING_APPROVAL',
            'destination' => 'Synthetic old destination', 'purpose' => 'Synthetic old pending trip.',
        ]);
        $snapshot = $case->template_snapshot_json;
        $this->switchActor(20);
        $this->decideThroughApi((int) $case->id, 'time-effect-old-noop')->assertOk();
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();
        $effectBefore = $effect->getAttributes();

        $this->artisan('workflow:seed-templates')->assertSuccessful();
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        foreach ($old as [$template, $attributes]) {
            $this->assertSame($attributes, $template->refresh()->getAttributes());
            $latest = WorkflowTemplate::query()->where('code', $template->code)->orderByDesc('version')->firstOrFail();
            $this->assertSame(2, (int) $latest->version);
            $this->assertNotSame('workflow.noop', $latest->definition_json['effects'][0]['type']);
        }
        $this->assertSame($snapshot, $case->refresh()->template_snapshot_json);
        $this->assertSame($effectBefore, $effect->refresh()->getAttributes());
        $this->assertSame('workflow.noop', $effect->effect_type);
        $this->assertSame('APPLIED', $effect->status->value);
        $this->assertSame('PENDING_APPROVAL', $trip->refresh()->status);
        $this->assertDatabaseCount('travel_attendance_links', 0);
    }

    public function test_return_then_resubmit_and_reject_still_applies_one_overtime_rejection(): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-08', 120, 'Synthetic returned request.', 10);
        $caseId = (int) $request->case_id;
        $snapshotBefore = CaseModel::query()->findOrFail($caseId)->template_snapshot_json;
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-overtime-return', 'RETURN')->assertOk();
        $this->assertSame('SUBMITTED', $request->refresh()->status);
        $this->assertSame(0, $this->auditCount('time.overtime.decided', (int) $request->id));

        $returnDecision = Decision::query()
            ->where('case_id', $caseId)
            ->where('action', 'RETURN')
            ->firstOrFail();
        $returnEffect = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.overtime.apply')
            ->firstOrFail();
        $returnEffectBeforeReject = $returnEffect->getAttributes();
        $this->assertSame($returnDecision->id, $returnEffect->decision_id);
        $this->assertSame('APPLIED', $returnEffect->status->value);
        $this->assertSame(1, (int) $returnEffect->attempts);
        $this->decideThroughApi($caseId, 'time-effect-overtime-return', 'RETURN')
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame(1, Effect::query()->where('case_id', $caseId)->count());
        $this->assertSame($returnEffectBeforeReject, $returnEffect->refresh()->getAttributes());

        $this->switchActor(10);
        $this->postJson("/v1/cases/{$caseId}/submit", [], ['Idempotency-Key' => 'time-effect-overtime-resubmit'])->assertOk();
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-overtime-after-return-reject', 'REJECT')->assertOk();

        $this->assertSame('REJECTED', $request->refresh()->status);
        $this->assertSame(1, $this->auditCount('time.overtime.decided', (int) $request->id));
        $this->assertDatabaseCount('overtime_records', 0);

        $rejectDecision = Decision::query()
            ->where('case_id', $caseId)
            ->where('action', 'REJECT')
            ->firstOrFail();
        $effects = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.overtime.apply')
            ->orderBy('id')
            ->get();

        $this->assertCount(2, $effects);
        $this->assertSame($returnEffect->id, $effects[0]->id);
        $this->assertSame($returnDecision->id, $effects[0]->decision_id);
        $this->assertSame(1, (int) $effects[0]->effect_seq);
        $this->assertSame('APPLIED', $effects[0]->status->value);
        $this->assertSame(1, (int) $effects[0]->attempts);
        $this->assertSame($returnEffectBeforeReject, $effects[0]->getAttributes());
        $this->assertSame($rejectDecision->id, $effects[1]->decision_id);
        $this->assertSame(2, (int) $effects[1]->effect_seq);
        $this->assertNotSame($effects[0]->id, $effects[1]->id);
        $this->assertSame('APPLIED', $effects[1]->status->value);
        $this->assertSame(1, (int) $effects[1]->attempts);
        $this->assertSame(2, Decision::query()->where('case_id', $caseId)->count());
        $this->assertSame($snapshotBefore, CaseModel::query()->findOrFail($caseId)->template_snapshot_json);

        $sameDecisionReplay = app(EffectService::class)->materializeOutcome(
            CaseModel::query()->findOrFail($caseId),
            $rejectDecision,
        );
        $this->assertNotNull($sameDecisionReplay);
        $this->assertSame($effects[1]->id, $sameDecisionReplay->id);
        $this->assertSame(1, (int) $sameDecisionReplay->refresh()->attempts);
        $this->assertSame(2, Effect::query()->where('case_id', $caseId)->count());
    }

    public function test_null_decision_withdraw_reuses_only_its_outcome_and_keeps_prior_applied_effect(): void
    {
        $this->overtimePolicy();
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-08', 120, 'Synthetic withdraw after return.', 10);
        $caseId = (int) $request->case_id;
        $this->switchActor(20);
        $this->decideThroughApi($caseId, 'time-effect-overtime-withdraw-return', 'RETURN')->assertOk();

        $returnEffect = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.overtime.apply')
            ->whereNotNull('decision_id')
            ->firstOrFail();
        $returnEffectBeforeWithdraw = $returnEffect->getAttributes();

        $this->switchActor(10);
        $this->postJson("/v1/cases/{$caseId}/withdraw", [
            'comment' => 'Synthetic withdrawal after return.',
        ], ['Idempotency-Key' => 'time-effect-overtime-withdraw'])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'WITHDRAWN');

        $withdrawEffect = Effect::query()
            ->where('case_id', $caseId)
            ->where('effect_type', 'time.overtime.apply')
            ->whereNull('decision_id')
            ->firstOrFail();

        $this->assertNotSame($returnEffect->id, $withdrawEffect->id);
        $this->assertSame(2, (int) $withdrawEffect->effect_seq);
        $this->assertSame('APPLIED', $withdrawEffect->status->value);
        $this->assertSame(1, (int) $withdrawEffect->attempts);
        $this->assertSame($returnEffectBeforeWithdraw, $returnEffect->refresh()->getAttributes());

        $sameWithdrawReplay = app(EffectService::class)->materializeOutcome(CaseModel::query()->findOrFail($caseId));

        $this->assertNotNull($sameWithdrawReplay);
        $this->assertSame($withdrawEffect->id, $sameWithdrawReplay->id);
        $this->assertSame(1, (int) $sameWithdrawReplay->refresh()->attempts);
        $this->assertSame('SUBMITTED', $request->refresh()->status);
        $this->assertSame(2, Effect::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
        $this->assertSame(0, $this->auditCount('time.overtime.decided', (int) $request->id));
    }

    public function test_closed_period_rolls_back_owner_application_and_retries_the_same_travel_effect(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $caseId = (int) $travel['case_id'];
        $closure = AttendancePeriodClosure::query()->create([
            'month' => '2026-12', 'status' => AttendancePeriodClosure::STATUS_CLOSED,
            'closed_at' => $this->clock->now(), 'closed_by' => 10,
        ]);
        $this->switchActor(20);

        $this->decideThroughApi($caseId, 'time-effect-travel-closed')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'PENDING_APPROVAL']);
        $this->assertDatabaseCount('travel_attendance_links', 0);
        $this->assertSame(0, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame(1, (int) $effect->attempts);

        $closure->forceFill(['status' => AttendancePeriodClosure::STATUS_OPEN])->save();
        app(EffectExecutor::class)->apply((int) $effect->id, true);
        app(EffectExecutor::class)->apply((int) $effect->id, true);

        $this->assertSame('APPLIED', $effect->refresh()->status->value);
        $this->assertSame(2, (int) $effect->attempts);
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
        $this->assertDatabaseCount('travel_attendance_links', 1);
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
    }

    public function test_time_effect_catalog_resolves_the_existing_domain_adapter_without_a_second_path(): void
    {
        foreach (['time.travel.apply', 'time.overtime.apply', 'time.attendance.correction.apply'] as $type) {
            $this->assertInstanceOf(DomainEffectHandlerAdapter::class, app(EffectRegistry::class)->resolve($type));
        }
    }

    /**
     * SQLite drops FOR UPDATE, so assert the production locking calls directly.
     * Workflow's decision transaction owns case -> effect -> owner -> month;
     * a dedicated approval must not acquire owner/month locks before that call.
     */
    /** @param class-string $service */
    #[DataProvider('dedicatedApprovalServices')]
    public function test_specialized_approval_does_not_lock_time_owners_before_the_workflow_decision(string $service): void
    {
        $method = new ReflectionMethod($service, 'approve');
        $lines = file((string) $method->getFileName());
        self::assertIsArray($lines);
        $source = implode('', array_slice($lines, $method->getStartLine() - 1, $method->getEndLine() - $method->getStartLine() + 1));

        if ($service === TravelService::class) {
            self::assertStringContainsString('$this->workflow->decideMany(', $source);
            $lockAt = strpos($source, '$this->workflow->lockCasesForCommand(');
            $decideAt = strpos($source, '$this->workflow->decideMany(');
            self::assertNotFalse($lockAt);
            self::assertNotFalse($decideAt);
            self::assertLessThan($decideAt, $lockAt);
        } else {
            self::assertStringContainsString('$this->workflow->decide(', $source);
        }
        self::assertStringNotContainsString('->lockForUpdate(', $source, $service.' must not lock the owner before Workflow.');
        self::assertStringNotContainsString('->lockAndAssertOpen(', $source, $service.' must leave month locks to the effect handler.');
        self::assertStringNotContainsString('->applyDecidedCase(', $source, $service.' must never bypass the effect executor.');
        self::assertStringNotContainsString('->forceFill(', $source, $service.' must only record the Workflow decision.');
    }

    /** @return array<string, array{class-string}> */
    public static function dedicatedApprovalServices(): array
    {
        return ['travel' => [TravelService::class], 'overtime' => [OvertimeRequestService::class]];
    }

    public function test_specialized_local_travel_approval_records_the_decision_when_its_owner_period_is_closed(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $caseId = (int) $travel['case_id'];
        $closure = AttendancePeriodClosure::query()->create([
            'month' => '2026-12', 'status' => AttendancePeriodClosure::STATUS_CLOSED,
            'closed_at' => $this->clock->now(), 'closed_by' => 10,
        ]);
        $this->switchActor(20);

        $this->postJson("/v1/travel/requests/{$travel['travel_id']}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-dedicated-travel-closed',
        ])->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED');
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'APPROVED', 'effect_status' => 'FAILED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'PENDING_APPROVAL']);
        $this->assertDatabaseCount('travel_attendance_links', 0);
        $this->assertSame(0, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame(1, (int) $effect->attempts);

        $closure->forceFill(['status' => AttendancePeriodClosure::STATUS_OPEN])->save();
        app(EffectExecutor::class)->apply((int) $effect->id, true);
        app(EffectExecutor::class)->apply((int) $effect->id, true);

        $this->assertSame('APPLIED', $effect->refresh()->status->value);
        $this->assertDatabaseCount('travel_attendance_links', 1);
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
    }

    public function test_travel_change_locks_the_owner_before_the_proposed_period(): void
    {
        $travel = $this->pendingTravel('2026-12-08', '2026-12-09');
        $queries = [];

        DB::listen(static function (QueryExecuted $query) use (&$queries): void {
            $sql = strtolower($query->sql);

            if (str_contains($sql, 'business_trip_records')) {
                $queries[] = 'owner';
            } elseif (str_contains($sql, 'time_period_locks')) {
                $queries[] = 'period';
            }
        });

        try {
            app(TravelService::class)->requestChange(1, (int) $travel['travel_id'], [
                'from_date' => '2026-12-11',
                'to_date' => '2026-12-12',
                'destination' => 'Synthetic lock-order city',
                'purpose' => 'Synthetic lock-order change.',
                'reason' => 'Synthetic lock-order reason.',
            ], 10);
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }

        $ownerIndex = array_search('owner', $queries, true);
        $periodIndex = array_search('period', $queries, true);

        self::assertIsInt($ownerIndex, 'The change command must query its owner.');
        self::assertIsInt($periodIndex, 'The change command must lock its proposed period.');
        self::assertLessThan($periodIndex, $ownerIndex, implode(', ', $queries));
    }

    #[DataProvider('deferredExecutionModes')]
    public function test_specialized_approval_does_not_apply_scheduled_travel_or_overtime_before_its_due_date(string $execution): void
    {
        foreach (['travel.request' => 'time.travel.apply', 'overtime.request' => 'time.overtime.apply'] as $code => $type) {
            $template = WorkflowTemplate::query()->where('code', $code)->where('version', 2)->firstOrFail();
            $definition = $template->definition_json;
            $definition['effects'][0]['execution'] = $execution;
            $definition['effects'][0]['scheduled_for'] = '2026-12-12';
            app(TemplateService::class)->create(0, [
                'code' => $code, 'name' => 'Synthetic scheduled '.$code, 'version' => 3,
                'status' => 'PUBLISHED', 'definition' => $definition,
            ]);
        }
        $this->overtimePolicy();
        $travel = $this->pendingTravel('2026-12-13', '2026-12-14');
        $request = app(OvertimeRequestService::class)->apply(1, '2026-12-15', 120, 'Synthetic future effect.', 10);
        $this->switchActor(20);

        $this->postJson("/v1/travel/requests/{$travel['travel_id']}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-scheduled-travel',
        ])->assertOk();
        $this->postJson("/v1/time/overtime/requests/{$request->id}/approve", ['decision' => 'APPROVE'], [
            'Idempotency-Key' => 'time-effect-scheduled-overtime',
        ])->assertOk();

        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'PENDING_APPROVAL']);
        $this->assertSame('SUBMITTED', $request->refresh()->status);
        $this->assertDatabaseCount('travel_attendance_links', 0);
        $this->assertDatabaseCount('overtime_records', 0);
        $effects = Effect::query()->orderBy('id')->get();
        foreach ($effects as $effect) {
            $this->assertSame('SCHEDULED', $effect->status->value);
            $this->assertSame(0, (int) $effect->attempts);
            $this->assertSame('SCHEDULED', app(EffectExecutor::class)->apply((int) $effect->id)->status->value);
            $this->assertSame(0, (int) $effect->refresh()->attempts);
        }
        $this->assertSame(0, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(0, $this->auditCount('time.overtime.decided', (int) $request->id));

        $this->clock->setNow(\Carbon\CarbonImmutable::parse('2026-12-12T09:00:00Z'));
        foreach ($effects as $effect) {
            app(EffectExecutor::class)->apply((int) $effect->id);
            app(EffectExecutor::class)->apply((int) $effect->id);
            $this->assertSame('APPLIED', $effect->refresh()->status->value);
            $this->assertSame(1, (int) $effect->attempts);
        }
        $this->assertDatabaseHas('business_trip_records', ['id' => $travel['travel_id'], 'status' => 'APPROVED']);
        $this->assertSame('APPROVED', $request->refresh()->status);
        $this->assertDatabaseCount('travel_attendance_links', 1);
        $this->assertDatabaseCount('decisions', 2);
        $this->assertDatabaseCount('effects', 2);
        $this->assertSame(1, $this->auditCount('time.travel.decided', (int) $travel['travel_id']));
        $this->assertSame(1, $this->auditCount('time.overtime.decided', (int) $request->id));
    }

    /** @return array<string, array{string}> */
    public static function deferredExecutionModes(): array
    {
        return ['future LOCAL' => ['LOCAL'], 'SCHEDULED' => ['SCHEDULED'], 'EXTERNAL' => ['EXTERNAL']];
    }

    /** @return array<string, mixed> */
    private function pendingTravel(string $from, string $to): array
    {
        return app(TravelService::class)->openRequest(1, [
            'from_date' => $from,
            'to_date' => $to,
            'destination' => 'Synthetic destination',
            'purpose' => 'Synthetic Step34 travel.',
        ], 10);
    }

    /** @return array<string, mixed> */
    private function travelChange(int $travelId, string $from, string $to): array
    {
        return app(TravelService::class)->requestChange(1, $travelId, [
            'from_date' => $from, 'to_date' => $to,
            'destination' => 'Synthetic changed destination', 'purpose' => 'Synthetic changed purpose.',
            'reason' => 'Synthetic change reason.',
        ], 10);
    }

    private function replayDecisionAndEffect(int $caseId, string $key, string $effectType): void
    {
        $this->decideThroughApi($caseId, $key)->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $effect = Effect::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame($effectType, $effect->effect_type);
        app(EffectExecutor::class)->apply((int) $effect->id);
        app(EffectExecutor::class)->apply((int) $effect->id);
        $this->assertSame(1, Effect::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, Decision::query()->where('case_id', $caseId)->count());
        $this->assertSame(1, (int) $effect->refresh()->attempts);
    }

    private function auditCount(string $action, int $aggregateId): int
    {
        return AuditEvent::query()
            ->where('action', $action)
            ->where('aggregate_id', (string) $aggregateId)
            ->count();
    }

    private function switchActor(int $userId): void
    {
        $capabilities = [
            'workflow.case.read', 'workflow.case.create', 'workflow.case.decide',
            'time.travel.read', 'time.travel.request', 'time.travel.approve',
            'time.overtime.read', 'time.overtime.request', 'time.overtime.manage',
            'time.overtime.confirm', 'time.overtime.settle', 'time.attendance.correct.request',
        ];
        $this->actAs($userId, $capabilities);
        $this->timeActors->setActor(TimeTestFixtures::actor(
            userId: $userId,
            employmentId: null,
            scope: 'MANAGED',
            capabilities: $capabilities,
            managedEmploymentIds: [1],
        ));
    }

    private function assignDayShift(): void
    {
        $shift = ShiftTemplate::query()->create([
            'code' => 'SYN-STEP34-DAY',
            'name' => 'Synthetic day shift',
            'start_local_time' => '09:00:00',
            'end_local_time' => '18:00:00',
            'crosses_midnight' => false,
            'break_minutes' => 60,
            'late_grace_minutes' => 0,
            'early_grace_minutes' => 0,
            'standard_hours_decimal' => '8.000000',
            'version' => 1,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'source_type' => 'TEST',
        ]);
        ShiftAssignment::query()->create([
            'employment_id' => 1,
            'shift_template_id' => $shift->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'source' => 'TEST',
        ]);
    }

    private function overtimePolicy(): void
    {
        OvertimePolicyVersion::query()->create([
            'version' => 1, 'status' => OvertimePolicyVersion::STATUS_PUBLISHED,
            'effective_from' => '2026-01-01', 'effective_to' => '2026-12-31',
            'time_unit_minutes' => 30, 'multiplier' => '1.500000', 'statutory_holiday_multiplier' => '3.000000',
            'allow_pay' => true, 'allow_timeoff' => true,
            'allocation' => 'EMPLOYEE_CHOICE', 'rounding' => 'HALF_UP',
            'legal_basis' => 'Synthetic Step34 company policy', 'published_at' => $this->clock->now(),
            'published_by' => 10, 'created_at' => $this->clock->now(),
        ]);
    }
}
