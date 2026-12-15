<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\FieldPolicy;
use App\Modules\IAM\Models\User;
use App\Modules\People\Queries\EmployeeFieldProjection;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\ResourceRef;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Storage;
use Tests\Support\PeopleTestCase;

final class EmployeeFieldProjectionAuthorizationTest extends PeopleTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    public function test_employee_detail_uses_one_field_set_for_as_of_source_and_projection(): void
    {
        $scenario = $this->scenario();
        $orgUnit = $scenario->orgUnit('FIELD-PROJECTION');
        $person = $scenario->person([
            'email' => 'person@example.test',
            'preferred_name' => null,
        ]);
        $employment = $scenario->employment($person, 'FIELD-1');
        $scenario->assignment($employment, $orgUnit);
        $scenario->terms($employment, 1, [
            'work_location' => '',
            'work_schedule' => '',
            'salary_scheme_code' => null,
            'notice_period_days' => 0,
            'confidentiality' => false,
            'non_compete' => false,
            'probation_end_date' => null,
        ]);

        $authorizer = new RecordingEmployeeFieldAuthorizer;
        $this->app->instance(Authorizer::class, $authorizer);

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonPath('data.employee_no', 'FIELD-1')
            ->assertJsonPath('data.person.email', 'p***@example.test')
            ->assertJsonPath('data.person.preferred_name', null)
            ->assertJsonPath('data.terms.work_location', '')
            ->assertJsonPath('data.terms.work_schedule', '')
            ->assertJsonPath('data.terms.salary_scheme_code', null)
            ->assertJsonPath('data.terms.notice_period_days', 0)
            ->assertJsonPath('data.terms.confidentiality', false)
            ->assertJsonPath('data.terms.non_compete', false)
            ->assertJsonPath('data.terms.probation_end_date', null)
            ->assertJsonMissingPath('data.current_assignment');

        $this->assertCount(1, $authorizer->fieldRows);
        $this->assertSame('2026-06-01', $authorizer->fieldRows[0]->businessDate);
        $this->assertSame((int) $employment->id, $authorizer->fieldRows[0]->employmentId);
    }

    public function test_projection_preserves_only_compiled_null_and_empty_containers(): void
    {
        $authorizer = new RecordingEmployeeFieldAuthorizer;
        $projection = app(EmployeeFieldProjection::class)->project(
            $this->actAs(),
            $authorizer,
            'people.employee.read',
            [
                'employee_no' => 'FIELD-NULL',
                'terms' => null,
                'current_assignment' => null,
                'active_contracts' => [],
                'unknown_empty' => [],
            ],
            '2026-06-01',
        );

        $this->assertSame('FIELD-NULL', $projection['employee_no']);
        $this->assertNull($projection['terms']);
        $this->assertNull($projection['current_assignment']);
        $this->assertSame([], $projection['active_contracts']);
        $this->assertArrayNotHasKey('unknown_empty', $projection);
    }

    public function test_projection_omits_hidden_null_and_empty_containers(): void
    {
        $authorizer = new RecordingEmployeeFieldAuthorizer(new FieldSet([
            'terms' => FieldProfile::P3_RESTRICTED,
            'current_assignment' => FieldProfile::P0_PUBLIC,
            'active_contracts' => FieldProfile::P3_RESTRICTED,
        ]));

        $projection = app(EmployeeFieldProjection::class)->project(
            $this->actAs(),
            $authorizer,
            'people.employee.read',
            [
                'terms' => null,
                'current_assignment' => [],
                'active_contracts' => [],
                'unknown_empty' => [],
            ],
            '2026-06-01',
        );

        $this->assertArrayNotHasKey('terms', $projection);
        $this->assertSame([], $projection['current_assignment']);
        $this->assertArrayNotHasKey('active_contracts', $projection);
        $this->assertArrayNotHasKey('unknown_empty', $projection);
    }

    public function test_employee_detail_preserves_missing_terms_assignment_and_contracts_with_real_field_schema(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'FIELD-NO-DETAIL');
        $this->useRealEmployeeAuthorizer(FieldProfile::P1_INTERNAL);

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonPath('data.terms', null)
            ->assertJsonPath('data.current_assignment', null)
            ->assertJsonPath('data.active_contracts', []);
    }

    public function test_employee_detail_omits_hidden_missing_containers_with_real_field_schema(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'FIELD-HIDDEN-DETAIL');
        $this->useRealEmployeeAuthorizer(FieldProfile::P0_PUBLIC);

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonMissingPath('data.terms')
            ->assertJsonPath('data.current_assignment', null)
            ->assertJsonMissingPath('data.active_contracts');
    }

    public function test_employee_detail_projects_active_contract_metadata_through_one_field_set(): void
    {
        $scenario = $this->scenario();
        $orgUnit = $scenario->orgUnit('FIELD-CONTRACTS');
        $employment = $scenario->employment($scenario->person(), 'FIELD-CONTRACTS-1');
        $scenario->assignment($employment, $orgUnit);

        $authorizer = new RecordingEmployeeFieldAuthorizer;
        $this->app->instance(Authorizer::class, $authorizer);

        $expiredId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'signed_at' => '2026-01-01 00:00:00',
            'expires_at' => '2026-05-31',
            'file' => $this->fakeUpload('expired-contract.pdf', 'synthetic expired contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-expired'])->assertCreated()->json('data.id');
        $activeId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'signed_at' => '2026-01-02 00:00:00',
            'expires_at' => '2026-12-31',
            'file' => $this->fakeUpload('active-contract.pdf', 'synthetic active contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-active'])->assertCreated()->json('data.id');

        $response = $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk();
        $contracts = $response->json('data.active_contracts');

        $this->assertCount(1, $contracts);
        $this->assertSame($activeId, $contracts[0]['id']);
        $this->assertArrayHasKey('version', $contracts[0]);
        $this->assertArrayHasKey('signed_at', $contracts[0]);
        $this->assertArrayHasKey('expires_at', $contracts[0]);
        $this->assertArrayHasKey('retention_class', $contracts[0]);
        $this->assertNotSame($expiredId, $contracts[0]['id']);
        $this->assertStringNotContainsString('file_object_id', $response->getContent());
        $this->assertStringNotContainsString('sha256', $response->getContent());

        $this->assertCount(1, $authorizer->fieldRows);
        $row = $authorizer->fieldRows[0]->row();
        $this->assertArrayHasKey('active_contracts.0.id', $row);
        $this->assertArrayHasKey('active_contracts.0.version', $row);
        $this->assertArrayHasKey('active_contracts.0.signed_at', $row);
        $this->assertArrayHasKey('active_contracts.0.expires_at', $row);
        $this->assertArrayHasKey('active_contracts.0.retention_class', $row);

        $this->assertSame('C**********', $contracts[0]['retention_class']);
        $this->assertStringNotContainsString('synthetic active contract bytes', $response->getContent());
        $this->assertStringNotContainsString('storage_key', $response->getContent());
        $this->assertSame('2026-06-01', $authorizer->fieldRows[0]->businessDate);
    }

    public function test_employee_detail_contracts_use_the_requested_as_of_for_both_boundaries(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'FIELD-CONTRACT-DATES');
        $authorizer = new RecordingEmployeeFieldAuthorizer;
        $this->app->instance(Authorizer::class, $authorizer);

        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'signed_at' => '2026-06-02 00:00:00',
            'file' => $this->fakeUpload('future-contract.pdf', 'synthetic future contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-future'])->assertCreated();
        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'signed_at' => '2026-01-01 00:00:00',
            'expires_at' => '2026-06-01',
            'file' => $this->fakeUpload('boundary-contract.pdf', 'synthetic boundary contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-boundary'])->assertCreated();

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonPath('data.active_contracts', []);
        $this->assertCount(1, $authorizer->fieldRows);
        $this->assertSame('2026-06-01', $authorizer->fieldRows[0]->businessDate);
    }

    public function test_employee_detail_does_not_append_hidden_contract_metadata_after_projection(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'FIELD-HIDDEN-CONTRACT');
        $authorizer = new RecordingEmployeeFieldAuthorizer(new FieldSet([
            'employment_id' => FieldProfile::P0_PUBLIC,
        ]));
        $this->app->instance(Authorizer::class, $authorizer);

        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'file' => $this->fakeUpload('hidden-contract.pdf', 'synthetic hidden contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-hidden'])->assertCreated();

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonMissingPath('data.active_contracts');

        $this->assertCount(1, $authorizer->fieldRows);
        $this->assertArrayHasKey('active_contracts.0.id', $authorizer->fieldRows[0]->row());
    }

    public function test_real_field_schema_projects_multiple_contracts_and_tightens_only_compiled_metadata(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'FIELD-MULTI-CONTRACT');
        $firstId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'file' => $this->fakeUpload('first-contract.pdf', 'synthetic first contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-first'])->assertCreated()->json('data.id');
        $secondId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'file' => $this->fakeUpload('second-contract.pdf', 'synthetic second contract bytes'),
        ], ['Idempotency-Key' => 'field-contract-second'])->assertCreated()->json('data.id');
        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('other-document.pdf', 'synthetic unrelated document bytes'),
        ], ['Idempotency-Key' => 'field-contract-other'])->assertCreated();
        FieldPolicy::query()->create([
            'field_key' => 'employee.active_contracts.*.retention_class',
            'field_profile' => FieldProfile::P2_SENSITIVE->value,
        ]);
        $this->useRealEmployeeAuthorizer(FieldProfile::P1_INTERNAL);

        $response = $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")->assertOk();
        $contracts = $response->json('data.active_contracts');

        $this->assertCount(2, $contracts);
        $this->assertSame([$secondId, $firstId], array_column($contracts, 'id'));
        $this->assertSame([2, 1], array_column($contracts, 'version'));
        foreach ($contracts as $contract) {
            $this->assertSame(['id', 'version', 'signed_at', 'expires_at'], array_keys($contract));
            $this->assertNull($contract['signed_at']);
            $this->assertNull($contract['expires_at']);
        }
        $this->assertStringNotContainsString('file_object_id', $response->getContent());
        $this->assertStringNotContainsString('sha256', $response->getContent());
        $this->assertStringNotContainsString('storage_key', $response->getContent());
        $this->assertStringNotContainsString('synthetic first contract bytes', $response->getContent());
    }

    private function useRealEmployeeAuthorizer(FieldProfile $profile): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, $profile)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $this->actAs((int) $user->id);
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
    }
}

final class RecordingEmployeeFieldAuthorizer implements Authorizer
{
    public function __construct(private readonly ?FieldSet $fieldSet = null) {}

    /** @var list<ResourceRef> */
    public array $fieldRows = [];

    public function constrain(Builder $query, Principal $principal, string $capability, string $businessDate): Builder
    {
        return $query;
    }

    public function permits(Principal $principal, string $capability, string $businessDate): bool
    {
        return true;
    }

    public function allows(Principal $principal, string $capability, AnchorRef $anchor, string $businessDate): bool
    {
        return true;
    }

    public function fields(Principal $principal, string $capability, ResourceRef $row): FieldSet
    {
        $this->fieldRows[] = $row;

        return $this->fieldSet ?? new FieldSet([
            'employment_id' => FieldProfile::P0_PUBLIC,
            'person_id' => FieldProfile::P0_PUBLIC,
            'person_name' => FieldProfile::P0_PUBLIC,
            'employee_no' => FieldProfile::P0_PUBLIC,
            'status' => FieldProfile::P0_PUBLIC,
            'employment_type' => FieldProfile::P0_PUBLIC,
            'hire_date' => FieldProfile::P0_PUBLIC,
            'valid_from' => FieldProfile::P0_PUBLIC,
            'valid_to' => FieldProfile::P0_PUBLIC,
            'archived_at' => FieldProfile::P0_PUBLIC,
            'archived_by' => FieldProfile::P0_PUBLIC,
            'archive_reason' => FieldProfile::P0_PUBLIC,
            'org_unit_name' => FieldProfile::P0_PUBLIC,
            'position_title' => FieldProfile::P0_PUBLIC,
            'manager_employment_id' => FieldProfile::P0_PUBLIC,
            'person.id' => FieldProfile::P0_PUBLIC,
            'person.legal_name' => FieldProfile::P0_PUBLIC,
            'person.preferred_name' => FieldProfile::P1_INTERNAL,
            'person.email' => FieldProfile::P1_INTERNAL,
            'terms' => FieldProfile::P1_INTERNAL,
            'terms.id' => FieldProfile::P1_INTERNAL,
            'terms.version' => FieldProfile::P1_INTERNAL,
            'terms.effective_from' => FieldProfile::P1_INTERNAL,
            'terms.effective_to' => FieldProfile::P1_INTERNAL,
            'terms.work_location' => FieldProfile::P1_INTERNAL,
            'terms.work_schedule' => FieldProfile::P1_INTERNAL,
            'terms.salary_scheme_code' => FieldProfile::P1_INTERNAL,
            'terms.notice_period_days' => FieldProfile::P1_INTERNAL,
            'terms.confidentiality' => FieldProfile::P1_INTERNAL,
            'terms.non_compete' => FieldProfile::P1_INTERNAL,
            'terms.probation_end_date' => FieldProfile::P1_INTERNAL,
            'current_assignment' => FieldProfile::P0_PUBLIC,
            'active_contracts' => FieldProfile::P1_INTERNAL,
            'active_contracts.0.id' => FieldProfile::P1_INTERNAL,
            'active_contracts.0.version' => FieldProfile::P1_INTERNAL,
            'active_contracts.0.signed_at' => FieldProfile::P1_INTERNAL,
            'active_contracts.0.expires_at' => FieldProfile::P1_INTERNAL,
            'active_contracts.0.retention_class' => FieldProfile::P1_INTERNAL,
        ]);
    }
}
