<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Authorization\ObjectAllowedActionResolver;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\Payroll\Domain\PayrollRunSodRules;
use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Services\PayrollStateMachine;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use Mockery;
use Mockery\MockInterface;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

final class AllowedActionResolverTest extends TestCase
{
    public function test_payroll_actions_are_filtered_by_server_state_and_capability(): void
    {
        /** @var Authorizer&MockInterface $authorizer */
        $authorizer = Mockery::mock(Authorizer::class);
        $authorizer->shouldReceive('allows')
            ->andReturnUsing(static function ($principal, string $capability, AnchorRef $anchor): bool {
                return $capability === 'payroll.run.review'
                    && $anchor->type === AnchorType::PAYROLL_RUN
                    && $anchor->id === 77;
            });
        /** @var PeopleDirectory&MockInterface $people */
        $people = Mockery::mock(PeopleDirectory::class);

        $resolver = new ObjectAllowedActionResolver($authorizer, new PageActionCatalog, $people, new PayrollRunSodRules);
        $principal = new TestPrincipal(userId: 10, employmentId: 20);

        $calculated = $resolver->for($principal, 'payroll_run', 77, [...$this->payrollState('CALCULATED'), 'reviewed_by' => null, 'approved_by' => null, 'published_by' => null], '2026-11-28');
        $this->assertContains('payroll.run.detail.review', $calculated);
        $this->assertNotContains('payroll.run.detail.approve', $calculated);
        $this->assertNotContains('payroll.run.detail.calculate', $calculated);
        $this->assertNotContains('payroll.run.detail.publish', $calculated);

        $draft = $resolver->for($principal, 'payroll_run', 77, ['status' => 'DRAFT'], '2026-11-28');
        $this->assertSame([], $draft, 'Review must not be available before calculation.');
    }

    #[DataProvider('sodActorConflicts')]
    public function test_payroll_sod_excludes_every_conflicting_historical_actor(string $action, string $status, string $actorField): void
    {
        $state = $this->payrollState($status);
        $state[$actorField] = 10;

        $actions = $this->payrollActions($state);

        $this->assertNotContains('payroll.run.detail.'.$action, $actions);
    }

    /** @return iterable<string, array{string, string, string}> */
    public static function sodActorConflicts(): iterable
    {
        foreach (['review' => 'CALCULATED', 'approve' => 'REVIEWED', 'publish' => 'APPROVED'] as $action => $status) {
            foreach (['prepared_by', 'reviewed_by', 'approved_by', 'published_by'] as $field) {
                yield $action.' conflicts with '.$field => [$action, $status, $field];
            }
        }
    }

    #[DataProvider('missingSodActorFacts')]
    public function test_payroll_sod_fails_closed_when_an_actor_fact_is_missing(string $action, string $status, string $missingField): void
    {
        $state = $this->payrollState($status);
        unset($state[$missingField]);

        $this->assertNotContains('payroll.run.detail.'.$action, $this->payrollActions($state));
    }

    /** @return iterable<string, array{string, string, string}> */
    public static function missingSodActorFacts(): iterable
    {
        yield from self::sodActorConflicts();
    }

    public function test_payroll_sod_allows_an_independent_actor_and_explicit_null_future_actors(): void
    {
        foreach (['review' => 'CALCULATED', 'approve' => 'REVIEWED', 'publish' => 'APPROVED'] as $action => $status) {
            $state = $this->payrollState($status);
            $state['published_by'] = null;
            if ($action === 'review') {
                $state['reviewed_by'] = null;
                $state['approved_by'] = null;
            } elseif ($action === 'approve') {
                $state['approved_by'] = null;
            }

            $this->assertContains('payroll.run.detail.'.$action, $this->payrollActions($state));
        }
    }

    public function test_payroll_sod_does_not_change_orthogonal_publication_payment_and_close_actions(): void
    {
        foreach ([
            ['APPROVED', 'UNPUBLISHED', 'NOT_REGISTERED', ['mark-paid', 'publish']],
            ['PAID', 'UNPUBLISHED', 'REGISTERED', ['publish']],
            ['PUBLISHED', 'PUBLISHED', 'NOT_REGISTERED', ['mark-paid']],
            ['PAID', 'PUBLISHED', 'REGISTERED', ['close']],
            ['CLOSED', 'PUBLISHED', 'REGISTERED', []],
        ] as [$status, $payslips, $payment, $expected]) {
            $state = [...$this->payrollState($status), 'payslip_status' => $payslips, 'disbursement_status' => $payment];
            $actions = $this->payrollActions($state);
            $actual = array_values(array_filter(['close', 'mark-paid', 'publish'], static fn (string $action): bool => in_array('payroll.run.detail.'.$action, $actions, true)));
            $this->assertSame($expected, $actual, $status.' / '.$payslips.' / '.$payment);
        }
    }

    public function test_calculated_with_blockers_projects_cancel_action(): void
    {
        $actions = $this->payrollActions($this->payrollState('CALCULATED_WITH_BLOCKERS'));

        $this->assertContains('payroll.run.detail.cancel', $actions);
    }

    public function test_cancel_projection_matches_payroll_state_machine_for_every_status(): void
    {
        foreach (PayrollRunStatus::cases() as $status) {
            $actions = $this->payrollActions($this->payrollState($status->value));
            $stateMachineAllows = in_array(
                PayrollRunStatus::CANCELLED,
                PayrollStateMachine::TRANSITIONS[$status->value] ?? [],
                true,
            );

            if ($status->isSealed()) {
                $this->assertNotContains('payroll.run.detail.cancel', $actions, $status->value.' is sealed.');

                continue;
            }

            if ($stateMachineAllows) {
                $this->assertContains(
                    'payroll.run.detail.cancel',
                    $actions,
                    $status->value.' may transition to CANCELLED but cancel was not projected.',
                );

                continue;
            }

            $this->assertNotContains(
                'payroll.run.detail.cancel',
                $actions,
                $status->value.' cannot transition to CANCELLED but cancel was projected.',
            );
        }
    }

    public function test_cancel_projection_follows_the_explicit_expected_state_matrix(): void
    {
        $expected = [
            'DRAFT' => true,
            'INPUT_LOCKED' => true,
            'CALCULATED' => true,
            'CALCULATED_WITH_BLOCKERS' => true,
            'REVIEWED' => true,
            'APPROVED' => true,
            'PUBLISHED' => false,
            'PAID' => false,
            'CLOSED' => false,
            'CANCELLED' => false,
        ];

        foreach ($expected as $status => $shouldAllowCancel) {
            $actions = $this->payrollActions($this->payrollState($status));
            $message = $status.' cancel projection must be '.($shouldAllowCancel ? 'present' : 'absent');

            if ($shouldAllowCancel) {
                $this->assertContains('payroll.run.detail.cancel', $actions, $message);
            } else {
                $this->assertNotContains('payroll.run.detail.cancel', $actions, $message);
            }
        }
    }

    #[DataProvider('reopenProjectionStateMatrix')]
    public function test_reopen_projection_follows_the_explicit_command_state_matrix(string $status, bool $expected): void
    {
        $actions = $this->payrollActions([
            ...$this->payrollState($status),
            'run_type' => 'REGULAR',
        ]);

        $this->assertSame(
            $expected,
            in_array('payroll.run.detail.reopen', $actions, true),
            $status.' reopen projection must agree with the command guard.',
        );
        $this->assertNotContains('payroll.run.detail.void-correction', $actions);
    }

    /** @return iterable<string, array{string, bool}> */
    public static function reopenProjectionStateMatrix(): iterable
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

    #[DataProvider('voidCorrectionProjectionMatrix')]
    public function test_void_correction_projection_matches_the_correction_guard(
        string $runType,
        string $correctionStatus,
        string $status,
        bool $expected,
    ): void {
        $state = [
            ...$this->payrollState($status),
            'run_type' => $runType,
            'correction_status' => $correctionStatus,
        ];

        $actions = $this->payrollActions($state);
        $message = $runType.' '.$correctionStatus.' '.$status.' void-correction projection must be '.($expected ? 'present' : 'absent');

        if ($expected) {
            $this->assertContains('payroll.run.detail.void-correction', $actions, $message);
        } else {
            $this->assertNotContains('payroll.run.detail.void-correction', $actions, $message);
        }
    }

    /** @return iterable<string, array{string, string, string, bool}> */
    public static function voidCorrectionProjectionMatrix(): iterable
    {
        $prePublish = ['DRAFT', 'INPUT_LOCKED', 'CALCULATED', 'CALCULATED_WITH_BLOCKERS', 'REVIEWED', 'APPROVED'];
        $postPublish = ['PUBLISHED', 'PAID', 'CLOSED', 'CANCELLED'];

        foreach (PayrollRunStatus::cases() as $status) {
            yield 'REGULAR '.$status->value => ['REGULAR', 'OPEN', $status->value, false];
        }

        foreach ($prePublish as $status) {
            yield 'CORRECTION OPEN '.$status => ['CORRECTION', 'OPEN', $status, true];
        }

        foreach ($postPublish as $status) {
            yield 'CORRECTION OPEN '.$status => ['CORRECTION', 'OPEN', $status, false];
        }

        foreach (PayrollRunStatus::cases() as $status) {
            yield 'CORRECTION VOID '.$status->value => ['CORRECTION', 'VOID', $status->value, false];
        }

        foreach (['OFF_CYCLE', 'BONUS'] as $runType) {
            foreach (PayrollRunStatus::cases() as $status) {
                yield $runType.' '.$status->value => [$runType, 'OPEN', $status->value, false];
            }
        }
    }

    public function test_void_correction_fails_closed_when_the_run_type_fact_is_missing(): void
    {
        $actions = $this->payrollActions([
            ...$this->payrollState('DRAFT'),
            'correction_status' => 'OPEN',
        ]);

        $this->assertNotContains('payroll.run.detail.void-correction', $actions);
    }

    /** @return array<string, int|string|null> */
    private function payrollState(string $status): array
    {
        return [
            'status' => $status,
            'payslip_status' => 'UNPUBLISHED',
            'disbursement_status' => 'NOT_REGISTERED',
            'prepared_by' => 11,
            'reviewed_by' => 12,
            'approved_by' => 13,
            'published_by' => 14,
        ];
    }

    /**
     * @param  array<string, int|string|null>  $state
     * @return list<string>
     */
    private function payrollActions(array $state): array
    {
        /** @var Authorizer&MockInterface $authorizer */
        $authorizer = Mockery::mock(Authorizer::class);
        $authorizer->shouldReceive('allows')->andReturn(true);
        /** @var PeopleDirectory&MockInterface $people */
        $people = Mockery::mock(PeopleDirectory::class);
        $resolver = new ObjectAllowedActionResolver($authorizer, new PageActionCatalog, $people, new PayrollRunSodRules);

        return $resolver->for(new TestPrincipal(userId: 10, employmentId: 20), 'payroll_run', 77, $state, '2026-11-28');
    }

    public function test_contract_actions_use_the_object_org_anchor_and_state(): void
    {
        /** @var Authorizer&MockInterface $authorizer */
        $authorizer = Mockery::mock(Authorizer::class);
        $authorizer->shouldReceive('allows')
            ->andReturnUsing(static function ($principal, string $capability, AnchorRef $anchor): bool {
                return $capability === 'people.contract.terminate'
                    && $anchor->type === AnchorType::ORG_UNIT
                    && $anchor->id === 9;
            });
        /** @var PeopleDirectory&MockInterface $people */
        $people = Mockery::mock(PeopleDirectory::class);

        $resolver = new ObjectAllowedActionResolver($authorizer, new PageActionCatalog, $people, new PayrollRunSodRules);
        $principal = new TestPrincipal(userId: 10, employmentId: 20);

        $allowed = $resolver->for($principal, 'contract', 501, [
            'status' => 'ACTIVE',
            'subject_employment_id' => 31,
            'org_unit_id' => 9,
        ], '2026-11-28');

        $this->assertContains('people.contract.detail.terminate', $allowed);
        $this->assertNotContains('people.contract.detail.amend', $allowed);

        $terminated = $resolver->for($principal, 'contract', 501, [
            'status' => 'TERMINATED',
            'subject_employment_id' => 31,
            'org_unit_id' => 9,
        ], '2026-11-28');
        $this->assertSame([], $terminated);
    }
}
