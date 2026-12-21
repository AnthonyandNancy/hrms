<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\Workflow\Contracts\EffectHandler;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Domain\EffectResult;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use PDOException;
use Tests\Support\ProbeEffectHandler;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;
use Throwable;

class ApprovedNotEffectiveTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();

        $this->bootWorkflow();

        Schema::create('workflow_effect_probe', function ($table): void {
            $table->id();
            $table->unsignedBigInteger('effect_id');
            $table->string('marker');
            $table->timestamp('created_at');
        });

        $handler = new ProbeEffectHandler;
        $handler->failuresRemaining = 1;
        $this->bindEffectHandler($handler);
    }

    public function test_handler_exception_keeps_decision_and_approved_application_status_but_marks_effect_failed(): void
    {
        $template = $this->createTemplate([], [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                ['type' => 'probe.local', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id'],
            ],
        ]);
        $case = $this->submittedCase($template);

        $this->decideThroughApi($case->id, 'effect-fail-key-1')->assertSuccessful();

        $fresh = $case->fresh();
        $this->assertSame('APPROVED', $fresh->status->value);
        $this->assertSame('FAILED', $fresh->effect_status->value);
        $this->assertSame(1, Decision::query()->where('case_id', $case->id)->count());

        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();
        $this->assertSame('FAILED', $effect->status->value);
        $this->assertSame(1, $effect->attempts);
        $this->assertSame(0, DB::table('workflow_effect_probe')->count(), 'Handler writes must be rolled back by the savepoint.');

        $timeline = $this->getJson("/v1/cases/{$case->id}/timeline")->assertOk();
        $timeline->assertJsonPath('data.application.status', 'APPROVED');
        $timeline->assertJsonPath('data.effect.status', 'FAILED');
        $timeline->assertJsonPath('data.effect.effects.0.status', 'FAILED');

        $eventTypes = collect((array) $timeline->json('data.items'))->pluck('event_type')->filter()->all();
        $this->assertContains('case.approved', $eventTypes);
        $this->assertContains('effect.failed', $eventTypes);
    }

    public function test_retry_of_failed_effect_applies_once_and_does_not_duplicate_decision(): void
    {
        $template = $this->createTemplate([], [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [
                ['type' => 'probe.local', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id'],
            ],
        ]);
        $case = $this->submittedCase($template);
        $this->decideThroughApi($case->id, 'effect-retry-key-1', 'APPROVE', ['reason' => 'override'])->assertSuccessful();

        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'Retry after transient handler failure.'], ['Idempotency-Key' => 'retry-key'])
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $freshEffect = $effect->refresh();
        $this->assertSame('APPLIED', $freshEffect->status->value);
        $this->assertSame(2, $freshEffect->attempts);
        $this->assertSame(1, DB::table('workflow_effect_probe')->count());
        $this->assertSame(1, Decision::query()->where('case_id', $case->id)->count());
        $freshCase = $case->refresh();
        $this->assertSame('APPLIED', $freshCase->effect_status->value);

        // Retry after success is a no-op — GET not needed, POST must be safe.
        $this->postJson("/v1/effects/{$effect->id}/retry", ['reason' => 'No-op retry after applied effect.'], ['Idempotency-Key' => 'retry-key-2'])
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertSame(1, DB::table('workflow_effect_probe')->count());
        $freshEffect = $effect->refresh();
        $this->assertSame(2, $freshEffect->attempts);
    }

    public function test_domain_failure_persists_only_whitelisted_reason_and_probation_message(): void
    {
        $privateMessage = 'Synthetic Person synthetic.person@example.invalid FAKE-ID-1024';
        $exception = new ValidationException(
            fields: [
                'effective_date' => [
                    'Probation confirmation exceeds the configured maximum.',
                    $privateMessage,
                ],
                'employee_id' => [$privateMessage],
            ],
            message: 'Invalid request for '.$privateMessage,
            details: [
                'reason' => 'PROBATION_MAX_EXCEEDED',
                'effective_date' => '2026-11-23',
                'employee_id' => 'FAKE-ID-1024',
                'contact' => 'synthetic.person@example.invalid',
            ],
        );
        $case = $this->createCaseWithFailure('failure.probation.max', $exception, 'probation-max-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $expected = 'PROBATION_MAX_EXCEEDED; effective_date: Probation confirmation exceeds the configured maximum.';
        $this->assertSame($expected, $effect->failure_reason);
        $this->assertLessThan(1000, mb_strlen((string) $effect->failure_reason));
        foreach ([$privateMessage, 'FAKE-ID-1024', 'synthetic.person@example.invalid', '2026-11-23'] as $privateValue) {
            $this->assertStringNotContainsString($privateValue, (string) $effect->failure_reason);
        }

        $this->getJson("/v1/cases/{$case->id}")
            ->assertOk()
            ->assertJsonPath('data.effects.0.failure_summary', $expected);

        $failureEvent = CaseEvent::query()
            ->where('case_id', $case->id)
            ->where('event_type', 'effect.failed')
            ->firstOrFail();
        $this->assertSame(
            ['case_id', 'effect_id', 'effect_type', 'status', 'attempts', 'requires_escalation'],
            array_keys($failureEvent->payload_json),
        );
        $eventPayload = json_encode($failureEvent->payload_json, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('PROBATION_MAX_EXCEEDED', $eventPayload);
        $this->assertStringNotContainsString('Probation confirmation exceeds', $eventPayload);
        $this->assertStringNotContainsString($privateMessage, $eventPayload);
        $this->assertSame(0, DB::table('outbox_events')->count());
    }

    public function test_second_whitelisted_probation_message_is_retained_without_malformed_reason_or_values(): void
    {
        $privateMessage = 'synthetic.person@example.invalid FAKE-ID-2096';
        $exception = new ValidationException(
            fields: [
                'effective_date' => ['Probation confirmation must be after the hire date.'],
                'employee_id' => [$privateMessage],
            ],
            message: 'Invalid values: '.$privateMessage,
            details: [
                'reason' => 'BAD REASON '.$privateMessage,
                'hire_date' => '2026-11-23',
                'employee_id' => 'FAKE-ID-2096',
            ],
        );
        $case = $this->createCaseWithFailure('failure.probation.order', $exception, 'probation-order-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $expected = 'effective_date: Probation confirmation must be after the hire date.';
        $this->assertSame($expected, $effect->failure_reason);
        $this->assertStringNotContainsString($privateMessage, (string) $effect->failure_reason);
        $this->assertStringNotContainsString('BAD REASON', (string) $effect->failure_reason);
    }

    public function test_unknown_throwable_message_is_replaced_by_safe_fallback(): void
    {
        $privateMessage = 'Runtime failure for synthetic.person@example.invalid FAKE-ID-3072';
        $case = $this->createCaseWithFailure(
            'failure.runtime',
            new \RuntimeException($privateMessage),
            'runtime-failure-key',
        );
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('Effect execution failed.', $effect->failure_reason);
        $this->assertStringNotContainsString('Runtime failure', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('synthetic.person@example.invalid', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('FAKE-ID-3072', (string) $effect->failure_reason);
    }

    public function test_malformed_domain_failure_data_falls_back_without_breaking_failure_recording(): void
    {
        $privateMessage = 'Malformed detail for synthetic.person@example.invalid FAKE-ID-4096';
        $exception = new ConflictException($privateMessage, [
            'reason' => 'NOT A STABLE CODE',
            'fields' => $privateMessage,
            'employee_id' => 'FAKE-ID-4096',
        ]);
        $case = $this->createCaseWithFailure('failure.malformed', $exception, 'malformed-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('Effect execution failed.', $effect->failure_reason);
        $this->assertStringNotContainsString($privateMessage, (string) $effect->failure_reason);
        $this->assertSame('FAILED', $effect->status->value);
        $this->assertSame(1, $effect->attempts);
    }

    public function test_throwing_domain_details_accessor_does_not_break_failure_recording(): void
    {
        $privateMessage = 'Broken detail accessor for synthetic.person@example.invalid FAKE-ID-5120';
        $exception = new class($privateMessage) extends ConflictException
        {
            public function details(): array
            {
                throw new \RuntimeException('Synthetic broken details.');
            }
        };
        $case = $this->createCaseWithFailure('failure.throwing-details', $exception, 'throwing-details-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('Effect execution failed.', $effect->failure_reason);
        $this->assertSame('FAILED', $effect->status->value);
        $this->assertSame(1, $effect->attempts);
    }

    public function test_frozen_manager_failure_retains_exact_safe_literal_and_reason(): void
    {
        $message = 'The frozen manager assignment must remain a valid manager assignment on the assignment effective date.';
        $privateMessage = 'Synthetic Manager synthetic.manager@example.invalid FAKE-MANAGER-8192';
        $exception = new ValidationException(
            fields: ['manager_assignment_id' => [$message, $privateMessage]],
            message: 'Private manager failure '.$privateMessage,
            details: ['reason' => 'MANAGER_NOT_ACTIVE', 'manager_assignment_id' => 8192],
        );
        $case = $this->createCaseWithFailure('failure.manager.literal', $exception, 'manager-literal-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $expected = 'MANAGER_NOT_ACTIVE; manager_assignment_id: '.$message;
        $this->assertSame($expected, $effect->failure_reason);
        $this->assertStringNotContainsString($privateMessage, (string) $effect->failure_reason);
        $this->assertStringNotContainsString('8192', (string) $effect->failure_reason);
        $this->getJson("/v1/cases/{$case->id}")->assertOk()
            ->assertJsonPath('data.effects.0.failure_summary', $expected);
    }

    public function test_frozen_manager_literal_with_appended_private_text_is_rejected(): void
    {
        $message = 'The frozen manager assignment must remain a valid manager assignment on the assignment effective date.';
        $privateMessage = 'Synthetic Manager synthetic.manager@example.invalid FAKE-MANAGER-9216';
        $exception = new ValidationException(
            fields: ['manager_assignment_id' => [$message.' '.$privateMessage]],
            message: $privateMessage,
            details: ['reason' => 'MANAGER_NOT_ACTIVE', 'manager_assignment_id' => 9216],
        );
        $case = $this->createCaseWithFailure('failure.manager.private', $exception, 'manager-private-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('MANAGER_NOT_ACTIVE', $effect->failure_reason);
        $this->assertStringNotContainsString($message, (string) $effect->failure_reason);
        $this->assertStringNotContainsString($privateMessage, (string) $effect->failure_reason);
        $this->getJson("/v1/cases/{$case->id}")->assertOk()
            ->assertJsonPath('data.effects.0.failure_summary', 'MANAGER_NOT_ACTIVE');
    }

    public function test_safe_domain_reason_survives_without_copying_other_details(): void
    {
        $exception = new ConflictException('Private detail synthetic.person@example.invalid', [
            'reason' => 'EMPLOYMENT_NOT_IN_PROBATION',
            'fields' => [],
            'status' => 'Private employment value',
            'employee_id' => 'FAKE-ID-6144',
        ]);
        $case = $this->createCaseWithFailure('failure.domain-reason', $exception, 'domain-reason-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('EMPLOYMENT_NOT_IN_PROBATION', $effect->failure_reason);
    }

    public function test_terminated_employment_failure_is_persisted_as_a_stable_code(): void
    {
        $exception = new ConflictException('Private terminated employment detail.', [
            'reason' => 'EMPLOYMENT_TERMINATED',
            'employment_id' => 8193,
        ]);
        $case = $this->createCaseWithFailure('failure.terminated-employment', $exception, 'terminated-employment-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('EMPLOYMENT_TERMINATED', $effect->failure_reason);
        $this->assertStringNotContainsString('Private terminated employment detail', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('8193', (string) $effect->failure_reason);
    }

    public function test_known_terms_date_failure_is_persisted_as_a_stable_code(): void
    {
        $exception = new ConflictException('Private terms failure synthetic.person@example.invalid', [
            'reason' => 'TERMS_EFFECTIVE_DATE_NOT_MONOTONIC',
            'effective_from' => '2026-01-01',
            'employee_id' => 'FAKE-ID-8192',
        ]);
        $case = $this->createCaseWithFailure('failure.terms.date', $exception, 'terms-date-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('TERMS_EFFECTIVE_DATE_NOT_MONOTONIC', $effect->failure_reason);
        $this->assertStringNotContainsString('Private terms failure', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('FAKE-ID-8192', (string) $effect->failure_reason);
    }

    public function test_unique_constraint_failure_is_persisted_as_a_stable_sanitized_code(): void
    {
        $privateSql = 'insert into employment_contract_versions (employee_id, email) values (8192, synthetic.person@example.invalid)';
        $exception = new QueryException(
            'sqlite',
            $privateSql,
            [8192, 'synthetic.person@example.invalid'],
            new PDOException('SQLSTATE[23000]: Integrity constraint violation: UNIQUE constraint failed: employment_contract_versions.employment_id, employment_contract_versions.terms_version', 23000),
        );
        $case = $this->createCaseWithFailure('failure.unique', $exception, 'unique-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('EFFECT_UNIQUE_CONSTRAINT_CONFLICT', $effect->failure_reason);
        $this->assertStringNotContainsString('employment_contract_versions', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('synthetic.person@example.invalid', (string) $effect->failure_reason);
        $this->assertStringNotContainsString('8192', (string) $effect->failure_reason);
    }

    public function test_untrusted_fields_and_messages_never_become_failure_text(): void
    {
        $allowedMessage = 'Probation confirmation must be after the hire date.';
        $privateMessage = 'Private text synthetic.person@example.invalid FAKE-ID-7168';
        $exception = new ConflictException($privateMessage, [
            'reason' => str_repeat('A', 65),
            'fields' => [
                'effective_date' => [$allowedMessage.' '.$privateMessage, new \stdClass, ['nested' => $allowedMessage]],
                'hire_date' => $allowedMessage,
                'synthetic.person@example.invalid' => [$allowedMessage],
                'effective_date\\nforged' => [$allowedMessage],
                'payload.effective_date' => [$allowedMessage],
                str_repeat('f', 65) => [$allowedMessage],
                0 => [$allowedMessage],
            ],
        ]);
        $case = $this->createCaseWithFailure('failure.untrusted-fields', $exception, 'untrusted-fields-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('Effect execution failed.', $effect->failure_reason);
    }

    public function test_syntactically_valid_unapproved_reason_is_not_persisted(): void
    {
        $exception = new ConflictException('Private detail synthetic.person@example.invalid', [
            'reason' => 'SYNTHETIC_PERSON_FAKE_ID_7168',
            'fields' => ['effective_date' => ['Probation confirmation must be after the hire date.']],
        ]);
        $case = $this->createCaseWithFailure('failure.unapproved-reason', $exception, 'unapproved-reason-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('effective_date: Probation confirmation must be after the hire date.', $effect->failure_reason);
        $this->assertStringNotContainsString('SYNTHETIC_PERSON_FAKE_ID_7168', (string) $effect->failure_reason);
    }

    public function test_syntactically_valid_unapproved_field_is_not_persisted(): void
    {
        $exception = new ConflictException('Private detail synthetic.person@example.invalid', [
            'reason' => 'PROBATION_MAX_EXCEEDED',
            'fields' => ['synthetic_person_fake_id_7168' => ['Probation confirmation exceeds the configured maximum.']],
        ]);
        $case = $this->createCaseWithFailure('failure.unapproved-field', $exception, 'unapproved-field-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('PROBATION_MAX_EXCEEDED', $effect->failure_reason);
        $this->assertStringNotContainsString('synthetic_person_fake_id_7168', (string) $effect->failure_reason);
    }

    public function test_validation_failure_with_empty_fields_uses_safe_fallback(): void
    {
        $case = $this->createCaseWithFailure(
            'failure.empty-fields',
            new ValidationException([], 'Private request synthetic.person@example.invalid'),
            'empty-fields-key',
        );
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('Effect execution failed.', $effect->failure_reason);
    }

    public function test_failure_reason_is_bounded_below_one_thousand_characters(): void
    {
        $fields = [];
        foreach (range(1, 20) as $index) {
            $fields[str_pad('field_'.$index, 64, '_')] = [
                'Probation confirmation must be after the hire date.',
                'Probation confirmation exceeds the configured maximum.',
            ];
        }
        $exception = new ConflictException('Private oversize detail synthetic.person@example.invalid', [
            'reason' => 'PROBATION_MAX_EXCEEDED',
            'fields' => $fields,
        ]);
        $case = $this->createCaseWithFailure('failure.bounded', $exception, 'bounded-failure-key');
        $effect = Effect::query()->where('case_id', $case->id)->firstOrFail();

        $this->assertSame('PROBATION_MAX_EXCEEDED', $effect->failure_reason);
        $this->assertLessThan(1000, mb_strlen((string) $effect->failure_reason));
        $this->assertStringNotContainsString('synthetic.person@example.invalid', (string) $effect->failure_reason);
        $this->getJson("/v1/cases/{$case->id}")->assertOk()
            ->assertJsonPath('data.effects.0.failure_summary', 'PROBATION_MAX_EXCEEDED');
    }

    private function createCaseWithFailure(string $effectType, Throwable $exception, string $idempotencyKey): CaseModel
    {
        $this->bindFailureHandler($effectType, $exception);
        $template = $this->createTemplate([], [
            'nodes' => $this->singleApprovalDefinition()['nodes'],
            'effects' => [[
                'type' => $effectType,
                'execution' => 'LOCAL',
                'aggregate_type' => 'case',
                'aggregate_id_field' => 'case_id',
            ]],
        ]);
        $case = $this->submittedCase($template);
        $this->decideThroughApi($case->id, $idempotencyKey)->assertSuccessful();

        return $case;
    }

    private function bindFailureHandler(string $effectType, Throwable $exception): void
    {
        $handler = new class($effectType, $exception) implements EffectHandler
        {
            public function __construct(
                private readonly string $effectType,
                private readonly Throwable $exception,
            ) {}

            public function supports(string $effectType): bool
            {
                return $effectType === $this->effectType;
            }

            public function apply(Effect $effect): EffectResult
            {
                throw $this->exception;
            }

            public function reverse(Effect $effect): EffectResult
            {
                return EffectResult::reversed();
            }
        };

        $this->app->instance(EffectRegistry::class, new EffectRegistry([$handler], [$effectType]));
    }

    private function submittedCase(\App\Modules\Workflow\Models\WorkflowTemplate $template): CaseModel
    {
        return $this->submittedCaseForIndependentApprover($template);
    }

    private function bindEffectHandler(ProbeEffectHandler $handler): void
    {
        $this->app->instance(EffectRegistry::class, new EffectRegistry(
            [$handler],
            ['probe.local'],
        ));
    }
}
