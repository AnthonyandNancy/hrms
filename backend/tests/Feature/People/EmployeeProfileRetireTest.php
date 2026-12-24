<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Models\EmployeeEducation;
use Tests\Support\PeopleTestCase;

/**
 * Retirement is append-only and effective-dated: retirement_effective_on holds
 * the business date the record stops being current, superseded_at stays
 * reserved for version replacement, and the row is never deleted.
 */
final class EmployeeProfileRetireTest extends PeopleTestCase
{
    private const TODAY = '2026-11-23';

    private const FUTURE = '2026-12-10';

    public function test_same_day_retire_hides_the_row_without_deleting_history(): void
    {
        [$employment, $id] = $this->education('RET-0001', 'RET-ORG');

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '合成重复记录',
            'effective_from' => self::TODAY,
        ], ['Idempotency-Key' => 'retire-education-1'])
            ->assertOk()
            ->assertJsonPath('data.retired', true)
            ->assertJsonPath('data.retirement_scheduled', false)
            ->assertJsonPath('data.retirement_effective_on', self::TODAY)
            ->assertJsonPath('data.id', $id)
            ->assertJsonPath('data.employment_id', $employment->id)
            ->assertJsonPath('data.superseded_at', null);

        $row = EmployeeEducation::query()->whereKey($id)->firstOrFail();
        $this->assertNull($row->getAttribute('superseded_at'), 'Retirement is a business date, not a version replacement.');
        $this->assertSame(self::TODAY, (string) $row->getAttribute('retirement_effective_on'));
        $this->assertDatabaseHas('audit_events', ['action' => 'people.profile.retired']);

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 0);

        $this->assertDatabaseHas('employee_educations', ['id' => $id]);
    }

    public function test_future_retirement_keeps_the_row_until_the_business_date_arrives(): void
    {
        [$employment, $id] = $this->education('RET-FUTURE', 'RET-ORG-FUTURE');

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '合成未来退役安排',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-future'])
            ->assertOk()
            ->assertJsonPath('data.retired', false)
            ->assertJsonPath('data.retirement_scheduled', true)
            ->assertJsonPath('data.retirement_effective_on', self::FUTURE)
            ->assertJsonPath('data.superseded_at', null);

        $row = EmployeeEducation::query()->whereKey($id)->firstOrFail();
        $this->assertNull($row->getAttribute('superseded_at'));
        $this->assertSame(self::FUTURE, (string) $row->getAttribute('retirement_effective_on'));

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', $id)
            ->assertJsonPath('data.items.0.retirement_effective_on', self::FUTURE);

        $this->assertDatabaseHas('audit_events', [
            'action' => 'people.profile.retired',
            'aggregate_id' => (string) $id,
        ]);

        // The business date arrives: the row leaves the current profile, but
        // nothing writes to it and no history is deleted.
        $this->clock->set(self::FUTURE.'T01:00:00Z');

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 0);

        $this->assertDatabaseHas('employee_educations', ['id' => $id]);
        $this->assertSame(self::FUTURE, (string) EmployeeEducation::query()->whereKey($id)->value('retirement_effective_on'));
    }

    public function test_a_scheduled_retirement_survives_a_revision_before_it_takes_effect(): void
    {
        [$employment, $id] = $this->education('RET-REVISE', 'RET-ORG-REVISE');

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '合成未来退役安排',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-revise'])->assertOk();

        $revised = $this->patchJson("/v1/employees/{$employment->id}/education/{$id}", [
            'school' => '合成大学（已更正）',
        ], ['Idempotency-Key' => 'revise-education-scheduled'])
            ->assertOk()
            ->assertJsonPath('data.retirement_effective_on', self::FUTURE)
            ->assertJsonPath('data.school', '合成大学（已更正）');

        $this->assertNotSame($id, (int) $revised->json('data.id'));

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.retirement_effective_on', self::FUTURE);

        $this->clock->set(self::FUTURE.'T01:00:00Z');

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 0);

        $this->assertSame('合成大学（已更正）', (string) EmployeeEducation::query()->whereKey((int) $revised->json('data.id'))->value('school'));
    }

    public function test_retire_replays_with_the_same_key_and_rejects_a_second_logical_retire(): void
    {
        [$employment, $id] = $this->education('RET-0002', 'RET-ORG-2');

        $body = ['reason' => '合成重复记录', 'effective_from' => self::TODAY];
        $headers = ['Idempotency-Key' => 'retire-education-2'];

        $first = $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", $body, $headers)->assertOk();
        $second = $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", $body, $headers)->assertOk();
        $this->assertSame($first->json('data'), $second->json('data'));
        $this->assertSame('true', $second->headers->get('idempotency-replayed'));

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", $body, ['Idempotency-Key' => 'retire-education-2b'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROFILE_ALREADY_RETIRED');
    }

    public function test_a_scheduled_retirement_also_rejects_a_second_logical_retire(): void
    {
        [$employment, $id] = $this->education('RET-PENDING', 'RET-ORG-PENDING');

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '合成未来退役安排',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-pending'])->assertOk();

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '再次尝试退役',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-pending-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROFILE_ALREADY_RETIRED');

        $this->assertSame(self::FUTURE, (string) EmployeeEducation::query()->whereKey($id)->value('retirement_effective_on'));
    }

    public function test_retire_requires_a_valid_effective_from_date(): void
    {
        [$employment, $id] = $this->education('RET-NO-DATE', 'RET-ORG-NO-DATE');

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '缺少生效日期',
        ], ['Idempotency-Key' => 'retire-education-no-date'])
            ->assertStatus(422)
            ->assertJsonStructure(['data' => ['fields' => ['effective_from']]]);

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '缺少生效日期',
            'effective_from' => '2026-02-30',
        ], ['Idempotency-Key' => 'retire-education-bad-date'])
            ->assertStatus(422)
            ->assertJsonStructure(['data' => ['fields' => ['effective_from']]]);

        $this->assertNull(EmployeeEducation::query()->whereKey($id)->value('retirement_effective_on'));

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '太短',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-short-reason'])
            ->assertStatus(422)
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-education-no-reason'])
            ->assertStatus(422)
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $this->getJson("/v1/employees/{$employment->id}/education")
            ->assertOk()
            ->assertJsonPath('data.total', 1);
    }

    public function test_retire_rejects_a_row_belonging_to_another_employment_as_404(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('RET-SCOPE-ORG');
        $first = $scenario->employment($scenario->person(), 'RET-0003');
        $second = $scenario->employment($scenario->person(), 'RET-0004');
        $scenario->assignment($first, $org);
        $scenario->assignment($second, $org);

        $id = (int) $this->postJson("/v1/employees/{$first->id}/education", [
            'school' => '合成大学',
            'degree' => 'BACHELOR',
            'start_date' => '2010-09-01',
        ], ['Idempotency-Key' => 'retire-scope-create'])->assertCreated()->json('data.id');

        $this->deleteJson("/v1/employees/{$second->id}/education/{$id}", [
            'reason' => '越权退役',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-scope-1'])->assertNotFound();

        $this->assertNull(EmployeeEducation::query()->whereKey($id)->value('retirement_effective_on'));
    }

    public function test_retire_requires_manage_capability_and_an_idempotency_key(): void
    {
        [$employment, $id] = $this->education('RET-0005', 'RET-DENY-ORG');

        $this->actingAsUserWithCapabilities(['people.employee.read']);
        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '无权限退役',
            'effective_from' => self::FUTURE,
        ], ['Idempotency-Key' => 'retire-deny-1'])->assertForbidden();
        $this->assertNull(EmployeeEducation::query()->whereKey($id)->value('retirement_effective_on'));

        $this->actingAsUserWithCapabilities(['people.employee.read', 'people.employee.manage']);
        $this->autoIdempotencyTestKeys = false;
        $this->deleteJson("/v1/employees/{$employment->id}/education/{$id}", [
            'reason' => '缺少幂等键',
            'effective_from' => self::FUTURE,
        ])->assertStatus(422)->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');
    }

    /**
     * @return array{0: \App\Modules\People\Models\Employment, 1: int}
     */
    private function education(string $employeeNo, string $orgCode): array
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), $employeeNo);
        $scenario->assignment($employment, $scenario->orgUnit($orgCode));

        $id = (int) $this->postJson("/v1/employees/{$employment->id}/education", [
            'school' => '合成大学',
            'degree' => 'BACHELOR',
            'start_date' => '2010-09-01',
        ], ['Idempotency-Key' => 'retire-education-create-'.$employeeNo])->assertCreated()->json('data.id');

        return [$employment, $id];
    }
}
