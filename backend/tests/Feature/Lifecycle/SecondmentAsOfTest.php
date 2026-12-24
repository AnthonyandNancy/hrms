<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\People\Models\Assignment;
use Tests\Support\LifecycleTestCase;

final class SecondmentAsOfTest extends LifecycleTestCase
{
    public function test_secondment_listing_returns_only_records_valid_on_the_requested_business_date(): void
    {
        [$employment, , $hostOrg] = $this->seedEmploymentWithOrg();

        $first = $this->createSecondment($employment->id, $hostOrg->id, '2026-02-01', '2026-03-01', 'sec-asof-1');
        $second = $this->createSecondment($employment->id, $hostOrg->id, '2026-12-01', '2027-03-31', 'sec-asof-2');

        $february = $this->getJson('/v1/lifecycle/secondments?employment_id='.$employment->id.'&as_of=2026-02-15')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.as_of', '2026-02-15');
        $this->assertSame([$first], array_column((array) $february->json('data.items'), 'assignment_id'));

        $january = $this->getJson('/v1/lifecycle/secondments?employment_id='.$employment->id.'&as_of=2027-01-15')
            ->assertOk()
            ->assertJsonPath('data.total', 1);
        $this->assertSame([$second], array_column((array) $january->json('data.items'), 'assignment_id'));

        // Half-open [from, to): the end date itself is no longer valid.
        $this->getJson('/v1/lifecycle/secondments?employment_id='.$employment->id.'&as_of=2026-03-01')
            ->assertOk()
            ->assertJsonPath('data.total', 0)
            ->assertJsonPath('data.items', []);

        $start = $this->getJson('/v1/lifecycle/secondments?employment_id='.$employment->id.'&as_of=2026-02-01')
            ->assertOk()
            ->assertJsonPath('data.total', 1);
        $this->assertSame([$first], array_column((array) $start->json('data.items'), 'assignment_id'));
    }

    public function test_overlap_detection_still_uses_every_stored_secondment(): void
    {
        [$employment, , $hostOrg] = $this->seedEmploymentWithOrg();

        $this->createSecondment($employment->id, $hostOrg->id, '2026-02-01', '2026-03-01', 'sec-overlap-1');

        // On "today" (2026-11-23) the stored February secondment is not active,
        // yet an overlapping request must still be refused by the full history.
        $this->postJson('/v1/lifecycle/secondments', [
            'employment_id' => $employment->id,
            'host_org_unit_id' => $hostOrg->id,
            'effective_from' => '2026-02-15',
            'effective_to' => '2026-04-01',
            'reason' => 'Synthetic overlapping secondment',
        ], ['Idempotency-Key' => 'sec-overlap-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'SECONDMENT_OVERLAP');

        $this->assertSame(1, Assignment::query()
            ->where('employment_id', $employment->id)
            ->where('assignment_type', 'SECONDMENT')
            ->count());
    }

    private function createSecondment(int $employmentId, int $hostOrgUnitId, string $from, string $to, string $key): int
    {
        return (int) $this->postJson('/v1/lifecycle/secondments', [
            'employment_id' => $employmentId,
            'host_org_unit_id' => $hostOrgUnitId,
            'effective_from' => $from,
            'effective_to' => $to,
            'reason' => 'Synthetic secondment for as_of coverage',
        ], ['Idempotency-Key' => $key])
            ->assertCreated()
            ->json('data.assignment_id');
    }
}
