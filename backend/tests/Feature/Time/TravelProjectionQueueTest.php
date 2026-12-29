<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\EffectHandlers\TravelApprovalEffectHandler;
use App\Modules\Time\Models\AttendancePeriodClosure;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\TravelAttendanceLink;
use App\Modules\Time\Models\TravelRequestChange;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Services\EffectExecutor;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Exceptions\ConflictException;
use App\Shared\RequestContext;
use App\Shared\Time\Clock;
use Illuminate\Database\DatabaseTransactionsManager;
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

final class TravelProjectionQueueTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    private FakeTimeActorResolver $timeActors;

    private FakeEmploymentDirectory $people;

    protected function setUp(): void
    {
        parent::setUp();

        $this->bootWorkflow(10, $this->workflowCapabilities());
        $this->artisan('workflow:seed-templates')->assertSuccessful();

        $this->timeActors = new FakeTimeActorResolver;
        $this->people = new FakeEmploymentDirectory;
        $this->people->add(TimeTestFixtures::employment(1));
        $this->people->add(TimeTestFixtures::employment(2));

        $this->app->instance(TimeActorResolver::class, $this->timeActors);
        $this->app->instance(EmploymentDirectory::class, $this->people);
        $this->app->instance(Clock::class, $this->clock);
        $this->app->instance(CaseMembershipDirectory::class, new EloquentCaseMembershipDirectory);

        $assignees = $this->app->make(AssigneeDirectory::class);
        self::assertInstanceOf(FakeAssigneeDirectory::class, $assignees);
        $assignees->managers['employment:1'] = 20;
        $assignees->managers['employment:2'] = 88;

        $this->switchIdentity(10, 1, 'SELF');
    }

    public function test_approval_queue_projects_pending_change_and_keeps_original_case_facts(): void
    {
        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => 1,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-03',
            'destination' => 'Synthetic Original City',
            'purpose' => 'Synthetic original travel.',
        ], ['Idempotency-Key' => 'travel-projection-create'])->assertCreated();

        $travelId = (int) $created->json('data.travel_id');
        $originalCaseId = (int) $created->json('data.case_id');

        $this->switchIdentity(20, 1, 'MANAGED');
        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic original approval.',
        ], ['Idempotency-Key' => 'travel-projection-approve-original'])->assertOk();

        $this->switchIdentity(10, 1, 'SELF');
        $change = $this->postJson("/v1/travel/requests/{$travelId}/change", [
            'from_date' => '2026-12-04',
            'to_date' => '2026-12-06',
            'destination' => 'Synthetic Changed City',
            'purpose' => 'Synthetic changed travel.',
            'reason' => 'Synthetic customer schedule changed.',
        ], ['Idempotency-Key' => 'travel-projection-change'])->assertCreated();
        $changeCaseId = (int) $change->json('data.case_id');

        $this->people->add(TimeTestFixtures::employment(3));
        $otherTrip = BusinessTripRecord::query()->create([
            'employment_id' => 2,
            'from_date' => '2026-12-07',
            'to_date' => '2026-12-08',
            'destination' => 'Synthetic Out Of Scope City',
            'purpose' => 'Synthetic out of scope trip.',
            'status' => 'APPROVED',
            'case_id' => 99001,
            'created_at' => $this->clock->now(),
        ]);
        TravelRequestChange::query()->create([
            'travel_id' => (int) $otherTrip->id,
            'employment_id' => 2,
            'case_id' => 99002,
            'original_json' => ['destination' => 'Synthetic Out Of Scope City'],
            'proposed_json' => ['destination' => 'Synthetic Leaked City'],
            'reason' => 'Synthetic out of scope change.',
            'status' => TravelRequestChange::STATUS_PENDING,
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);

        $this->switchIdentity(20, 1, 'MANAGED');
        $queue = $this->getJson('/v1/travel/requests?view=my_approvals')
            ->assertOk()
            ->json('data.items');

        self::assertCount(1, $queue);
        self::assertSame($travelId, (int) $queue[0]['travel_id']);
        self::assertSame('APPROVED', $queue[0]['status']);
        self::assertSame($originalCaseId, (int) $queue[0]['case_id']);
        self::assertSame($changeCaseId, (int) $queue[0]['change']['case_id']);
    }

    public function test_non_handler_cannot_decide_pending_change_and_handler_applies_it(): void
    {
        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => 1,
            'from_date' => '2026-12-10',
            'to_date' => '2026-12-11',
            'destination' => 'Synthetic Original City',
            'purpose' => 'Synthetic original travel.',
        ], ['Idempotency-Key' => 'travel-decision-create'])->assertCreated();

        $travelId = (int) $created->json('data.travel_id');
        $originalCaseId = (int) $created->json('data.case_id');

        $this->switchIdentity(20, 1, 'MANAGED');
        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic original approval.',
        ], ['Idempotency-Key' => 'travel-decision-approve-original'])->assertOk();

        $this->switchIdentity(10, 1, 'SELF');
        $change = $this->postJson("/v1/travel/requests/{$travelId}/change", [
            'from_date' => '2026-12-12',
            'to_date' => '2026-12-13',
            'destination' => 'Synthetic Changed City',
            'purpose' => 'Synthetic changed travel.',
            'reason' => 'Synthetic customer schedule changed.',
        ], ['Idempotency-Key' => 'travel-decision-change'])->assertCreated();
        $changeCaseId = (int) $change->json('data.case_id');

        $this->switchIdentity(99, 1, 'MANAGED', [2]);
        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic unauthorized change approval.',
        ], ['Idempotency-Key' => 'travel-decision-rejected'])->assertNotFound();

        self::assertDatabaseMissing('decisions', ['case_id' => $changeCaseId]);
        self::assertDatabaseHas('travel_request_changes', [
            'travel_id' => $travelId,
            'case_id' => $changeCaseId,
            'status' => TravelRequestChange::STATUS_PENDING,
        ]);
        self::assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'from_date' => '2026-12-10',
            'to_date' => '2026-12-11',
            'status' => 'APPROVED',
            'case_id' => $originalCaseId,
        ]);

        $this->switchIdentity(20, 1, 'MANAGED');
        $this->postJson("/v1/travel/requests/{$travelId}/approve", [
            'decision' => 'APPROVE',
            'comment' => 'Synthetic change approval.',
        ], ['Idempotency-Key' => 'travel-decision-approve-change'])->assertOk();

        self::assertDatabaseHas('decisions', ['case_id' => $changeCaseId]);
        self::assertDatabaseHas('travel_request_changes', [
            'travel_id' => $travelId,
            'case_id' => $changeCaseId,
            'status' => TravelRequestChange::STATUS_APPLIED,
        ]);
        self::assertDatabaseHas('business_trip_records', [
            'id' => $travelId,
            'from_date' => '2026-12-12',
            'to_date' => '2026-12-13',
            'status' => 'APPROVED',
            'case_id' => $originalCaseId,
        ]);
        self::assertDatabaseHas('travel_attendance_links', [
            'travel_id' => $travelId,
            'from_date' => '2026-12-12',
            'to_date' => '2026-12-13',
            'status' => TravelAttendanceLink::STATUS_ACTIVE,
        ]);
    }

    public function test_generic_root_withdrawal_closes_a_different_requesters_pending_change_and_queue(): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange(false, 30);
        $before = CaseModel::query()->whereKey([$rootCaseId, $childCaseId])->pluck('payload_json', 'id')->all();
        $headers = ['Idempotency-Key' => 'travel-root-withdraw'];
        $body = ['comment' => 'Synthetic source travel withdrawn.'];

        $this->postJson("/v1/cases/{$rootCaseId}/withdraw", $body, $headers)->assertOk();

        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'CANCELLED']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'CANCELLED']);
        foreach ([$rootCaseId, $childCaseId] as $caseId) {
            $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'WITHDRAWN', 'effect_status' => 'APPLIED']);
            $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $caseId, 'status' => 'PENDING']);
            $this->assertDatabaseHas('workflow_instances', ['case_id' => $caseId, 'status' => 'CANCELLED']);
            $this->assertDatabaseHas('case_events', ['case_id' => $caseId, 'event_type' => 'case.withdrawn', 'actor_user_id' => 10]);
        }
        $this->assertSame($before, CaseModel::query()->whereKey([$rootCaseId, $childCaseId])->pluck('payload_json', 'id')->all());
        $this->assertDatabaseCount('decisions', 0);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseCount('punch_records', 0);
        $counts = $this->travelClosureCounts();
        $this->postJson("/v1/cases/{$rootCaseId}/withdraw", $body, $headers)->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($counts, $this->travelClosureCounts());
        $this->switchIdentity(20, 1, 'MANAGED');
        $this->getJson('/v1/travel/requests?view=my_approvals')->assertOk()->assertJsonPath('data.total', 0);
        $this->decideThroughApi($childCaseId, 'travel-withdrawn-child-approve')->assertConflict();
        $this->assertDatabaseCount('decisions', 0);
    }

    #[DataProvider('rootStates') ]
    public function test_public_cancel_withdraws_pending_cases_and_preserves_approved_history(bool $approvedRoot): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange($approvedRoot, 30);
        $decisions = DB::table('decisions')->orderBy('id')->get()->map(static fn (object $decision): array => (array) $decision)->all();
        $headers = ['Idempotency-Key' => 'travel-public-cancel'];
        $body = ['reason' => 'Synthetic public cancellation.'];
        $this->postJson("/v1/travel/requests/{$travelId}/cancel", $body, $headers)->assertOk();

        $this->assertDatabaseHas('cases', ['id' => $rootCaseId, 'status' => $approvedRoot ? 'APPROVED' : 'WITHDRAWN']);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'WITHDRAWN', 'effect_status' => 'APPLIED']);
        $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $childCaseId, 'status' => 'PENDING']);
        $this->assertDatabaseHas('workflow_instances', ['case_id' => $childCaseId, 'status' => 'CANCELLED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'CANCELLED']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'CANCELLED']);
        $this->assertDatabaseMissing('travel_attendance_links', ['travel_id' => $travelId, 'status' => 'ACTIVE']);
        $this->assertSame($decisions, DB::table('decisions')->orderBy('id')->get()->map(static fn (object $decision): array => (array) $decision)->all());
        $counts = $this->travelClosureCounts();
        $this->postJson("/v1/travel/requests/{$travelId}/cancel", $body, $headers)->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($counts, $this->travelClosureCounts());
        $this->postJson("/v1/travel/requests/{$travelId}/cancel", $body, ['Idempotency-Key' => 'travel-public-cancel-new'])
            ->assertConflict()->assertJsonPath('data.reason', 'TRAVEL_NOT_CANCELLABLE');
        $this->switchIdentity(20, 1, 'MANAGED');
        $this->getJson('/v1/travel/requests?view=my_approvals')->assertOk()->assertJsonPath('data.total', 0);
        $this->decideThroughApi($childCaseId, 'travel-cancelled-child-approve')->assertConflict();
        $this->assertSame($decisions, DB::table('decisions')->orderBy('id')->get()->map(static fn (object $decision): array => (array) $decision)->all());
    }

    public function test_public_cancel_checks_the_proposed_month_before_any_withdrawal(): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange();
        AttendancePeriodClosure::query()->create([
            'month' => '2027-01', 'status' => 'CLOSED', 'closed_at' => $this->clock->now(), 'closed_by' => 10,
        ]);
        $counts = $this->travelClosureCounts();
        $this->postJson("/v1/travel/requests/{$travelId}/cancel", ['reason' => 'Synthetic frozen change cancellation.'], [
            'Idempotency-Key' => 'travel-cancel-proposed-month',
        ])->assertConflict()->assertJsonPath('data.reason', 'PERIOD_CLOSED')->assertJsonPath('data.period', '2027-01');
        $this->assertSame($counts, $this->travelClosureCounts());
        $this->assertDatabaseHas('cases', ['id' => $rootCaseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'PENDING']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_public_cancel_rejects_an_already_approved_pending_child_without_writes(): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange();
        CaseModel::query()->whereKey($childCaseId)->firstOrFail()->forceFill(['status' => 'APPROVED'])->save();
        $counts = $this->travelClosureCounts();
        $this->postJson("/v1/travel/requests/{$travelId}/cancel", ['reason' => 'Synthetic invalid child cancellation.'], [
            'Idempotency-Key' => 'travel-cancel-approved-child',
        ])->assertConflict();
        $this->assertSame($counts, $this->travelClosureCounts());
        $this->assertDatabaseHas('cases', ['id' => $rootCaseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'PENDING']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_late_approved_change_for_a_historically_cancelled_trip_fails_its_effect(): void
    {
        [$travelId, , $childCaseId, $changeId] = $this->pendingTravelWithChange(true);
        BusinessTripRecord::query()->whereKey($travelId)->update(['status' => 'CANCELLED']);
        TravelRequestChange::query()->whereKey($changeId)->update(['status' => 'CANCELLED']);
        TravelAttendanceLink::query()->where('travel_id', $travelId)->update(['status' => 'RETIRED']);
        $this->switchIdentity(20, 1, 'MANAGED');
        $this->decideThroughApi($childCaseId, 'travel-old-cancel-late-approve')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertDatabaseHas('effects', ['case_id' => $childCaseId, 'status' => 'FAILED']);
        $this->assertDatabaseMissing('case_events', ['case_id' => $childCaseId, 'event_type' => 'effect.applied']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'CANCELLED', 'from_date' => '2026-12-01']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'CANCELLED']);
        $this->assertDatabaseMissing('travel_attendance_links', ['travel_id' => $travelId, 'status' => 'ACTIVE']);
    }

    #[DataProvider('persistedWithdrawalSources')]
    public function test_persisted_root_outcome_closes_children_without_a_session_and_replays_once(string $status, ?int $actorUserId): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange(false, 30);
        $effect = $this->persistedWithdrawal($rootCaseId, $status, $actorUserId);
        $this->principalResolver->setPrincipal(null);
        $this->timeActors->setActor(null);
        $this->app->make(RequestContext::class)->setActor();
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->clear();

        $executor = app(EffectExecutor::class);
        $this->assertSame(EffectStatus::APPLIED, $executor->apply((int) $effect->id, true)->status);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'WITHDRAWN', 'effect_status' => 'APPLIED']);
        $this->assertDatabaseHas('case_events', ['case_id' => $childCaseId, 'event_type' => 'case.withdrawn', 'actor_user_id' => $actorUserId]);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'CANCELLED', 'cancel_reason' => 'Synthetic persisted withdrawal.']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'CANCELLED']);
        $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $childCaseId, 'status' => 'PENDING']);
        $counts = $this->travelClosureCounts();
        $executor->apply((int) $effect->id, true);
        $executor->apply((int) $effect->id, true);
        $this->assertSame($counts, $this->travelClosureCounts());
        $this->assertSame($status === 'FAILED' ? 2 : 1, (int) $effect->refresh()->attempts);
        $this->assertDatabaseCount('decisions', 0);
    }

    public function test_terminal_outcome_rejects_a_forged_source_instead_of_reporting_applied(): void
    {
        [, $rootCaseId] = $this->pendingTravelWithChange();
        $effect = $this->persistedWithdrawal($rootCaseId);
        $command = new DomainEffectCommand(
            effectId: (int) $effect->id + 9000, caseId: $rootCaseId, decisionId: null,
            effectType: 'time.travel.apply', aggregateType: 'case', aggregateId: (string) $rootCaseId,
            effectSeq: (int) $effect->effect_seq, payload: (array) $effect->payload_json,
        );
        $counts = $this->travelClosureCounts();
        try {
            app(TravelApprovalEffectHandler::class)->apply($command);
            $this->fail('A terminal outcome requires its exact persisted Workflow source.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAVEL_WITHDRAWAL_SOURCE_INVALID', $exception->details()['reason']);
        }
        $this->assertSame($counts, $this->travelClosureCounts());
    }

    #[DataProvider('invalidWithdrawalFacts')]
    public function test_invalid_persisted_withdrawal_facts_fail_without_any_time_or_child_writes(string $invalidFact): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange();
        $effect = $this->persistedWithdrawal($rootCaseId, recordEvent: $invalidFact !== 'missing terminal event');
        $root = CaseModel::query()->whereKey($rootCaseId)->firstOrFail();
        $child = CaseModel::query()->whereKey($childCaseId)->firstOrFail();
        match ($invalidFact) {
            'wrong aggregate type' => $effect->forceFill(['aggregate_type' => 'travel'])->save(),
            'wrong aggregate id' => $effect->forceFill(['aggregate_id' => (string) $childCaseId])->save(),
            'reversal source' => $effect->forceFill(['reversal_of_id' => $effect->id])->save(),
            'missing template declaration' => $root->forceFill(['template_snapshot_json' => ['effects' => []]])->save(),
            'foreign root subject' => $root->forceFill(['subject_id' => 2])->save(),
            'foreign child subject' => $child->forceFill(['subject_id' => 2])->save(),
            'foreign child travel' => $child->forceFill(['payload_json' => [...$child->payload_json, 'travel_id' => $travelId + 999]])->save(),
            'approved child' => $child->forceFill(['status' => 'APPROVED'])->save(),
            'missing terminal event' => null,
            default => throw new \LogicException('Unknown source counterexample.'),
        };
        $childStatus = $child->refresh()->status->value;
        $beforeChild = $child->toArray();
        $this->principalResolver->setPrincipal(null);
        $this->app->make(RequestContext::class)->setActor();

        $this->assertSame(EffectStatus::FAILED, app(EffectExecutor::class)->apply((int) $effect->id)->status);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'PENDING']);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => $childStatus]);
        $this->assertSame($beforeChild, $child->refresh()->toArray());
        $this->assertDatabaseMissing('case_events', ['case_id' => $childCaseId, 'event_type' => 'case.withdrawn']);
        $this->assertDatabaseMissing('case_events', ['case_id' => $rootCaseId, 'event_type' => 'effect.applied']);
        $this->assertDatabaseMissing('audit_events', ['action' => 'time.travel.cancelled']);
        $this->assertDatabaseCount('decisions', 0);
    }

    public function test_child_withdrawal_closes_only_its_change_and_never_withdraws_the_parent(): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange(true, 30);
        $this->switchIdentity(30, 1, 'MANAGED');
        $this->postJson("/v1/cases/{$childCaseId}/withdraw", ['comment' => 'Synthetic child-only withdrawal.'], [
            'Idempotency-Key' => 'travel-child-only-withdraw',
        ])->assertOk();
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'WITHDRAWN', 'effect_status' => 'APPLIED']);
        $this->assertDatabaseHas('cases', ['id' => $rootCaseId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'CANCELLED']);
        $this->assertDatabaseHas('travel_attendance_links', ['travel_id' => $travelId, 'status' => 'ACTIVE']);
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseMissing('audit_events', ['action' => 'time.travel.cancelled']);
    }

    #[DataProvider('cancellationEntryPoints')]
    public function test_root_cancellation_prelocks_every_case_and_period_before_the_first_time_write(string $entryPoint): void
    {
        [$travelId, $rootCaseId, $childCaseId] = $this->pendingTravelWithChange();
        $events = [];
        DB::listen(static function (QueryExecuted $query) use (&$events, $rootCaseId, $childCaseId): void {
            $sql = strtolower($query->sql);
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "cases"') && str_contains($sql, 'order by "id" asc')) {
                if (str_contains($sql, '"cases"."id" in ('.$rootCaseId.', '.$childCaseId.')')) {
                    $events[] = 'root-and-child-cases';
                } elseif (str_contains($sql, '"cases"."id" in ('.$childCaseId.')')) {
                    $events[] = 'child-cases';
                }
            } elseif (str_starts_with($sql, 'select') && str_contains($sql, 'from "time_period_locks"')) {
                $events[] = 'period:'.(string) ($query->bindings[0] ?? '');
            } elseif (str_starts_with($sql, 'update') && (str_contains($sql, '"business_trip_records"') || str_contains($sql, '"travel_request_changes"'))) {
                $events[] = 'time-write';
            }
        });
        try {
            if ($entryPoint === 'public') {
                $this->postJson("/v1/travel/requests/{$travelId}/cancel", ['reason' => 'Synthetic cancel lock protocol.'], [
                    'Idempotency-Key' => 'travel-cancel-lock-protocol',
                ])->assertOk();
            } else {
                $this->postJson("/v1/cases/{$rootCaseId}/withdraw", ['comment' => 'Synthetic withdraw lock protocol.'], [
                    'Idempotency-Key' => 'travel-withdraw-lock-protocol',
                ])->assertOk();
            }
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }
        $this->assertSame($entryPoint === 'public' ? 'root-and-child-cases' : 'child-cases', $events[0] ?? null, implode(', ', $events));
        $writeIndex = array_search('time-write', $events, true);
        $this->assertIsInt($writeIndex);
        $periods = array_values(array_unique(array_filter(array_slice($events, 0, $writeIndex), static fn (string $event): bool => str_starts_with($event, 'period:'))));
        $this->assertSame(['period:2026-12', 'period:2027-01'], $periods, implode(', ', $events));
        $this->assertDatabaseMissing('workflow_tasks', ['case_id' => $childCaseId, 'status' => 'PENDING']);
    }

    #[DataProvider('cancellationEntryPoints')]
    public function test_cancel_rejects_a_dependency_change_at_the_case_lock_boundary_with_full_rollback(string $entryPoint): void
    {
        [$travelId, $rootCaseId, $childCaseId, $changeId] = $this->pendingTravelWithChange();
        $before = $this->travelClosureCounts();
        $interleaved = false;
        DB::listen(static function (QueryExecuted $query) use (&$interleaved, $childCaseId, $changeId): void {
            $sql = strtolower($query->sql);
            if (! $interleaved && str_starts_with($sql, 'select') && str_contains($sql, 'from "cases"')
                && str_contains($sql, 'order by "id" asc')
                && (str_contains($sql, ', '.$childCaseId.')') || str_contains($sql, 'in ('.$childCaseId.')'))) {
                $interleaved = true;
                TravelRequestChange::query()->whereKey($changeId)->update(['proposed_json' => [
                    'from_date' => '2027-02-03', 'to_date' => '2027-02-04',
                    'destination' => 'Synthetic raced destination', 'purpose' => 'Synthetic raced proposal.',
                ]]);
            }
        });
        try {
            if ($entryPoint === 'public') {
                $this->postJson("/v1/travel/requests/{$travelId}/cancel", ['reason' => 'Synthetic stale cancel.'], [
                    'Idempotency-Key' => 'travel-cancel-stale-dependency',
                ])->assertConflict()->assertJsonPath('data.reason', 'TRAVEL_REQUEST_CHANGED');
            } else {
                $this->postJson("/v1/cases/{$rootCaseId}/withdraw", ['comment' => 'Synthetic stale withdrawal.'], [
                    'Idempotency-Key' => 'travel-withdraw-stale-dependency',
                ])->assertConflict()->assertJsonPath('data.reason', 'OUTCOME_EFFECT_FAILED');
            }
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }
        $this->assertTrue($interleaved);
        $this->assertSame($before, $this->travelClosureCounts());
        $this->assertDatabaseHas('cases', ['id' => $rootCaseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
        $this->assertDatabaseHas('travel_request_changes', ['id' => $changeId, 'status' => 'PENDING']);
    }

    public function test_child_withdrawal_never_locks_or_mutates_its_parent_or_root_effect(): void
    {
        [$travelId, $rootCaseId, $childCaseId] = $this->pendingTravelWithChange(true, 30);
        $this->switchIdentity(30, 1, 'MANAGED');
        $parentLockReads = [];
        DB::listen(static function (QueryExecuted $query) use (&$parentLockReads, $rootCaseId): void {
            $sql = strtolower($query->sql);
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "cases"') && str_contains($sql, 'limit 1')
                && array_map('intval', $query->bindings) === [$rootCaseId]) {
                $parentLockReads[] = $sql;
            } elseif ((str_starts_with($sql, 'update') || str_starts_with($sql, 'select')) && str_contains($sql, 'from "effects"')
                && str_contains($sql, '"case_id"') && array_map('intval', $query->bindings) === [$rootCaseId]) {
                $parentLockReads[] = $sql;
            }
        });
        try {
            $this->postJson("/v1/cases/{$childCaseId}/withdraw", ['comment' => 'Synthetic no parent lock withdrawal.'], [
                'Idempotency-Key' => 'travel-child-no-parent-lock',
            ])->assertOk();
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }
        $this->assertSame([], $parentLockReads);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'APPROVED']);
    }

    #[DataProvider('preparationEnds')]
    public function test_prepared_dependents_cannot_escape_commit_or_rollback_when_the_owner_is_reused(string $ending): void
    {
        [$travelId, $rootCaseId, $childCaseId] = $this->pendingTravelWithChange();
        $source = $this->sourceCommand($this->persistedWithdrawal($rootCaseId));
        $owner = app(CaseCommandPort::class);
        $counts = $this->travelClosureCounts();
        DB::beginTransaction();
        $owner->prepareTravelWithdrawalOutcome($source, $travelId, [$childCaseId]);
        if ($ending === 'commit') {
            DB::commit();
        } else {
            DB::rollBack();
        }
        DB::transaction(function () use ($owner, $source, $travelId, $childCaseId): void {
            try {
                $owner->withdrawTravelDependentsForOutcome($source, $travelId, [$childCaseId]);
                $this->fail('A new command must prepare its own true dependent locks.');
            } catch (ConflictException $exception) {
                $this->assertSame('TRAVEL_WITHDRAWAL_DEPENDENTS_INVALID', $exception->details()['reason']);
            }
        });
        $this->assertSame($counts, $this->travelClosureCounts());
        DB::transaction(function () use ($owner, $source, $travelId, $childCaseId): void {
            $owner->prepareTravelWithdrawalOutcome($source, $travelId, [$childCaseId]);
            $owner->withdrawTravelDependentsForOutcome($source, $travelId, [$childCaseId]);
        });
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'WITHDRAWN']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'PENDING_APPROVAL']);
    }

    public function test_unprepared_or_changed_child_set_fails_before_any_owner_write(): void
    {
        [$travelId, $rootCaseId, $childCaseId] = $this->pendingTravelWithChange();
        $source = $this->sourceCommand($this->persistedWithdrawal($rootCaseId));
        $owner = app(CaseCommandPort::class);
        $counts = $this->travelClosureCounts();
        DB::transaction(function () use ($owner, $source, $travelId, $childCaseId): void {
            $owner->prepareTravelWithdrawalOutcome($source, $travelId, [$childCaseId]);
            try {
                $owner->withdrawTravelDependentsForOutcome($source, $travelId, [$childCaseId + 999]);
                $this->fail('Settlement may not discover or lock another child after Time locks.');
            } catch (ConflictException $exception) {
                $this->assertSame('TRAVEL_WITHDRAWAL_DEPENDENTS_INVALID', $exception->details()['reason']);
            }
        });
        $this->assertSame($counts, $this->travelClosureCounts());
    }

    public function test_actual_outer_transactions_release_preparation_and_reused_worker_replays_the_source(): void
    {
        [$travelId, $rootCaseId, $childCaseId] = $this->pendingTravelWithChange();
        $effect = $this->persistedWithdrawal($rootCaseId, actorUserId: null);
        $source = $this->sourceCommand($effect);
        $owner = app(CaseCommandPort::class);
        $counts = $this->travelClosureCounts();
        $this->assertSame(1, DB::transactionLevel());
        DB::commit();
        $transactions = new DatabaseTransactionsManager;
        $this->app->instance('db.transactions', $transactions);
        DB::connection()->setTransactionManager($transactions);
        foreach (['commit', 'rollback'] as $ending) {
            DB::beginTransaction();
            $transactionReference = \WeakReference::create($transactions->getPendingTransactions()->first());
            $owner->prepareTravelWithdrawalOutcome($source, $travelId, [$childCaseId]);
            if ($ending === 'commit') {
                DB::commit();
            } else {
                DB::rollBack();
            }
            $this->assertSame(0, DB::transactionLevel());
            gc_collect_cycles();
            $this->assertNull($transactionReference->get(), 'Preparation must release its actual transaction record after '.$ending);
            DB::transaction(function () use ($owner, $source, $travelId, $childCaseId): void {
                try {
                    $owner->withdrawTravelDependentsForOutcome($source, $travelId, [$childCaseId]);
                    $this->fail('A worker may not reuse locks from a completed outer transaction.');
                } catch (ConflictException $exception) {
                    $this->assertSame('TRAVEL_WITHDRAWAL_DEPENDENTS_INVALID', $exception->details()['reason']);
                }
            });
            $this->assertSame($counts, $this->travelClosureCounts());
        }
        $this->principalResolver->setPrincipal(null);
        $this->timeActors->setActor(null);
        $this->app->make(RequestContext::class)->setActor();
        $this->assertSame(EffectStatus::APPLIED, app(EffectExecutor::class)->apply((int) $effect->id, true)->status);
        $this->assertDatabaseHas('cases', ['id' => $childCaseId, 'status' => 'WITHDRAWN']);
        $this->assertDatabaseHas('business_trip_records', ['id' => $travelId, 'status' => 'CANCELLED']);
    }

    private function sourceCommand(Effect $effect): DomainEffectCommand
    {
        return new DomainEffectCommand(
            effectId: (int) $effect->id, caseId: (int) $effect->case_id, decisionId: null,
            effectType: (string) $effect->effect_type, aggregateType: (string) $effect->aggregate_type,
            aggregateId: (string) $effect->aggregate_id, effectSeq: (int) $effect->effect_seq, payload: (array) $effect->payload_json,
        );
    }

    /** @return array<string, array{string}> */
    public static function cancellationEntryPoints(): array
    {
        return ['public' => ['public'], 'generic' => ['generic']];
    }

    /** @return array<string, array{string}> */
    public static function preparationEnds(): array
    {
        return ['commit' => ['commit'], 'rollback' => ['rollback']];
    }

    /** @return array<string, array{string}> */
    public static function invalidWithdrawalFacts(): array
    {
        return array_combine(
            $facts = ['wrong aggregate type', 'wrong aggregate id', 'reversal source', 'missing template declaration',
                'foreign root subject', 'foreign child subject', 'foreign child travel', 'approved child', 'missing terminal event'],
            array_map(static fn (string $fact): array => [$fact], $facts),
        );
    }

    /** @return array<string, array{bool}> */
    public static function rootStates(): array
    {
        return ['pending root' => [false], 'approved root' => [true]];
    }

    /** @return array<string, array{string, int|null}> */
    public static function persistedWithdrawalSources(): array
    {
        return ['scheduled personal actor' => ['SCHEDULED', 10], 'failed retry null actor' => ['FAILED', null]];
    }

    /** @return array{int, int, int, int} */
    private function pendingTravelWithChange(bool $approveRoot = false, int $childRequester = 10): array
    {
        $created = $this->postJson('/v1/travel/requests', [
            'employment_id' => 1, 'from_date' => '2026-12-01', 'to_date' => '2026-12-03',
            'destination' => 'Synthetic withdrawal city', 'purpose' => 'Synthetic travel withdrawal regression.',
        ], ['Idempotency-Key' => 'travel-withdraw-fixture-create'])->assertCreated();
        $travelId = (int) $created->json('data.travel_id');
        $rootCaseId = (int) $created->json('data.case_id');
        if ($approveRoot) {
            $this->switchIdentity(20, 1, 'MANAGED');
            $this->decideThroughApi($rootCaseId, 'travel-withdraw-fixture-approve')->assertOk();
        }
        $this->switchIdentity($childRequester, 1, 'MANAGED');
        $change = $this->postJson("/v1/travel/requests/{$travelId}/change", [
            'from_date' => '2027-01-04', 'to_date' => '2027-01-06',
            'destination' => 'Synthetic withdrawal changed city', 'purpose' => 'Synthetic changed travel withdrawal.',
            'reason' => 'Synthetic withdrawal proposed change.',
        ], ['Idempotency-Key' => 'travel-withdraw-fixture-change'])->assertCreated();
        $this->switchIdentity(10, 1, 'MANAGED');

        return [$travelId, $rootCaseId, (int) $change->json('data.case_id'), (int) $change->json('data.change_id')];
    }

    private function persistedWithdrawal(int $caseId, string $status = 'SCHEDULED', ?int $actorUserId = 10, bool $recordEvent = true): Effect
    {
        $case = CaseModel::query()->whereKey($caseId)->firstOrFail();
        $case->forceFill(['status' => 'WITHDRAWN', 'closed_at' => $this->clock->now()])->save();
        DB::table('workflow_tasks')->where('case_id', $caseId)->update(['status' => 'CANCELLED', 'acted_at' => $this->clock->now()]);
        DB::table('workflow_instances')->where('case_id', $caseId)->update(['status' => 'CANCELLED', 'completed_at' => $this->clock->now()]);
        if ($recordEvent) {
            CaseEvent::query()->create([
                'case_id' => $caseId, 'event_type' => 'case.withdrawn', 'actor_user_id' => $actorUserId,
                'payload_json' => ['case_id' => $caseId, 'comment' => 'Synthetic persisted withdrawal.'], 'occurred_at' => $this->clock->now(),
            ]);
        }

        return Effect::query()->create([
            'case_id' => $caseId, 'decision_id' => null, 'effect_type' => 'time.travel.apply',
            'aggregate_type' => 'case', 'aggregate_id' => (string) $caseId, 'effect_seq' => 1,
            'status' => $status, 'attempts' => $status === 'FAILED' ? 1 : 0, 'reversal_of_id' => null,
            'payload_json' => ['case_id' => $caseId, 'decision_id' => null, 'template_version' => $case->template_version, 'case_payload' => $case->payload_json],
        ]);
    }

    /** @return array<string, int> */
    private function travelClosureCounts(): array
    {
        $counts = [];
        foreach (['cases', 'case_events', 'workflow_tasks', 'workflow_instances', 'effects', 'decisions', 'audit_events', 'travel_attendance_links', 'travel_request_changes'] as $table) {
            $counts[$table] = DB::table($table)->count();
        }

        return $counts;
    }

    /** @return list<string> */
    private function workflowCapabilities(): array
    {
        return [
            'workflow.case.read',
            'workflow.case.create',
            'workflow.case.decide',
            'time.travel.read',
            'time.travel.request',
            'time.travel.approve',
        ];
    }

    /** @param list<int> $managedEmploymentIds */
    private function switchIdentity(
        int $userId,
        int $employmentId,
        string $scope,
        array $managedEmploymentIds = [],
    ): void {
        $this->actAs($userId, $this->workflowCapabilities());
        $this->timeActors->setActor(new TimeActor(
            userId: $userId,
            employmentId: $employmentId,
            scope: $scope,
            capabilities: [
                'time.travel.read',
                'time.travel.request',
                'time.travel.approve',
            ],
            managedEmploymentIds: $managedEmploymentIds !== [] ? $managedEmploymentIds : ($scope === 'MANAGED' ? [1] : []),
        ));
    }
}
