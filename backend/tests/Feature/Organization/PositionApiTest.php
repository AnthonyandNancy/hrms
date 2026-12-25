<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\Position;
use App\Modules\Platform\Models\AuditEvent;
use Illuminate\Support\Facades\Event;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;

final class PositionApiTest extends PeopleTestCase
{
    public function test_hr_creates_lists_and_updates_a_position(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('POS-ORG');

        $this->postJson('/v1/positions/grades', [
            'code' => 'P5',
            'name' => 'Professional 5',
            'level' => 5,
        ], ['Idempotency-Key' => 'position-api-grade-p5'])->assertCreated();

        $created = $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'ENG-001',
            'title' => 'Synthetic Engineer',
            'grade' => 'P5',
            'headcount_limit' => 3,
            'valid_from' => '2026-01-01',
        ], ['Idempotency-Key' => 'pos-create-1'])->assertCreated()->assertJsonPath('data.status', 'ACTIVE');

        $id = (int) $created->json('data.id');
        $this->assertDatabaseHas('positions', [
            'id' => $id,
            'code' => 'ENG-001',
            'headcount_limit' => 3,
            'status' => 'ACTIVE',
        ]);

        $createdAudit = AuditEvent::query()->where('action', 'org.position.created')->sole();
        $this->assertSame('ACTIVE', $createdAudit->after_json['status']);

        $this->getJson('/v1/positions?as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.items.0.code', 'ENG-001')
            ->assertJsonPath('data.items.0.occupancy', 0);

        $this->patchJson("/v1/positions/{$id}", [
            'title' => 'Synthetic Senior Engineer',
            'headcount_limit' => 5,
        ], ['Idempotency-Key' => 'pos-update-1'])->assertOk();

        $this->assertDatabaseHas('positions', [
            'id' => $id,
            'title' => 'Synthetic Senior Engineer',
            'headcount_limit' => 5,
        ]);
    }

    public function test_disabling_position_with_active_incumbents_is_rejected(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('OCC-ORG');
        $position = $this->position($org, 'OCC-001');
        $employment = $scenario->employment($scenario->person(), 'OCC-EMP');
        $scenario->assignment($employment, $org, ['position_id' => $position->id]);

        $this->patchJson("/v1/positions/{$position->id}", [
            'status' => 'DISABLED',
        ], ['Idempotency-Key' => 'pos-disable-conflict'])->assertConflict()
            ->assertJsonPath('data.reason', 'POSITION_STAFFED');
    }

    public function test_position_creation_rejects_an_unknown_org_unit_without_writes(): void
    {
        $this->postJson('/v1/positions', [
            'org_unit_id' => 999_999,
            'code' => 'UNKNOWN-ORG-POSITION',
            'title' => 'Synthetic Unknown Org Position',
            'valid_from' => '2026-03-01',
        ], ['Idempotency-Key' => 'pos-unknown-org'])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.reason', 'ORG_UNIT_NOT_FOUND')
            ->assertJsonStructure(['data' => ['fields' => ['org_unit_id']]]);

        $this->assertDatabaseCount('positions', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_position_creation_rejects_a_non_active_org_unit_without_writes(): void
    {
        $org = $this->scenario()->orgUnit('POS-INACTIVE-ORG');
        $org->forceFill(['status' => 'INACTIVE'])->save();

        $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'INACTIVE-ORG-POSITION',
            'title' => 'Synthetic Inactive Org Position',
            'valid_from' => '2026-03-01',
        ], ['Idempotency-Key' => 'pos-inactive-org'])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ORG_UNIT_NOT_ACTIVE')
            ->assertJsonStructure(['data' => ['fields' => ['org_unit_id']]]);

        $this->assertDatabaseCount('positions', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_position_creation_rejects_an_org_unit_that_is_not_active_on_the_position_start(): void
    {
        $org = $this->scenario()->orgUnit(
            'POS-FUTURE-ORG',
            null,
            'Future Org',
            'DEPARTMENT',
            '2027-01-01',
        );

        $this->postJson('/v1/positions', [
            'org_unit_id' => $org->id,
            'code' => 'FUTURE-ORG-POSITION',
            'title' => 'Synthetic Future Org Position',
            'valid_from' => '2026-03-01',
        ], ['Idempotency-Key' => 'pos-future-org'])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ORG_UNIT_NOT_ACTIVE')
            ->assertJsonStructure(['data' => ['fields' => ['org_unit_id']]]);

        $this->assertDatabaseCount('positions', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_position_creation_allows_a_company_wide_position_without_an_org_unit(): void
    {
        $this->postJson('/v1/positions', [
            'org_unit_id' => null,
            'code' => 'COMPANY-WIDE-POSITION',
            'title' => 'Synthetic Company Wide Position',
            'valid_from' => '2026-03-01',
        ], ['Idempotency-Key' => 'pos-company-wide'])->assertCreated()
            ->assertJsonPath('data.org_unit_id', null)
            ->assertJsonPath('data.status', 'ACTIVE');

        $this->assertDatabaseHas('positions', [
            'code' => 'COMPANY-WIDE-POSITION',
            'org_unit_id' => null,
        ]);
    }

    public function test_unknown_position_read_is_404(): void
    {
        $this->patchJson('/v1/positions/999999', ['title' => 'Hijack'], [
            'Idempotency-Key' => 'pos-missing-update',
        ])->assertNotFound();
    }

    public function test_missing_manage_capability_is_403(): void
    {
        $scenario = $this->scenario();
        $position = $this->position($scenario->orgUnit('D-ORG'), 'D-001');

        $this->authorizer->deniedCapabilities = ['org.position.manage'];

        $this->patchJson("/v1/positions/{$position->id}", ['title' => 'Denied'])->assertForbidden();
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    #[DataProvider('invalidUpdatePayloads')]
    public function test_immutable_or_missing_mutable_fields_are_explicit_validation_errors(array $payload, string $field): void
    {
        $position = $this->position($this->scenario()->orgUnit('IMM-ORG'), 'IMM-001');

        $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-invalid-update',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => [$field]]]);

        $this->assertDatabaseHas('positions', [
            'id' => $position->id,
            'code' => 'IMM-001',
            'title' => 'Synthetic Position',
        ]);
        $this->assertDatabaseCount('audit_events', 0);
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function invalidUpdatePayloads(): array
    {
        return [
            'code only' => [['code' => 'IMM-002'], 'code'],
            'unchanged code' => [['code' => 'IMM-001'], 'code'],
            'null code' => [['code' => null], 'code'],
            'code with title' => [['code' => 'IMM-002', 'title' => 'Changed'], 'code'],
            'unsupported only' => [['org_unit_id' => 999], 'title'],
            'empty' => [[], 'title'],
        ];
    }

    public function test_unchanged_business_fields_do_not_save_or_audit_even_with_a_new_key_or_replay(): void
    {
        $position = $this->position($this->scenario()->orgUnit('SAME-ORG'), 'SAME-001');
        $position->forceFill(['grade' => null])->save();
        Event::fake(['eloquent.saving: '.Position::class]);
        $payload = [
            'title' => '  Synthetic Position  ',
            'grade' => null,
            'headcount_limit' => '2',
            'status' => 'ACTIVE',
        ];

        $first = $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-unchanged',
        ])->assertOk();
        $replay = $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-unchanged',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($first->json('data'), $replay->json('data'));
        $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-unchanged-new-key',
        ])->assertOk();

        Event::assertNotDispatched('eloquent.saving: '.Position::class);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_nullable_fields_can_be_cleared_and_update_replay_does_not_duplicate_audit(): void
    {
        $position = $this->position($this->scenario()->orgUnit('CLEAR-ORG'), 'CLEAR-001');
        $payload = ['title' => 'Synthetic Revised Position', 'grade' => null, 'headcount_limit' => null];
        $first = $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-clear',
        ])->assertOk()
            ->assertJsonPath('data.grade', null)
            ->assertJsonPath('data.headcount_limit', null);
        $replay = $this->patchJson("/v1/positions/{$position->id}", $payload, [
            'Idempotency-Key' => 'pos-clear',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame($first->json('data'), $replay->json('data'));
        $this->assertDatabaseHas('positions', [
            'id' => $position->id,
            'title' => 'Synthetic Revised Position',
            'grade' => null,
            'headcount_limit' => null,
        ]);
        $updatedAudit = AuditEvent::query()->where('action', 'org.position.updated')->sole();
        $this->assertSame('P4', $updatedAudit->before_json['grade']);
        $this->assertNull($updatedAudit->after_json['grade']);
        $this->assertSame(2, $updatedAudit->before_json['headcount_limit']);
        $this->assertNull($updatedAudit->after_json['headcount_limit']);
        $this->assertDatabaseCount('audit_events', 1);
    }

    private function position(OrgUnit $org, string $code): Position
    {
        return Position::query()->create([
            'org_unit_id' => $org->id,
            'code' => $code,
            'title' => 'Synthetic Position',
            'grade' => 'P4',
            'headcount_limit' => 2,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
    }
}
