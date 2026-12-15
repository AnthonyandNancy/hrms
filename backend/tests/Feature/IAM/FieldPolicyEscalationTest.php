<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\FieldPolicy;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\ResourceRef;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class FieldPolicyEscalationTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_p3_field_policy_can_only_be_tightened_never_widened(): void
    {
        $actor = $this->fieldManager();
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        $this->getJson('/v1/system/field-policies?page_size=100', [])
            ->assertOk()
            ->assertJsonFragment(['field_key' => 'employee.salary', 'profile' => 'P3_RESTRICTED']);

        $this->putJson('/v1/system/field-policies/employee.salary', [
            'field_profile' => 'P1_INTERNAL',
        ], ['Idempotency-Key' => 'field-widen', 'X-CSRF-Token' => $auth['csrf']])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'FIELD_POLICY_WIDENING_REJECTED');

        $this->putJson('/v1/system/field-policies/employee.salary', [
            'field_profile' => 'P3_RESTRICTED',
        ], ['Idempotency-Key' => 'field-tighten', 'X-CSRF-Token' => $auth['csrf']])
            ->assertOk()
            ->assertJsonPath('data.profile', 'P3_RESTRICTED');

        $this->putJson('/v1/system/field-policies/employee.not_registered', [
            'field_profile' => 'P3_RESTRICTED',
        ], ['Idempotency-Key' => 'field-unknown', 'X-CSRF-Token' => $auth['csrf']])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_FIELD_POLICY');
    }

    public function test_p3_field_projection_still_writes_sensitive_access_audit(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $user->id] = [1];
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        $principal = $this->actingAsUser($user, 1, true);

        app(\App\Modules\IAM\Auth\CapabilityAuthorizer::class)->fields(
            $principal,
            'people.employee.read',
            new ResourceRef('employee', 99, ['salary' => 1000000], employmentId: 1),
        );

        $this->assertNotEmpty($this->sensitiveAuditor->records);
        $this->assertContains('salary', $this->sensitiveAuditor->records[0]['fields']);
    }

    public function test_employee_field_projection_uses_historical_binding_and_tightens_declared_terms_fields(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2026-06-01 00:00:00',
            ]);
        FieldPolicy::query()->create([
            'field_key' => 'employee.terms.work_location',
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
        ]);

        $fields = app(Authorizer::class)->fields(
            $this->actingAsUser($user),
            'people.employee.read',
            new ResourceRef(
                resourceType: 'employee',
                id: 501,
                row: [
                    'employment_id' => 501,
                    'person.email' => 'person@example.test',
                    'terms.salary_scheme_code' => 'SCHEME-TEST',
                    'terms.work_location' => 'Synthetic location',
                    'id_number' => 'SYNTHETIC-ID',
                ],
                employmentId: 501,
                businessDate: '2026-05-31',
            ),
        );

        $masked = $fields->mask([
            'employment_id' => 501,
            'person.email' => 'person@example.test',
            'terms.salary_scheme_code' => 'SCHEME-TEST',
            'terms.work_location' => 'Synthetic location',
            'id_number' => 'SYNTHETIC-ID',
        ]);

        $this->assertTrue($fields->isVisible('person.email'));
        $this->assertSame(FieldProfile::P1_INTERNAL, $fields->profileFor('terms.salary_scheme_code'));
        $this->assertTrue($fields->isVisible('terms.salary_scheme_code'));
        $this->assertFalse($fields->isVisible('terms.work_location'));
        $this->assertArrayNotHasKey('terms.work_location', $masked);
        $this->assertArrayNotHasKey('id_number', $masked);
        $this->assertSame('p***@example.test', $masked['person.email']);
        $this->assertSame('S**********', $masked['terms.salary_scheme_code']);
    }

    public function test_employee_field_set_compiles_null_and_empty_containers_and_active_contract_metadata(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $row = [
            'employment_id' => 501,
            'terms' => null,
            'current_assignment' => null,
            'active_contracts' => [],
            'active_contracts.0.id' => 23,
            'active_contracts.0.version' => 2,
            'active_contracts.0.signed_at' => '2026-01-01T00:00:00Z',
            'active_contracts.0.expires_at' => '2026-12-31',
            'active_contracts.0.retention_class' => 'CONTRACT_7Y',
            'unknown_empty' => [],
        ];

        $fields = app(Authorizer::class)->fields(
            $this->actingAsUser($user),
            'people.employee.read',
            new ResourceRef('employee', 501, $row, employmentId: 501, businessDate: '2026-06-01'),
        );
        $masked = $fields->mask($row);

        $this->assertArrayHasKey('terms', $masked);
        $this->assertNull($masked['terms']);
        $this->assertArrayHasKey('current_assignment', $masked);
        $this->assertNull($masked['current_assignment']);
        $this->assertSame([], $masked['active_contracts']);
        $this->assertSame(23, $masked['active_contracts.0.id']);
        $this->assertSame(2, $masked['active_contracts.0.version']);
        $this->assertSame('C**********', $masked['active_contracts.0.retention_class']);
        $this->assertArrayNotHasKey('unknown_empty', $masked);
    }

    public function test_employee_field_set_hides_compiled_null_and_empty_containers_below_profile(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P0_PUBLIC)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $row = [
            'terms' => null,
            'current_assignment' => [],
            'active_contracts' => [],
        ];

        $masked = app(Authorizer::class)->fields(
            $this->actingAsUser($user),
            'people.employee.read',
            new ResourceRef('employee', 501, $row, employmentId: 501, businessDate: '2026-06-01'),
        )->mask($row);

        $this->assertArrayNotHasKey('terms', $masked);
        $this->assertSame([], $masked['current_assignment']);
        $this->assertArrayNotHasKey('active_contracts', $masked);
    }

    private function fieldManager(): User
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $user->id] = [1];

        foreach (['iam.field.manage' => FieldProfile::P2_SENSITIVE] as $capability => $profile) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $user->id, (int) $user->auth_version)
                ->anchor(AnchorType::COMPANY, null, $profile)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }

        return $user;
    }
}
