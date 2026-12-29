<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Platform\Models\AuditEvent;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class ContractVersionAppendTest extends PeopleTestCase
{
    public function test_pending_activation_with_a_different_key_reuses_the_immutable_version_without_business_writes(): void
    {
        $employment = $this->employment('VER-ACT-IDEM');
        $contract = $this->draftContract($employment, 'VER-ACT-IDEM-C');
        $payload = ['effective_from' => '2026-12-01', 'reason' => 'Synthetic first activation'];
        $first = $this->postJson("/v1/employment-contracts/{$contract->id}/activate", $payload, [
            'Idempotency-Key' => 'version-activate-first',
        ])->assertOk()->assertJsonPath('data.contract.status', 'PENDING_EFFECTIVE');
        $version = $first->json('data.version');
        $contractBefore = $contract->refresh()->getAttributes();
        $historyBefore = EmploymentContractVersion::query()->where('contract_id', $contract->id)->orderBy('id')->get()->toArray();
        $sourceHashBefore = $this->getJson("/v1/employment-contracts/{$contract->id}/amendments?as_of=2026-11-23")
            ->assertOk()->json('data.source_hash');
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->clock->advanceSeconds(60);
        DB::enableQueryLog();
        DB::flushQueryLog();
        $repeat = $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            ...$payload,
            'reason' => 'Synthetic different retry reason',
        ], ['Idempotency-Key' => 'version-activate-new-key'])->assertOk();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $this->assertSame($version, $repeat->json('data.version'));
        $this->assertSame($first->json('data.contract'), $repeat->json('data.contract'));
        $this->assertSame($contractBefore, $contract->refresh()->getAttributes());
        $this->assertSame($historyBefore, EmploymentContractVersion::query()->where('contract_id', $contract->id)->orderBy('id')->get()->toArray());
        $auditsAfter = AuditEvent::query()->orderBy('id')->get()->toArray();
        $this->assertSame($auditsBefore, array_slice($auditsAfter, 0, count($auditsBefore)));
        $this->assertSame(['sensitive_field_access'], array_column(array_slice($auditsAfter, count($auditsBefore)), 'action'));
        foreach ($queries as $query) {
            $this->assertDoesNotMatchRegularExpression(
                '/^(?:insert into|update|delete from).*\b(?:employment_contracts|employment_contract_versions)\b/i',
                $query['query'],
            );
            $this->assertDoesNotMatchRegularExpression('/^(?:update|delete from).*\baudit_events\b/i', $query['query']);
            if (preg_match('/^insert into.*\baudit_events\b/i', $query['query']) === 1) {
                $this->assertContains('sensitive_field_access', $query['bindings']);
            }
        }

        $this->getJson("/v1/employment-contracts/{$contract->id}/amendments?as_of=2026-11-23")
            ->assertOk()->assertJsonPath('data.source_hash', $sourceHashBefore);
        $auditsBeforeReplay = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", $payload, [
            'Idempotency-Key' => 'version-activate-first',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data', $first->json('data'));
        $this->assertSame($auditsBeforeReplay, AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', $contract->id)->where('change_type', 'ACTIVATION')->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.activated')->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.version.appended')->where('after_json->change_type', 'ACTIVATION')->count());
    }

    public function test_pending_activation_advances_only_status_at_the_company_business_date_and_replays_the_original_response(): void
    {
        $employment = $this->employment('VER-ACT-DATE');
        $contract = $this->draftContract($employment, 'VER-ACT-DATE-C');
        $payload = ['effective_from' => '2026-12-01', 'reason' => 'Synthetic scheduled activation'];
        $first = $this->postJson("/v1/employment-contracts/{$contract->id}/activate", $payload, [
            'Idempotency-Key' => 'version-activate-scheduled',
        ])->assertOk()->assertJsonPath('data.contract.status', 'PENDING_EFFECTIVE');
        $version = $first->json('data.version');
        $contractBefore = $contract->refresh()->getAttributes();
        $historyBefore = EmploymentContractVersion::query()->where('contract_id', $contract->id)->orderBy('id')->get()->toArray();
        $sourceHashBefore = $this->getJson("/v1/employment-contracts/{$contract->id}/amendments?as_of=2026-11-23")
            ->assertOk()->json('data.source_hash');

        $this->clock->set('2026-11-30T16:00:00Z');
        $advanced = $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            ...$payload,
            'reason' => 'Synthetic business date advancement',
        ], ['Idempotency-Key' => 'version-activate-business-date'])->assertOk()
            ->assertJsonPath('data.contract.status', 'ACTIVE');

        $this->assertSame($version, $advanced->json('data.version'));
        $this->assertSame('PENDING_EFFECTIVE', $advanced->json('data.version.snapshot.after.status'));
        $this->assertSame($historyBefore, EmploymentContractVersion::query()->where('contract_id', $contract->id)->orderBy('id')->get()->toArray());
        $this->getJson("/v1/employment-contracts/{$contract->id}/amendments?as_of=2026-11-23")
            ->assertOk()->assertJsonPath('data.source_hash', $sourceHashBefore);
        $contractAfter = $contract->refresh()->getAttributes();
        unset($contractBefore['status'], $contractBefore['updated_at'], $contractAfter['status'], $contractAfter['updated_at']);
        $this->assertSame($contractBefore, $contractAfter);
        $advancementAudit = AuditEvent::query()->where('action', 'people.contract.activated')->orderByDesc('id')->firstOrFail();
        $this->assertSame(['status' => 'PENDING_EFFECTIVE'], $advancementAudit->before_json);
        $this->assertSame(['status' => 'ACTIVE'], $advancementAudit->after_json);
        $this->assertSame($version['id'], $advancementAudit->metadata_json['version_id']);
        $this->assertSame(2, AuditEvent::query()->where('action', 'people.contract.activated')->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'people.contract.version.appended')->where('after_json->change_type', 'ACTIVATION')->count());

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", $payload, [
            'Idempotency-Key' => 'version-activate-scheduled',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data', $first->json('data'));
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();
        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", $payload, [
            'Idempotency-Key' => 'version-activate-already-active',
        ])->assertConflict()->assertJsonPath('data.reason', 'CONTRACT_NOT_ACTIVATABLE');
        $this->assertSame($historyBefore, EmploymentContractVersion::query()->where('contract_id', $contract->id)->orderBy('id')->get()->toArray());
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    public function test_pending_activation_uses_the_latest_activation_document_instead_of_the_last_effective_history_row(): void
    {
        $employment = $this->employment('VER-ACT-LATEST');
        $contract = $this->draftContract($employment, 'VER-ACT-LATEST-C');
        $first = $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'version-activate-latest-first'])->assertOk();
        $ledger = app(EmploymentContractVersionLedger::class);
        $latestActivation = $ledger->append(
            contractId: $contract->id,
            employmentId: $employment->id,
            changeType: 'ACTIVATION',
            effectiveFrom: '2026-11-01',
            effectiveTo: '2026-12-31',
            reason: 'Synthetic legacy activation fact',
            snapshot: $first->json('data.version.snapshot'),
            actorUserId: 10,
        );
        $ledger->append(
            contractId: $contract->id,
            employmentId: $employment->id,
            changeType: 'AMENDMENT',
            effectiveFrom: '2026-12-31',
            effectiveTo: '2026-12-31',
            reason: 'Synthetic unrelated later history',
            snapshot: $first->json('data.version.snapshot'),
            actorUserId: 10,
        );
        $this->assertGreaterThan($first->json('data.version.document_version'), $latestActivation['document_version']);
        $contractBefore = $contract->refresh()->getAttributes();
        $historyBefore = $ledger->history($contract->id);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contract->id}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'version-activate-latest-retry'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_ACTIVATION_INTENT_MISMATCH');

        $this->assertSame($contractBefore, $contract->refresh()->getAttributes());
        $this->assertSame($historyBefore, $ledger->history($contract->id));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    public function test_renew_amend_terminate_append_versions_and_replay_does_not_duplicate(): void
    {
        $employment = $this->employment('VER-0001');
        $source = $this->contract($employment, 'VER-1');

        $renew = [
            'contract_no' => 'VER-2',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'signed_on' => '2026-12-15',
            'status' => 'ACTIVE',
            'renewal_of_contract_id' => $source->id,
            'reason' => '合成续签',
        ];

        $renewed = $this->postJson("/v1/employments/{$employment->id}/contracts", $renew, [
            'Idempotency-Key' => 'renew-1',
        ])->assertCreated()
            ->assertJsonPath('data.previous_contract_id', $source->id)
            ->assertJsonPath('data.version', 2);

        $renewalId = (int) $renewed->json('data.id');

        $replay = $this->postJson("/v1/employments/{$employment->id}/contracts", $renew, [
            'Idempotency-Key' => 'renew-1',
        ])->assertOk();

        $replay->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($renewalId, (int) $replay->json('data.id'));
        $this->assertSame(2, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $source->id,
            'status' => 'RENEWED',
            'renewed_by_id' => $renewalId,
            'contract_no' => 'VER-1',
        ]);

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            ...$renew,
            'contract_no' => 'VER-2-MISMATCH',
        ], ['Idempotency-Key' => 'renew-1'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        $this->assertSame(2, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());

        $amendPayload = [
            'effective_date' => '2027-06-01',
            'reason' => '合成变更',
            'changes' => [
                'end_date' => '2028-06-30',
                'work_location' => '苏州合成办公室',
                'probation_end_date' => '2027-03-01',
            ],
        ];

        $amended = $this->postJson("/v1/employment-contracts/{$renewalId}/amendments", $amendPayload, [
            'Idempotency-Key' => 'amend-1',
        ])->assertCreated()
            ->assertJsonPath('data.contract.end_date', '2028-06-30')
            ->assertJsonPath('data.contract.work_location', '苏州合成办公室')
            ->assertJsonPath('data.version.change_type', 'AMENDMENT');

        $amendmentId = (int) $amended->json('data.version.id');

        $this->postJson("/v1/employment-contracts/{$renewalId}/amendments", $amendPayload, [
            'Idempotency-Key' => 'amend-1',
        ])->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame($amendmentId, (int) EmploymentContractVersion::query()
            ->where('contract_id', $renewalId)
            ->where('change_type', 'AMENDMENT')
            ->value('id'));
        $this->assertSame(1, EmploymentContractVersion::query()
            ->where('contract_id', $renewalId)
            ->where('change_type', 'AMENDMENT')
            ->count());

        $terminatePayload = [
            'effective_date' => '2027-09-30',
            'reason' => '合成终止',
        ];

        $terminated = $this->postJson("/v1/employment-contracts/{$renewalId}/terminate", $terminatePayload, [
            'Idempotency-Key' => 'terminate-1',
        ])->assertOk()
            ->assertJsonPath('data.contract.status', 'TERMINATED')
            ->assertJsonPath('data.version.change_type', 'TERMINATION');

        $terminationId = (int) $terminated->json('data.version.id');

        $this->postJson("/v1/employment-contracts/{$renewalId}/terminate", $terminatePayload, [
            'Idempotency-Key' => 'terminate-1',
        ])->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame($terminationId, (int) EmploymentContractVersion::query()
            ->where('contract_id', $renewalId)
            ->where('change_type', 'TERMINATION')
            ->value('id'));
        $this->assertSame(1, EmploymentContractVersion::query()
            ->where('contract_id', $renewalId)
            ->where('change_type', 'TERMINATION')
            ->count());

        // Every original row is still present and immutable in identity terms;
        // only its current status/end date changes, and a new version records
        // the before/after facts.
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $source->id,
            'contract_no' => 'VER-1',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
        ]);

        $history = $this->getJson("/v1/employment-contracts/{$renewalId}/amendments")
            ->assertOk()
            ->assertJsonPath('data.total', 3)
            ->assertJsonPath('data.items.0.change_type', 'RENEWAL')
            ->assertJsonPath('data.items.1.change_type', 'AMENDMENT')
            ->assertJsonPath('data.items.2.change_type', 'TERMINATION')
            ->json('data.items');

        $amendment = $history[1]['snapshot'];
        $this->assertSame('苏州合成办公室', $amendment['after']['work_location']);
        $this->assertSame('苏州合成办公室', $amendment['changes']['work_location']);
        $this->assertSame('2028-06-30', $amendment['changes']['end_date']);
    }

    public function test_terminated_contract_can_be_neither_renewed_amended_nor_terminated_again(): void
    {
        $employment = $this->employment('VER-BLOCK-1');
        $contract = $this->contract($employment, 'VER-BLOCK-C1');

        $this->postJson("/v1/employment-contracts/{$contract->id}/terminate", [
            'effective_date' => '2026-09-30',
            'reason' => '合成终止锁定',
        ], ['Idempotency-Key' => 'block-terminate-1'])->assertOk();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'VER-BLOCK-C2',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'renewal_of_contract_id' => $contract->id,
            'reason' => '非法续签已终止合同',
        ], ['Idempotency-Key' => 'block-renew-1'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_NOT_RENEWABLE');

        $this->assertSame(2, EmploymentContractVersion::query()->where('contract_id', $contract->id)->count());

        $this->postJson("/v1/employment-contracts/{$contract->id}/amendments", [
            'effective_date' => '2026-10-01',
            'reason' => '非法变更已终止合同',
            'changes' => ['end_date' => '2027-01-01'],
        ], ['Idempotency-Key' => 'block-amend-1'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_NOT_AMENDABLE');

        $this->postJson("/v1/employment-contracts/{$contract->id}/terminate", [
            'effective_date' => '2026-10-01',
            'reason' => '非法重复终止',
        ], ['Idempotency-Key' => 'block-terminate-2'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_NOT_TERMINABLE');

        // @phpstan-ignore-next-line Larastan resolves this aggregate to a literal count.
        $this->assertSame(2, EmploymentContractVersion::query()->where('contract_id', $contract->id)->count());
    }

    public function test_a_second_renewal_of_the_same_source_is_rejected_without_an_extra_version(): void
    {
        $employment = $this->employment('VER-DOUBLE-1');
        $source = $this->contract($employment, 'VER-DOUBLE-C1');

        $payload = [
            'contract_no' => 'VER-DOUBLE-C2',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'renewal_of_contract_id' => $source->id,
            'reason' => '合成首次续签',
        ];

        $this->postJson("/v1/employments/{$employment->id}/contracts", $payload, [
            'Idempotency-Key' => 'double-renew-1',
        ])->assertCreated();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            ...$payload,
            'contract_no' => 'VER-DOUBLE-C3',
        ], ['Idempotency-Key' => 'double-renew-2'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_NOT_RENEWABLE');

        $this->assertSame(2, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
        $this->assertSame(2, EmploymentContract::query()->where('employment_id', $employment->id)->count());
    }

    private function employment(string $employeeNo): Employment
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(['legal_name' => "合成员工 {$employeeNo}"]), $employeeNo);
        $scenario->assignment($employment, $scenario->orgUnit('VER-ORG-'.$employeeNo));

        return $employment;
    }

    private function contract(Employment $employment, string $contractNo): EmploymentContract
    {
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'status' => 'ACTIVE',
        ], ['Idempotency-Key' => 'seed-'.$contractNo])->assertCreated();

        return EmploymentContract::query()->whereKey((int) $created->json('data.id'))->firstOrFail();
    }

    private function draftContract(Employment $employment, string $contractNo): EmploymentContract
    {
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-12-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'agreed_salary_cents' => 850000,
            'agreed_currency' => 'CNY',
        ], ['Idempotency-Key' => 'seed-'.$contractNo])->assertCreated();

        return EmploymentContract::query()->whereKey((int) $created->json('data.id'))->firstOrFail();
    }
}
