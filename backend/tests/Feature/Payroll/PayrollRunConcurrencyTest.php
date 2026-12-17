<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Enums\PayrollRunType;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\CorrectionService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Database\UniqueConstraintViolationException;
use Tests\Support\PayrollTestCase;

/**
 * Step 8 / BUG-0159: one active payroll run per period/type, CANCELLED frees
 * the slot, and a unique-race is converted to a stable 409 with no residue.
 */
final class PayrollRunConcurrencyTest extends PayrollTestCase
{
    public function test_create_run_does_not_lock_missing_slot(): void
    {
        $method = new \ReflectionMethod(PayrollRunService::class, 'createRun');
        $source = implode('', array_slice(
            file($method->getFileName()),
            $method->getStartLine() - 1,
            $method->getEndLine() - $method->getStartLine() + 1,
        ));

        $this->assertStringNotContainsString('lockForUpdate(', $source);
    }

    public function test_duplicate_active_run_returns_409_on_create(): void
    {
        $base = $this->seedPayrollBase();
        $this->actAs(10);

        $first = $this->postJson('/v1/payroll/runs', [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-09',
        ], ['Idempotency-Key' => 'run-conc-1'])->assertCreated();

        $this->postJson('/v1/payroll/runs', [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-09',
        ], ['Idempotency-Key' => 'run-conc-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAYROLL_RUN_ALREADY_EXISTS')
            ->assertJsonPath('data.run_id', (int) $first->json('data.id'));

        $this->assertSame(1, PayrollRun::query()->where('period', '2027-09')->where('run_type', 'REGULAR')->count());
    }

    public function test_unique_race_is_converted_to_409_and_transaction_rolls_back_cleanly(): void
    {
        $base = $this->seedPayrollBase();
        $auditBefore = \Illuminate\Support\Facades\DB::table('audit_events')->count();
        $runnerRan = false;

        PayrollRun::creating(function (PayrollRun $run) use (&$runnerRan): void {
            if ($run->period !== '2027-10' || $runnerRan) {
                return;
            }
            $runnerRan = true;

            $pdo = new \PDOException('UNIQUE constraint failed: payroll_runs.active_run_slot');
            $pdo->errorInfo = ['23000', 19, 'UNIQUE constraint failed: payroll_runs.active_run_slot'];

            throw new UniqueConstraintViolationException(
                'sqlite',
                'insert into payroll_runs',
                [],
                $pdo,
            );
        });

        try {
            app(PayrollRunService::class)->createRun(10, [
                'scheme_id' => (int) $base['scheme']->id,
                'period' => '2027-10',
            ]);
            $this->fail('Unique race was not converted to a ConflictException.');
        } catch (ConflictException $exception) {
            $this->assertSame('PAYROLL_RUN_ALREADY_EXISTS', $exception->details()['reason']);
        } finally {
            PayrollRun::flushEventListeners();
        }

        $this->assertSame(0, PayrollRun::query()->where('period', '2027-10')->count());
        $this->assertDatabaseMissing('audit_events', ['aggregate_type' => 'payroll_run', 'action' => 'payroll.run.created']);
        $this->assertSame($auditBefore, \Illuminate\Support\Facades\DB::table('audit_events')->count());
    }

    public function test_unique_race_includes_existing_active_run_id_when_available(): void
    {
        $base = $this->seedPayrollBase();
        $auditBefore = \Illuminate\Support\Facades\DB::table('audit_events')->count();
        /** @var array{runnerRan: bool, raceRunId: int|null} $state */
        $state = ['runnerRan' => false, 'raceRunId' => null];

        \Illuminate\Support\Facades\Event::listen(
            \Illuminate\Database\Events\TransactionRolledBack::class,
            function (\Illuminate\Database\Events\TransactionRolledBack $event) use (&$state, $base): void {
                if (! $state['runnerRan'] || $state['raceRunId'] !== null || $event->connection !== \Illuminate\Support\Facades\DB::connection() || $event->connection->transactionLevel() !== 1) {
                    return;
                }

                $raceRun = PayrollRun::query()->create([
                    'scheme_id' => (int) $base['scheme']->id,
                    'period' => '2027-10',
                    'earning_period_start' => '2027-10-01',
                    'earning_period_end' => '2027-10-31',
                    'posting_period' => '2027-10',
                    'pay_date' => '2027-10-31',
                    'cutoff_at' => $this->clock->now(),
                    'status' => PayrollRunStatus::DRAFT,
                    'run_type' => PayrollRunType::REGULAR,
                    'prepared_by' => 10,
                    'rule_version' => 'DEMO-V1',
                    'snapshot_version' => 1,
                ]);
                $state['raceRunId'] = (int) $raceRun->id;
            },
        );

        PayrollRun::creating(function (PayrollRun $run) use (&$state): void {
            if ($run->period !== '2027-10' || $state['runnerRan']) {
                return;
            }
            $state['runnerRan'] = true;

            $pdo = new \PDOException('UNIQUE constraint failed: payroll_runs.active_run_slot');
            $pdo->errorInfo = ['23000', 19, 'UNIQUE constraint failed: payroll_runs.active_run_slot'];

            throw new UniqueConstraintViolationException(
                'sqlite',
                'insert into payroll_runs',
                [],
                $pdo,
            );
        });

        try {
            app(PayrollRunService::class)->createRun(10, [
                'scheme_id' => (int) $base['scheme']->id,
                'period' => '2027-10',
            ]);
            $this->fail('Unique race was not converted to a ConflictException.');
        } catch (ConflictException $exception) {
            $this->assertSame('PAYROLL_RUN_ALREADY_EXISTS', $exception->details()['reason']);
            $this->assertSame($state['raceRunId'], $exception->details()['run_id']);
        } finally {
            PayrollRun::flushEventListeners();
        }

        $this->assertSame(1, PayrollRun::query()->where('period', '2027-10')->where('run_type', 'REGULAR')->count());
        $this->assertSame($auditBefore, \Illuminate\Support\Facades\DB::table('audit_events')->count());
    }

    public function test_cancelled_run_frees_the_slot_and_other_types_and_periods_are_independent(): void
    {
        $base = $this->seedPayrollBase();
        $runs = app(PayrollRunService::class);

        $first = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-11',
        ]);

        $bonus = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-11',
            'run_type' => 'BONUS',
        ]);
        $offCycle = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-11',
            'run_type' => 'OFF_CYCLE',
        ]);
        $otherPeriod = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-12',
        ]);

        app(ApprovalService::class)->cancel((int) $first->id, 10, 'Synthetic cancel so a replacement run can be created.');
        $replacement = $runs->createRun(10, [
            'scheme_id' => (int) $base['scheme']->id,
            'period' => '2027-11',
        ]);

        $this->assertNotSame((int) $first->id, (int) $replacement->id);
        $this->assertSame(PayrollRunStatus::CANCELLED, $first->refresh()->status);
        $this->assertSame(PayrollRunType::BONUS, $bonus->run_type);
        $this->assertSame(PayrollRunType::OFF_CYCLE, $offCycle->run_type);
        $this->assertSame(1, PayrollRun::query()->where('period', '2027-12')->where('run_type', 'REGULAR')->count());
    }

    public function test_correction_chain_and_void_retry_remain_valid_under_the_unique_slot(): void
    {
        $base = $this->seedPayrollBase();
        $original = $this->closedRun($base, '2026-01');
        $corrections = app(CorrectionService::class);

        $first = $corrections->create((int) $original->id, 11, '2026-02', 'Synthetic first correction for the chain.');
        $corrections->voidUnpaid((int) $first->id, 11, 'Synthetic void so the same period can be retried.');
        $retry = $corrections->create((int) $original->id, 11, '2026-02', 'Synthetic retry after the voided correction.');

        $this->assertSame('VOID', (string) $first->refresh()->correction_status);
        $this->assertSame('OPEN', (string) $retry->correction_status);
        $this->assertNotSame((int) $first->id, (int) $retry->id);

        $retry = app(PayrollRunService::class)->lockInputs((int) $retry->id, 11);
        app(CalculationService::class)->calculate($retry, 11);
        $approval = app(ApprovalService::class);
        $approval->review((int) $retry->id, 21);
        $approval->approve((int) $retry->id, 22);
        $approval->publish((int) $retry->id, 23);

        $second = $corrections->create((int) $original->id, 11, '2026-03', 'Synthetic second correction for the chain.');
        $this->assertSame(2, (int) $second->correction_sequence);
        $this->assertSame((int) $retry->id, (int) $second->correction_baseline_run_id);
        $this->assertSame([(int) $retry->id], (array) $second->prior_correction_ids_json);
        $this->assertSame(1, PayrollRun::query()->where('correction_of_run_id', $original->id)->where('period', '2026-03')->where('run_type', 'CORRECTION')->count());
    }

    public function test_correction_unique_race_is_converted_to_409_without_residue(): void
    {
        $base = $this->seedPayrollBase();
        $original = $this->closedRun($base, '2026-04');
        $thrown = false;

        PayrollRun::creating(function (PayrollRun $run) use (&$thrown): void {
            if ($run->run_type !== PayrollRunType::CORRECTION || $thrown) {
                return;
            }
            $thrown = true;

            $pdo = new \PDOException('UNIQUE constraint failed: payroll_runs.active_run_slot');
            $pdo->errorInfo = ['23000', 19, 'UNIQUE constraint failed: payroll_runs.active_run_slot'];

            throw new UniqueConstraintViolationException(
                'sqlite',
                'insert into payroll_runs',
                [],
                $pdo,
            );
        });

        try {
            app(CorrectionService::class)->create((int) $original->id, 11, '2026-05', 'Synthetic correction race must become 409.');
            $this->fail('Correction race was not converted to a ConflictException.');
        } catch (ConflictException $exception) {
            $this->assertSame('PAYROLL_CORRECTION_ALREADY_EXISTS', $exception->details()['reason']);
        } finally {
            PayrollRun::flushEventListeners();
        }

        $this->assertSame(0, PayrollRun::query()->where('correction_of_run_id', $original->id)->where('period', '2026-05')->count());
    }

    /**
     * @param  array{scheme: \App\Modules\Payroll\Models\PayrollScheme, employment_id: int}  $base
     */
    private function closedRun(array $base, string $period): PayrollRun
    {
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => $period]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);
        $approval = app(ApprovalService::class);
        $run = $approval->review((int) $run->id, 11);
        $run = $approval->approve((int) $run->id, 12);
        $run = $approval->publish((int) $run->id, 13);
        $run = $approval->markPaid((int) $run->id, 13, 'DEMO-BANK');

        return $approval->close((int) $run->id, 13);
    }
}
