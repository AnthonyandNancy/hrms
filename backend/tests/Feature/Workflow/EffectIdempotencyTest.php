<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Services\EffectExecutor;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\CountingEffectHandler;
use Tests\Support\ProbeEffectHandler;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

class EffectIdempotencyTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    public function test_same_effect_applied_twice_only_runs_handler_once(): void
    {
        $this->bootWorkflow();
        $handler = new CountingEffectHandler('idem.effect');
        $this->bindEffectHandler($handler);
        $template = $this->createTemplate([], $this->effectDefinition('idem.effect'));
        $case = $this->submittedCase($template);
        $this->decideThroughApi($case->id, 'idem-key-1')->assertSuccessful();

        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();
        $this->assertSame(1, $handler->calls);
        $this->assertSame(EffectStatus::APPLIED, $effect->status);

        $executor = app(EffectExecutor::class);
        $executor->apply($effect->id);
        $executor->apply($effect->id);

        $this->assertSame(1, $handler->calls);
        $this->assertSame(1, $effect->fresh()?->attempts);
        $this->assertSame(1, Effect::query()->count());
    }

    public function test_unique_constraint_rejects_duplicate_effect_sequence(): void
    {
        $this->bootWorkflow();
        $this->bindEffectHandler(new CountingEffectHandler('idem.effect'));
        $template = $this->createTemplate([], $this->effectDefinition('idem.effect'));
        $case = $this->submittedCase($template);
        $this->decideThroughApi($case->id, 'unique-key-1')->assertSuccessful();

        $effect = Effect::query()->firstOrFail();

        $this->expectException(UniqueConstraintViolationException::class);

        Effect::query()->create([
            'case_id' => $effect->case_id,
            'decision_id' => $effect->decision_id,
            'effect_type' => $effect->effect_type,
            'aggregate_type' => $effect->aggregate_type,
            'aggregate_id' => $effect->aggregate_id,
            'effect_seq' => $effect->effect_seq,
            'status' => EffectStatus::SCHEDULED,
            'attempts' => 0,
            'payload_json' => [],
        ]);
    }

    public function test_retry_after_failure_works_and_max_attempts_is_enforced(): void
    {
        $this->bootWorkflow();
        $handler = new ProbeEffectHandler;
        $handler->failuresRemaining = 10;
        $this->bindEffectHandler($handler);
        $template = $this->createTemplate([], $this->probeDefinition());
        $case = $this->submittedCase($template);
        $this->decideThroughApi($case->id, 'max-attempts-key-1')->assertSuccessful();

        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();
        $this->assertSame(EffectStatus::FAILED, $effect->status);
        $this->assertSame(1, $effect->attempts);

        for ($attempt = 2; $attempt <= EffectExecutor::MAX_ATTEMPTS; $attempt++) {
            $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Retry after transient failure.'], ['Idempotency-Key' => "max-retry-{$attempt}"])
                ->assertStatus(202);
        }

        $exhausted = $effect->fresh();
        $this->assertSame(EffectExecutor::MAX_ATTEMPTS, $exhausted->attempts);
        $this->assertSame(true, $exhausted->requires_escalation);
        $this->assertSame(EffectStatus::FAILED, $exhausted->status);

        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'One more retry should be rejected.'], ['Idempotency-Key' => 'max-retry-final'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'EFFECT_RETRY_EXHAUSTED');

        $this->assertSame(EffectExecutor::MAX_ATTEMPTS, $effect->fresh()?->attempts);
    }

    #[DataProvider('effectEntryPoints')]
    public function test_effect_entry_locks_its_case_before_the_current_effect_read(string $entryPoint): void
    {
        $this->bootWorkflow();
        $handler = new CountingEffectHandler('idem.effect');
        $this->bindEffectHandler($handler);
        $case = $this->submittedCase($this->createTemplate([], $this->effectDefinition('idem.effect')));
        $this->decideThroughApi((int) $case->id, 'effect-lock-order-approve')->assertOk();
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();
        if ($entryPoint === 'retry') {
            $effect->forceFill(['status' => EffectStatus::FAILED])->save();
        }
        $reads = [];
        DB::listen(static function (QueryExecuted $query) use (&$reads): void {
            $sql = strtolower($query->sql);
            if (! str_starts_with($sql, 'select')) {
                return;
            }
            if (str_contains($sql, 'from "cases"')) {
                $reads[] = 'case';
            } elseif (str_contains($sql, 'from "effects"')) {
                $reads[] = 'effect';
            }
        });
        try {
            $executor = app(EffectExecutor::class);
            match ($entryPoint) {
                'apply' => $executor->apply((int) $effect->id),
                'reverse' => $executor->reverse((int) $effect->id, 'Synthetic reversal.', '2026-11-23'),
                'retry' => $executor->retry((int) $effect->id, $this->principalResolver->resolve()),
                default => throw new \LogicException('Unknown effect entry point.'),
            };
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }
        self::assertSame(['effect', 'case', 'effect'], array_slice($reads, 0, 3));
        self::assertSame($case->id, $effect->refresh()->case_id);
        self::assertSame($entryPoint === 'reverse' ? EffectStatus::REVERSED : EffectStatus::APPLIED, $effect->status);
    }

    /** @return array<string, array{string}> */
    public static function effectEntryPoints(): array
    {
        return ['apply' => ['apply'], 'reverse' => ['reverse'], 'retry' => ['retry']];
    }

    private function submittedCase(\App\Modules\Workflow\Models\WorkflowTemplate $template): CaseModel
    {
        return $this->submittedCaseForIndependentApprover($template);
    }

    /**
     * @return array<string, mixed>
     */
    private function effectDefinition(string $type): array
    {
        return [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                ['type' => $type, 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id'],
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function probeDefinition(): array
    {
        return [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                ['type' => 'probe.local', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id'],
            ],
        ];
    }

    private function bindEffectHandler(\App\Modules\Workflow\Contracts\EffectHandler $handler, string $type = 'idem.effect'): void
    {
        $this->app->instance(\App\Modules\Workflow\Domain\EffectRegistry::class, new \App\Modules\Workflow\Domain\EffectRegistry(
            [$handler],
            [$handler->supports('probe.local') ? 'probe.local' : $type],
        ));
    }
}
