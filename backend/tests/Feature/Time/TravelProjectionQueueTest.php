<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\TravelAttendanceLink;
use App\Modules\Time\Models\TravelRequestChange;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Shared\Time\Clock;
use Illuminate\Foundation\Testing\RefreshDatabase;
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

        $this->switchIdentity(99, 1, 'MANAGED', [1]);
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
