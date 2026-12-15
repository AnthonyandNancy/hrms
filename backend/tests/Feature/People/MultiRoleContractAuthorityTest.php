<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\PrincipalAuthorityReader;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Contracts\ContractFieldPolicy;
use App\Modules\People\Models\EmploymentContract;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

/**
 * Regression for BUG-0130: multi-role administrators hold several bindings for
 * the same capability (for example HR_ADMIN COMPANY and HR_SPECIALIST
 * ORG_UNIT=1). The authority reader must not collapse them to one row, and
 * contract field projection must choose the field profile of whichever binding
 * covers the target employee.
 */
final class MultiRoleContractAuthorityTest extends PeopleTestCase
{
    public function test_authority_reader_preserves_multiple_concrete_bindings_for_the_same_capability(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->bind($user, 'people.contract.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.contract.read', AnchorType::ORG_UNIT, 1, FieldProfile::P1_INTERNAL);

        $grants = app(PrincipalAuthorityReader::class)->grants(
            new TestPrincipal(userId: (int) $user->id, authVersion: 1),
            '2026-11-23',
        );

        $rows = array_values(array_filter(
            $grants,
            static fn (array $grant): bool => $grant['capability'] === 'people.contract.read',
        ));

        $this->assertCount(2, $rows, 'Both concrete bindings must be preserved for the same capability.');
        $anchors = array_column($rows, 'anchor_type');
        sort($anchors);
        $this->assertSame(['COMPANY', 'ORG_UNIT'], $anchors);
    }

    public function test_contract_field_policy_uses_the_covering_company_binding_for_an_employee_outside_the_org_unit(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('MCA-ORG');
        $otherOrg = $scenario->orgUnit('MCA-OTHER-ORG');
        $employment = $scenario->employment($scenario->person(), 'MCA-0001');
        $scenario->assignment($employment, $otherOrg);

        $contract = EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => 'MCA-C-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'ACTIVE',
            'version' => 1,
            'terms_summary' => 'Synthetic terms',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $user = User::factory()->create(['auth_version' => 1]);
        $this->bind($user, 'people.contract.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.contract.read', AnchorType::ORG_UNIT, (int) $org->id, FieldProfile::P1_INTERNAL);

        $policy = app(ContractFieldPolicy::class);
        $profile = $policy->effectiveProfile(
            new TestPrincipal(userId: (int) $user->id, authVersion: 1),
            $contract,
            'people.contract.read',
            '2026-11-23',
        );

        $this->assertSame(FieldProfile::P2_SENSITIVE, $profile);
    }

    public function test_multi_role_admin_can_list_show_create_and_export_contracts(): void
    {
        [$user, $employment, $org] = $this->scenarioWithAdminBindings();

        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'MCA-ADMIN-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'terms_summary' => 'Synthetic admin contract',
        ], ['Idempotency-Key' => 'mca-admin-create-1']);

        $created->assertCreated()->assertJsonPath('data.contract_no', 'MCA-ADMIN-1');
        $contractId = (int) $created->json('data.id');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'MCA-ADMIN-1');

        $this->getJson("/v1/employments/{$employment->id}/contracts")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', $contractId);

        $this->getJson("/v1/employments/{$employment->id}/contracts/{$contractId}")
            ->assertOk()
            ->assertJsonPath('data.contract_no', 'MCA-ADMIN-1');

        $export = $this->get('/v1/employments/contracts/export?as_of=2026-11-23');
        $export->assertOk();
        $csv = $export->streamedContent();
        $this->assertStringContainsString('MCA-ADMIN-1', $csv);
        // The export must populate the employee identity columns, not leave
        // them blank after the legacy person_name/employee_name key mismatch.
        $this->assertStringContainsString('MCA-ROLE-1', $csv);
        $this->assertStringContainsString('Synthetic Multi Role', $csv);
    }

    public function test_failed_field_projection_after_contract_open_does_not_commit_a_contract_row(): void
    {
        [$user, $employment] = $this->scenarioWithAdminBindings();

        // Fail only during the post-insert projection: by the time
        // ContractFieldPolicy reads grants, the contract row is already inside
        // the transaction. The controller's transaction must roll it back.
        $this->app->instance(PrincipalAuthorityReader::class, new class implements PrincipalAuthorityReader
        {
            public function grants(\App\Modules\IAM\Contracts\Principal $principal, string $businessDate): array
            {
                if (EmploymentContract::query()->exists()) {
                    throw new \App\Shared\Exceptions\NotFoundOrForbiddenException;
                }

                return [
                    [
                        'capability' => 'people.contract.read',
                        'anchor_type' => 'COMPANY',
                        'anchor_id' => null,
                        'field_profile' => FieldProfile::P2_SENSITIVE->value,
                    ],
                ];
            }
        });

        $response = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'MCA-ROLLBACK-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
        ], ['Idempotency-Key' => 'mca-rollback-1']);

        $this->assertSame(404, $response->status(), 'Projection failure must keep the existing 404 envelope.');
        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => 'MCA-ROLLBACK-1']);
        $this->assertDatabaseMissing('employment_contract_versions', ['employment_id' => $employment->id]);
    }

    /**
     * @return array{0: User, 1: \App\Modules\People\Models\Employment, 2: \App\Modules\Organization\Models\OrgUnit}
     */
    private function scenarioWithAdminBindings(): array
    {
        $scenario = $this->scenario();
        $mineOrg = $scenario->orgUnit('MCA-MINE');
        $otherOrg = $scenario->orgUnit('MCA-OTHER');
        $employment = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Multi Role']), 'MCA-ROLE-1');
        $scenario->assignment($employment, $otherOrg);

        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', \App\Modules\IAM\Http\Middleware\RequireCapability::class);

        $user = User::factory()->create([
            'auth_version' => 1,
            'is_privileged' => false,
            'mfa_enrolled_at' => $this->clock->now(),
        ]);
        $this->bind($user, 'people.contract.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.contract.manage', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.contract.export', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
        $this->bind($user, 'people.contract.read', AnchorType::ORG_UNIT, (int) $mineOrg->id, FieldProfile::P1_INTERNAL);
        $this->bind($user, 'people.contract.manage', AnchorType::ORG_UNIT, (int) $mineOrg->id, FieldProfile::P1_INTERNAL);

        $principal = new TestPrincipal(userId: (int) $user->id, employmentId: 9999, authVersion: 1, mfa: true);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        $this->app->instance(TestPrincipal::class, $principal);

        // Provide a matching active employment link for the read capability's
        // self anchor and an explicit authority binding so all checks run
        // through the real authorizer rather than a broad test allow-all.
        return [$user, $employment, $mineOrg];
    }

    private function bind(User $user, string $capability, AnchorType $anchor, ?int $anchorId, FieldProfile $profile): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor($anchor, $anchorId, $profile)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'TEST_MULTI_ROLE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }
}
