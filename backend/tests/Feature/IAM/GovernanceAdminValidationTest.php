<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\PeopleTestCase;
use Tests\Support\SeedsCapabilityStates;

final class GovernanceAdminValidationTest extends PeopleTestCase
{
    use SeedsCapabilityStates;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedActiveCapabilityStates();

        $actor = User::factory()->create(['auth_version' => 1]);
        $this->actAs(userId: (int) $actor->id, employmentId: 1);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
    }

    public function test_legacy_menu_write_is_retired_before_any_page_or_override_lookup(): void
    {
        $this->postJson('/v1/system/menus', [
            'page_code' => 'invented-page',
            'visible' => false,
            'sort_order' => 1,
        ])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseCount('menu_overrides', 0);
    }

    public function test_unknown_scope_template_is_rejected_with_a_field_error_before_any_write(): void
    {
        $this->putJson('/v1/system/data-scopes/CUSTOM_SQL', [
            'label' => 'Synthetic arbitrary scope',
            'anchor_type' => 'ORG_UNIT',
            'active' => true,
        ])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_SCOPE_TEMPLATE')
            ->assertJsonStructure(['data' => ['fields' => ['template']]]);

        $this->assertDatabaseCount('iam_data_scope_policies', 0);
    }

    public function test_unknown_field_policy_key_is_rejected_with_a_field_error_before_any_write(): void
    {
        $this->putJson('/v1/system/field-policies/employee.not_registered', [
            'field_profile' => 'P3_RESTRICTED',
        ])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_FIELD_POLICY')
            ->assertJsonStructure(['data' => ['fields' => ['field_key']]]);

        $this->assertDatabaseCount('iam_field_policies', 0);
    }

    public function test_unknown_field_profile_is_rejected_with_a_field_error_before_any_write(): void
    {
        $this->putJson('/v1/system/field-policies/employee.email', [
            'field_profile' => 'P9_IMAGINARY',
        ])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_FIELD_PROFILE')
            ->assertJsonStructure(['data' => ['fields' => ['field_profile']]]);

        $this->assertDatabaseCount('iam_field_policies', 0);
    }

    public function test_governance_writes_reject_tenant_and_legal_entity_parameters(): void
    {
        $this->postJson('/v1/system/menus', [
            'page_code' => 'system-roles',
            'visible' => false,
            'tenant_id' => 1,
        ], ['Idempotency-Key' => 'menu-tenant-parameter'])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->putJson('/v1/system/data-scopes/ORG_UNIT', [
            'label' => '本部门',
            'anchor_type' => 'ORG_UNIT',
            'legal_entity_id' => 1,
        ], ['Idempotency-Key' => 'scope-legal-entity-parameter'])
            ->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['legal_entity_id']]]);

        $this->putJson('/v1/system/field-policies/employee.email', [
            'field_profile' => 'P1_INTERNAL',
            'tenant_id' => 1,
        ], ['Idempotency-Key' => 'field-tenant-parameter'])
            ->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['tenant_id']]]);

        $this->assertDatabaseCount('menu_overrides', 0);
        $this->assertDatabaseCount('iam_data_scope_policies', 0);
        $this->assertDatabaseCount('iam_field_policies', 0);
    }
}
