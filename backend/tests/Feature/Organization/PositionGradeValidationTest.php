<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use App\Modules\Organization\Models\Position;
use Tests\Support\PeopleTestCase;

final class PositionGradeValidationTest extends PeopleTestCase
{
    public function test_position_create_rejects_an_unknown_grade_without_persisting(): void
    {
        $this->actingAsUserWithCapabilities([
            'org.position.manage',
            'org.position.grade.manage',
        ]);

        $scenario = $this->scenario();
        $org = $scenario->orgUnit('GRADE-UNKNOWN-ORG');

        $response = $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'POS-UNKNOWN-GRADE',
            'title' => 'Synthetic Unknown Grade Position',
            'grade' => 'NOT-A-GRADE',
            'valid_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'position-unknown-grade']);

        $this->assertDatabaseMissing('positions', [
            'code' => 'POS-UNKNOWN-GRADE',
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('data.reason', 'POSITION_GRADE_NOT_FOUND');
    }

    public function test_position_create_rejects_an_inactive_grade_without_persisting(): void
    {
        $this->actingAsUserWithCapabilities([
            'org.position.manage',
            'org.position.grade.manage',
        ]);
        $this->createGrade('P-INACTIVE', active: false);

        $scenario = $this->scenario();
        $org = $scenario->orgUnit('GRADE-INACTIVE-ORG');

        $response = $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'POS-INACTIVE-GRADE',
            'title' => 'Synthetic Inactive Grade Position',
            'grade' => 'P-INACTIVE',
            'valid_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'position-inactive-grade']);

        $this->assertDatabaseMissing('positions', [
            'code' => 'POS-INACTIVE-GRADE',
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('data.reason', 'POSITION_GRADE_NOT_FOUND');
    }

    public function test_position_create_accepts_an_active_grade(): void
    {
        $this->actingAsUserWithCapabilities([
            'org.position.manage',
            'org.position.grade.manage',
        ]);
        $this->createGrade('P-ACTIVE', active: true);

        $scenario = $this->scenario();
        $org = $scenario->orgUnit('GRADE-ACTIVE-ORG');

        $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'POS-ACTIVE-GRADE',
            'title' => 'Synthetic Active Grade Position',
            'grade' => 'P-ACTIVE',
            'valid_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'position-active-grade'])
            ->assertCreated()
            ->assertJsonPath('data.grade', 'P-ACTIVE');

        $this->assertDatabaseHas('positions', [
            'code' => 'POS-ACTIVE-GRADE',
            'grade' => 'P-ACTIVE',
        ]);
    }

    public function test_position_update_rejects_an_unknown_grade_without_changing_the_row(): void
    {
        $this->actingAsUserWithCapabilities([
            'org.position.manage',
            'org.position.grade.manage',
        ]);
        $this->createGrade('P-UPDATE', active: true);

        $scenario = $this->scenario();
        $org = $scenario->orgUnit('GRADE-UPDATE-ORG');
        $position = $scenario->position($org, 'POS-UPDATE-GRADE', [
            'grade' => 'P-UPDATE',
            'title' => 'Synthetic Update Grade Position',
        ]);
        $before = $position->refresh()->getAttributes();

        $response = $this->patchJson("/v1/positions/{$position->id}", [
            'grade' => 'NOT-A-GRADE',
        ], ['Idempotency-Key' => 'position-update-unknown-grade']);

        $this->assertSame(
            $before,
            Position::query()->findOrFail($position->id)->getAttributes(),
        );

        $response->assertStatus(422)
            ->assertJsonPath('data.reason', 'POSITION_GRADE_NOT_FOUND');
    }

    private function createGrade(string $code, bool $active): void
    {
        $this->postJson('/v1/positions/grades', [
            'code' => $code,
            'name' => "Synthetic Grade {$code}",
            'level' => 5,
            'active' => $active,
        ], [
            'Idempotency-Key' => 'grade-'.strtolower($code).'-'.($active ? 'active' : 'inactive'),
        ])
            ->assertCreated()
            ->assertJsonPath('data.code', $code)
            ->assertJsonPath('data.active', $active);
    }
}
