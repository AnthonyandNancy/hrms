<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Payroll\Authorization\EloquentPayrollRunMembershipDirectory;
use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\PayrollRunMember;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Payroll\Services\PayrollStateMachine;
use App\Modules\Payroll\Services\ReopenService;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Routing\RouteCollection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PayrollTestCase;

/**
 * Step 8 / BUG-0159: Reopen approvers must be real, enabled users with
 * payroll.run.approve authority over this run (or COMPANY), and must not
 * conflict with the run's preparer/reviewer/approver/publisher.
 */
final class PayrollReopenApproverAuthorizationTest extends PayrollTestCase
{
    public function test_nonexistent_approver_is_422_with_reason_and_no_writes(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $before = $this->reopenState($run);
        $actor = $this->enabledUser();

        $this->expectValidationReason('REOPEN_APPROVER_NOT_ACTIVE', function () use ($run, $actor): void {
            app(ReopenService::class)->reopen(
                (int) $run->id,
                (int) $actor->id,
                [999_999, 888_888],
                'Nonexistent approvers must be rejected before writing.',
            );
        });

        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_disabled_approver_is_422_with_reason_and_no_writes(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $disabled = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_DISABLED,
        ]);
        $other = $this->enabledUser();
        $before = $this->reopenState($run);
        $this->grantApprover($disabled, AnchorType::COMPANY, null);
        $this->grantApprover($other, AnchorType::COMPANY, null);

        $this->expectValidationReason('REOPEN_APPROVER_NOT_ACTIVE', function () use ($run, $disabled, $other): void {
            app(ReopenService::class)->reopen(
                (int) $run->id,
                10,
                [(int) $disabled->id, (int) $other->id],
                'Disabled approver must be rejected before writing.',
            );
        });

        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_actor_and_duplicate_approvers_are_rejected_without_writes(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $actor = $this->enabledUser();
        $before = $this->reopenState($run);

        try {
            app(ReopenService::class)->reopen(
                (int) $run->id,
                (int) $actor->id,
                [(int) $actor->id, (int) $actor->id],
                'Duplicate and self approvers must be rejected before writing.',
            );
            $this->fail('Duplicate/self approvers were accepted.');
        } catch (ValidationException $exception) {
            $this->assertNotSame('', $exception->getMessage());
        }

        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_enabled_user_without_approve_authority_is_422_and_no_writes(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $withoutGrant = $this->enabledUser();
        $withGrant = $this->enabledUser();
        $this->grantApprover($withGrant, AnchorType::COMPANY, null);
        $before = $this->reopenState($run);

        $this->expectValidationReason(
            'REOPEN_APPROVER_NOT_AUTHORIZED',
            function () use ($run, $withoutGrant, $withGrant): void {
                app(ReopenService::class)->reopen(
                    (int) $run->id,
                    10,
                    [(int) $withoutGrant->id, (int) $withGrant->id],
                    'An approver without payroll.run.approve must be rejected.',
                );
            },
        );

        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_run_scoped_binding_without_membership_is_rejected_but_membership_is_accepted(): void
    {
        $run = $this->calculatedRunForReopen();
        $first = $this->enabledUser();
        $second = $this->enabledUser();
        $this->grantApprover($first, AnchorType::PAYROLL_RUN, (int) $run->id);
        $this->grantApprover($second, AnchorType::PAYROLL_RUN, (int) $run->id);
        $this->useProductionRunMembership();
        $before = $this->reopenState($run);

        // Binding exists for the run, but no PayrollRunMember row exists yet.
        $this->expectValidationReason(
            'REOPEN_APPROVER_NOT_AUTHORIZED',
            function () use ($run, $first, $second): void {
                app(ReopenService::class)->reopen(
                    (int) $run->id,
                    10,
                    [(int) $first->id, (int) $second->id],
                    'A run anchor alone must not satisfy membership.',
                );
            },
        );
        $this->assertEquals($before, $this->reopenState($run));

        $this->assignApproverMembers($run, $first, $second);
        $this->changeInputForReopen($run);
        $reopened = app(ReopenService::class)->reopen(
            (int) $run->id,
            10,
            [(int) $first->id, (int) $second->id],
            'Two run approver members may reopen the run.',
        );

        $this->assertSame(PayrollRunStatus::INPUT_LOCKED, $reopened->status);
        $this->assertSame(2, (int) $reopened->snapshot_version);
        $this->assertSame(1, (int) $reopened->reopen_count);
        $this->assertSame(
            [(int) $first->id, (int) $second->id],
            (array) ($reopened->reopen_approvals_json[0]['approved_by'] ?? []),
        );
    }

    public function test_binding_for_another_run_is_rejected(): void
    {
        $run = $this->calculatedRunForReopen();
        $first = $this->enabledUser();
        $second = $this->enabledUser();
        $this->grantApprover($first, AnchorType::PAYROLL_RUN, (int) $run->id + 100);
        $this->grantApprover($second, AnchorType::PAYROLL_RUN, (int) $run->id + 100);
        $this->useProductionRunMembership();
        $before = $this->reopenState($run);

        $this->expectValidationReason(
            'REOPEN_APPROVER_NOT_AUTHORIZED',
            function () use ($run, $first, $second): void {
                app(ReopenService::class)->reopen(
                    (int) $run->id,
                    10,
                    [(int) $first->id, (int) $second->id],
                    'An approval grant for another run must not reopen this run.',
                );
            },
        );
        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_sod_conflict_with_run_actor_is_422_and_no_writes(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $approver = $this->enabledUser();
        $other = $this->enabledUser();
        $this->grantApprover($approver, AnchorType::COMPANY, null);
        $this->grantApprover($other, AnchorType::COMPANY, null);
        $run->forceFill(['reviewed_by' => (int) $approver->id])->save();
        $before = $this->reopenState($run);

        $this->expectValidationReason(
            'REOPEN_APPROVER_SOD_CONFLICT',
            function () use ($run, $approver, $other): void {
                app(ReopenService::class)->reopen(
                    (int) $run->id,
                    10,
                    [(int) $approver->id, (int) $other->id],
                    'A reviewer must not be accepted as a reopen approver.',
                );
            },
        );
        $this->assertEquals($before, $this->reopenState($run));
    }

    public function test_company_authorised_approvers_can_reopen_and_input_hash_unchanged_remains_409(): void
    {
        $run = $this->calculatedRunForReopen();
        $this->useProductionRunMembership();
        $first = $this->enabledUser();
        $second = $this->enabledUser();
        $this->grantApprover($first, AnchorType::COMPANY, null);
        $this->grantApprover($second, AnchorType::COMPANY, null);
        $this->useProductionRunMembership();

        try {
            app(ReopenService::class)->reopen(
                (int) $run->id,
                10,
                [(int) $first->id, (int) $second->id],
                'Identical inputs must still report the hash conflict.',
            );
            $this->fail('Expected INPUT_HASH_UNCHANGED.');
        } catch (ConflictException $exception) {
            $this->assertSame('INPUT_HASH_UNCHANGED', $exception->details()['reason']);
        }

        $this->assertSame(PayrollRunStatus::CALCULATED, $run->refresh()->status);
        $this->assertSame(1, (int) $run->snapshot_version);
        $this->assertSame(0, (int) $run->reopen_count);
        $this->assertNull($run->reopen_approvals_json);
        $this->assertDatabaseMissing('audit_events', ['action' => 'payroll.run.reopened']);

        $this->changeInputForReopen($run);
        $reopened = app(ReopenService::class)->reopen(
            (int) $run->id,
            10,
            [(int) $first->id, (int) $second->id],
            'Company-authorised approvers may reopen the run.',
        );
        $this->assertSame(PayrollRunStatus::INPUT_LOCKED, $reopened->status);
        $this->assertSame(2, (int) $reopened->snapshot_version);
        $this->assertSame(1, (int) $reopened->reopen_count);
    }

    public function test_reopen_http_returns_422_for_invalid_approver_409_for_unchanged_input_and_200_on_success(): void
    {
        $base = $this->seedPayrollBase();
        $actor = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'purpose_code' => 'SYSTEM_ADMIN',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $this->actAs((int) $actor->id);

        $runs = app(PayrollRunService::class);
        $run = $runs->createRun((int) $actor->id, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2026-06',
        ]);
        $run = $runs->lockInputs((int) $run->id, (int) $actor->id);
        app(CalculationService::class)->calculate($run, (int) $actor->id);
        $run = $run->refresh();

        $first = $this->enabledUser();
        $second = $this->enabledUser();
        $this->grantApprover($first, AnchorType::COMPANY, null);
        $this->grantApprover($second, AnchorType::COMPANY, null);

        $this->useProductionRunMembership();
        $this->reRegisterProductionRoutes();

        $before = $this->reopenState($run);
        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/reopen', [
            'approver_user_ids' => [99999, 88888],
            'reason' => 'Nonexistent approvers must be rejected over HTTP.',
        ], ['Idempotency-Key' => 'reopen-http-invalid'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'REOPEN_APPROVER_NOT_ACTIVE');
        $this->assertEquals($before, $this->reopenState($run));

        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/reopen', [
            'approver_user_ids' => [(int) $first->id, (int) $second->id],
            'reason' => 'Valid approvers but unchanged inputs must conflict.',
        ], ['Idempotency-Key' => 'reopen-http-unchanged'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'INPUT_HASH_UNCHANGED');
        $this->assertEquals($before, $this->reopenState($run));

        $this->changeInputForReopen($run);
        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/reopen', [
            'approver_user_ids' => [(int) $first->id, (int) $second->id],
            'reason' => 'Valid dual approvers and changed inputs must reopen.',
        ], ['Idempotency-Key' => 'reopen-http-success'])
            ->assertOk()
            ->assertJsonPath('data.snapshot_version', 2)
            ->assertJsonPath('data.reopen_count', 1);

        $this->assertDatabaseHas('payroll_runs', [
            'id' => (int) $run->id,
            'status' => 'INPUT_LOCKED',
            'snapshot_version' => 2,
            'reopen_count' => 1,
        ]);
    }

    public function test_reopen_route_without_capability_is_403_without_writes(): void
    {
        $base = $this->seedPayrollBase();
        $actor = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
        ]);
        $this->actAs((int) $actor->id);
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2026-07',
        ]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);
        $run = $run->refresh();

        $this->useProductionRunMembership();
        $this->reRegisterProductionRoutes();
        $before = $this->reopenState($run);

        $this->postJson('/v1/payroll/runs/'.(int) $run->id.'/reopen', [
            'approver_user_ids' => [1, 2],
            'reason' => 'A caller without route capability must be denied.',
        ], ['Idempotency-Key' => 'reopen-http-forbidden'])
            ->assertForbidden();

        $this->assertEquals($before, $this->reopenState($run));
    }

    #[DataProvider('reopenCommandStateMatrix')]
    public function test_reopen_projection_agrees_with_the_command_for_every_state(string $status, bool $expected): void
    {
        $run = $this->runAtReopenState($this->calculatedRunForReopen(), PayrollRunStatus::from($status));
        $this->registerRunMembership($run, 10);
        $this->actAs(10);
        $detail = $this->getJson('/v1/payroll/runs/'.(int) $run->id)->assertOk();
        $actions = (array) $detail->json('data.allowed_actions');
        $this->assertNotContains('payroll.run.detail.void-correction', $actions);

        $first = $this->enabledUser();
        $second = $this->enabledUser();
        $this->grantApprover($first, AnchorType::COMPANY, null);
        $this->grantApprover($second, AnchorType::COMPANY, null);
        $this->useProductionRunMembership();
        $this->changeInputForReopen($run);
        $before = $this->reopenState($run);

        if ($expected) {
            $reopened = app(ReopenService::class)->reopen(
                (int) $run->id,
                10,
                [(int) $first->id, (int) $second->id],
                'Synthetic changed inputs with two independent authorised approvers.',
            );
            $this->assertSame(PayrollRunStatus::INPUT_LOCKED, $reopened->status);
            $this->assertSame(2, (int) $reopened->snapshot_version);
            $this->assertSame(1, (int) $reopened->reopen_count);
            $this->assertNotSame($before['run']['input_hash'], (string) $reopened->input_hash);
            $this->assertSame([(int) $first->id, (int) $second->id], $reopened->reopen_approvals_json[0]['approved_by']);
            $this->assertSame($before['snapshot_rows'], PayrollInputSnapshot::query()
                ->where('run_id', $run->id)->where('snapshot_version', 1)->orderBy('id')->get()
                ->map(static fn (PayrollInputSnapshot $snapshot): array => $snapshot->getRawOriginal())->all());
        } else {
            try {
                app(ReopenService::class)->reopen(
                    (int) $run->id,
                    10,
                    [(int) $first->id, (int) $second->id],
                    'Synthetic changed inputs must not reopen this run state.',
                );
                $this->fail('Expected RUN_NOT_REOPENABLE for '.$status);
            } catch (ConflictException $exception) {
                $this->assertSame('RUN_NOT_REOPENABLE', $exception->details()['reason']);
                $this->assertSame($status, $exception->details()['status']);
            }
            $this->assertSame($before, $this->reopenState($run));
        }

        $this->assertSame($expected, in_array('payroll.run.detail.reopen', $actions, true), $status);
    }

    /** @return iterable<string, array{string, bool}> */
    public static function reopenCommandStateMatrix(): iterable
    {
        yield 'DRAFT' => ['DRAFT', false];
        yield 'INPUT_LOCKED' => ['INPUT_LOCKED', false];
        yield 'CALCULATED' => ['CALCULATED', true];
        yield 'CALCULATED_WITH_BLOCKERS' => ['CALCULATED_WITH_BLOCKERS', true];
        yield 'REVIEWED' => ['REVIEWED', true];
        yield 'APPROVED' => ['APPROVED', true];
        yield 'PUBLISHED' => ['PUBLISHED', false];
        yield 'PAID' => ['PAID', false];
        yield 'CLOSED' => ['CLOSED', false];
        yield 'CANCELLED' => ['CANCELLED', false];
    }

    private function runAtReopenState(PayrollRun $run, PayrollRunStatus $status): PayrollRun
    {
        if (in_array($status, [PayrollRunStatus::DRAFT, PayrollRunStatus::INPUT_LOCKED, PayrollRunStatus::CALCULATED_WITH_BLOCKERS], true)) {
            $stateMachine = app(PayrollStateMachine::class);
            $run = $stateMachine->transition($run, PayrollRunStatus::INPUT_LOCKED);

            return $status === PayrollRunStatus::INPUT_LOCKED ? $run : $stateMachine->transition($run, $status);
        }

        $approval = app(ApprovalService::class);
        if ($status === PayrollRunStatus::CANCELLED) {
            return $approval->cancel((int) $run->id, 10, 'Synthetic run cancellation for reopen state coverage.');
        }
        if ($status === PayrollRunStatus::CALCULATED) {
            return $run;
        }

        $run = $approval->review((int) $run->id, 11);
        if ($status === PayrollRunStatus::REVIEWED) {
            return $run;
        }
        $run = $approval->approve((int) $run->id, 12);
        if ($status === PayrollRunStatus::APPROVED) {
            return $run;
        }
        if (in_array($status, [PayrollRunStatus::PUBLISHED, PayrollRunStatus::CLOSED], true)) {
            $run = $approval->publish((int) $run->id, 13);
        }
        if (in_array($status, [PayrollRunStatus::PAID, PayrollRunStatus::CLOSED], true)) {
            $run = $approval->markPaid((int) $run->id, 13, 'DEMO-REOPEN-STATE-MATRIX');
        }

        return $status === PayrollRunStatus::CLOSED ? $approval->close((int) $run->id, 13) : $run;
    }

    private function calculatedRunForReopen(): PayrollRun
    {
        $base = $this->seedPayrollBase();
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-01']);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);

        return $run->refresh();
    }

    private function enabledUser(): User
    {
        return User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
        ]);
    }

    private function grantApprover(User $user, AnchorType $anchor, ?int $anchorId): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, $anchorId, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'payroll.run.approve',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
    }

    private function assignApproverMembers(PayrollRun $run, User ...$users): void
    {
        foreach ($users as $user) {
            PayrollRunMember::query()->create([
                'run_id' => (int) $run->id,
                'user_id' => (int) $user->id,
                'member_role' => PayrollRunMember::ROLE_APPROVER,
                'assigned_by' => 10,
                'reason' => 'Synthetic dual approval membership.',
                'valid_from' => $this->clock->now(),
                'created_at' => $this->clock->now(),
                'updated_at' => $this->clock->now(),
            ]);
        }
    }

    private function useProductionRunMembership(): void
    {
        $this->app->instance(PayrollRunMembershipDirectory::class, new EloquentPayrollRunMembershipDirectory);
        Cache::flush();
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
        $this->app->forgetInstance(ReopenService::class);
    }

    private function reRegisterProductionRoutes(): void
    {
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app['router']->setRoutes(new RouteCollection);
        Route::prefix('v1')->middleware('api')->group(base_path('routes/api.php'));
    }

    private function changeInputForReopen(PayrollRun $run): void
    {
        $employment = \App\Modules\People\Models\Employment::query()->firstOrFail();
        $employmentId = (int) $employment->id;
        $period = (string) $run->period;
        $businessDate = $period.'-02';

        \App\Modules\Time\Models\AttendanceDay::query()->create([
            'employment_id' => $employmentId,
            'business_date' => $businessDate,
            'shift_template_id' => null,
            'scheduled_minutes' => 480,
            'worked_minutes' => 0,
            'overtime_minutes' => 0,
            'late_minutes' => 0,
            'early_leave_minutes' => 0,
            'absence_minutes' => 480,
            'status' => 'ABSENT',
            'rule_version' => 'DEMO',
            'source_hash' => hash('sha256', 'reopen-approver-attendance-'.$run->id),
            'calculated_at' => $this->clock->now(),
        ]);

        $this->closeTimeFact($employmentId, $period, [[
            'business_date' => $businessDate,
            'scheduled_minutes' => 480,
            'worked_minutes' => 0,
            'unpaid_leave_minutes' => 480,
        ]]);
    }

    private function expectValidationReason(string $reason, callable $callback): void
    {
        try {
            $callback();
            $this->fail('Expected ValidationException with reason '.$reason);
        } catch (ValidationException $exception) {
            $this->assertSame($reason, $exception->details()['reason'] ?? null);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function reopenState(PayrollRun $run): array
    {
        $fresh = $run->fresh();

        return [
            'run' => $fresh->getRawOriginal(),
            'status' => (string) $fresh->status->value,
            'snapshot_version' => (int) $fresh->snapshot_version,
            'reopen_count' => (int) $fresh->reopen_count,
            'reopen_approvals_json' => $fresh->reopen_approvals_json,
            'audit_events' => DB::table('audit_events')->count(),
            'snapshots' => DB::table('payroll_input_snapshots')->where('run_id', $run->id)->count(),
            'snapshot_rows' => PayrollInputSnapshot::query()->where('run_id', $run->id)->orderBy('id')->get()
                ->map(static fn (PayrollInputSnapshot $snapshot): array => $snapshot->getRawOriginal())->all(),
            'audit_rows' => AuditEvent::query()->orderBy('id')->get()
                ->map(static fn (AuditEvent $event): array => $event->getRawOriginal())->all(),
        ];
    }
}
