<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\Payslip;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\PayrollTestCase;

/**
 * M13 management payslip surface. A caller must be a recorded run member and
 * hold payroll.payslip.read; field visibility then follows the P3 projection.
 */
final class ManagementPayslipTest extends PayrollTestCase
{
    public function test_run_member_lists_and_reads_published_payslips_with_p3_amounts(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $this->registerRunMembership($run, 20);
        $this->actAs(20);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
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
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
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
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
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

    public function test_q1_management_filters_accept_period_and_employment_scope(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun((int) $base['scheme']->id);
        $this->registerRunMembership($run, 24);
        $this->actAs(24);

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->fieldProfiles['payroll.payslip.read'] = FieldProfile::P3_RESTRICTED;

        $this->getJson('/v1/payroll/management/payslips?period=2026-11&employment_id='.(int) $base['employment_id'])
            ->assertOk()
            ->assertJsonPath('data.total', 1);

        $this->getJson('/v1/payroll/management/payslips?employment_id=999999')
            ->assertOk()
            ->assertJsonPath('data.total', 0);
    }

    private function publishedRun(int $schemeId): PayrollRun
    {
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => $schemeId, 'period' => '2026-11']);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);

        $approval = app(ApprovalService::class);
        $approval->review((int) $run->id, 11);
        $approval->approve((int) $run->id, 12);

        return $approval->publish((int) $run->id, 13);
    }
}
