<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Models\BusinessTripRecord;
use Tests\Support\Time\TimeHttpTestCase;
use Tests\Support\Time\TimeTestFixtures;

final class TravelRequestFilterTest extends TimeHttpTestCase
{
    public function test_ledger_filters_by_status_dates_and_scope_with_pagination(): void
    {
        BusinessTripRecord::query()->create([
            'employment_id' => 1,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-02',
            'destination' => 'Synthetic Approved City',
            'purpose' => 'Synthetic approved filter trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ]);
        BusinessTripRecord::query()->create([
            'employment_id' => 1,
            'from_date' => '2026-12-10',
            'to_date' => '2026-12-11',
            'destination' => 'Synthetic Cancelled City',
            'purpose' => 'Synthetic cancelled filter trip.',
            'status' => 'CANCELLED',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAsHttp(TimeTestFixtures::actor(
            employmentId: 1,
            scope: 'SELF',
            capabilities: ['time.travel.read'],
        ));

        $this->getJson('/v1/travel/requests?view=my&status=APPROVED&from=2026-12-01&to=2026-12-31&page=1&page_size=10')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.destination', 'Synthetic Approved City')
            ->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 10);

        $this->getJson('/v1/travel/requests?view=my&from=2026-12-05&to=2026-12-31')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.status', 'CANCELLED');
    }

    public function test_my_view_cannot_read_another_employee_rows_and_approval_view_is_managed_only(): void
    {
        $this->people->add(TimeTestFixtures::employment(2));
        BusinessTripRecord::query()->create([
            'employment_id' => 2,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-02',
            'destination' => 'Synthetic Managed City',
            'purpose' => 'Synthetic managed trip.',
            'status' => 'PENDING_APPROVAL',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAsHttp(TimeTestFixtures::actor(
            employmentId: 1,
            scope: 'MANAGED',
            capabilities: ['time.travel.read'],
            managedEmploymentIds: [2],
        ));

        // A management actor cannot use `my` as a company-wide fallback; it
        // must select a subject or an explicit team view.
        $this->getJson('/v1/travel/requests?view=my')
            ->assertUnprocessable();

        $this->getJson('/v1/travel/requests?view=team&employment_id=2')
            ->assertOk()
            ->assertJsonPath('data.total', 1);

        $this->getJson('/v1/travel/requests?view=team')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employment_id', 2);
    }

    public function test_company_actor_with_explicit_employment_id_and_no_view_gets_the_subject_rows(): void
    {
        $this->people->add(TimeTestFixtures::employment(2));
        $this->people->add(TimeTestFixtures::employment(3));
        $tripId = (int) BusinessTripRecord::query()->create([
            'employment_id' => 2,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-02',
            'destination' => 'Synthetic Explicit Subject City',
            'purpose' => 'Synthetic explicit subject trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ])->id;
        BusinessTripRecord::query()->create([
            'employment_id' => 3,
            'from_date' => '2026-12-03',
            'to_date' => '2026-12-04',
            'destination' => 'Synthetic Other City',
            'purpose' => 'Synthetic other employee trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAsHttp(TimeTestFixtures::actor(
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.travel.read'],
        ));

        // Omitted view with an explicit management subject defaults to the
        // team view instead of intersecting with employment_id=0.
        $this->getJson('/v1/travel/requests?employment_id=2')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.travel_id', $tripId)
            ->assertJsonPath('data.items.0.employment_id', 2)
            ->assertJsonPath('data.drilldown.filters.view', 'team');

        // Explicit team view with the same explicit subject keeps working.
        $this->getJson('/v1/travel/requests?view=team&employment_id=2')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.travel_id', $tripId);

        // Empty view falls back to the same management default.
        $this->getJson('/v1/travel/requests?view=&employment_id=2')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.travel_id', $tripId);
    }

    public function test_management_actor_without_subject_or_team_view_still_requires_a_subject(): void
    {
        $this->people->add(TimeTestFixtures::employment(2));
        BusinessTripRecord::query()->create([
            'employment_id' => 2,
            'from_date' => '2026-12-01',
            'to_date' => '2026-12-02',
            'destination' => 'Synthetic Subject Required City',
            'purpose' => 'Synthetic subject required trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAsHttp(TimeTestFixtures::actor(
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.travel.read'],
        ));

        $this->getJson('/v1/travel/requests')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'SUBJECT_REQUIRED')
            ->assertJsonStructure(['data' => ['fields' => ['employment_id']]]);

        // view=my is SELF-only: a management actor explicitly requesting it
        // is rejected rather than receiving a misleading empty company read.
        $this->getJson('/v1/travel/requests?view=my&employment_id=2')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'VIEW_NOT_ALLOWED');
    }

    public function test_managed_actor_with_explicit_employment_id_and_no_view_stays_within_managed_scope(): void
    {
        $this->people->add(TimeTestFixtures::employment(2));
        $this->people->add(TimeTestFixtures::employment(3));
        $subordinateTripId = (int) BusinessTripRecord::query()->create([
            'employment_id' => 2,
            'from_date' => '2026-12-05',
            'to_date' => '2026-12-06',
            'destination' => 'Synthetic Subordinate City',
            'purpose' => 'Synthetic subordinate trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ])->id;
        BusinessTripRecord::query()->create([
            'employment_id' => 3,
            'from_date' => '2026-12-07',
            'to_date' => '2026-12-08',
            'destination' => 'Synthetic Non Subordinate City',
            'purpose' => 'Synthetic non subordinate trip.',
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAsHttp(TimeTestFixtures::actor(
            employmentId: 1,
            scope: 'MANAGED',
            capabilities: ['time.travel.read'],
            managedEmploymentIds: [2],
        ));

        $this->getJson('/v1/travel/requests?employment_id=2')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.travel_id', $subordinateTripId)
            ->assertJsonPath('data.items.0.employment_id', 2)
            ->assertJsonPath('data.drilldown.filters.view', 'team');

        // The defaulted team view still intersects managedEmploymentIds and
        // cannot widen to a non-subordinate employment.
        $this->getJson('/v1/travel/requests?employment_id=3')
            ->assertNotFound();
    }
}
