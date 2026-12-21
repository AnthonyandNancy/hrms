<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\SessionManager;
use App\Modules\Payroll\Models\PayrollScheme;
use App\Modules\Payroll\Models\PayrollSchemeItem;
use App\Modules\Payroll\Services\PayrollRuleVersionService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Authorization\AuthorizationTestSupport;

final class Step42PayrollConfigurationBoundaryTest extends AuthorizationTestSupport
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
    }

    /** @return iterable<string, array{string, string}> */
    public static function configurationRoutes(): iterable
    {
        foreach ([
            'payroll.items.store' => 'payroll.configuration.manage',
            'payroll.items.versions.store' => 'payroll.configuration.manage',
            'payroll.items.retire' => 'payroll.configuration.manage',
            'payroll.schemes.store' => 'payroll.configuration.manage',
            'payroll.rules.store' => 'payroll.configuration.manage',
            'payroll.rules.publish' => 'payroll.configuration.publish',
            'payroll.rules.retire' => 'payroll.configuration.manage',
        ] as $name => $capability) {
            yield $name => [$name, $capability];
        }
    }

    #[DataProvider('configurationRoutes')]
    public function test_salary_configuration_routes_use_the_selected_configuration_capability(string $name, string $capability): void
    {
        $route = Route::getRoutes()->getByName($name);
        $this->assertNotNull($route);
        $this->assertContains('capability:'.$capability.',COMPANY', $route->gatherMiddleware());
        $this->assertNotContains('capability:payroll.run.prepare,COMPANY', $route->gatherMiddleware());
    }

    public function test_payroll_run_creation_is_not_company_gated(): void
    {
        $route = Route::getRoutes()->getByName('payroll.runs.store');

        $this->assertNotNull($route);
        $this->assertNotContains('capability:payroll.run.prepare,COMPANY', $route->gatherMiddleware());
        $this->assertContains('capability:payroll.run.prepare', $route->gatherMiddleware());
    }

    public function test_configuration_capabilities_and_role_grants_match_the_approved_contract(): void
    {
        $catalog = new CapabilityCatalog;
        $manage = $catalog->find('payroll.configuration.manage');
        $publish = $catalog->find('payroll.configuration.publish');

        $this->assertNotNull($manage);
        $this->assertNotNull($publish);
        $this->assertSame('payroll_configuration', $manage->resource);
        $this->assertSame(['create', 'update', 'retire'], $manage->actions);
        $this->assertSame([AnchorType::COMPANY], $manage->anchorTypes);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $manage->fieldProfileMax);
        $this->assertSame('critical', $manage->risk);
        $this->assertNull($manage->sodGroup);
        $this->assertSame('payroll_configuration', $publish->resource);
        $this->assertSame(['publish'], $publish->actions);
        $this->assertSame([AnchorType::COMPANY], $publish->anchorTypes);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $publish->fieldProfileMax);
        $this->assertSame('critical', $publish->risk);
        $this->assertNull($publish->sodGroup);

        $specialist = RoleTemplateCatalog::find('PAYROLL_SPECIALIST');
        $approver = RoleTemplateCatalog::find('PAYROLL_APPROVER');
        $this->assertNotNull($specialist);
        $this->assertNotNull($approver);

        $specialistGrant = array_values(array_filter($specialist->grants, static fn ($grant): bool => $grant->capabilityCode === 'payroll.configuration.manage'));
        $approverGrant = array_values(array_filter($approver->grants, static fn ($grant): bool => $grant->capabilityCode === 'payroll.configuration.publish'));
        $this->assertCount(1, $specialistGrant);
        $this->assertSame(AnchorType::COMPANY, $specialistGrant[0]->anchorType);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $specialistGrant[0]->fieldProfile);
        $this->assertCount(1, $approverGrant);
        $this->assertSame(AnchorType::COMPANY, $approverGrant[0]->anchorType);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $approverGrant[0]->fieldProfile);
    }

    public function test_company_run_preparation_alone_does_not_authorize_salary_item_configuration(): void
    {
        $this->actorWith('payroll.run.prepare', AnchorType::COMPANY);

        $this->postJson('/v1/payroll/items', [
            'code' => 'SYNTH_Q10_RUN_ONLY', 'name' => 'Synthetic Q10 salary item', 'type' => 'EARNING', 'calculation' => 'FIXED',
        ], ['Idempotency-Key' => 'synthetic-q10-run-only-item'])
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertDatabaseCount('payroll_items', 0);
        $this->assertDatabaseCount('payroll_item_versions', 0);
    }

    public function test_run_scoped_preparation_is_not_widened_to_company_configuration(): void
    {
        $this->actorWith('payroll.run.prepare', AnchorType::PAYROLL_RUN, 73);
        $this->payroll->memberships[73] = ['payroll.run.prepare'];

        $this->postJson('/v1/payroll/items', [
            'code' => 'SYNTH_Q10_RUN_SCOPE', 'name' => 'Synthetic Q10 scoped item', 'type' => 'EARNING',
        ], ['Idempotency-Key' => 'synthetic-q10-run-scope-item'])
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertDatabaseCount('payroll_items', 0);
    }

    public function test_configuration_manage_company_grant_can_create_a_salary_item(): void
    {
        $this->actorWith('payroll.configuration.manage', AnchorType::COMPANY);

        $this->postJson('/v1/payroll/items', [
            'code' => 'SYNTH_Q10_MANAGED', 'name' => 'Synthetic Q10 managed item', 'type' => 'EARNING', 'calculation' => 'FIXED',
        ], ['Idempotency-Key' => 'synthetic-q10-managed-item'])
            ->assertCreated()->assertJsonPath('data.code', 'SYNTH_Q10_MANAGED');
    }

    public function test_manage_grant_cannot_publish_a_rule_version(): void
    {
        $rule = $this->draftRule();
        $this->actorWith('payroll.configuration.manage', AnchorType::COMPANY);

        $this->postJson('/v1/payroll/rules/'.$rule->id.'/publish', [], ['Idempotency-Key' => 'synthetic-q10-manage-publish-denied'])
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertSame('DRAFT', $rule->fresh()?->status);
    }

    public function test_configuration_publish_company_grant_can_publish_a_validated_draft_rule(): void
    {
        $rule = $this->draftRule();
        $this->actorWith('payroll.configuration.publish', AnchorType::COMPANY);

        $this->postJson('/v1/payroll/rules/'.$rule->id.'/publish', [], ['Idempotency-Key' => 'synthetic-q10-publish-rule'])
            ->assertOk()->assertJsonPath('data.status', 'PUBLISHED');
    }

    public function test_statutory_parameter_authority_is_not_a_salary_configuration_substitute(): void
    {
        $this->actorWith('payroll.parameters.manage', AnchorType::COMPANY);

        $this->postJson('/v1/payroll/items', [
            'code' => 'SYNTH_Q10_PARAMETER', 'name' => 'Synthetic Q10 parameter holder item', 'type' => 'EARNING',
        ], ['Idempotency-Key' => 'synthetic-q10-parameter-item'])
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertDatabaseCount('payroll_items', 0);
    }

    private function actorWith(string $capability, AnchorType $anchor, ?int $anchorId = null): void
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, $anchorId, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => $capability, 'purpose_code' => 'SYNTHETIC_Q10',
                'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00', 'source_type' => 'TEST',
            ]);
        $issued = app(SessionManager::class)->issue($user, Request::create('/v1/payroll/items', 'POST'));
        $this->withHeader('X-CSRF-Token', $issued['csrf_token']);
        $principal = $this->actingAsUser($user, sessionId: (string) $issued['session']->id);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
    }

    private function draftRule(): \App\Modules\Payroll\Models\PayrollRuleVersion
    {
        $scheme = PayrollScheme::query()->create([
            'tenant_id' => 1,
            'legal_entity_id' => 1,
            'code' => 'SYNTH_Q10_SCHEME',
            'name' => 'Synthetic Q10 scheme',
            'currency' => 'CNY',
            'valid_from' => '2026-01-01',
        ]);
        $item = PayrollSchemeItem::query()->create([
            'tenant_id' => 1,
            'scheme_id' => $scheme->id,
            'item_code' => 'SYNTH_Q10_ITEM',
            'label' => 'Synthetic Q10 item',
            'category' => 'EARNING',
        ]);

        return app(PayrollRuleVersionService::class)->createDraft(1, (int) $item->id, ['type' => 'const', 'value' => '1']);
    }
}
