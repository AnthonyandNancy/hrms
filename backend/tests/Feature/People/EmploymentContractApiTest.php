<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\Organization\Contracts\CompanyProfileInfo;
use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\People\Models\ContractTemplate;
use App\Modules\People\Models\EmploymentContract;
use Tests\Support\PeopleTestCase;

final class EmploymentContractApiTest extends PeopleTestCase
{
    public function test_create_contract_persists_exact_published_template_reference_in_view_and_creation_snapshot(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-REFERENCE');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-REFERENCE-ORG'));

        $template = $this->publishedTemplate('CT-REFERENCE', 'Synthetic published contract body');

        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-TEMPLATE-REFERENCE',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'template_id' => $template->id,
        ])->assertCreated()
            ->assertJsonPath('data.template_id', $template->id);

        $contractId = (int) $created->json('data.id');
        $version = EmploymentContractVersion::query()->where('contract_id', $contractId)->sole();

        $this->assertDatabaseHas('employment_contracts', [
            'id' => $contractId,
            'template_id' => $template->id,
        ]);
        $this->assertSame($template->id, $version->snapshot_json['template_id']);
        $this->assertArrayNotHasKey('body', $version->snapshot_json);

        $this->getJson("/v1/employments/{$employment->id}/contracts/{$contractId}")
            ->assertOk()
            ->assertJsonPath('data.template_id', $template->id);

        $this->getJson("/v1/employments/{$employment->id}/contract-versions")
            ->assertOk()
            ->assertJsonPath('data.items.0.snapshot.template_id', $template->id);

        $replacement = $this->createTemplate('CT-REFERENCE', 'Replacement published body');
        $this->postJson("/v1/contract-templates/{$replacement->id}/publish", [], [
            'Idempotency-Key' => 'template-publish-CT-REFERENCE-'.$replacement->id,
        ])->assertOk();

        $this->assertSame('ARCHIVED', $template->refresh()->status);
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $contractId,
            'template_id' => $template->id,
        ]);
        $this->getJson("/v1/employments/{$employment->id}/contracts/{$contractId}")
            ->assertOk()
            ->assertJsonPath('data.template_id', $template->id);
        $this->getJson("/v1/employments/{$employment->id}/contract-versions")
            ->assertOk()
            ->assertJsonPath('data.items.0.snapshot.template_id', $template->id);
    }

    public function test_expired_contract_detail_does_not_offer_amend_or_terminate(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-EXPIRED-ACTIONS');
        $scenario->assignment($employment, $scenario->orgUnit('CON-EXPIRED-ACTIONS-ORG'));

        $expired = EmploymentContract::query()->create([
            'employment_id' => (int) $employment->id,
            'contract_no' => 'CON-EXPIRED-1',
            'contract_type' => 'FIXED_TERM',
            'status' => 'ACTIVE',
            'start_date' => '2026-01-01',
            'end_date' => '2026-01-31',
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $response = $this->getJson("/v1/employments/{$employment->id}/contracts/{$expired->id}")->assertOk();
        $response->assertJsonPath('data.display_status', 'EXPIRED');
        $actions = (array) $response->json('data.allowed_actions');
        $this->assertNotContains('people.contract.detail.amend', $actions);
        $this->assertNotContains('people.contract.detail.terminate', $actions);

        $operative = EmploymentContract::query()->create([
            'employment_id' => (int) $employment->id,
            'contract_no' => 'CON-OPERATIVE-1',
            'contract_type' => 'OPEN_ENDED',
            'status' => 'ACTIVE',
            'start_date' => '2026-01-01',
            'end_date' => null,
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $live = (array) $this->getJson("/v1/employments/{$employment->id}/contracts/{$operative->id}")
            ->assertOk()
            ->json('data.allowed_actions');

        $this->assertContains('people.contract.detail.amend', $live);
        $this->assertContains('people.contract.detail.terminate', $live);
    }

    public function test_create_contract_omitting_or_nulling_template_id_keeps_the_reference_empty(): void
    {
        $scenario = $this->scenario();

        foreach ([[], ['template_id' => null]] as $index => $templateInput) {
            $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-EMPTY-'.$index);
            $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-EMPTY-ORG-'.$index));
            $contractNo = 'CT-TEMPLATE-EMPTY-'.$index;

            $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
                'contract_no' => $contractNo,
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2026-01-01',
                'end_date' => '2026-12-31',
                ...$templateInput,
            ])->assertCreated()
                ->assertJsonPath('data.template_id', null);

            $contractId = (int) $created->json('data.id');
            $version = EmploymentContractVersion::query()->where('contract_id', $contractId)->sole();

            $this->assertDatabaseHas('employment_contracts', [
                'id' => $contractId,
                'template_id' => null,
            ]);
            $this->assertNull($version->snapshot_json['template_id'] ?? null);
        }
    }

    public function test_create_contract_rejects_non_published_or_unknown_template_without_writing(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-INVALID');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-INVALID-ORG'));

        $draft = $this->createTemplate('CT-DRAFT', 'DRAFT');
        $published = $this->publishedTemplate('CT-ARCHIVE', 'Published body v1');
        $secondVersion = $this->createTemplate('CT-ARCHIVE', 'Published body v2');
        $this->postJson("/v1/contract-templates/{$secondVersion->id}/publish", [], ['Idempotency-Key' => 'template-publish-archive-v2'])
            ->assertOk();
        $archived = $published->refresh();

        foreach ([$draft->id, $archived->id, 999999999] as $index => $templateId) {
            $contractNo = 'CT-TEMPLATE-INVALID-'.$index;
            $response = $this->postJson("/v1/employments/{$employment->id}/contracts", [
                'contract_no' => $contractNo,
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2026-01-01',
                'end_date' => '2026-12-31',
                'template_id' => $templateId,
            ]);
            $response->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => ['template_id']]]);

            $this->assertSame('The selected contract template is not published.', $response->json('data.fields.template_id.0'));
            $this->assertDatabaseMissing('employment_contracts', ['contract_no' => $contractNo]);
        }

        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
        $this->assertSame('PUBLISHED', $secondVersion->refresh()->status);
    }

    public function test_create_contract_rejects_a_template_published_after_the_command_business_date_without_writing(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-FUTURE');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-FUTURE-ORG'));

        $template = $this->publishedTemplate('CT-FUTURE', 'Published after the command business date');
        $template->forceFill(['published_at' => $this->clock->now()->addDay()])->save();

        $contractNo = 'CT-TEMPLATE-FUTURE';
        $response = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'template_id' => $template->id,
        ]);

        $response->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.fields.template_id.0', 'The selected contract template is not published.');
        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => $contractNo]);
        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
    }

    public function test_create_contract_accepts_a_template_published_on_the_command_business_date(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-SAME-DATE');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-SAME-DATE-ORG'));

        $template = $this->publishedTemplate('CT-SAME-DATE', 'Published on the command business date');
        $template->forceFill(['published_at' => $this->clock->now()->addHours(5)])->save();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-TEMPLATE-SAME-DATE',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'template_id' => $template->id,
        ])->assertCreated()
            ->assertJsonPath('data.template_id', $template->id);
    }

    public function test_create_contract_template_validity_uses_the_company_timezone_instead_of_the_utc_date(): void
    {
        $this->clock->set('2026-11-23T17:00:00Z');
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-UTC-BOUNDARY');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-UTC-BOUNDARY-ORG'));

        $template = $this->publishedTemplate('CT-UTC-BOUNDARY', 'Published on the next UTC date but the same company date');
        $template->forceFill(['published_at' => $this->clock->now()->addHours(8)])->save();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-TEMPLATE-UTC-BOUNDARY',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'template_id' => $template->id,
        ])->assertCreated()
            ->assertJsonPath('data.template_id', $template->id);
    }

    public function test_create_contract_template_validity_uses_the_company_profile_timezone_instead_of_the_default(): void
    {
        $this->app->instance(CompanyProfileReader::class, new class implements CompanyProfileReader
        {
            public function current(): CompanyProfileInfo
            {
                return new CompanyProfileInfo('Synthetic Company', 'US', 'America/Los_Angeles', 'USD');
            }
        });

        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-TEMPLATE-PROFILE-ZONE');
        $scenario->assignment($employment, $scenario->orgUnit('CON-TEMPLATE-PROFILE-ZONE-ORG'));

        $template = $this->publishedTemplate('CT-PROFILE-ZONE', 'Published on tomorrow in the company profile timezone');
        $template->forceFill(['published_at' => $this->clock->now()->addHours(8)])->save();

        $contractNo = 'CT-TEMPLATE-PROFILE-ZONE';
        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'template_id' => $template->id,
        ])->assertUnprocessable()
            ->assertJsonPath('data.fields.template_id.0', 'The selected contract template is not published.');
        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => $contractNo]);
        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
    }

    public function test_create_contract_preserves_optional_reason_in_the_initial_lifecycle_version(): void
    {
        $scenario = $this->scenario();

        foreach ([[], ['reason' => null], ['reason' => 'New'], ['reason' => str_repeat('R', 500)]] as $index => $reason) {
            $employment = $scenario->employment($scenario->person(), 'CON-REASON-'.$index);
            $scenario->assignment($employment, $scenario->orgUnit('CON-REASON-ORG-'.$index));
            $contractNo = 'CT-REASON-'.$index;
            $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
                'contract_no' => $contractNo,
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2026-01-01',
                'end_date' => '2026-12-31',
                ...$reason,
            ])->assertCreated()
                ->assertJsonPath('data.contract_no', $contractNo);

            $contractId = (int) $created->json('data.id');
            $version = EmploymentContractVersion::query()->where('contract_id', $contractId)->sole();
            $this->assertSame($reason['reason'] ?? null, $version->reason);
            $this->assertSame('CREATION', $version->change_type);
            $this->assertSame((int) $employment->id, $version->employment_id);
            $this->assertSame($contractNo, $version->snapshot_json['contract_no']);
        }
    }

    public function test_create_contract_rejects_out_of_bounds_reason_without_writing_a_contract_or_version(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-REASON-INVALID');
        $scenario->assignment($employment, $scenario->orgUnit('CON-REASON-INVALID-ORG'));

        foreach (['ab', str_repeat('R', 501)] as $index => $reason) {
            $contractNo = 'CT-REASON-INVALID-'.$index;
            $this->postJson("/v1/employments/{$employment->id}/contracts", [
                'contract_no' => $contractNo,
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2026-01-01',
                'end_date' => '2026-12-31',
                'reason' => $reason,
            ])->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

            $this->assertDatabaseMissing('employment_contracts', ['contract_no' => $contractNo]);
        }

        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
    }

    public function test_hr_creates_contract_and_renewal_preserves_previous_version(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-0001');
        $scenario->assignment($employment, $scenario->orgUnit('CON-ORG'));

        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-2026-0001',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'status' => 'ACTIVE',
        ])->assertCreated();

        $id = (int) $created->json('data.id');

        $renewal = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-2027-0001',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'signed_on' => '2026-12-15',
            'status' => 'ACTIVE',
        ])->assertCreated();

        $renewalId = (int) $renewal->json('data.id');

        $this->assertDatabaseHas('employment_contracts', [
            'id' => $id,
            'status' => 'RENEWED',
            'renewed_by_id' => $renewalId,
        ]);
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $renewalId,
            'previous_contract_id' => $id,
        ]);

        $this->getJson("/v1/employments/{$employment->id}/contracts")
            ->assertOk()
            ->assertJsonPath('data.items.0.id', $renewalId)
            ->assertJsonPath('data.items.1.id', $id);
    }

    public function test_contract_rejects_an_employment_that_is_archived_or_not_effective_on_the_start_date(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CON-EFFECTIVE-1', [
            'valid_from' => '2026-06-01',
        ]);
        $scenario->assignment($employment, $scenario->orgUnit('CON-EFFECTIVE-ORG'));

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-BEFORE-HIRE',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
        ])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'CONTRACT_START_OUTSIDE_EMPLOYMENT');

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-VALID',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-06-01',
            'end_date' => '2027-05-31',
        ])->assertCreated();

        $employment->forceFill(['archived_at' => $this->clock->now()])->save();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'CT-ARCHIVED',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-06-01',
            'end_date' => '2028-05-31',
        ])->assertStatus(404);
    }

    public function test_expiring_contracts_are_listed_without_duplicates(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'EXP-0001');
        $scenario->assignment($employment, $scenario->orgUnit('EXP-ORG'));

        EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => 'CT-EXP-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-01',
            'signed_on' => '2026-01-01',
            'status' => 'ACTIVE',
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->getJson('/v1/employments/contracts/expiring?within_days=60&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.contract_no', 'CT-EXP-1')
            ->assertJsonPath('data.items.0.days_to_expiry', 8);
    }

    public function test_a_contract_for_an_out_of_scope_employment_is_not_created(): void
    {
        $scenario = $this->scenario();
        $mine = $scenario->employment($scenario->person(), 'CON-SCOPE-1');
        $other = $scenario->employment($scenario->person(), 'CON-SCOPE-2');
        $scenario->assignment($mine, $scenario->orgUnit('CON-SCOPE-MINE'));
        $scenario->assignment($other, $scenario->orgUnit('CON-SCOPE-OTHER'));

        $this->actAs(userId: 999);
        $this->app->instance(
            \App\Shared\Authorization\Authorizer::class,
            new \Tests\Support\DirectoryScopeAuthorizer(
                app(\App\Modules\People\Contracts\PeopleDirectory::class),
                app(\App\Modules\Organization\Contracts\OrganizationDirectory::class),
                'ORG_UNIT',
                (int) \App\Modules\Organization\Models\OrgUnit::query()->where('code', 'CON-SCOPE-MINE')->value('id'),
            ),
        );

        $this->postJson("/v1/employments/{$other->id}/contracts", [
            'contract_no' => 'CT-SCOPE-DENIED',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
        ], ['Idempotency-Key' => 'contract-scope-denied'])->assertNotFound();

        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => 'CT-SCOPE-DENIED']);
    }

    public function test_out_of_scope_contract_read_is_404(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'X-CON');
        $con = EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => 'X-CON-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2026-01-01',
            'status' => 'ACTIVE',
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->actAs(userId: 999);
        $this->app->instance(
            \App\Shared\Authorization\Authorizer::class,
            new \Tests\Support\DirectoryScopeAuthorizer(
                app(\App\Modules\People\Contracts\PeopleDirectory::class),
                app(\App\Modules\Organization\Contracts\OrganizationDirectory::class),
                'SELF',
            ),
        );

        $this->getJson("/v1/employments/{$employment->id}/contracts/{$con->id}")->assertNotFound();
    }

    private function createTemplate(string $code, string $body): ContractTemplate
    {
        $created = $this->postJson('/v1/contract-templates', [
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'body' => $body,
        ], ['Idempotency-Key' => 'template-create-'.$code.'-'.hash('sha256', $body)])->assertCreated();

        return ContractTemplate::query()->findOrFail((int) $created->json('data.id'));
    }

    private function publishedTemplate(string $code, string $body): ContractTemplate
    {
        $template = $this->createTemplate($code, $body);
        $this->postJson("/v1/contract-templates/{$template->id}/publish", [], ['Idempotency-Key' => 'template-publish-'.$code.'-'.$template->id])
            ->assertOk();

        return $template->refresh();
    }
}
