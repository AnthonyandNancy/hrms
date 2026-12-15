<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\AssignedRunAuthority;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\Payroll\Authorization\EloquentPayrollRunMembershipDirectory;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\PayrollRunMember;
use App\Modules\Payroll\Models\PayrollYtd;
use App\Modules\Payroll\Models\PayrollYtdLedgerEntry;
use App\Modules\Payroll\Models\Payslip;
use App\Modules\Payroll\Models\PayslipLine;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\ManagementPayslipService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Routing\RouteCollection;
use Illuminate\Support\Facades\Route;
use Symfony\Component\Yaml\Yaml;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\PayrollTestCase;

/**
 * M13 management payslip surface. A caller must be a recorded run member and
 * hold payroll.payslip.read; field visibility then follows the P3 projection.
 */
final class ManagementPayslipTest extends PayrollTestCase
{
    public function test_management_payslip_reads_require_mfa_step_up_when_enabled(): void
    {
        config()->set('iam.mfa.enabled', true);
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $this->registerRunMembership($run, 20);
        $this->actAs(20, mfa: false);

        $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'MFA_STEP_UP_REQUIRED');
        $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'MFA_STEP_UP_REQUIRED');
    }

    public function test_run_member_lists_and_reads_published_payslips_with_p3_amounts(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $this->registerRunMembership($run, 20);
        $this->actAs(20);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(Authorizer::class);
        $authorizer->fieldProfiles['payroll.payslip.read'] = FieldProfile::P3_RESTRICTED;
        $authorizer->fieldProfiles['payroll.export'] = FieldProfile::P3_RESTRICTED;

        $list = $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.run_id', (int) $run->id)
            ->assertJsonPath('data.items.0.employment_id', (int) $base['employment_id']);

        $payslipId = (int) $list->json('data.items.0.id');
        $detail = $this->getJson('/v1/payroll/management/payslips/'.$payslipId)
            ->assertOk()
            ->assertJsonPath('data.id', $payslipId);

        $this->assertArrayHasKey('gross_cents', $detail->json('data'));
        $this->assertArrayHasKey('net_cents', $detail->json('data'));
        $this->assertContains('payroll.payslip.read', array_column($authorizer->calls, 'capability'));

        $export = $this->getJson('/v1/payroll/management/payslips/export?run_id='.(int) $run->id)
            ->assertOk()
            ->assertJsonPath('data.filename', "payslips-2026-11-run-{$run->id}.csv");
        $this->assertStringContainsString('gross_cents', (string) $export->json('data.content'));
        $this->assertStringContainsString('1000000', (string) $export->json('data.content'));
    }

    public function test_non_member_gets_404_even_when_holding_the_capability(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $this->actAs(21);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(Authorizer::class);
        $authorizer->fieldProfiles['payroll.payslip.read'] = FieldProfile::P3_RESTRICTED;

        $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)
            ->assertOk()
            ->assertJsonPath('data.total', 0);
        $this->getJson('/v1/payroll/management/payslips/'.(int) Payslip::query()->firstOrFail()->id)
            ->assertNotFound();
    }

    public function test_p2_member_sees_metadata_but_no_amounts_and_export_marks_them_hidden(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $this->registerRunMembership($run, 22);
        $this->actAs(22);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(Authorizer::class);
        $authorizer->fieldProfiles['payroll.payslip.read'] = FieldProfile::P2_SENSITIVE;
        $authorizer->fieldProfiles['payroll.export'] = FieldProfile::P2_SENSITIVE;

        $list = $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)
            ->assertOk();
        $this->assertArrayNotHasKey('gross_cents', $list->json('data.items.0'));
        $this->assertArrayNotHasKey('net_cents', $list->json('data.items.0'));

        $export = $this->getJson('/v1/payroll/management/payslips/export?run_id='.(int) $run->id)
            ->assertOk();
        $this->assertStringContainsString('HIDDEN', (string) $export->json('data.content'));
    }

    public function test_self_route_is_not_widened_and_unpublished_payslips_are_not_visible(): void
    {
        $base = $this->seedPayrollBase();
        $run = app(PayrollRunService::class)->createRun(20, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2026-11',
        ]);
        $this->registerRunMembership($run, 20);
        $this->actAs(20);
        $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)
            ->assertOk()
            ->assertJsonPath('data.total', 0);

        // Before publication there is no payslip row at all; the management
        // surface must not synthesize one or expose a draft payslip.
        $this->assertSame(0, Payslip::query()->where('run_id', $run->id)->count());
    }

    public function test_production_list_requires_run_anchor_and_keeps_period_and_employment_filters(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $this->addMember($run, $reader);
        $this->bindRead($reader, $run, FieldProfile::P3_RESTRICTED);
        $this->useProductionAuthorization();
        $this->actAs((int) $reader->id);

        foreach (['', '?run_id=', '?run_id=not-a-run', '?period=2026-11', '?employment_id='.(int) $base['employment_id']] as $query) {
            $this->getJson('/v1/payroll/management/payslips'.$query)
                ->assertForbidden()
                ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        }

        $url = '/v1/payroll/management/payslips?run_id='.(int) $run->id;
        $this->getJson($url.'&period=2026-11&employment_id='.(int) $base['employment_id'])
            ->assertOk()
            ->assertJsonPath('data.total', 1);
        $this->getJson($url.'&period=2026-10')->assertOk()->assertJsonPath('data.total', 0);
        $this->getJson($url.'&employment_id=999999')->assertOk()->assertJsonPath('data.total', 0);
    }

    public function test_production_detail_resolves_parent_without_changing_positional_controller_id(): void
    {
        $base = $this->seedPayrollBase();
        app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $run = $this->publishedRun((int) $base['scheme']->id);
        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertNotSame((int) $run->id, (int) $payslip->id);
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $this->addMember($run, $reader);
        $this->bindRead($reader, $run, FieldProfile::P3_RESTRICTED);
        $this->assertSame(['payroll.payslip.read'], AuthorityBinding::query()->where('principal_id', $reader->id)->pluck('capability_code')->all());
        $this->useProductionAuthorization();
        $this->actAs((int) $reader->id);

        $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)
            ->assertOk()
            ->assertJsonPath('data.id', (int) $payslip->id)
            ->assertJsonPath('data.run_id', (int) $run->id)
            ->assertJsonPath('data.employment_id', (int) $base['employment_id'])
            ->assertJsonPath('data.gross_cents', (int) $payslip->gross_cents);

        $route = $this->app['router']->getCurrentRoute();
        $this->assertSame(['id', 'resolved_payslip_run'], array_keys($route->parameters()));
        $this->assertSame((string) $payslip->id, $route->parameter('id'));
        $this->assertSame((string) $run->id, $route->parameter('resolved_payslip_run'));

        $this->getJson('/v1/payroll/payslips')->assertForbidden();
        $this->getJson('/v1/payroll/payslips/'.(int) $payslip->id)->assertForbidden();
    }

    public function test_production_detail_denies_missing_wrong_capability_nonmember_and_wrong_run(): void
    {
        $base = $this->seedPayrollBase();
        $otherRun = app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $run = $this->publishedRun((int) $base['scheme']->id);
        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertNotSame((int) $run->id, (int) $payslip->id);
        $actors = [];
        foreach (['missing', 'wrong_capability', 'nonmember', 'wrong_run'] as $index => $scenario) {
            $actor = User::factory()->create(['id' => 100 + $index, 'auth_version' => 1]);
            if ($scenario !== 'nonmember') {
                $this->addMember($run, $actor);
            }
            if ($scenario === 'wrong_run') {
                $this->addMember($otherRun, $actor);
                $this->bindRead($actor, $otherRun, FieldProfile::P3_RESTRICTED);
            } elseif ($scenario !== 'missing') {
                $this->bindRead($actor, $run, FieldProfile::P3_RESTRICTED, $scenario === 'wrong_capability' ? 'payroll.run.read' : 'payroll.payslip.read');
            }
            $actors[] = $actor;
        }
        $this->useProductionAuthorization();

        foreach ($actors as $actor) {
            $this->actAs((int) $actor->id);
            $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)
                ->assertForbidden()
                ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        }
    }

    public function test_client_run_and_resolved_parameter_forging_never_replace_persisted_parent(): void
    {
        $base = $this->seedPayrollBase();
        $otherRun = app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $run = $this->publishedRun((int) $base['scheme']->id);
        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $otherReader = User::factory()->create(['id' => 101, 'auth_version' => 1]);
        $this->addMember($run, $reader);
        $this->bindRead($reader, $run, FieldProfile::P3_RESTRICTED);
        $this->addMember($otherRun, $otherReader);
        $this->bindRead($otherReader, $otherRun, FieldProfile::P3_RESTRICTED);
        $this->useProductionAuthorization();
        $url = '/v1/payroll/management/payslips/'.(int) $payslip->id;
        $forged = ['run_id' => (int) $otherRun->id, 'resolved_payslip_run' => (int) $otherRun->id];
        $this->actAs((int) $reader->id);

        $this->getJson($url.'?'.http_build_query($forged))
            ->assertOk()->assertJsonPath('data.id', (int) $payslip->id)->assertJsonPath('data.run_id', (int) $run->id);
        $this->json('GET', $url, $forged)
            ->assertOk()->assertJsonPath('data.id', (int) $payslip->id)->assertJsonPath('data.run_id', (int) $run->id);
        $this->json('GET', $url.'?'.http_build_query($forged), ['run_id' => null, 'resolved_payslip_run' => 'invalid'])
            ->assertOk()->assertJsonPath('data.run_id', (int) $run->id);

        $this->actAs((int) $otherReader->id);
        $this->getJson($url.'?'.http_build_query($forged))
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        $this->json('GET', $url, $forged)
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    public function test_production_detail_unknown_and_unpublished_rows_stay_404_despite_forged_anchor(): void
    {
        $base = $this->seedPayrollBase();
        $draft = app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $unpublished = Payslip::query()->create([
            'run_id' => (int) $draft->id,
            'employment_id' => (int) $base['employment_id'],
            'version' => 1,
            'gross_cents' => 0,
            'deductions_cents' => 0,
            'net_cents' => 0,
            'employer_cost_cents' => 0,
            'published_at' => null,
        ]);
        $run = $this->publishedRun((int) $base['scheme']->id);
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $this->addMember($run, $reader);
        $this->bindRead($reader, $run, FieldProfile::P3_RESTRICTED);
        $this->useProductionAuthorization();
        $this->actAs((int) $reader->id);
        $query = '?run_id='.(int) $run->id.'&resolved_payslip_run='.(int) $run->id;
        $this->getJson('/v1/payroll/management/payslips/999999'.$query)->assertNotFound();
        $this->getJson('/v1/payroll/management/payslips/'.(int) $unpublished->id.$query)->assertNotFound();
    }

    public function test_production_p2_only_detail_keeps_nonempty_line_metadata_without_money(): void
    {
        $base = $this->seedPayrollBase();
        app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $run = $this->publishedRun((int) $base['scheme']->id);
        $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertNotSame((int) $run->id, (int) $payslip->id);
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $this->addMember($run, $reader);
        $this->bindRead($reader, $run, FieldProfile::P2_SENSITIVE);
        $this->assertSame([FieldProfile::P2_SENSITIVE->value], AuthorityBinding::query()->where('principal_id', $reader->id)->pluck('field_profile')->all());
        $this->assertSame(0, UserRole::query()->where('user_id', $reader->id)->count());
        $this->useProductionAuthorization();
        $this->actAs((int) $reader->id);

        $detail = $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)
            ->assertOk()
            ->assertJsonPath('data.id', (int) $payslip->id)
            ->assertJsonPath('data.run_id', (int) $run->id);
        foreach (['gross_cents', 'deductions_cents', 'net_cents', 'employer_cost_cents'] as $field) {
            $this->assertArrayNotHasKey($field, $detail->json('data'));
        }
        $this->assertProjectedLines($payslip, $detail->json('data.lines'), amountsVisible: false);
    }

    public function test_production_field_profiles_are_per_run_and_include_dynamic_p3_authority(): void
    {
        $base = $this->seedPayrollBase();
        app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $runP3 = $this->publishedRun((int) $base['scheme']->id);
        $runP2 = $this->publishedRun((int) $base['scheme']->id, '2026-12');
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $dynamicReader = User::factory()->create(['id' => 101, 'auth_version' => 1]);
        $this->addMember($runP3, $reader);
        $this->addMember($runP2, $reader);
        $this->bindRead($reader, $runP3, FieldProfile::P3_RESTRICTED);
        $this->bindRead($reader, $runP2, FieldProfile::P2_SENSITIVE);
        $this->addMember($runP3, $dynamicReader);
        $this->bindRead($dynamicReader, $runP3, FieldProfile::P2_SENSITIVE);
        $this->bindDynamicRead($dynamicReader);
        $this->useProductionAuthorization();
        $this->actAs((int) $reader->id);

        foreach ([$runP3, $runP2] as $run) {
            $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
            $this->assertNotSame((int) $run->id, (int) $payslip->id);
            $list = $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)->assertOk();
            $detail = $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)->assertOk();
            $this->assertProjectedLines($payslip, $detail->json('data.lines'), amountsVisible: (int) $run->id === (int) $runP3->id);
            foreach ([$list->json('data.items.0'), $detail->json('data')] as $row) {
                foreach (['gross_cents', 'deductions_cents', 'net_cents'] as $field) {
                    if ((int) $run->id === (int) $runP3->id) {
                        $this->assertArrayHasKey($field, $row);
                    } else {
                        $this->assertArrayNotHasKey($field, $row);
                    }
                }
            }
        }

        $this->actAs((int) $dynamicReader->id);
        $payslip = Payslip::query()->where('run_id', $runP3->id)->firstOrFail();
        $this->assertNotSame((int) $runP3->id, (int) $payslip->id);
        $detail = $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)
            ->assertOk()->assertJsonPath('data.gross_cents', (int) $payslip->gross_cents);
        $this->assertProjectedLines($payslip, $detail->json('data.lines'), amountsVisible: true);
        $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $runP2->id)
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        $otherPayslip = Payslip::query()->where('run_id', $runP2->id)->firstOrFail();
        $this->getJson('/v1/payroll/management/payslips/'.(int) $otherPayslip->id)
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    public function test_production_paid_and_closed_published_reads_do_not_mutate_publication_or_financial_state(): void
    {
        $base = $this->seedPayrollBase();
        app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-10']);
        $reader = User::factory()->create(['id' => 100, 'auth_version' => 1]);
        $p2Reader = User::factory()->create(['id' => 101, 'auth_version' => 1]);
        $runs = [];
        foreach (['2026-11' => 'PAID', '2026-12' => 'CLOSED'] as $period => $status) {
            $run = $this->publishedRun((int) $base['scheme']->id, $period);
            PayrollRun::query()->whereKey($run->id)->update(['status' => $status]);
            $this->addMember($run, $reader);
            $this->bindRead($reader, $run, FieldProfile::P3_RESTRICTED);
            $this->addMember($run, $p2Reader);
            $this->bindRead($p2Reader, $run, FieldProfile::P2_SENSITIVE);
            $runs[] = $run;
        }
        $financialState = static fn (): array => [
            PayrollRun::query()->orderBy('id')->get()->toArray(),
            Payslip::query()->orderBy('id')->get()->toArray(),
            PayslipLine::query()->orderBy('id')->get()->toArray(),
            PayrollInputSnapshot::query()->orderBy('id')->get()->toArray(),
            PayrollYtd::query()->orderBy('id')->get()->toArray(),
            PayrollYtdLedgerEntry::query()->orderBy('id')->get()->toArray(),
        ];
        $before = $financialState();
        $this->useProductionAuthorization();
        foreach ([$reader, $p2Reader] as $actor) {
            $this->actAs((int) $actor->id);
            foreach ($runs as $run) {
                $payslip = Payslip::query()->where('run_id', $run->id)->firstOrFail();
                $this->assertNotSame((int) $run->id, (int) $payslip->id);
                $this->getJson('/v1/payroll/management/payslips?run_id='.(int) $run->id)->assertOk()->assertJsonPath('data.total', 1);
                $detail = $this->getJson('/v1/payroll/management/payslips/'.(int) $payslip->id)->assertOk()->assertJsonPath('data.run_id', (int) $run->id);
                $this->assertProjectedLines($payslip, $detail->json('data.lines'), amountsVisible: (int) $actor->id === (int) $reader->id);
            }
        }
        $this->assertSame($before, $financialState());
    }

    public function test_canonical_management_list_contract_requires_run_anchor_and_optional_refinements(): void
    {
        /** @var array<string, mixed> $spec */
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $operation = $spec['paths']['/v1/payroll/management/payslips']['get'];
        $parameters = array_column($operation['parameters'], null, 'name');
        $this->assertArrayHasKey('required', $parameters['run_id']);
        $this->assertTrue($parameters['run_id']['required']);
        $this->assertSame('query', $parameters['run_id']['in']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $parameters['run_id']['schema']);
        foreach (['employment_id', 'period'] as $name) {
            $this->assertFalse($parameters[$name]['required'] ?? false);
            $this->assertSame('query', $parameters[$name]['in']);
        }
        foreach (['401', '403', '422', '500'] as $status) {
            $this->assertArrayHasKey($status, $operation['responses']);
        }
    }

    public function test_canonical_management_detail_allows_omitted_line_money_without_weakening_self(): void
    {
        /** @var array<string, mixed> $spec */
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $schemas = $spec['components']['schemas'];
        $metadata = ['item_code', 'category', 'quantity_scaled', 'unit', 'taxable', 'source_type', 'source_id'];
        $selfLine = $schemas['PayslipDetail']['allOf'][1]['properties']['lines']['items'];
        $this->assertSame([
            'item_code', 'category', 'quantity_scaled', 'unit', 'rate_scaled', 'amount_cents', 'taxable', 'source_type', 'source_id',
        ], $selfLine['required']);
        $this->assertSame('#/components/schemas/PayslipDetail', $schemas['PayslipDetailEnvelope']['allOf'][1]['properties']['data']['$ref']);
        $this->assertSame('#/components/schemas/PayslipDetailEnvelope', $spec['paths']['/v1/payroll/payslips/{id}']['get']['responses']['200']['content']['application/json']['schema']['$ref']);

        $this->assertSame('#/components/schemas/ManagementPayslipDetailEnvelope', $spec['paths']['/v1/payroll/management/payslips/{id}']['get']['responses']['200']['content']['application/json']['schema']['$ref']);
        $this->assertSame('#/components/schemas/ManagementPayslipDetail', $schemas['ManagementPayslipDetailEnvelope']['allOf'][1]['properties']['data']['$ref']);
        $management = $schemas['ManagementPayslipDetail'];
        $this->assertSame('#/components/schemas/PayslipSummary', $management['allOf'][0]['$ref']);
        $this->assertSame(['period', 'lines'], $management['allOf'][1]['required']);
        $line = $management['allOf'][1]['properties']['lines']['items'];
        $this->assertSame($metadata, $line['required']);
        foreach ($metadata as $field) {
            $this->assertSame($selfLine['properties'][$field], $line['properties'][$field]);
        }
        foreach (['rate_scaled', 'amount_cents'] as $field) {
            $this->assertSame('integer', $line['properties'][$field]['type']);
            $this->assertArrayNotHasKey('default', $line['properties'][$field]);
            $this->assertArrayNotHasKey('nullable', $line['properties'][$field]);
        }
        foreach (['P3', 'per-run', 'omitted', 'same payslip'] as $term) {
            $this->assertStringContainsString($term, $management['description']);
        }
    }

    /** @param list<array<string, mixed>> $actual */
    private function assertProjectedLines(Payslip $payslip, array $actual, bool $amountsVisible): void
    {
        $lines = PayslipLine::query()->where('payslip_id', $payslip->id)->orderBy('sort_order')->get();
        $this->assertNotEmpty($lines->all());
        $this->assertCount($lines->count(), $actual);
        foreach ($lines as $index => $line) {
            $metadata = [
                'item_code' => (string) $line->item_code,
                'category' => (string) $line->category,
                'quantity_scaled' => (int) $line->quantity_scaled,
                'unit' => (string) $line->unit,
                'taxable' => (bool) $line->taxable,
                'source_type' => (string) $line->source_type,
                'source_id' => (string) $line->source_id,
            ];
            if ($amountsVisible) {
                $this->assertSame((int) $line->rate_scaled, $actual[$index]['rate_scaled']);
                $this->assertSame((int) $line->amount_cents, $actual[$index]['amount_cents']);
                unset($actual[$index]['rate_scaled'], $actual[$index]['amount_cents']);
            } else {
                $this->assertArrayNotHasKey('rate_scaled', $actual[$index]);
                $this->assertArrayNotHasKey('amount_cents', $actual[$index]);
            }
            $this->assertSame($metadata, $actual[$index]);
        }
    }

    private function addMember(PayrollRun $run, User $user): void
    {
        PayrollRunMember::query()->create([
            'run_id' => (int) $run->id,
            'user_id' => (int) $user->id,
            'member_role' => PayrollRunMember::ROLE_REVIEWER,
            'assigned_by' => 10,
            'reason' => 'Synthetic management payslip reader.',
            'valid_from' => $this->clock->now(),
        ]);
    }

    private function bindRead(User $user, PayrollRun $run, FieldProfile $profile, string $capability = 'payroll.payslip.read'): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::PAYROLL_RUN, (int) $run->id, $profile)
            ->create(['capability_code' => $capability]);
    }

    private function bindDynamicRead(User $user): void
    {
        $role = Role::query()->create([
            'code' => 'SYNTHETIC_PAYSLIP_READER', 'name' => 'Synthetic payslip reader', 'kind' => 'NORMAL',
            'status' => 'ACTIVE', 'version' => 1, 'owner' => (int) $user->id, 'purpose' => 'Synthetic assigned-run P3 read.',
        ]);
        RoleCapability::query()->create([
            'role_code' => (string) $role->code, 'capability_code' => 'payroll.payslip.read',
            'anchor_type' => 'PAYROLL_RUN', 'anchor_mode' => 'DYNAMIC', 'anchor_key' => AssignedRunAuthority::ANCHOR_KEY,
            'anchor_id' => null, 'field_profile' => FieldProfile::P3_RESTRICTED->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id, 'role_code' => (string) $role->code, 'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null, 'granted_by' => null, 'reason' => 'Synthetic assigned-run reader.',
            'auth_version' => (int) $user->auth_version, 'state' => 'ACTIVE',
        ]);
    }

    private function useProductionAuthorization(): void
    {
        $this->app->instance(PayrollRunMembershipDirectory::class, new EloquentPayrollRunMembershipDirectory);
        $this->app->forgetInstance(PayrollRunService::class);
        $this->app->forgetInstance(ManagementPayslipService::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app['router']->setRoutes(new RouteCollection);
        Route::prefix('v1')->middleware('api')->group(base_path('routes/api.php'));
    }

    private function publishedRun(int $schemeId, string $period = '2026-11'): PayrollRun
    {
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => $schemeId, 'period' => $period]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);

        $approval = app(ApprovalService::class);
        $approval->review((int) $run->id, 11);
        $approval->approve((int) $run->id, 12);

        return $approval->publish((int) $run->id, 13);
    }
}
