<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Models\Assignment;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

/**
 * Volume 3 Task 5: department write surface.
 *
 * The workspace can create a department, move it under a new parent, add a
 * member and remove a member with an effective date. Removal must be
 * effective-dated (history preserved), never a destructive delete.
 */
final class DepartmentWriteTest extends PeopleTestCase
{
    public function test_it_creates_a_department(): void
    {
        $response = $this->postJson('/v1/departments', [
            'code' => 'SYNTH-DEPT-NEW',
            'name' => '合成新部门',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-01-01',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-create-1'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'SYNTH-DEPT-NEW');

        $this->assertDatabaseHas('org_units', [
            'id' => (int) $response->json('data.id'),
            'code' => 'SYNTH-DEPT-NEW',
        ]);
    }

    public function test_it_rejects_a_duplicate_department_code(): void
    {
        $this->postJson('/v1/departments', [
            'code' => 'SYNTH-DEPT-DUP',
            'name' => '合成重复部门',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-01-01',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-create-dup-1'])->assertCreated();

        $this->postJson('/v1/departments', [
            'code' => 'SYNTH-DEPT-DUP',
            'name' => '另一个部门',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-01-01',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-create-dup-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ORG_UNIT_CODE_DUPLICATE');
    }

    public function test_it_moves_a_department_under_a_new_parent(): void
    {
        $parent = $this->scenario()->orgUnit('SYNTH-PARENT-'.bin2hex(random_bytes(3)), null, '上级部门');
        $child = $this->scenario()->orgUnit('SYNTH-CHILD-'.bin2hex(random_bytes(3)), null, '下级部门');

        $this->patchJson('/v1/departments/'.$child->id, [
            'new_parent_id' => (int) $parent->id,
            'effective_from' => '2026-06-01',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-move-1'])
            ->assertOk();

        $this->assertSame(
            (int) $parent->id,
            (int) OrgUnit::query()->whereKey($child->id)->value('parent_id'),
        );
    }

    public function test_removing_a_member_is_effective_dated_and_keeps_history(): void
    {
        $unit = $this->scenario()->orgUnit('SYNTH-MEMBER-DEPT-'.bin2hex(random_bytes(3)), null, '成员部门');
        $person = $this->scenario()->person();
        $employment = $this->scenario()->employment($person, 'SYNTH-MEM-'.bin2hex(random_bytes(3)));

        $assignment = Assignment::query()->create([
            'employment_id' => (int) $employment->id,
            'org_unit_id' => (int) $unit->id,
            'assignment_type' => 'PRIMARY',
            'is_primary' => true,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->deleteJson(
            '/v1/departments/'.$unit->id.'/members/'.$employment->id,
            ['effective_from' => '2026-07-01', 'reason' => '合成调岗测试'],
            ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-remove-1'],
        )->assertOk();

        // The row survives with a closed validity window: history is preserved.
        $this->assertDatabaseHas('assignments', [
            'id' => (int) $assignment->id,
            'valid_to' => '2026-07-01',
        ]);
    }

    public function test_backdated_removal_changes_the_effective_interval_and_preserves_a_scheduled_return(): void
    {
        $scenario = $this->scenario();
        $unit = $scenario->orgUnit('REMOVE-INTERVAL-DEPT');
        $away = $scenario->orgUnit('REMOVE-INTERVAL-AWAY');
        $employment = $scenario->employment($scenario->person(), 'REMOVE-INTERVAL-EMP');
        $assignment = $scenario->assignment($employment, $unit, ['valid_from' => '2026-01-01']);
        $assignmentsBefore = Assignment::query()->count();
        $auditsBefore = DB::table('audit_events')->count();

        $awayMove = $this->postJson("/v1/departments/{$away->id}/members", [
            'employment_id' => $employment->id,
            'effective_from' => '2026-12-01',
            'reason' => 'Synthetic scheduled department departure.',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-scheduled-departure'])
            ->assertCreated();
        $awayAssignment = Assignment::query()->findOrFail((int) $awayMove->json('data.assignment_id'));
        $returnMove = $this->postJson("/v1/departments/{$unit->id}/members", [
            'employment_id' => $employment->id,
            'effective_from' => '2027-01-01',
            'reason' => 'Synthetic scheduled department return.',
        ], ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-scheduled-return'])
            ->assertCreated();
        $future = Assignment::query()->findOrFail((int) $returnMove->json('data.assignment_id'));
        $awayBefore = $awayAssignment->refresh()->getRawOriginal();
        $futureBefore = $future->getRawOriginal();
        $this->assertSame('2026-12-01', (string) $assignment->refresh()->valid_to);
        $this->assertSame('2026-12-01', (string) $awayAssignment->valid_from);
        $this->assertSame('2027-01-01', (string) $awayAssignment->valid_to);
        $this->assertSame('2027-01-01', (string) $future->valid_from);
        $this->assertSame('9999-12-31', (string) $future->valid_to);
        $this->assertSame($assignmentsBefore + 2, Assignment::query()->count());
        $this->assertSame($auditsBefore + 2, DB::table('audit_events')->count());

        $uri = "/v1/departments/{$unit->id}/members/{$employment->id}";
        $payload = ['effective_from' => '2026-11-01', 'reason' => 'Synthetic backdated department removal.'];
        $headers = ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-backdated-remove'];
        $this->deleteJson($uri, $payload, $headers)
            ->assertOk()
            ->assertJsonPath('data.assignment_id', $assignment->id)
            ->assertJsonPath('data.effective_from', '2026-11-01');

        $this->assertDatabaseHas('assignments', [
            'id' => $assignment->id,
            'org_unit_id' => $unit->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '2026-11-01',
            'superseded_at' => null,
        ]);
        $this->assertSame($awayBefore, $awayAssignment->refresh()->getRawOriginal());
        $this->assertSame($futureBefore, $future->refresh()->getRawOriginal());
        $this->assertSame($assignmentsBefore + 2, Assignment::query()->count());
        $this->assertSame($auditsBefore + 3, DB::table('audit_events')->count());
        $assignmentsAfter = Assignment::query()->orderBy('id')->get()->toArray();

        $this->deleteJson($uri, $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.assignment_id', $assignment->id);

        $this->assertSame($assignmentsAfter, Assignment::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore + 3, DB::table('audit_events')->count());
    }

    public function test_remove_rejects_effective_from_at_or_before_assignment_start_without_writes(): void
    {
        foreach (['2026-01-01', '2025-12-31'] as $index => $effectiveFrom) {
            $scenario = $this->scenario();
            $unit = $scenario->orgUnit('REMOVE-INVALID-DEPT-'.$index);
            $employment = $scenario->employment($scenario->person(), 'REMOVE-INVALID-EMP-'.$index);
            $scenario->assignment($employment, $unit, ['valid_from' => '2026-01-01']);
            $assignmentsBefore = Assignment::query()->count();
            $auditsBefore = DB::table('audit_events')->count();

            $this->deleteJson(
                '/v1/departments/'.$unit->id.'/members/'.$employment->id,
                ['effective_from' => $effectiveFrom, 'reason' => 'Synthetic invalid department removal.'],
                ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-invalid-remove-'.$index],
            )->assertStatus(422)
                ->assertJsonPath('data.fields.effective_from.0', 'The effective date must be after the current assignment start.');

            $this->assertSame($assignmentsBefore, Assignment::query()->count());
            $this->assertSame($auditsBefore, DB::table('audit_events')->count());
        }
    }

    public function test_remove_at_assignment_valid_to_or_in_a_gap_remains_not_found_without_writes(): void
    {
        foreach ([
            '2026-12-31' => 'valid-to',
            '2027-01-15' => 'gap',
        ] as $effectiveFrom => $case) {
            $scenario = $this->scenario();
            $unit = $scenario->orgUnit('REMOVE-VALID-TO-DEPT-'.$case);
            $employment = $scenario->employment($scenario->person(), 'REMOVE-VALID-TO-EMP-'.$case);
            $scenario->assignment($employment, $unit, ['valid_from' => '2026-01-01', 'valid_to' => '2026-12-31']);
            $future = $scenario->assignment($employment, $unit, ['valid_from' => '2027-02-01']);
            $futureBefore = $future->refresh()->getRawOriginal();
            $assignmentsBefore = Assignment::query()->count();
            $auditsBefore = DB::table('audit_events')->count();

            $this->deleteJson(
                '/v1/departments/'.$unit->id.'/members/'.$employment->id,
                ['effective_from' => $effectiveFrom, 'reason' => 'Synthetic boundary department removal.'],
                ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'dept-member-valid-to-remove-'.$case],
            )->assertNotFound();

            $this->assertSame($futureBefore, $future->refresh()->getRawOriginal());
            $this->assertSame($assignmentsBefore, Assignment::query()->count());
            $this->assertSame($auditsBefore, DB::table('audit_events')->count());
        }
    }

    public function test_mutating_departments_requires_the_manage_capability(): void
    {
        $this->forgetPrincipal();

        $this->postJson('/v1/departments', [
            'code' => 'SYNTH-DEPT-DENIED',
            'name' => '越权部门',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-01-01',
        ], ['X-CSRF-Token' => 'test-csrf'])->assertUnauthorized();
    }
}
