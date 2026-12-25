<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Models\Employment;
use Tests\Support\PeopleTestCase;

final class EmploymentWriteTest extends PeopleTestCase
{
    public function test_create_employment_validates_hire_inside_validity(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();

        $this->postJson('/v1/employments', [
            'person_id' => $person->id,
            'employee_no' => 'HIRE-BAD',
            'employment_type' => 'FULL_TIME',
            'valid_from' => '2026-02-01',
            'valid_to' => '2026-12-31',
            'hire_date' => '2026-01-01',
        ])->assertUnprocessable()->assertJsonPath('data.fields.hire_date.0', 'Hire date must fall inside the employment validity window.');
    }

    public function test_create_employment_rejects_unknown_person_safely(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();

        $this->postJson('/v1/employments', [
            'person_id' => 999999,
            'employee_no' => 'NO-PERSON',
            'employment_type' => 'FULL_TIME',
            'valid_from' => '2026-01-01',
            'hire_date' => '2026-01-01',
        ])->assertUnprocessable();

        $this->postJson('/v1/employments', [
            'person_id' => $person->id,
            'employee_no' => 'NO-ENTITY',
            'employment_type' => 'FULL_TIME',
            'valid_from' => '2026-01-01',
            'hire_date' => '2026-01-01',
        ])->assertCreated();
    }

    public function test_employment_type_and_status_enums_are_enforced(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();

        $this->postJson('/v1/employments', [
            'person_id' => $person->id,
            'employee_no' => 'BAD-ENUM',
            'employment_type' => 'GIG',
            'valid_from' => '2026-01-01',
            'hire_date' => '2026-01-01',
        ])->assertUnprocessable();
    }

    public function test_assignment_cannot_outlive_employment_window(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('OUTLIVE');
        $employment = $scenario->employment($scenario->person(), 'OUTLIVE-1', ['valid_to' => '2026-06-01']);

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-01-01',
            'valid_to' => '2026-07-01',
        ])->assertUnprocessable();

        $this->assertSame(0, Employment::query()->firstOrFail()->newQuery()->getConnection()->table('assignments')->count());
    }

    public function test_assignment_to_future_org_unit_is_rejected_before_activation(): void
    {
        $scenario = $this->scenario();
        $futureOrg = $scenario->orgUnit('FUTURE-ORG', null, 'Future', 'DEPARTMENT', '2027-01-01');
        $employment = $scenario->employment($scenario->person(), 'FUTURE-ORG-EMP');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $futureOrg->id,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-01-01',
        ])->assertUnprocessable();
    }

    public function test_assignment_rejects_an_unknown_position_without_writes(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ASSIGN-UNKNOWN-POS-ORG');
        $employment = $scenario->employment($scenario->person(), 'ASSIGN-UNKNOWN-POS');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'position_id' => 999_999,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-03-01',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.reason', 'POSITION_ORG_MISMATCH')
            ->assertJsonStructure(['data' => ['fields' => ['position_id']]]);

        $this->assertDatabaseCount('assignments', 0);
    }

    public function test_assignment_rejects_a_position_from_another_org_unit(): void
    {
        $scenario = $this->scenario();
        $home = $scenario->orgUnit('ASSIGN-HOME-ORG');
        $other = $scenario->orgUnit('ASSIGN-OTHER-ORG');
        $position = $scenario->position($other, 'ASSIGN-OTHER-POSITION');
        $employment = $scenario->employment($scenario->person(), 'ASSIGN-CROSS-ORG');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $home->id,
            'position_id' => $position->id,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-03-01',
        ])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'POSITION_ORG_MISMATCH')
            ->assertJsonStructure(['data' => ['fields' => ['position_id']]]);

        $this->assertDatabaseCount('assignments', 0);
    }

    public function test_assignment_rejects_an_inactive_or_expired_position_without_writes(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ASSIGN-POSITION-STATUS-ORG');
        $employment = $scenario->employment($scenario->person(), 'ASSIGN-POSITION-STATUS');
        $disabled = $scenario->position($org, 'ASSIGN-DISABLED-POSITION', ['status' => 'DISABLED']);
        $expired = $scenario->position($org, 'ASSIGN-EXPIRED-POSITION', ['valid_to' => '2026-03-01']);

        foreach ([$disabled, $expired] as $position) {
            $this->postJson("/v1/employments/{$employment->id}/assignments", [
                'org_unit_id' => $org->id,
                'position_id' => $position->id,
                'assignment_type' => 'MATRIX',
                'valid_from' => '2026-03-01',
            ])->assertUnprocessable()
                ->assertJsonPath('data.reason', 'POSITION_NOT_ACTIVE')
                ->assertJsonStructure(['data' => ['fields' => ['position_id']]]);
        }

        $this->assertDatabaseCount('assignments', 0);
    }

    public function test_assignment_accepts_a_valid_position_in_the_same_org_unit(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ASSIGN-VALID-POSITION-ORG');
        $position = $scenario->position($org, 'ASSIGN-VALID-POSITION');
        $employment = $scenario->employment($scenario->person(), 'ASSIGN-VALID-POSITION');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'position_id' => $position->id,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-03-01',
        ])->assertCreated()
            ->assertJsonPath('data.position_id', $position->id);

        $this->assertDatabaseHas('assignments', [
            'employment_id' => $employment->id,
            'position_id' => $position->id,
            'org_unit_id' => $org->id,
        ]);
    }

    public function test_assignment_accepts_a_null_position(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('ASSIGN-NULL-POSITION-ORG');
        $employment = $scenario->employment($scenario->person(), 'ASSIGN-NULL-POSITION');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'position_id' => null,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-03-01',
        ])->assertCreated()
            ->assertJsonPath('data.position_id', null);

        $this->assertDatabaseHas('assignments', [
            'employment_id' => $employment->id,
            'position_id' => null,
            'org_unit_id' => $org->id,
        ]);
    }

    public function test_terms_cannot_start_before_employment(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'TERMS-BEFORE', ['valid_from' => '2026-02-01']);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-01-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ])->assertUnprocessable();
    }
}
