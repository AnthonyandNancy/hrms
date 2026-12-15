<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use App\Modules\People\Models\Assignment;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class DepartmentApiTest extends PeopleTestCase
{
    public function test_department_list_includes_headcount_and_can_be_filtered(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('DEP-001', null, 'Synthetic Department');
        $employment = $scenario->employment($scenario->person(), 'DEP-EMP-1');
        $scenario->assignment($employment, $org);

        $this->getJson('/v1/departments?as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.items.0.code', 'DEP-001')
            ->assertJsonPath('data.items.0.headcount', 1)
            ->assertJsonPath('data.items.0.direct_headcount', 1);
    }

    public function test_members_can_be_listed_for_a_department(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('MEM-001');
        $employment = $scenario->employment($scenario->person(), 'MEM-EMP');
        $scenario->assignment($employment, $org);

        $this->getJson("/v1/departments/{$org->id}/members?as_of=2026-11-23")
            ->assertOk()
            ->assertJsonPath('data.items.0.employment_id', $employment->id)
            ->assertJsonPath('data.items.0.assignment_type', 'PRIMARY');
    }

    public function test_staffing_compares_headcount_limit_with_active_assignments(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('STAFF-001');
        $employment = $scenario->employment($scenario->person(), 'STAFF-EMP');
        $scenario->assignment($employment, $org);
        app(\App\Modules\Organization\Services\DepartmentStaffingService::class)->publish((int) $org->id, 3, '2026-11-01', 10);

        $this->getJson('/v1/departments/staffing?as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.items.0.org_unit_id', $org->id)
            ->assertJsonPath('data.items.0.headcount_limit', 3)
            ->assertJsonPath('data.items.0.staffed', 1)
            ->assertJsonPath('data.items.0.vacancies', 2);
    }

    public function test_department_member_listing_is_scoped_to_an_existing_subtree(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('SCOPE-001');

        $this->getJson('/v1/departments/'.($org->id + 1000).'/members')->assertNotFound();
    }

    public function test_assignment_can_be_moved_to_another_department_without_rewriting_history(): void
    {
        $scenario = $this->scenario();
        $from = $scenario->orgUnit('MOVE-FROM');
        $to = $scenario->orgUnit('MOVE-TO');
        $employment = $scenario->employment($scenario->person(), 'MOVE-EMP');
        $assignment = $scenario->assignment($employment, $from);

        $this->postJson("/v1/departments/{$to->id}/members", [
            'employment_id' => $employment->id,
            'effective_from' => '2026-12-01',
            'reason' => 'Synthetic department move.',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-move-1'])->assertCreated();

        $old = Assignment::query()->findOrFail($assignment->id);
        $this->assertSame('2026-12-01', (string) $old->valid_to);
        $this->assertDatabaseHas('assignments', [
            'employment_id' => $employment->id,
            'org_unit_id' => $to->id,
            'valid_from' => '2026-12-01',
        ]);
    }

    public function test_backdated_move_changes_the_effective_interval_and_preserves_a_scheduled_move(): void
    {
        $scenario = $this->scenario();
        $from = $scenario->orgUnit('MOVE-INTERVAL-FROM');
        $scheduled = $scenario->orgUnit('MOVE-INTERVAL-SCHEDULED');
        $to = $scenario->orgUnit('MOVE-INTERVAL-TO');
        $employment = $scenario->employment($scenario->person(), 'MOVE-INTERVAL-EMP');
        $assignment = $scenario->assignment($employment, $from, ['valid_from' => '2026-01-01']);
        $assignmentsBefore = Assignment::query()->count();
        $auditsBefore = DB::table('audit_events')->count();

        $futureMove = $this->postJson("/v1/departments/{$scheduled->id}/members", [
            'employment_id' => $employment->id,
            'effective_from' => '2026-12-01',
            'reason' => 'Synthetic scheduled department move.',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-scheduled-move'])
            ->assertCreated();
        $future = Assignment::query()->findOrFail((int) $futureMove->json('data.assignment_id'));
        $futureBefore = $future->getRawOriginal();
        $this->assertSame('2026-12-01', (string) $assignment->refresh()->valid_to);
        $this->assertSame('2026-12-01', (string) $future->valid_from);
        $this->assertSame('9999-12-31', (string) $future->valid_to);
        $this->assertSame($assignmentsBefore + 1, Assignment::query()->count());
        $this->assertSame($auditsBefore + 1, DB::table('audit_events')->count());

        $payload = [
            'employment_id' => $employment->id,
            'effective_from' => '2026-11-01',
            'reason' => 'Synthetic backdated department move.',
        ];
        $headers = ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-backdated-move'];
        $response = $this->postJson("/v1/departments/{$to->id}/members", $payload, $headers)
            ->assertCreated()
            ->assertJsonPath('data.org_unit_id', $to->id)
            ->assertJsonPath('data.valid_from', '2026-11-01');
        $nextId = (int) $response->json('data.assignment_id');

        $this->assertDatabaseHas('assignments', [
            'id' => $assignment->id,
            'org_unit_id' => $from->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '2026-11-01',
            'superseded_at' => null,
        ]);
        $this->assertDatabaseHas('assignments', [
            'id' => $nextId,
            'employment_id' => $employment->id,
            'org_unit_id' => $to->id,
            'is_primary' => true,
            'valid_from' => '2026-11-01',
            'valid_to' => '2026-12-01',
        ]);
        $this->assertSame($futureBefore, $future->refresh()->getRawOriginal());
        $this->assertSame($assignmentsBefore + 2, Assignment::query()->count());
        $this->assertSame($auditsBefore + 2, DB::table('audit_events')->count());
        $assignmentsAfter = Assignment::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/departments/{$to->id}/members", $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.assignment_id', $nextId);

        $this->assertSame($assignmentsAfter, Assignment::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore + 2, DB::table('audit_events')->count());
    }

    public function test_move_rejects_effective_from_at_or_before_assignment_start_without_writes(): void
    {
        foreach (['2026-01-01', '2025-12-31'] as $index => $effectiveFrom) {
            $scenario = $this->scenario();
            $from = $scenario->orgUnit('MOVE-INVALID-FROM-'.$index);
            $to = $scenario->orgUnit('MOVE-INVALID-TO-'.$index);
            $employment = $scenario->employment($scenario->person(), 'MOVE-INVALID-EMP-'.$index);
            $scenario->assignment($employment, $from, ['valid_from' => '2026-01-01']);
            $assignmentsBefore = Assignment::query()->count();
            $auditsBefore = DB::table('audit_events')->count();

            $this->postJson("/v1/departments/{$to->id}/members", [
                'employment_id' => $employment->id,
                'effective_from' => $effectiveFrom,
                'reason' => 'Synthetic invalid department move.',
            ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-invalid-move-'.$index])
                ->assertStatus(422)
                ->assertJsonPath('data.fields.effective_from.0', 'The effective date must be after the current assignment start.');

            $this->assertSame($assignmentsBefore, Assignment::query()->count());
            $this->assertSame($auditsBefore, DB::table('audit_events')->count());
        }
    }

    public function test_move_at_assignment_valid_to_or_in_a_gap_remains_not_found_without_writes(): void
    {
        foreach ([
            '2026-12-31' => 'valid-to',
            '2027-01-15' => 'gap',
        ] as $effectiveFrom => $case) {
            $scenario = $this->scenario();
            $from = $scenario->orgUnit('MOVE-VALID-TO-FROM-'.$case);
            $scheduled = $scenario->orgUnit('MOVE-VALID-TO-SCHEDULED-'.$case);
            $to = $scenario->orgUnit('MOVE-VALID-TO-TO-'.$case);
            $employment = $scenario->employment($scenario->person(), 'MOVE-VALID-TO-EMP-'.$case);
            $scenario->assignment($employment, $from, ['valid_from' => '2026-01-01', 'valid_to' => '2026-12-31']);
            $future = $scenario->assignment($employment, $scheduled, ['valid_from' => '2027-02-01']);
            $futureBefore = $future->refresh()->getRawOriginal();
            $assignmentsBefore = Assignment::query()->count();
            $auditsBefore = DB::table('audit_events')->count();

            $this->postJson("/v1/departments/{$to->id}/members", [
                'employment_id' => $employment->id,
                'effective_from' => $effectiveFrom,
                'reason' => 'Synthetic boundary department move.',
            ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-valid-to-move-'.$case])
                ->assertNotFound();

            $this->assertSame($futureBefore, $future->refresh()->getRawOriginal());
            $this->assertSame($assignmentsBefore, Assignment::query()->count());
            $this->assertSame($auditsBefore, DB::table('audit_events')->count());
        }
    }
}
