<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentArchivePeriod;
use Tests\Support\PeopleTestCase;

final class EmployeeCrudTest extends PeopleTestCase
{
    public function test_archive_hides_from_default_list_preserves_history_and_can_be_restored(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();
        $employment = $scenario->employment($person, 'ARCH-0001');
        $scenario->assignment($employment, $scenario->orgUnit('ARCH-ORG'));

        $this->deleteJson("/v1/employees/{$employment->id}", [
            'reason' => 'Synthetic leaver archive',
        ])->assertOk()->assertJsonPath('data.employment_id', (int) $employment->id);

        $archived = Employment::query()->findOrFail($employment->id);
        $this->assertNotNull($archived->archived_at);
        $this->assertSame(10, (int) $archived->archived_by);
        $this->assertSame('Synthetic leaver archive', (string) $archived->archive_reason);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'people.employee.archived',
            'aggregate_id' => (string) $employment->id,
        ]);

        $this->getJson('/v1/employees')->assertOk()->assertJsonPath('data.total', 0);
        $this->getJson('/v1/employees/'.$employment->id)->assertOk()
            ->assertJsonPath('data.employment_id', (int) $employment->id);

        $this->postJson("/v1/employees/{$employment->id}/restore")->assertOk();
        $restored = Employment::query()->findOrFail($employment->id);
        $this->assertNull($restored->archived_at);
        $this->assertNull($restored->archived_by);
        $this->assertNull($restored->archive_reason);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'people.employee.restored',
            'aggregate_id' => (string) $employment->id,
        ]);
        $this->getJson('/v1/employees')->assertOk()->assertJsonPath('data.total', 1);
    }

    public function test_archive_restore_aligns_current_statistics_without_mutating_payroll_history(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ARCH-STATS');
        $position = $scenario->position($org, 'ARCH-STATS-POS');
        $employment = $scenario->employment($scenario->person(), 'ARCH-STATS-001', ['status' => 'LEAVE']);
        $assignment = $scenario->assignment($employment, $org, ['position_id' => $position->id]);
        $snapshot = \App\Modules\Payroll\Models\PayrollInputSnapshot::query()->create([
            'run_id' => 999001,
            'employment_id' => (int) $employment->id,
            'snapshot_type' => 'INPUT',
            'snapshot_version' => 1,
            'payload_json' => ['employee_no' => 'ARCH-STATS-001', 'gross_cents' => 123400],
            'source_hash' => hash('sha256', 'synthetic-immutable-payroll-history'),
            'created_at' => $this->clock->now(),
        ]);
        $history = $snapshot->fresh()->getRawOriginal();
        $assertStatistics = function (int $expected) use ($org, $position): void {
            $date = '2026-11-23';
            $this->assertSame($expected, app(\App\Modules\People\Contracts\DepartmentStaffingDirectory::class)->activeHeadcount([(int) $org->id], $date)[$org->id] ?? 0);
            $this->assertCount($expected, app(\App\Modules\People\Contracts\DepartmentStaffingDirectory::class)->members((int) $org->id, $date));
            $this->assertSame($expected, app(\App\Modules\People\Contracts\PositionOccupancyDirectory::class)->occupancy([(int) $position->id], $date)[$position->id] ?? 0);
            $this->assertCount($expected, app(\App\Modules\People\Contracts\AssignmentDirectory::class)->positionIncumbents((int) $position->id, $date));
            $this->assertCount($expected, app(\App\Modules\People\Contracts\WorkforceReportingDirectory::class)->rows($date));
        };

        $assertStatistics(1);
        $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic archive statistics'])->assertOk();
        $assertStatistics(0);
        $this->assertSame($history, $snapshot->fresh()->getRawOriginal());
        $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();
        $assertStatistics(1);
        $this->assertSame($history, $snapshot->fresh()->getRawOriginal());
        $this->assertSame('9999-12-31', (string) $assignment->fresh()->valid_to);
    }

    public function test_archive_excludes_current_incumbents_but_preserves_secondment_history(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ARCH-HISTORY');
        $position = $scenario->position($org, 'ARCH-HISTORY-POS');
        $employment = $scenario->employment($scenario->person(), 'ARCH-HISTORY-001');
        $assignment = $scenario->assignment($employment, $org, [
            'position_id' => $position->id, 'assignment_type' => 'SECONDMENT', 'is_primary' => false,
        ]);
        $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic archive with history'])->assertOk();
        $directory = app(\App\Modules\People\Contracts\AssignmentDirectory::class);

        $this->assertCount(0, $directory->positionIncumbents((int) $position->id, '2026-11-23'));
        $this->assertCount(1, $directory->secondments((int) $employment->id));
        $this->assertSame((int) $assignment->id, $directory->occupant((int) $assignment->id)?->assignmentId);
    }

    public function test_include_archived_is_an_explicit_opt_in(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'ARCH-0002');
        $scenario->assignment($employment, $scenario->orgUnit('ARCH-ORG-2'));

        $this->deleteJson("/v1/employees/{$employment->id}", ['reason' => 'Synthetic archive'])->assertOk();

        $this->getJson('/v1/employees?include_archived=1')->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.archived_by', 10);
    }

    public function test_status_filter_is_server_scoped_and_rejects_unknown_statuses(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('STATUS-ORG');
        $active = $scenario->employment($scenario->person(), 'STATUS-0001');
        $scenario->assignment($active, $org);
        $terminated = $scenario->employment($scenario->person(), 'STATUS-0002');
        $terminated->forceFill(['status' => 'TERMINATED'])->save();
        $scenario->assignment($terminated, $org);

        $response = $this->getJson('/v1/employees?as_of=2026-11-23&status=TERMINATED')->assertOk();
        $this->assertSame(1, $response->json('data.total'));
        $this->assertSame('TERMINATED', $response->json('data.items.0.status'));
        $this->assertSame((int) $terminated->id, $response->json('data.items.0.employment_id'));

        $this->getJson('/v1/employees?as_of=2026-11-23&status=NOT_A_STATUS')->assertUnprocessable();
    }

    public function test_employee_number_is_never_reused_after_archive(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'ARCH-0003');
        $scenario->assignment($employment, $scenario->orgUnit('ARCH-ORG-3'));
        $this->deleteJson("/v1/employees/{$employment->id}", ['reason' => 'Synthetic archive'])->assertOk();

        $this->postJson('/v1/employments', [
            'person_id' => (int) $scenario->person()->id,
            'employee_no' => 'ARCH-0003',
            'employment_type' => 'FULL_TIME',
            'valid_from' => '2026-11-01',
            'hire_date' => '2026-11-01',
        ], ['Idempotency-Key' => 'employee-reuse-1'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'EMPLOYEE_NO_DUPLICATE');
    }

    public function test_archive_intervals_preserve_history_across_archive_restore_archive(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ARCH-INTERVAL');
        $employment = $scenario->employment($scenario->person(), 'ARCH-INTERVAL-001');
        $scenario->assignment($employment, $org);

        $this->clock->set('2026-11-23T01:00:00Z');
        $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic first archive'])->assertOk();

        $this->clock->set('2026-11-27T01:00:00Z');
        $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();

        $this->clock->set('2026-12-01T01:00:00Z');
        $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic second archive'])->assertOk();

        $visible = fn (string $date): int => (int) $this->getJson('/v1/employees?as_of='.$date)
            ->assertOk()->json('data.total');

        $this->assertSame(1, $visible('2026-11-22'));
        $this->assertSame(0, $visible('2026-11-23'));
        $this->assertSame(0, $visible('2026-11-26'));
        $this->assertSame(1, $visible('2026-11-27'));
        $this->assertSame(1, $visible('2026-11-30'));
        $this->assertSame(0, $visible('2026-12-01'));
        $this->assertSame(0, $visible('2026-12-31'));

        $this->assertDatabaseCount('employment_archive_periods', 2);
        $this->assertDatabaseHas('employment_archive_periods', [
            'employment_id' => $employment->id,
            'archived_from' => '2026-11-23',
            'archived_to' => '2026-11-27',
        ]);
        $this->assertDatabaseHas('employment_archive_periods', [
            'employment_id' => $employment->id,
            'archived_from' => '2026-12-01',
            'archived_to' => null,
        ]);
    }

    public function test_same_day_archive_restore_archive_reopens_period_without_duplicate(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'ARCH-SAME-DAY-001');
        $scenario->assignment($employment, $scenario->orgUnit('ARCH-SAME-DAY'));

        $this->deleteJson('/v1/employees/'.$employment->id, [
            'reason' => 'Synthetic same-day first archive',
        ])->assertOk();
        $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();

        $this->deleteJson('/v1/employees/'.$employment->id, [
            'reason' => 'Synthetic same-day second archive',
        ])->assertOk()->assertJsonPath('data.employment_id', (int) $employment->id)
            ->assertJsonPath('data.archive_reason', 'Synthetic same-day second archive');

        $periods = EmploymentArchivePeriod::query()
            ->where('employment_id', (int) $employment->id)
            ->where('archived_from', '2026-11-23')
            ->get();

        $this->assertCount(1, $periods);
        $period = $periods->first();
        $this->assertNotNull($period);
        $this->assertNull($period->archived_to);
        $this->assertSame(10, (int) $period->archived_by);
        $this->assertSame('Synthetic same-day second archive', (string) $period->archive_reason);
        $this->assertNull($period->restored_by);
        $this->assertNull($period->restore_reason);
        $this->assertDatabaseCount('employment_archive_periods', 1);
        $this->assertTrue(
            app(EmploymentArchiveDirectory::class)->isArchivedOn((int) $employment->id, '2026-11-23'),
        );

        // Restore on the next day and archive again: the same-day reopened row
        // is closed at the new business date and a distinct later interval is
        // appended, preserving both halves of the history.
        $this->clock->set('2026-11-24T01:00:00Z');
        $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();
        $this->deleteJson('/v1/employees/'.$employment->id, [
            'reason' => 'Synthetic next-day archive',
        ])->assertOk();

        $all = EmploymentArchivePeriod::query()
            ->where('employment_id', (int) $employment->id)
            ->orderBy('archived_from')
            ->get();
        $this->assertCount(2, $all);
        $this->assertDatabaseHas('employment_archive_periods', [
            'employment_id' => (int) $employment->id,
            'archived_from' => '2026-11-23',
            'archived_to' => '2026-11-24',
        ]);
        $this->assertDatabaseHas('employment_archive_periods', [
            'employment_id' => (int) $employment->id,
            'archived_from' => '2026-11-24',
            'archived_to' => null,
        ]);
        $this->assertTrue(app(EmploymentArchiveDirectory::class)->isArchivedOn((int) $employment->id, '2026-11-23'));
        $this->assertTrue(app(EmploymentArchiveDirectory::class)->isArchivedOn((int) $employment->id, '2026-11-24'));
    }
}
