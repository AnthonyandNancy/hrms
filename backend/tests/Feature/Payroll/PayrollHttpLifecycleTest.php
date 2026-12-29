<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Time\Models\OvertimeRecord;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\PayrollTestCase;

final class PayrollHttpLifecycleTest extends PayrollTestCase
{
    public function test_run_creation_assigns_selected_overtime_records_server_side(): void
    {
        $base = $this->seedPayrollBase();
        $record = OvertimeRecord::query()->create([
            'employment_id' => (int) $base['employment_id'],
            'business_date' => '2026-01-15',
            'minutes' => 60,
            'status' => 'APPROVED',
            'created_at' => $this->clock->now(),
        ]);

        $run = app(PayrollRunService::class)->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2026-01',
            'overtime_record_ids' => [(int) $record->id],
        ]);

        $this->assertSame((int) $run->id, (int) $record->fresh()?->payroll_run_id);
    }

    public function test_create_lock_calculate_review_publish_flow_over_http(): void
    {
        $base = $this->seedPayrollBase();
        $schemeId = (int) $base['scheme']->id;

        $create = $this->postJson('/v1/payroll/runs', [
            'scheme_id' => $schemeId,
            'period' => '2026-01',
        ], $this->headers())->assertCreated();

        $runId = (int) $create->json('data.id');
        $this->assertSame('DRAFT', $create->json('data.status'));

        $this->postJson('/v1/payroll/runs/'.$runId.'/lock-inputs', [], $this->headers())->assertOk();
        $this->postJson('/v1/payroll/runs/'.$runId.'/calculate', [], $this->headers())->assertOk();

        $this->actAs(11);
        $this->postJson('/v1/payroll/runs/'.$runId.'/review', [], $this->headers())->assertOk();

        $this->actAs(12);
        $this->postJson('/v1/payroll/runs/'.$runId.'/approve', [], $this->headers())->assertOk();

        $this->actAs(13);
        $publish = $this->postJson('/v1/payroll/runs/'.$runId.'/publish', [], $this->headers())->assertOk();
        $this->assertSame('PUBLISHED', $publish->json('data.status'));
    }

    public function test_direct_void_of_closed_regular_run_conflicts_and_leaves_it_unchanged(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->closedRun($base, '2026-10');
        $this->registerRunMembership($run, 10, 11, 12, 13);
        $this->actAs(10);

        $detail = $this->getJson('/v1/payroll/runs/'.(int) $run->id)->assertOk();
        $this->assertNotContains(
            'payroll.run.detail.void-correction',
            (array) $detail->json('data.allowed_actions'),
        );

        $before = $run->refresh()->getRawOriginal();

        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/corrections/void', [
            'reason' => 'Synthetic attempt to void a closed regular run.',
        ], ['Idempotency-Key' => 'regular-void-conflict-'.$run->id])
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'NOT_CORRECTION_RUN');

        $after = $run->refresh();
        $this->assertSame($before, $after->getRawOriginal(), 'A rejected void must not change run state, version or timestamps.');
        $this->assertSame(PayrollRunStatus::CLOSED, $after->status);
        $this->assertSame((int) $before['snapshot_version'], (int) $after->snapshot_version);
    }

    public function test_ordinary_review_of_an_approved_run_conflicts_without_changing_history_or_snapshots(): void
    {
        $run = $this->calculatedRun($this->seedPayrollBase(), '2026-11');
        $approval = app(ApprovalService::class);
        $approval->review((int) $run->id, 11);
        $approval->approve((int) $run->id, 12);
        $this->registerRunMembership($run, 10, 11, 12, 14);
        $this->actAs(14);

        $detail = $this->getJson('/v1/payroll/runs/'.(int) $run->id)->assertOk();
        $this->assertNotContains('payroll.run.detail.review', (array) $detail->json('data.allowed_actions'));
        $before = $this->reviewState($run);
        $this->assertSame('APPROVED', $before['run']['status']);
        $this->assertSame(11, (int) $before['run']['reviewed_by']);
        $this->assertSame(12, (int) $before['run']['approved_by']);
        $this->assertNotEmpty($before['run']['input_hash']);
        $this->assertNotEmpty($before['snapshots']);
        $this->assertNotEmpty($before['decisions']);

        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/review', [
            'comment' => 'Synthetic ordinary review after approval must be rejected.',
        ], $this->headers())
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'PAYROLL_RUN_NOT_REVIEWABLE')
            ->assertJsonPath('data.status', 'APPROVED');

        $this->assertSame($before, $this->reviewState($run));
    }

    public function test_run_member_can_be_preassigned_over_http_and_is_projected_as_an_allowed_action(): void
    {
        $base = $this->seedPayrollBase();
        $run = app(PayrollRunService::class)->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2026-09',
        ]);
        $this->registerRunMembership($run, 10);
        $this->actAs(10);

        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/members', [
            'user_id' => 11,
            'member_role' => 'REVIEWER',
            'reason' => 'Preassigned reviewer for four-eyes control.',
        ], $this->headers())
            ->assertCreated()
            ->assertJsonPath('data.member_role', 'REVIEWER')
            ->assertJsonPath('data.user_id', 11);

        $this->assertDatabaseHas('payroll_run_members', [
            'run_id' => (int) $run->id,
            'user_id' => 11,
            'member_role' => 'REVIEWER',
        ]);

        $detail = $this->getJson('/v1/payroll/runs/'.(int) $run->id, $this->headers())->assertOk();
        $this->assertContains('payroll.run.detail.assign-member', (array) $detail->json('data.allowed_actions'));
    }

    #[DataProvider('sodProjectionActors')]
    public function test_sod_detail_projection_uses_the_same_historical_actor_facts_as_commands(string $action, int $conflictingActor, int $independentActor): void
    {
        $run = $this->calculatedRun($this->seedPayrollBase(), '2026-10');
        $this->registerRunMembership($run, 10, 11, 12, 13);
        $approval = app(ApprovalService::class);
        if ($action !== 'review') {
            $approval->review((int) $run->id, 11);
        }
        if ($action === 'publish') {
            $approval->approve((int) $run->id, 12);
        }
        $before = $run->refresh()->getRawOriginal();

        $this->actAs($independentActor);
        $independent = $this->getJson('/v1/payroll/runs/'.(int) $run->id)->assertOk();
        $this->assertContains('payroll.run.detail.'.$action, (array) $independent->json('data.allowed_actions'));
        $this->assertSame($before, $run->refresh()->getRawOriginal());

        $this->actAs($conflictingActor);
        $conflicting = $this->getJson('/v1/payroll/runs/'.(int) $run->id)->assertOk();
        $this->assertSame($before, $run->refresh()->getRawOriginal(), 'Reading allowed actions must not mutate the run.');
        $this->assertNotContains('payroll.run.detail.'.$action, (array) $conflicting->json('data.allowed_actions'));
    }

    /** @return iterable<string, array{string, int, int}> */
    public static function sodProjectionActors(): iterable
    {
        yield 'preparer cannot review' => ['review', 10, 11];
        yield 'reviewer cannot approve' => ['approve', 11, 12];
        yield 'approver cannot publish' => ['publish', 12, 13];
    }

    public function test_self_payslip_list_is_scoped_and_cross_employee_detail_is_404(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->publishedRun($base, '2026-02');

        $own = \App\Modules\Payroll\Models\Payslip::query()->where('run_id', $run->id)->firstOrFail();

        $this->actAs(20, (int) $own->employment_id);
        $list = $this->getJson('/v1/payroll/payslips', $this->headers())->assertOk()
            ->assertJsonPath('data.items.0.period', '2026-02')
            ->assertJsonPath('data.items.0.pay_date', '2026-02-28');
        $this->assertCount(1, $list->json('data.items'));

        $this->getJson('/v1/payroll/payslips/'.(int) $own->id, $this->headers())->assertOk();

        // Another employee id cannot read the same payslip.
        $this->actAs(21, 999_999);
        $this->getJson('/v1/payroll/payslips/'.(int) $own->id, $this->headers())->assertNotFound();
    }

    public function test_pre_publish_payslips_are_not_visible_to_self_service(): void
    {
        $base = $this->seedPayrollBase();
        $run = $this->calculatedRun($base, '2026-03');
        $payslip = \App\Modules\Payroll\Models\Payslip::query()->where('run_id', $run->id)->firstOrFail();

        $this->actAs(20, (int) $payslip->employment_id);
        $this->getJson('/v1/payroll/payslips/'.(int) $payslip->id, $this->headers())->assertNotFound();
        $this->getJson('/v1/payroll/payslips', $this->headers())->assertOk()->assertJsonCount(0, 'data.items');
    }

    public function test_capability_denial_is_403(): void
    {
        $this->seedPayrollBase();

        /** @var AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->deniedCapabilities = ['payroll.run.read'];

        $this->getJson('/v1/payroll/runs', $this->headers())->assertForbidden();
    }

    /**
     * @return array<string, string>
     */
    private function headers(): array
    {
        return ['Idempotency-Key' => 'payroll-http-'.str()->uuid()];
    }

    /** @return array<string, mixed> */
    private function reviewState(PayrollRun $run): array
    {
        $run->refresh();
        $caseId = (int) $run->approval_case_id;

        return [
            'run' => $run->getRawOriginal(),
            'snapshots' => PayrollInputSnapshot::query()->where('run_id', $run->id)->orderBy('id')->get()
                ->map(static fn (PayrollInputSnapshot $snapshot): array => $snapshot->getRawOriginal())->all(),
            'approval_case' => CaseModel::query()->findOrFail($caseId)->getRawOriginal(),
            'decisions' => Decision::query()->where('case_id', $caseId)->orderBy('id')->get()
                ->map(static fn (Decision $decision): array => $decision->getRawOriginal())->all(),
            'case_events' => CaseEvent::query()->where('case_id', $caseId)->orderBy('id')->get()
                ->map(static fn (CaseEvent $event): array => $event->getRawOriginal())->all(),
            'effects' => Effect::query()->where('case_id', $caseId)->orderBy('id')->get()
                ->map(static fn (Effect $effect): array => $effect->getRawOriginal())->all(),
            'audit_events' => AuditEvent::query()->orderBy('id')->get()
                ->map(static fn (AuditEvent $event): array => $event->getRawOriginal())->all(),
        ];
    }

    /**
     * @param  array{scheme: \App\Modules\Payroll\Models\PayrollScheme, employment_id: int}  $base
     */
    private function calculatedRun(array $base, string $period): PayrollRun
    {
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => $period]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);

        return $run->refresh();
    }

    /**
     * @param  array{scheme: \App\Modules\Payroll\Models\PayrollScheme, employment_id: int}  $base
     */
    private function publishedRun(array $base, string $period): PayrollRun
    {
        $run = $this->calculatedRun($base, $period);
        $approval = app(ApprovalService::class);
        $approval->review((int) $run->id, 11);
        $approval->approve((int) $run->id, 12);

        return $approval->publish((int) $run->id, 13);
    }

    /**
     * @param  array{scheme: \App\Modules\Payroll\Models\PayrollScheme, employment_id: int}  $base
     */
    private function closedRun(array $base, string $period): PayrollRun
    {
        $run = $this->publishedRun($base, $period);
        $approval = app(ApprovalService::class);
        $approval->markPaid((int) $run->id, 13, 'DEMO-BANK');

        return $approval->close((int) $run->id, 13);
    }
}
