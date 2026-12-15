<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Platform\Models\OutboxEvent;
use App\Modules\Talent\Models\Requisition;
use App\Modules\Workflow\Models\CaseModel;
use Tests\Support\TalentTestCase;

final class RequisitionCreateResponseTest extends TalentTestCase
{
    public function test_requisition_create_returns_canonical_persisted_body_and_replays_without_duplicates(): void
    {
        $org = $this->peopleScenario->orgUnit('CANONICAL-REQ-ORG', null, '合成招聘组织');
        $payload = [
            'org_unit_id' => (int) $org->id,
            'requisition_no' => 'REQ-CANONICAL-0001',
            'title' => '合成响应工程师',
            'headcount' => 4,
            'budget_minor' => 2_500_050,
            'budget_currency' => 'CNY',
            'target_start_date' => '2027-03-15',
        ];
        $headers = ['Idempotency-Key' => 'canonical-requisition-create'];

        $created = $this->postJson('/v1/recruitment/requisitions', $payload, $headers)
            ->assertCreated()
            ->assertJsonStructure(['data' => [
                'requisition_id',
                'requisition_no',
                'title',
                'org_unit_id',
                'org_unit_name',
                'status',
                'headcount',
                'budget_minor',
                'budget_currency',
                'target_start_date',
                'opened_at',
                'case_id',
            ]]);

        $requisitionId = (int) $created->json('data.requisition_id');
        $canonical = $created->json('data');

        $this->assertSame('合成响应工程师', $canonical['title']);
        $this->assertSame((int) $org->id, $canonical['org_unit_id']);
        $this->assertSame('合成招聘组织', $canonical['org_unit_name']);
        $this->assertSame('PENDING_APPROVAL', $canonical['status']);
        $this->assertSame(4, $canonical['headcount']);
        $this->assertSame(2_500_050, $canonical['budget_minor']);
        $this->assertSame('2027-03-15', $canonical['target_start_date']);
        $this->assertGreaterThan(0, (int) $canonical['case_id']);

        $listed = $this->getJson('/v1/recruitment/requisitions')
            ->assertOk()
            ->json('data.items');
        $this->assertIsArray($listed);
        $this->assertSame($canonical, collect($listed)->firstWhere('requisition_id', $requisitionId));

        $replayed = $this->postJson('/v1/recruitment/requisitions', $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($canonical, $replayed->json('data'));

        $this->assertSame(1, Requisition::query()->whereKey($requisitionId)->count());
        $this->assertSame(1, Requisition::query()->count());
        $this->assertSame(1, CaseModel::query()->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'talent.requisition.created')->count());
    }

    public function test_duplicate_requisition_number_returns_conflict_without_side_effects(): void
    {
        $org = $this->peopleScenario->orgUnit('DUPLICATE-REQ-ORG');
        $payload = [
            'org_unit_id' => (int) $org->id,
            'requisition_no' => 'REQ-DUPLICATE-0001',
            'title' => '合成重复编号岗位',
            'headcount' => 1,
        ];

        $this->postJson('/v1/recruitment/requisitions', $payload, ['Idempotency-Key' => 'duplicate-requisition-first'])
            ->assertCreated();

        $before = [
            'requisitions' => Requisition::query()->count(),
            'cases' => CaseModel::query()->count(),
            'audit_events' => AuditEvent::query()->count(),
            'outbox_events' => OutboxEvent::query()->count(),
        ];

        $this->postJson('/v1/recruitment/requisitions', $payload, ['Idempotency-Key' => 'duplicate-requisition-second'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'REQUISITION_DUPLICATE')
            ->assertJsonStructure(['request_id']);

        $this->assertSame($before['requisitions'], Requisition::query()->count());
        $this->assertSame($before['cases'], CaseModel::query()->count());
        $this->assertSame($before['audit_events'], AuditEvent::query()->count());
        $this->assertSame($before['outbox_events'], OutboxEvent::query()->count());
    }
}
