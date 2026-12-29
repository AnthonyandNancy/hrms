<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Contracts\EmployeeChangeApprovalPort;
use App\Modules\People\Models\EmployeeChangeRequest;
use App\Modules\People\Models\EmployeeEducation;
use App\Modules\People\Services\EmployeeChangeRequestProjectionService;
use App\Modules\People\Services\EmployeeChangeWorkflowService;
use App\Modules\People\Services\EmployeeProfileChangeEffectHandler;
use App\Modules\People\Services\EmployeeProfileService;
use App\Modules\Workflow\Contracts\ActorDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\DomainEffectResult;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Services\DomainEffectHandlerAdapter;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\FakeActorDirectory;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\FakeAssigneeEligibility;
use Tests\Support\FakeWorkflowPrincipalResolver;
use Tests\Support\PeopleTestCase;

final class EmployeeChangeRequestProjectionTest extends PeopleTestCase
{
    private FakeWorkflowPrincipalResolver $workflowPrincipals;

    protected function setUp(): void
    {
        parent::setUp();
        $this->workflowPrincipals = new FakeWorkflowPrincipalResolver;
        $this->app->instance(WorkflowPrincipalResolver::class, $this->workflowPrincipals);
        $directory = new FakeAssigneeDirectory;
        $directory->roleUsers['HR_ADMIN'] = [20];
        $this->app->instance(AssigneeDirectory::class, $directory);
        $this->app->instance(AssigneeEligibility::class, new FakeAssigneeEligibility);
        $this->app->instance(ActorDirectory::class, new FakeActorDirectory);
        $this->actor(10);
    }

    public function test_final_decision_uses_append_id_across_return_and_actor_local_sequences(): void
    {
        [$request, $recordId] = $this->submittedChange(true);
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'RETURN', '2026-11-23T01:30:00Z');
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.decided_by', null)->assertJsonPath('data.items.0.decided_at', null);
        $this->actor(10);
        $this->postJson("/v1/cases/{$caseId}/submit", [], ['Idempotency-Key' => 'synthetic-resubmit'])->assertOk();
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', 'IN_APPROVAL')->assertJsonPath('data.items.0.decision_id', null)
            ->assertJsonPath('data.items.0.decided_by', null)->assertJsonPath('data.items.0.decided_at', null);
        $this->decision($caseId, 30, 'APPROVE', '2026-11-23T03:00:00Z');
        $decisions = Decision::query()->where('case_id', $caseId)->orderBy('id')->get();
        $this->assertSame([1, 2, 1], $decisions->pluck('decision_seq')->all());
        $this->assertSame([20, 20, 30], $decisions->pluck('actor_user_id')->all());
        $final = $decisions->last();
        $this->assertNotNull($final);
        $effect = Effect::query()->where('case_id', $caseId)->sole();
        $this->assertSame((int) $final->id, (int) $effect->decision_id);
        $snapshot = app(CaseCommandPort::class)->resultsById([$caseId], 'employment')[$caseId];
        $this->assertSame((int) $final->id, $snapshot['decision_id']);
        $this->assertSame(30, $snapshot['decided_by']);
        $this->assertSame('2026-11-23T03:00:00Z', $snapshot['decided_at']);
        $this->assertSame('APPLIED', $snapshot['effect_status']);
        $this->assertNull($snapshot['projection_issue']);
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.decision_id', (int) $final->id)->assertJsonPath('data.items.0.decided_by', 30)
            ->assertJsonPath('data.items.0.decided_at', '2026-11-23T03:00:00Z')->assertJsonPath('data.items.0.effect_status', 'APPLIED');
        $this->assertDatabaseHas('employee_change_requests', ['id' => $request->id, 'status' => 'APPROVED',
            'effect_status' => 'APPLIED', 'decided_by' => 30, 'decided_at' => '2026-11-23 03:00:00']);
        $this->assertDatabaseHas('audit_events', ['action' => 'people.employee.change.applied', 'actor_user_id' => 30]);
        $this->assertNotNull(EmployeeEducation::query()->findOrFail($recordId)->getAttribute('superseded_at'));
    }

    public function test_live_failed_effect_is_read_only_and_sync_persists_approval_separately(): void
    {
        [$request, $recordId] = $this->submittedChange();
        app(EmployeeProfileService::class)->retire('education', (int) $request->getAttribute('employment_id'), $recordId,
            'Synthetic retirement after submission', '2026-11-23', 10);
        $this->decision((int) $request->getAttribute('case_id'), 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $effect = Effect::query()->where('case_id', $request->getAttribute('case_id'))->sole();
        $this->assertSame('FAILED', $effect->status->value);
        $this->assertSame('CHANGE_TARGET_UNAVAILABLE', $effect->failure_reason);
        $this->assertSame('SUBMITTED', $request->refresh()->getAttribute('status'));
        $before = $this->businessCounts();
        DB::connection()->enableQueryLog();
        DB::connection()->flushQueryLog();
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', 'APPROVED')->assertJsonPath('data.items.0.effect_status', 'FAILED')
            ->assertJsonPath('data.items.0.effect_failure_reason', 'CHANGE_TARGET_UNAVAILABLE')
            ->assertJsonPath('data.items.0.effect_attempts', 1)->assertJsonPath('data.items.0.effect_requires_escalation', false)
            ->assertJsonPath('data.items.0.decided_by', 20)->assertJsonPath('data.items.0.decided_at', '2026-11-23T02:00:00Z')
            ->assertJsonPath('data.items.0.projection_issue', null);
        foreach (DB::connection()->getQueryLog() as $query) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(insert|update|delete|replace)\b/i', $query['query']);
        }
        DB::connection()->disableQueryLog();
        $this->assertSame($before, $this->businessCounts());
        $this->assertSame('SUBMITTED', $request->refresh()->getAttribute('status'));
        $service = app(EmployeeChangeRequestProjectionService::class);
        $this->assertSame(['scanned' => 1, 'changed' => 1, 'missing' => 0, 'conflicts' => 0], $service->synchronize());
        $this->assertDatabaseHas('employee_change_requests', ['id' => $request->id, 'status' => 'APPROVED',
            'effect_status' => 'FAILED', 'decided_by' => 20]);
        $this->assertDatabaseHas('employee_educations', ['id' => $recordId, 'retirement_effective_on' => '2026-11-23', 'superseded_at' => null]);
        $afterSync = $this->businessCounts();
        $this->assertSame(['scanned' => 1, 'changed' => 0, 'missing' => 0, 'conflicts' => 0], $service->synchronize());
        $this->assertSame($afterSync, $this->businessCounts());
    }

    /** @return iterable<string, array{string}> */
    public static function terminalOutcomes(): iterable
    {
        yield 'reject' => ['REJECTED'];
        yield 'withdraw' => ['WITHDRAWN'];
    }

    #[DataProvider('terminalOutcomes')]
    public function test_rejection_and_withdrawal_converge_without_fabricated_decisions(string $outcome): void
    {
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        if ($outcome === 'REJECTED') {
            $this->decision($caseId, 20, 'REJECT', '2026-11-23T02:00:00Z');
        } else {
            $this->actor(10);
            $this->postJson("/v1/cases/{$caseId}/withdraw", ['comment' => 'Synthetic requester withdrawal'],
                ['Idempotency-Key' => 'synthetic-withdraw'])->assertOk();
        }
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', $outcome)->assertJsonPath('data.items.0.effect_status', 'NONE')
            ->assertJsonPath('data.items.0.decided_by', $outcome === 'REJECTED' ? 20 : null)
            ->assertJsonPath('data.items.0.decided_at', $outcome === 'REJECTED' ? '2026-11-23T02:00:00Z' : null);
        $this->artisan('people:sync-employee-change-requests')->assertExitCode(0);
        $this->assertSame($outcome, $request->refresh()->getAttribute('status'));
        $this->assertSame($outcome === 'REJECTED' ? 1 : 0, Decision::query()->where('case_id', $caseId)->count());
        $this->assertDatabaseCount('employee_educations', 1);
    }

    public function test_retry_uses_the_real_decision_not_the_retry_actor_or_time(): void
    {
        $flaky = $this->failOnceEffectHandler();
        $this->app->instance(EffectRegistry::class, new EffectRegistry(
            [new DomainEffectHandlerAdapter($flaky)], [EmployeeProfileChangeEffectHandler::EFFECT_TYPE]));
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        app(EmployeeChangeRequestProjectionService::class)->synchronize();
        $this->assertSame('FAILED', $request->refresh()->getAttribute('effect_status'));
        $effect = Effect::query()->where('case_id', $caseId)->sole();
        $this->actor(40);
        $this->clock->set('2026-11-24T05:00:00Z');
        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Synthetic authorized retry'],
            ['Idempotency-Key' => 'synthetic-effect-retry'])->assertOk();
        $this->assertDatabaseHas('employee_change_requests', ['id' => $request->id, 'status' => 'APPROVED',
            'effect_status' => 'APPLIED', 'decided_by' => 20, 'decided_at' => '2026-11-23 02:00:00']);
        $this->assertDatabaseHas('audit_events', ['action' => 'people.employee.change.applied', 'actor_user_id' => 20]);
        $this->assertSame(2, $effect->refresh()->attempts);
        $this->assertDatabaseCount('employee_educations', 2);
        $before = $this->businessCounts();
        $this->artisan('people:sync-employee-change-requests', ['--all' => true])->assertExitCode(0);
        $this->assertSame($before, $this->businessCounts());
    }

    public function test_five_failed_attempts_escalate_without_reviving_a_retired_target(): void
    {
        [$request, $recordId] = $this->submittedChange();
        app(EmployeeProfileService::class)->retire('education', (int) $request->getAttribute('employment_id'), $recordId,
            'Synthetic permanent retirement', '2026-11-23', 10);
        $this->decision((int) $request->getAttribute('case_id'), 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $effect = Effect::query()->where('case_id', $request->getAttribute('case_id'))->sole();
        $this->actor(40);
        for ($attempt = 2; $attempt <= 5; $attempt++) {
            $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Synthetic retry verification'],
                ['Idempotency-Key' => 'synthetic-budget-'.$attempt])->assertStatus(202);
        }
        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Synthetic exhausted retry'],
            ['Idempotency-Key' => 'synthetic-budget-exhausted'])->assertStatus(409);
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', 'APPROVED')->assertJsonPath('data.items.0.effect_status', 'FAILED')
            ->assertJsonPath('data.items.0.effect_attempts', 5)->assertJsonPath('data.items.0.effect_requires_escalation', true);
        $this->assertSame(5, $effect->refresh()->attempts);
        $this->assertSame('CHANGE_TARGET_UNAVAILABLE', $effect->failure_reason);
        $this->assertDatabaseCount('employee_educations', 1);
        $this->assertDatabaseCount('decisions', 1);
    }

    public function test_missing_case_preserves_legacy_history_and_is_reported(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'SYNTHETIC-LEGACY-MISSING');
        $request = EmployeeChangeRequest::query()->create(['employment_id' => $employment->id, 'requested_by' => 10,
            'status' => 'APPROVED', 'case_id' => 900001, 'reason' => 'Synthetic historic correction', 'diff_json' => [],
            'decided_by' => 42, 'decided_at' => '2026-11-21 02:00:00']);
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', 'APPROVED')->assertJsonPath('data.items.0.decided_by', 42)
            ->assertJsonPath('data.items.0.decided_at', '2026-11-21T02:00:00Z')
            ->assertJsonPath('data.items.0.projection_issue', 'CHANGE_CASE_NOT_FOUND');
        $this->assertSame(['scanned' => 1, 'changed' => 0, 'missing' => 1, 'conflicts' => 0],
            app(EmployeeChangeRequestProjectionService::class)->synchronize(true));
        $this->assertNull($request->refresh()->getAttribute('effect_status'));
        $this->assertSame(42, (int) $request->getAttribute('decided_by'));
    }

    public function test_legacy_approved_null_effect_is_backfilled_without_reapplying(): void
    {
        [$request, $recordId] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $request->refresh()->forceFill(['effect_status' => null, 'decided_by' => 40, 'decided_at' => '2026-11-24 02:00:00'])->save();
        $before = $this->businessCounts();
        $this->artisan('people:sync-employee-change-requests', ['--all' => true])->assertExitCode(0);
        $this->assertDatabaseHas('employee_change_requests', ['id' => $request->id, 'status' => 'APPROVED',
            'effect_status' => 'APPLIED', 'decided_by' => 20, 'decided_at' => '2026-11-23 02:00:00']);
        $replayed = app(EmployeeProfileService::class)->applyApprovedChange((int) $request->getAttribute('employment_id'),
            (int) $request->id, 'education', $recordId, ['major' => 'Synthetic changed major'], 20, $caseId);
        $this->assertTrue($replayed['replayed']);
        $this->assertSame($before, $this->businessCounts());
    }

    public function test_sync_does_not_regress_terminal_approval_or_applied_effect_from_stale_facts(): void
    {
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $pending = app(EmployeeChangeApprovalPort::class)->resultsById([$caseId]);
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $this->mock(EmployeeChangeApprovalPort::class, function ($mock) use ($pending): void {
            $mock->shouldReceive('resultsById')->andReturn($pending);
        });
        $this->assertSame(['scanned' => 1, 'changed' => 0, 'missing' => 0, 'conflicts' => 0],
            app(EmployeeChangeRequestProjectionService::class)->synchronize(true));
        $this->assertSame('APPROVED', $request->refresh()->getAttribute('status'));
        $this->assertSame('APPLIED', $request->getAttribute('effect_status'));
    }

    public function test_stale_failed_effect_cannot_replace_a_successful_retry(): void
    {
        $flaky = $this->failOnceEffectHandler();
        $this->app->instance(EffectRegistry::class, new EffectRegistry(
            [new DomainEffectHandlerAdapter($flaky)], [EmployeeProfileChangeEffectHandler::EFFECT_TYPE]));
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $failed = app(EmployeeChangeApprovalPort::class)->resultsById([$caseId]);
        app(EmployeeChangeRequestProjectionService::class)->synchronize();
        $effect = Effect::query()->where('case_id', $caseId)->sole();
        $this->actor(40);
        $this->clock->set('2026-11-24T05:00:00Z');
        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Synthetic successful retry'],
            ['Idempotency-Key' => 'synthetic-stale-retry'])->assertOk();
        $before = $request->refresh()->getAttributes();
        $this->mock(EmployeeChangeApprovalPort::class, function ($mock) use ($failed): void {
            $mock->shouldReceive('resultsById')->andReturn($failed);
        });
        $projection = app(EmployeeChangeRequestProjectionService::class);
        $this->assertSame(['scanned' => 1, 'changed' => 0, 'missing' => 0, 'conflicts' => 0], $projection->synchronize(true));
        $this->assertSame($before, $request->refresh()->getAttributes());
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.status', 'APPROVED')->assertJsonPath('data.items.0.effect_status', 'APPLIED')
            ->assertJsonPath('data.items.0.effect_failure_reason', null)
            ->assertJsonPath('data.items.0.decided_by', 20)->assertJsonPath('data.items.0.decided_at', '2026-11-23T02:00:00Z');
    }

    public function test_synchronization_reads_batches_of_100_before_taking_people_locks(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'SYNTHETIC-CURSOR');
        for ($index = 1; $index <= 101; $index++) {
            EmployeeChangeRequest::query()->create(['employment_id' => $employment->id, 'requested_by' => 10,
                'case_id' => 900000 + $index, 'status' => 'SUBMITTED', 'diff_json' => [], 'reason' => 'Synthetic pending history']);
        }
        $batches = [];
        $level = DB::transactionLevel();
        $this->mock(EmployeeChangeApprovalPort::class, function ($mock) use (&$batches, $employment, $level): void {
            $mock->shouldReceive('resultsById')->andReturnUsing(function (array $caseIds) use (&$batches, $employment, $level): array {
                $this->assertSame($level, DB::transactionLevel());
                $batches[] = $caseIds;
                $results = [];
                foreach ($caseIds as $id) {
                    $results[$id] = ['case_id' => $id, 'type' => EmployeeChangeWorkflowService::CASE_TYPE,
                        'subject_type' => 'employment', 'subject_id' => (int) $employment->id, 'case_no' => 'SYNTHETIC-PENDING-'.$id,
                        'status' => 'SUBMITTED', 'effect_status' => 'NONE', 'decision_id' => null,
                        'decided_by' => null, 'decided_at' => null, 'effect_failure_reason' => null, 'effect_attempts' => null,
                        'effect_requires_escalation' => null, 'projection_issue' => null];
                }

                return $results;
            });
        });
        $this->assertSame(['scanned' => 101, 'changed' => 101, 'missing' => 0, 'conflicts' => 0],
            app(EmployeeChangeRequestProjectionService::class)->synchronize());
        $this->assertSame([100, 1], array_map('count', $batches));
        $this->assertCount(101, array_unique(array_merge(...$batches)));
        $this->assertDatabaseCount('decisions', 0);
        $this->assertDatabaseCount('effects', 0);
        $this->assertDatabaseCount('employee_educations', 0);
    }

    /** @return iterable<string, array{string}> */
    public static function brokenLinks(): iterable
    {
        foreach (['subject', 'type', 'decision', 'outcome', 'missing_decision', 'link_changed'] as $issue) {
            yield $issue => [$issue];
        }
    }

    #[DataProvider('brokenLinks')]
    public function test_projection_conflicts_preserve_history_and_do_not_starve_valid_rows(string $issue): void
    {
        [$bad] = $this->submittedChange($issue === 'decision');
        $caseId = (int) $bad->getAttribute('case_id');
        if ($issue === 'decision') {
            $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
            $this->decision($caseId, 30, 'APPROVE', '2026-11-23T03:00:00Z');
            Effect::query()->where('case_id', $caseId)->sole()->forceFill([
                'decision_id' => Decision::query()->where('case_id', $caseId)->min('id')])->save();
        } elseif ($issue === 'outcome') {
            $this->decision($caseId, 20, 'REJECT', '2026-11-23T02:00:00Z');
            $bad->forceFill(['status' => 'APPROVED', 'decided_by' => 42, 'decided_at' => '2026-11-21 02:00:00'])->save();
        } else {
            $mutation = match ($issue) {
                'missing_decision' => ['status' => 'APPROVED'],
                'subject' => ['subject_id' => 900002], 'type' => ['type' => 'GENERIC'], default => []
            };
            if ($mutation !== []) {
                CaseModel::query()->findOrFail($caseId)->forceFill($mutation)->save();
            }
        }
        [$good] = $this->submittedChange();
        $goodCaseId = (int) $good->getAttribute('case_id');
        $this->decision($goodCaseId, 20, 'REJECT', '2026-11-23T04:00:00Z');
        $before = $bad->refresh()->getAttributes();
        if ($issue === 'link_changed') {
            $snapshots = app(EmployeeChangeApprovalPort::class)->resultsById([$caseId, $goodCaseId]);
            $this->mock(EmployeeChangeApprovalPort::class, function ($mock) use ($snapshots, $bad): void {
                $mock->shouldReceive('resultsById')->andReturnUsing(function () use ($snapshots, $bad): array {
                    $bad->forceFill(['case_id' => 900003])->save();

                    return $snapshots;
                });
            });
        }
        $this->assertSame(['scanned' => 2, 'changed' => 1, 'missing' => 0, 'conflicts' => 1],
            app(EmployeeChangeRequestProjectionService::class)->synchronize(true));
        $this->assertSame('REJECTED', $good->refresh()->getAttribute('status'));
        if ($issue === 'link_changed') {
            $this->assertSame(900003, (int) $bad->refresh()->getAttribute('case_id'));
        } else {
            $this->assertSame($before, $bad->refresh()->getAttributes());
            $code = match ($issue) {
                'decision' => 'CHANGE_DECISION_MISMATCH',
                'missing_decision' => 'CHANGE_DECISION_MISSING', 'outcome' => 'CHANGE_OUTCOME_CONFLICT',
                default => 'CHANGE_CASE_MISMATCH'
            };
            $this->getJson($this->listPath($bad))->assertOk()->assertJsonPath('data.items.0.projection_issue', $code);
        }
    }

    public function test_batch_result_queries_read_each_workflow_table_once_and_ignore_unrelated_effects(): void
    {
        [$first] = $this->submittedChange();
        [$second] = $this->submittedChange();
        $caseIds = [(int) $first->getAttribute('case_id'), (int) $second->getAttribute('case_id')];
        $this->decision($caseIds[0], 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $this->decision($caseIds[1], 20, 'REJECT', '2026-11-23T03:00:00Z');
        $effect = Effect::query()->where('case_id', $caseIds[0])->sole();
        $noise = $effect->replicate();
        $noise->forceFill(['effect_type' => 'synthetic.unrelated', 'aggregate_id' => 'synthetic-noise', 'attempts' => 99,
            'failure_reason' => 'Synthetic unrelated reason', 'requires_escalation' => true, 'status' => 'FAILED'])->save();
        $reversal = $effect->replicate();
        $reversal->forceFill(['aggregate_id' => 'synthetic-reversal', 'reversal_of_id' => $effect->id, 'attempts' => 88, 'status' => 'FAILED'])->save();
        DB::connection()->enableQueryLog();
        DB::connection()->flushQueryLog();
        $results = app(CaseCommandPort::class)->resultsById([...$caseIds, $caseIds[0]], 'employment');
        $queries = DB::connection()->getQueryLog();
        DB::connection()->disableQueryLog();
        foreach (['cases', 'decisions', 'effects'] as $table) {
            $this->assertCount(1, array_filter($queries, static fn (array $query): bool => preg_match('/from ["\x60]?'.preg_quote($table, '/').'["\x60]?\b/i', $query['query']) === 1));
        }
        $this->assertSame($caseIds, array_keys($results));
        $this->assertSame(1, $results[$caseIds[0]]['effect_attempts']);
        $this->assertFalse($results[$caseIds[0]]['effect_requires_escalation']);
        $this->assertNull($results[$caseIds[0]]['effect_failure_reason']);
        $this->assertNull($results[$caseIds[1]]['effect_attempts']);
    }

    public function test_effect_handler_rejects_a_snapshot_with_a_different_case_identity(): void
    {
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $snapshot = app(CaseCommandPort::class)->resultsById([$caseId], 'employment');
        $snapshot[$caseId]['case_id'] = $caseId + 900000;
        $this->mock(CaseCommandPort::class, function ($mock) use ($snapshot): void {
            $mock->shouldReceive('resultsById')->once()->with(array_keys($snapshot), 'employment')->andReturn($snapshot);
        });
        $effect = Effect::query()->where('case_id', $caseId)->sole();
        $command = new DomainEffectCommand((int) $effect->id, $caseId, (int) $effect->decision_id,
            EmployeeProfileChangeEffectHandler::EFFECT_TYPE, 'employee_change_request', (string) $caseId,
            (int) $effect->effect_seq, (array) $effect->payload_json, 'APPROVE');
        $before = $this->businessCounts();
        try {
            app(EmployeeProfileChangeEffectHandler::class)->apply($command);
            $this->fail('A mismatched snapshot must not apply a profile change.');
        } catch (\App\Shared\Exceptions\ConflictException $exception) {
            $this->assertSame('CHANGE_CASE_MISMATCH', $exception->details()['reason']);
        }
        $this->assertSame($before, $this->businessCounts());
    }

    public function test_effect_handler_rejects_a_projection_issue_without_changing_the_profile(): void
    {
        [$request] = $this->submittedChange();
        $caseId = (int) $request->getAttribute('case_id');
        $this->decision($caseId, 20, 'APPROVE', '2026-11-23T02:00:00Z');
        $effect = Effect::query()->where('case_id', $caseId)->sole();
        $effect->forceFill(['decision_id' => null])->save();
        $before = $this->businessCounts();
        try {
            app(EmployeeProfileChangeEffectHandler::class)->apply(new DomainEffectCommand(
                (int) $effect->id, $caseId, null, EmployeeProfileChangeEffectHandler::EFFECT_TYPE,
                'employee_change_request', (string) $caseId, (int) $effect->effect_seq, (array) $effect->payload_json, 'APPROVE'));
            $this->fail('A projection issue must not apply a profile change.');
        } catch (\App\Shared\Exceptions\ConflictException $exception) {
            $this->assertSame('CHANGE_DECISION_MISMATCH', $exception->details()['reason']);
        }
        $this->assertSame($before, $this->businessCounts());
    }

    public function test_decoration_preserves_omitted_and_masked_fields_and_distinguishes_explicit_nulls(): void
    {
        [$request] = $this->submittedChange();
        $item = app(EmployeeProfileService::class)->readChangeRequest((int) $request->getAttribute('employment_id'), (int) $request->id);
        unset($item['effect_status'], $item['decided_by'], $item['effect_attempts']);
        $item['decided_at'] = ['display' => null, 'masked' => true];
        $item['projection_issue'] = ['display' => null, 'masked' => true];
        $decorated = app(EmployeeChangeRequestProjectionService::class)->decorate([$item])[0];
        $this->assertArrayNotHasKey('effect_status', $decorated);
        $this->assertArrayNotHasKey('decided_by', $decorated);
        $this->assertArrayNotHasKey('effect_attempts', $decorated);
        $this->assertSame(['display' => null, 'masked' => true], $decorated['decided_at']);
        $this->assertSame(['display' => null, 'masked' => true], $decorated['projection_issue']);
        $this->getJson($this->listPath($request))->assertOk()
            ->assertJsonPath('data.items.0.decision_id', null)->assertJsonPath('data.items.0.decided_by', null)
            ->assertJsonPath('data.items.0.decided_at', null)->assertJsonPath('data.items.0.effect_attempts', null)
            ->assertJsonPath('data.items.0.projection_issue', null);
    }

    private function failOnceEffectHandler(): DomainEffectHandler
    {
        return new class(app(EmployeeProfileChangeEffectHandler::class)) implements DomainEffectHandler
        {
            private bool $first = true;

            public function __construct(private readonly DomainEffectHandler $real) {}

            public function supports(string $effectType): bool
            {
                return $this->real->supports($effectType);
            }

            public function apply(DomainEffectCommand $command): DomainEffectResult
            {
                if ($this->first) {
                    $this->first = false;
                    throw new \RuntimeException('Synthetic temporary execution failure');
                }

                return $this->real->apply($command);
            }

            public function reverse(DomainEffectCommand $command): DomainEffectResult
            {
                return $this->real->reverse($command);
            }
        };
    }

    /** @return array{EmployeeChangeRequest, int} */
    private function submittedChange(bool $twoNodes = false): array
    {
        $this->actor(10);
        if (! $twoNodes) {
            app(WorkflowCaseGateway::class)->ensureTemplate(EmployeeChangeWorkflowService::TEMPLATE_CODE, 'Synthetic independent approval', [
                'nodes' => [
                    ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                    ['key' => 'hr_review', 'name' => 'Independent review', 'type' => 'APPROVAL', 'sequence' => 2,
                        'assignee_rule' => ['type' => 'USER', 'user_id' => 20], 'required_count' => 1],
                    ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 3],
                ],
                'effects' => [['type' => EmployeeProfileChangeEffectHandler::EFFECT_TYPE, 'execution' => 'LOCAL',
                    'aggregate_type' => 'employee_change_request', 'aggregate_id_field' => 'case_id']],
            ]);
        } else {
            app(WorkflowCaseGateway::class)->ensureTemplate(EmployeeChangeWorkflowService::TEMPLATE_CODE, 'Synthetic two-person approval', [
                'nodes' => [['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                    ['key' => 'hr_review', 'name' => 'A review', 'type' => 'APPROVAL', 'sequence' => 2,
                        'assignee_rule' => ['type' => 'USER', 'user_id' => 20], 'required_count' => 1],
                    ['key' => 'final_review', 'name' => 'B review', 'type' => 'APPROVAL', 'sequence' => 3,
                        'assignee_rule' => ['type' => 'USER', 'user_id' => 30], 'required_count' => 1],
                    ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 4]],
                'effects' => [['type' => EmployeeProfileChangeEffectHandler::EFFECT_TYPE, 'execution' => 'LOCAL',
                    'aggregate_type' => 'employee_change_request', 'aggregate_id_field' => 'case_id']],
            ]);
        }
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'SYNTHETIC-PROJECTION-'.EmployeeChangeRequest::query()->count());
        $scenario->assignment($employment, $scenario->orgUnit('SYNTHETIC-PROJECTION-ORG-'.(int) $employment->id));
        $record = app(EmployeeProfileService::class)->open('education', (int) $employment->id,
            ['school' => 'Synthetic school', 'degree' => 'BACHELOR', 'major' => 'Synthetic old major', 'start_date' => '2010-09-01'], 10);
        $base = "/v1/employees/{$employment->id}/change_requests";
        $id = (int) $this->postJson($base, ['reason' => 'Synthetic profile correction',
            'diff' => ['resource' => 'education', 'record_id' => $record['id'], 'changes' => ['major' => 'Synthetic changed major']]],
            ['Idempotency-Key' => 'synthetic-projection-create-'.(int) $employment->id])->assertCreated()->json('data.id');
        $this->postJson("{$base}/{$id}/submit", [], ['Idempotency-Key' => 'synthetic-projection-submit-'.$id])->assertOk();

        return [EmployeeChangeRequest::query()->findOrFail($id), (int) $record['id']];
    }

    private function actor(int $userId): void
    {
        $this->actAs($userId);
        $this->workflowPrincipals->setPrincipal(new WorkflowPrincipal($userId, null, 1, false, [], [
            'workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'workflow.case.admin', 'workflow.effect.retry']));
    }

    private function decision(int $caseId, int $actorId, string $action, string $at): void
    {
        $this->actor($actorId);
        $this->clock->set($at);
        $this->postJson("/v1/cases/{$caseId}/decisions", ['action' => $action, 'comment' => 'Synthetic '.$action],
            ['Idempotency-Key' => 'synthetic-decision-'.$caseId.'-'.$actorId.'-'.$action])->assertOk();
    }

    private function listPath(EmployeeChangeRequest $request): string
    {
        return '/v1/employees/'.$request->getAttribute('employment_id').'/change_requests';
    }

    /** @return array<string, int> */
    private function businessCounts(): array
    {
        return ['profiles' => EmployeeEducation::query()->count(), 'decisions' => Decision::query()->count(),
            'effects' => Effect::query()->count(), 'audits' => \App\Modules\Platform\Models\AuditEvent::query()->count()];
    }
}
