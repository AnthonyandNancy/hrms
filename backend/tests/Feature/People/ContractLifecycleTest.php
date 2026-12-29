<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Models\ContractTemplate;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\BusinessDate;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\PeopleTestCase;

final class ContractLifecycleTest extends PeopleTestCase
{
    public function test_pending_activation_rejects_a_missing_activation_fact_without_repairing_history(): void
    {
        $contract = $this->draftContract('ACT-MISSING');
        $contract->forceFill(['status' => 'PENDING_EFFECTIVE'])->save();
        $contractBefore = $contract->getAttributes();
        $historyBefore = app(EmploymentContractVersionLedger::class)->history($contract->id);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'activate-missing-fact'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_ACTIVATION_HISTORY_INVALID');

        $this->assertSame($contractBefore, $contract->refresh()->getAttributes());
        $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($contract->id));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    /** @param array<string, mixed> $snapshot */
    #[DataProvider('malformedActivationSnapshots')]
    public function test_pending_activation_rejects_malformed_snapshot_facts_without_writing(array $snapshot): void
    {
        $contract = $this->draftContract('ACT-MALFORMED');
        $contract->forceFill(['status' => 'PENDING_EFFECTIVE'])->save();
        $ledger = app(EmploymentContractVersionLedger::class);
        $ledger->append(
            contractId: $contract->id,
            employmentId: $contract->employment_id,
            changeType: 'ACTIVATION',
            effectiveFrom: '2026-12-01',
            effectiveTo: BusinessDate::OPEN_END,
            reason: 'Synthetic malformed historical fact',
            snapshot: $snapshot,
            actorUserId: 10,
        );
        $contractBefore = $contract->getAttributes();
        $historyBefore = $ledger->history($contract->id);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'activate-malformed-fact'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_ACTIVATION_HISTORY_INVALID');

        $this->assertSame($contractBefore, $contract->refresh()->getAttributes());
        $this->assertSame($historyBefore, $ledger->history($contract->id));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function malformedActivationSnapshots(): array
    {
        $terms = ['agreed_salary_cents' => null, 'agreed_currency' => null];
        $period = ['start_date' => '2026-12-01', 'end_date' => null];

        return [
            'empty snapshot' => [[]],
            'missing after' => [$terms],
            'non-array after' => [['after' => 'invalid', ...$terms]],
            'missing nullable salary' => [['after' => $period, 'agreed_currency' => null]],
            'missing nullable currency' => [['after' => $period, 'agreed_salary_cents' => null]],
            'missing open-ended date' => [['after' => ['start_date' => '2026-12-01'], ...$terms]],
        ];
    }

    /** @param array<string, string|null> $changes */
    #[DataProvider('changedActivationPeriods')]
    public function test_pending_activation_rejects_changed_contract_periods_without_rewriting_facts(array $changes): void
    {
        $contract = $this->draftContract('ACT-PERIOD');
        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'activate-period-first'])->assertOk();
        $contract->refresh()->forceFill($changes)->save();
        $contractBefore = $contract->getAttributes();
        $historyBefore = app(EmploymentContractVersionLedger::class)->history($contract->id);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => (string) $contract->start_date,
        ], ['Idempotency-Key' => 'activate-period-retry'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_ACTIVATION_INTENT_MISMATCH');

        $this->assertSame($contractBefore, $contract->refresh()->getAttributes());
        $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($contract->id));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    /** @return array<string, array{array<string, string|null>}> */
    public static function changedActivationPeriods(): array
    {
        return [
            'different start' => [['start_date' => '2026-12-02']],
            'different end' => [['end_date' => '2027-12-31']],
        ];
    }

    public function test_contract_can_be_amended_and_terminated_without_overwriting_history(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('CONTRACT-ORG');
        $employment = $scenario->employment($scenario->person(), 'CON-0001');
        $scenario->assignment($employment, $org);

        $contract = $this->contract($employment->id, 'C-0001');

        $amended = $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", [
            'effective_date' => '2026-06-01',
            'reason' => 'Synthetic amendment',
            'changes' => ['end_date' => '2027-12-31'],
        ], ['Idempotency-Key' => 'amend-1'])->assertCreated()
            ->assertJsonPath('data.contract.status', 'ACTIVE')
            ->assertJsonPath('data.contract.end_date', '2027-12-31')
            ->assertJsonPath('data.version.change_type', 'AMENDMENT');

        $amendmentId = (int) $amended->json('data.version.id');

        $this->postJson("/v1/employment-contracts/{$contract->id}/terminate", [
            'effective_date' => '2026-09-30',
            'reason' => 'Synthetic termination',
        ], ['Idempotency-Key' => 'term-1'])->assertOk()
            ->assertJsonPath('data.contract.status', 'TERMINATED')
            ->assertJsonPath('data.contract.terminated_on', '2026-09-30')
            ->assertJsonPath('data.version.change_type', 'TERMINATION');

        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $contract->id,
            'change_type' => 'AMENDMENT',
            'effective_from' => '2026-06-01',
        ]);
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $contract->id,
            'change_type' => 'TERMINATION',
            'effective_from' => '2026-09-30',
        ]);
        $this->assertSame(2, EmploymentContractVersion::query()->where('contract_id', $contract->id)->count());
        $this->assertSame('AMENDMENT', EmploymentContractVersion::query()->whereKey($amendmentId)->value('change_type'));
        $this->assertSame('TERMINATED', $contract->refresh()->status);
        $this->assertSame('2026-09-30', (string) $contract->terminated_on);
        $this->assertSame('2026-09-30', (string) $contract->end_date);
    }

    public function test_ledger_and_amendment_history_use_the_projection_envelope(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'LEDGER-0001');
        $scenario->assignment($employment, $scenario->orgUnit('LEDGER-ORG'));
        $contract = $this->contract($employment->id, 'LEDGER-C-1');

        $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", [
            'effective_date' => '2026-06-01',
            'reason' => 'Synthetic ledger amendment',
            'changes' => ['terms_summary' => 'Updated synthetic terms'],
        ], ['Idempotency-Key' => 'ledger-amend-1'])->assertCreated();

        $this->getJson('/v1/employments/contracts?page=1&page_size=20&as_of=2026-11-25')
            ->assertOk()
            ->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 20)
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.as_of', '2026-11-25')
            ->assertJsonPath('data.freshness', 'LIVE')
            ->assertJsonPath('data.partial', false)
            ->assertJsonPath('data.items.0.id', $contract->id)
            ->assertJsonStructure(['data' => [
                'items', 'page', 'page_size', 'total', 'as_of', 'freshness', 'source_hash', 'partial', 'partial_reason', 'drilldown',
            ]]);

        $this->getJson("/v1/employment-contracts/{$contract->id}/amendments")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.change_type', 'AMENDMENT')
            ->assertJsonPath('data.freshness', 'LIVE');
    }

    public function test_contract_mutations_are_idempotent_and_require_a_key(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'IDEM-CON');
        $contract = $this->contract($employment->id, 'IDEM-C-1');

        $payload = [
            'effective_date' => '2026-06-01',
            'reason' => 'Synthetic idempotent amendment',
            'changes' => ['terms_summary' => 'Version one'],
        ];

        $first = $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", $payload, [
            'Idempotency-Key' => 'contract-amend-idem',
        ])->assertCreated();

        $replay = $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", $payload, [
            'Idempotency-Key' => 'contract-amend-idem',
        ])->assertOk();

        $replay->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($first->json('data.version.id'), $replay->json('data.version.id'));
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', $contract->id)->count());

        $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", [
            ...$payload,
            'reason' => 'Different synthetic payload',
        ], ['Idempotency-Key' => 'contract-amend-idem'])->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", $payload)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');
    }

    public function test_contract_templates_are_versioned_and_publish_supersedes_the_previous_version(): void
    {
        $first = $this->postJson('/v1/contract-templates', [
            'code' => 'CN-FIXED',
            'name' => 'Synthetic fixed-term template',
            'body' => 'Synthetic body version 1',
        ], ['Idempotency-Key' => 'template-create-1'])->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.version', 1);

        $firstId = (int) $first->json('data.id');

        $second = $this->postJson('/v1/contract-templates', [
            'code' => 'CN-FIXED',
            'name' => 'Synthetic fixed-term template v2',
            'body' => 'Synthetic body version 2',
        ], ['Idempotency-Key' => 'template-create-2'])->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.version', 2);

        $secondId = (int) $second->json('data.id');

        $firstPublished = $this->postJson("/v1/contract-templates/{$firstId}/publish", [], ['Idempotency-Key' => 'template-publish-1'])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');

        $this->actAs(userId: 73);
        $requestId = 'template-publish-v2-request';
        $this->postJson("/v1/contract-templates/{$secondId}/publish", [], [
            'Idempotency-Key' => 'template-publish-2',
            'X-Request-Id' => $requestId,
        ])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED')
            ->assertHeader('X-Request-Id', $requestId);

        $this->assertDatabaseHas('contract_templates', ['id' => $firstId, 'status' => 'ARCHIVED']);
        $this->assertDatabaseHas('contract_templates', ['id' => $secondId, 'status' => 'PUBLISHED']);
        $this->assertSame(1, ContractTemplate::query()->where('code', 'CN-FIXED')->where('status', 'PUBLISHED')->count());

        $archiveAudits = AuditEvent::query()->where('action', 'people.contract.template.archived')->get();
        $this->assertCount(1, $archiveAudits);
        $archiveAudit = $archiveAudits->sole();
        $this->assertSame(73, (int) $archiveAudit->actor_user_id);
        $this->assertSame('USER', $archiveAudit->actor_type);
        $this->assertSame($requestId, $archiveAudit->request_id);
        $this->assertSame('contract_template', $archiveAudit->aggregate_type);
        $this->assertSame((string) $firstId, (string) $archiveAudit->aggregate_id);
        $this->assertSame($firstPublished->json('data'), $archiveAudit->before_json);
        $this->assertSame([...$firstPublished->json('data'), 'status' => 'ARCHIVED'], $archiveAudit->after_json);
        $this->assertSame(['superseded_by_template_id' => $secondId], $archiveAudit->metadata_json);

        $publishAudits = AuditEvent::query()
            ->where('action', 'people.contract.template.published')
            ->where('aggregate_id', (string) $secondId)
            ->get();
        $this->assertCount(1, $publishAudits);
        $publishAudit = $publishAudits->sole();
        $this->assertSame(73, (int) $publishAudit->actor_user_id);
        $this->assertSame($requestId, $publishAudit->request_id);
        $this->assertSame(['code' => 'CN-FIXED', 'version' => 2, 'status' => 'PUBLISHED'], $publishAudit->after_json);
        $this->assertLessThan((int) $publishAudit->id, (int) $archiveAudit->id);
        $this->assertSame(2, AuditEvent::query()->where('action', 'people.contract.template.published')->count());

        $this->getJson('/v1/contract-templates?page=1&page_size=20')
            ->assertOk()
            ->assertJsonPath('data.total', 2)
            ->assertJsonPath('data.items.0.code', 'CN-FIXED')
            ->assertJsonPath('data.freshness', 'LIVE')
            ->assertJsonStructure(['data' => [
                'items', 'page', 'page_size', 'total', 'as_of', 'freshness', 'source_hash', 'partial', 'partial_reason', 'drilldown',
            ]]);
    }

    public function test_template_publish_replay_and_already_published_target_do_not_duplicate_business_audits(): void
    {
        $previous = $this->template('CN-REPLAY', 1, 'PUBLISHED');
        $target = $this->template('CN-REPLAY', 2);
        $first = $this->postJson("/v1/contract-templates/{$target->id}/publish", [], [
            'Idempotency-Key' => 'template-publish-replay',
        ])->assertOk();
        $templatesBefore = ContractTemplate::query()->orderBy('id')->get()->toArray();
        $auditsBefore = AuditEvent::query()->where('aggregate_type', 'contract_template')->orderBy('id')->get()->toArray();

        $replay = $this->postJson("/v1/contract-templates/{$target->id}/publish", [], [
            'Idempotency-Key' => 'template-publish-replay',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($first->json('data'), $replay->json('data'));

        $this->postJson("/v1/contract-templates/{$target->id}/publish", [], [
            'Idempotency-Key' => 'template-publish-new-key',
        ])->assertConflict()->assertJsonPath('data.reason', 'TEMPLATE_NOT_DRAFT');

        $this->assertSame($templatesBefore, ContractTemplate::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore, AuditEvent::query()->where('aggregate_type', 'contract_template')->orderBy('id')->get()->toArray());
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.template.archived')->where('aggregate_id', (string) $previous->id)->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.template.published')->where('aggregate_id', (string) $target->id)->count());
        $this->assertSame(1, ContractTemplate::query()->where('code', 'CN-REPLAY')->where('status', 'PUBLISHED')->count());
    }

    public function test_template_publish_audits_each_archived_version_without_changing_other_templates(): void
    {
        $previousTemplates = [
            $this->template('CN-MULTI', 1, 'PUBLISHED'),
            $this->template('CN-MULTI', 2, 'PUBLISHED'),
        ];
        $untouchedTemplates = [
            $this->template('CN-MULTI', 3, 'ARCHIVED'),
            $this->template('CN-MULTI', 4),
            $this->template('CN-OTHER', 1, 'PUBLISHED'),
        ];
        $untouchedBefore = array_map(static fn (ContractTemplate $template): array => $template->refresh()->getAttributes(), $untouchedTemplates);
        $target = $this->template('CN-MULTI', 5);
        $this->actAs(userId: 74);
        $requestId = 'template-multi-publish-request';

        $this->postJson("/v1/contract-templates/{$target->id}/publish", [], [
            'Idempotency-Key' => 'template-multi-publish',
            'X-Request-Id' => $requestId,
        ])->assertOk()->assertJsonPath('data.status', 'PUBLISHED');

        $archiveAudits = AuditEvent::query()->where('action', 'people.contract.template.archived')->get()->keyBy('aggregate_id');
        $this->assertCount(2, $archiveAudits);
        foreach ($previousTemplates as $previous) {
            $archiveAudit = $archiveAudits->get((string) $previous->id);
            $this->assertInstanceOf(AuditEvent::class, $archiveAudit);
            $this->assertSame(74, (int) $archiveAudit->actor_user_id);
            $this->assertSame($requestId, $archiveAudit->request_id);
            $this->assertSame('contract_template', $archiveAudit->aggregate_type);
            $this->assertSame([
                'id' => (int) $previous->id,
                'code' => 'CN-MULTI',
                'name' => (string) $previous->name,
                'version' => (int) $previous->version,
                'status' => 'PUBLISHED',
                'body' => (string) $previous->body,
                'published_at' => $this->clock->now()->toIso8601ZuluString(),
            ], $archiveAudit->before_json);
            $this->assertSame([...$archiveAudit->before_json, 'status' => 'ARCHIVED'], $archiveAudit->after_json);
            $this->assertSame(['superseded_by_template_id' => (int) $target->id], $archiveAudit->metadata_json);
            $this->assertSame('ARCHIVED', $previous->refresh()->status);
        }

        $this->assertSame($untouchedBefore, array_map(static fn (ContractTemplate $template): array => $template->refresh()->getAttributes(), $untouchedTemplates));
        $this->assertSame(1, ContractTemplate::query()->where('code', 'CN-MULTI')->where('status', 'PUBLISHED')->count());
        $this->assertSame('PUBLISHED', $target->refresh()->status);
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.template.published')->where('aggregate_id', (string) $target->id)->count());
        $this->assertSame(3, AuditEvent::query()->where('aggregate_type', 'contract_template')->count());
    }

    #[DataProvider('templatePublishAuditFailures')]
    public function test_template_publish_audit_failure_rolls_back_the_entire_batch(string $failureAction, int $failureOccurrence): void
    {
        $this->template('CN-ROLLBACK', 1, 'PUBLISHED');
        $this->template('CN-ROLLBACK', 2, 'PUBLISHED');
        $target = $this->template('CN-ROLLBACK', 3);
        $templatesBefore = ContractTemplate::query()->orderBy('id')->get()->toArray();
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();
        $recorder = app(AuditRecorder::class);
        $this->app->instance(AuditRecorder::class, new class($recorder, $failureAction, $failureOccurrence) implements AuditRecorder
        {
            private int $matchingRecords = 0;

            public function __construct(
                private readonly AuditRecorder $inner,
                private readonly string $failureAction,
                private readonly int $failureOccurrence,
            ) {}

            public function record(
                ?int $actorUserId,
                string $action,
                string $aggregateType,
                int|string $aggregateId,
                array $before = [],
                array $after = [],
                array $metadata = [],
            ): void {
                $this->inner->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
                if ($action === $this->failureAction && ++$this->matchingRecords === $this->failureOccurrence) {
                    throw new RuntimeException('Synthetic contract template audit failure');
                }
            }
        });
        $this->withoutExceptionHandling();
        $failure = null;

        try {
            $this->postJson("/v1/contract-templates/{$target->id}/publish", [], [
                'Idempotency-Key' => 'template-publish-audit-failure',
            ]);
        } catch (RuntimeException $exception) {
            $failure = $exception;
        }

        $this->assertInstanceOf(RuntimeException::class, $failure, 'Publishing must fail at the selected contract template audit.');
        $this->assertSame('Synthetic contract template audit failure', $failure->getMessage());
        $this->assertSame($templatesBefore, ContractTemplate::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertSame(2, ContractTemplate::query()->where('code', 'CN-ROLLBACK')->where('status', 'PUBLISHED')->count());
        $this->assertSame('DRAFT', $target->refresh()->status);
        $this->assertNull($target->published_at);
    }

    /** @return array<string, array{string, int}> */
    public static function templatePublishAuditFailures(): array
    {
        return [
            'first archive audit' => ['people.contract.template.archived', 1],
            'second archive audit' => ['people.contract.template.archived', 2],
            'target publish audit' => ['people.contract.template.published', 1],
        ];
    }

    public function test_an_older_draft_cannot_be_published_over_a_newer_published_version(): void
    {
        $first = $this->postJson('/v1/contract-templates', [
            'code' => 'CN-REGRESSION',
            'name' => 'Synthetic regression template v1',
            'body' => 'Synthetic body version 1',
        ], ['Idempotency-Key' => 'template-regress-1'])->assertCreated()->json('data.id');

        $second = $this->postJson('/v1/contract-templates', [
            'code' => 'CN-REGRESSION',
            'name' => 'Synthetic regression template v2',
            'body' => 'Synthetic body version 2',
        ], ['Idempotency-Key' => 'template-regress-2'])->assertCreated()->json('data.id');

        $this->postJson("/v1/contract-templates/{$second}/publish", [], ['Idempotency-Key' => 'template-regress-publish-2'])
            ->assertOk()
            ->assertJsonPath('data.version', 2);
        $templatesBefore = ContractTemplate::query()->orderBy('id')->get()->toArray();
        $auditsBefore = AuditEvent::query()->where('aggregate_type', 'contract_template')->orderBy('id')->get()->toArray();

        $this->postJson("/v1/contract-templates/{$first}/publish", [], ['Idempotency-Key' => 'template-regress-publish-1'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'TEMPLATE_VERSION_REGRESSION');

        $this->assertDatabaseHas('contract_templates', ['id' => $first, 'status' => 'DRAFT']);
        $this->assertDatabaseHas('contract_templates', ['id' => $second, 'status' => 'PUBLISHED']);
        $this->assertSame($templatesBefore, ContractTemplate::query()->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore, AuditEvent::query()->where('aggregate_type', 'contract_template')->orderBy('id')->get()->toArray());

        $third = $this->postJson('/v1/contract-templates', [
            'code' => 'CN-REGRESSION',
            'name' => 'Synthetic regression template v3',
            'body' => 'Synthetic body version 3',
        ], ['Idempotency-Key' => 'template-regress-3'])->assertCreated()->json('data.id');

        $this->postJson("/v1/contract-templates/{$third}/publish", [], ['Idempotency-Key' => 'template-regress-publish-3'])
            ->assertOk()
            ->assertJsonPath('data.version', 3);

        $this->assertDatabaseHas('contract_templates', ['id' => $second, 'status' => 'ARCHIVED']);
        $this->assertDatabaseHas('contract_templates', ['id' => $third, 'status' => 'PUBLISHED']);
    }

    public function test_out_of_scope_contract_mutation_is_not_found_and_unknown_changes_are_rejected(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'SCOPE-CON');
        $contract = $this->contract($employment->id, 'SCOPE-C-1');

        $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", [
            'effective_date' => '2026-06-01',
            'reason' => 'Unsupported change',
            'changes' => ['status' => 'RENEWED'],
        ], ['Idempotency-Key' => 'unsupported-change'])->assertStatus(422);

        $this->actAs(userId: 999);
        $this->authorizer->deniedCapabilities = ['people.contract.terminate'];

        $this->postJson("/v1/employment-contracts/{$contract->id}/terminate", [
            'effective_date' => '2026-09-30',
            'reason' => 'Out-of-scope termination',
        ], ['Idempotency-Key' => 'cross-scope-term'])->assertForbidden();
    }

    private function contract(int $employmentId, string $contractNo): EmploymentContract
    {
        return EmploymentContract::query()->create([
            'employment_id' => $employmentId,
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
    }

    private function template(string $code, int $version, string $status = 'DRAFT'): ContractTemplate
    {
        return ContractTemplate::query()->create([
            'code' => $code,
            'name' => "Synthetic {$code} template v{$version}",
            'version' => $version,
            'status' => $status,
            'body' => "Synthetic body version {$version}",
            'published_at' => $status === 'DRAFT' ? null : $this->clock->now(),
        ]);
    }

    private function draftContract(string $contractNo): EmploymentContract
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'SYN-'.$contractNo);
        $scenario->assignment($employment, $scenario->orgUnit('SYN-ORG-'.$contractNo));
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => $contractNo,
            'contract_type' => 'OPEN_ENDED',
            'start_date' => '2026-12-01',
            'end_date' => null,
            'status' => 'DRAFT',
        ], ['Idempotency-Key' => 'seed-'.$contractNo])->assertCreated();

        return EmploymentContract::query()->whereKey((int) $created->json('data.id'))->firstOrFail();
    }
}
