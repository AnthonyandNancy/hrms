<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use Tests\Support\PeopleTestCase;

final class DepartmentIntegrationContractTest extends PeopleTestCase
{
    public function test_department_list_and_staffing_do_not_fabricate_missing_facts(): void
    {
        $unit = $this->scenario()->orgUnit('NO-FACTS');

        $this->getJson('/v1/departments?as_of=2026-11-23&q=NO-FACTS')
            ->assertOk()
            ->assertJsonPath('data.items.0.headcount', 0)
            ->assertJsonPath('data.items.0.headcount_limit', null);

        $this->getJson("/v1/departments/staffing?as_of=2026-11-23&org_unit_id={$unit->id}")
            ->assertOk()
            ->assertJsonPath('data.items.0.staffed', 0)
            ->assertJsonPath('data.items.0.headcount_limit', null)
            ->assertJsonPath('data.items.0.vacancies', null)
            ->assertJsonPath('data.items.0.overstaffed', false)
            ->assertJsonPath('data.items.0.version', null)
            ->assertJsonPath('data.items.0.effective_from', null);
    }

    public function test_current_staffing_deduplicates_employments_and_preserves_other_valid_org_assignments(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('STATS-DEDUP');
        $otherOrg = $scenario->orgUnit('STATS-OTHER');
        $position = $scenario->position($org, 'STATS-POS');
        $employment = $scenario->employment($scenario->person(), 'STATS-VALID', ['status' => 'SUSPENDED']);
        $primary = $scenario->assignment($employment, $org, ['position_id' => $position->id]);
        $scenario->assignment($employment, $org, ['position_id' => $position->id, 'assignment_type' => 'MATRIX', 'is_primary' => false]);
        $scenario->assignment($employment, $otherOrg, ['assignment_type' => 'PROJECT', 'is_primary' => false]);
        $expired = $scenario->employment($scenario->person(), 'STATS-EXPIRED', ['valid_to' => '2026-11-01', 'status' => 'TERMINATED']);
        $scenario->assignment($expired, $org, ['position_id' => $position->id]);
        $date = '2026-11-23';
        $staffing = app(\App\Modules\People\Contracts\DepartmentStaffingDirectory::class);

        $this->assertSame([(int) $org->id => 1, (int) $otherOrg->id => 1], $staffing->activeHeadcount([(int) $org->id, (int) $otherOrg->id], $date));
        $this->assertCount(1, $staffing->members((int) $org->id, $date));
        $this->assertSame((int) $primary->id, $staffing->members((int) $org->id, $date)[0]['assignment_id']);
        $this->assertSame(1, app(\App\Modules\People\Contracts\PositionOccupancyDirectory::class)->occupancy([(int) $position->id], $date)[$position->id]);
        $this->assertCount(1, app(\App\Modules\People\Contracts\AssignmentDirectory::class)->positionIncumbents((int) $position->id, $date));
        $rows = app(\App\Modules\People\Contracts\WorkforceReportingDirectory::class)->rows($date);
        $this->assertCount(1, $rows);
        $this->assertSame('SUSPENDED', $rows[0]->status);
        $this->assertSame((int) $org->id, $rows[0]->orgUnitId);
    }

    public function test_staffing_unknown_department_is_not_found(): void
    {
        $this->getJson('/v1/departments/staffing?as_of=2026-11-23&org_unit_id=999999')
            ->assertNotFound();
    }
}
