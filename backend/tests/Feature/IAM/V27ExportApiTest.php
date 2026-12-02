<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\Position;
use App\Modules\Talent\Models\Requisition;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27ExportApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_contract_export_returns_a_scoped_csv_attachment(): void
    {
        [, $headers] = $this->admin();

        $response = $this->get('/v1/employments/contracts/export', $headers)
            ->assertOk()
            ->assertHeader('content-type', 'text/csv; charset=UTF-8');
        $this->assertStringContainsString('attachment;', (string) $response->headers->get('content-disposition'));
        $csv = $response->streamedContent();
        $this->assertStringContainsString('合同编号', $csv);
        $this->assertStringNotContainsString('terms_summary', $csv);
    }

    public function test_org_and_position_exports_return_only_whitelisted_columns(): void
    {
        [, $headers] = $this->admin();
        $org = OrgUnit::query()->create([
            'parent_id' => null,
            'code' => 'SYNTH-ORG',
            'name' => 'Synthetic Organization',
            'type' => 'DEPARTMENT',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'MANUAL',
            'source_id' => null,
        ]);
        Position::query()->create([
            'org_unit_id' => (int) $org->id,
            'code' => 'SYNTH-POS',
            'title' => 'Synthetic Position',
            'grade' => null,
            'status' => 'ACTIVE',
            'headcount_limit' => 3,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'MANUAL',
            'source_id' => null,
        ]);

        $orgCsv = $this->get('/v1/org-units/export', $headers)->assertOk()->streamedContent();
        $this->assertStringContainsString('组织编号', $orgCsv);
        $this->assertStringContainsString('SYNTH-ORG', $orgCsv);
        $this->assertStringNotContainsString('source_id', $orgCsv);

        $positionCsv = $this->get('/v1/positions/export', $headers)->assertOk()->streamedContent();
        $this->assertStringContainsString('岗位编号', $positionCsv);
        $this->assertStringContainsString('SYNTH-POS', $positionCsv);
        $this->assertStringNotContainsString('source_id', $positionCsv);
    }

    public function test_recruitment_requisition_export_uses_the_same_scope_and_field_whitelist(): void
    {
        [, $headers] = $this->admin();
        $org = OrgUnit::query()->create([
            'parent_id' => null,
            'code' => 'REQ-ORG',
            'name' => 'Requisition Organization',
            'type' => 'DEPARTMENT',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'MANUAL',
            'source_id' => null,
        ]);
        Requisition::query()->create([
            'org_unit_id' => (int) $org->id,
            'requisition_no' => 'SYNTH-REQ-001',
            'title' => 'Synthetic Requisition',
            'status' => 'APPROVED',
            'headcount' => 2,
            'budget_minor' => 100000,
            'budget_currency' => 'CNY',
            'case_id' => null,
            'target_start_date' => '2026-12-01',
            'recorded_at' => $this->clock->now(),
        ]);

        $csv = $this->get('/v1/recruitment/requisitions/export', $headers)
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('需求编号', $csv);
        $this->assertStringContainsString('SYNTH-REQ-001', $csv);
        $this->assertStringNotContainsString('case_id', $csv);
    }

    public function test_export_routes_require_their_specific_capability(): void
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);
        $headers = ['X-CSRF-Token' => $auth['csrf']];

        $this->get('/v1/org-units/export', $headers)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function admin(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }
}
