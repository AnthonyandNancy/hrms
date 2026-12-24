<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Models\LeaveRequestProjection;
use Tests\Support\Time\TimeHttpTestCase;
use Tests\Support\Time\TimeTestFixtures;

final class LeaveRequestAsOfTest extends TimeHttpTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->calendar();
    }

    public function test_self_leave_list_only_returns_requests_covering_the_requested_business_date(): void
    {
        $type = $this->leaveType();
        $this->people->add(TimeTestFixtures::employment(1));
        $yearEnd = $this->projection(1, (int) $type->id, '2026-12-28', '2027-01-03', 'APPROVED');
        $singleDay = $this->projection(1, (int) $type->id, '2027-01-05', '2027-01-05', 'APPROVED');
        $future = $this->projection(1, (int) $type->id, '2028-03-01', '2028-03-10', 'SUBMITTED');

        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'SELF',
            capabilities: ['time.leave.read'],
        ));

        $this->assertSame([$singleDay], $this->ids('/v1/time/leave/requests?as_of=2027-01-05'));
        $this->assertSame([], $this->ids('/v1/time/leave/requests?as_of=2027-01-06'));
        $this->assertSame([$yearEnd], $this->ids('/v1/time/leave/requests?as_of=2027-01-01'));
        $this->assertSame([$yearEnd], $this->ids('/v1/time/leave/requests?as_of=2027-01-03'), 'The inclusive end date still covers the request.');
        $this->assertSame([$future], $this->ids('/v1/time/leave/requests?as_of=2028-03-05'));
    }

    public function test_company_scope_leave_ledger_filters_by_business_date_and_date_window_together(): void
    {
        $type = $this->leaveType();
        $this->people->add(TimeTestFixtures::employment(1));
        $this->people->add(TimeTestFixtures::employment(2));
        $yearEnd = $this->projection(1, (int) $type->id, '2026-12-28', '2027-01-03', 'APPROVED');
        $singleDay = $this->projection(2, (int) $type->id, '2027-01-05', '2027-01-05', 'APPROVED');
        $this->projection(1, (int) $type->id, '2028-03-01', '2028-03-10', 'SUBMITTED');

        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.leave.read'],
        ));

        $this->assertLedgerIds([$singleDay], '/v1/time/leave/requests?scope=all&as_of=2027-01-05');
        $this->assertLedgerIds([], '/v1/time/leave/requests?scope=all&as_of=2027-01-04');
        $this->assertLedgerIds([$yearEnd], '/v1/time/leave/requests?scope=all&as_of=2027-01-01');

        // from/to keep their existing intersection meaning and stack with as_of.
        $this->assertLedgerIds([$singleDay], '/v1/time/leave/requests?scope=all&as_of=2027-01-05&from=2027-01-05&to=2027-01-05');
        $this->assertLedgerIds([], '/v1/time/leave/requests?scope=all&as_of=2027-01-05&from=2027-01-06');
        $this->assertLedgerIds([], '/v1/time/leave/requests?scope=all&as_of=2027-01-05&to=2027-01-04');
        $this->assertLedgerIds([$yearEnd], '/v1/time/leave/requests?scope=all&as_of=2027-01-01&from=2026-12-01&to=2027-01-31');
    }

    /**
     * @return list<int>
     */
    private function ids(string $uri): array
    {
        $response = $this->getJson($uri)->assertOk();
        $ids = array_map('intval', array_column((array) $response->json('data.items'), 'id'));
        $this->assertSame(count($ids), (int) $response->json('data.total'));

        return $ids;
    }

    /**
     * @param  list<int>  $expected
     */
    private function assertLedgerIds(array $expected, string $uri): void
    {
        $response = $this->getJson($uri)->assertOk();
        $ids = array_map('intval', array_column((array) $response->json('data.items'), 'id'));
        $this->assertSame($expected, $ids);
        $this->assertSame(count($expected), (int) $response->json('data.total'));
    }

    private function projection(int $employmentId, int $leaveTypeId, string $from, string $to, string $state): int
    {
        return (int) LeaveRequestProjection::query()->create([
            'employment_id' => $employmentId,
            'actor_user_id' => $employmentId,
            'leave_type_id' => $leaveTypeId,
            'case_id' => 9000 + $employmentId * 100 + random_int(1, 99),
            'from_date' => $from,
            'to_date' => $to,
            'minutes' => 480,
            'state' => $state,
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ])->id;
    }
}
