<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Models\EmploymentTerms;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Time\BusinessDate;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;

final class ContractAgreedTermsTest extends PeopleTestCase
{
    /**
     * @param  array<string, mixed>  $creationTerms
     * @param  array<string, mixed>  $firstTerms
     * @param  array<string, mixed>  $retryTerms
     */
    #[DataProvider('normalizedActivationTerms')]
    public function test_pending_activation_reuses_normalized_inherited_zero_and_null_terms(
        array $creationTerms,
        array $firstTerms,
        array $retryTerms,
        ?int $salary,
        ?string $currency,
    ): void {
        $employment = $this->employment('AGREE-PENDING');
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'AGREE-PENDING-C',
            'contract_type' => 'OPEN_ENDED',
            'start_date' => '2026-12-01',
            'end_date' => null,
            'status' => 'DRAFT',
            ...$creationTerms,
        ], ['Idempotency-Key' => 'agreed-pending-create'])->assertCreated();
        $contractId = (int) $created->json('data.id');
        $first = $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-12-01',
            ...$firstTerms,
        ], ['Idempotency-Key' => 'agreed-pending-first'])->assertOk()
            ->assertJsonPath('data.contract.status', 'PENDING_EFFECTIVE')
            ->assertJsonPath('data.version.agreed_salary_minor', $salary)
            ->assertJsonPath('data.version.agreed_currency', $currency)
            ->assertJsonPath('data.version.effective_to', BusinessDate::OPEN_END)
            ->assertJsonPath('data.version.snapshot.after.end_date', null)
            ->assertJsonPath('data.version.snapshot.agreed_salary_cents', $salary)
            ->assertJsonPath('data.version.snapshot.agreed_currency', $currency);
        $historyBefore = app(EmploymentContractVersionLedger::class)->history($contractId);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $repeat = $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-12-01',
            'reason' => 'Synthetic normalized retry',
            ...$retryTerms,
        ], ['Idempotency-Key' => 'agreed-pending-retry'])->assertOk();

        $this->assertSame($first->json('data.version'), $repeat->json('data.version'));
        $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($contractId));
        $auditsAfter = AuditEvent::query()->orderBy('id')->get()->toArray();
        $this->assertSame($auditsBefore, array_slice($auditsAfter, 0, count($auditsBefore)));
        $this->assertSame(['sensitive_field_access'], array_column(array_slice($auditsAfter, count($auditsBefore)), 'action'));
    }

    /** @return array<string, array{array<string, mixed>, array<string, mixed>, array<string, mixed>, int|null, string|null}> */
    public static function normalizedActivationTerms(): array
    {
        return [
            'inherited integer salary and lowercase currency' => [
                ['agreed_salary_cents' => 850000, 'agreed_currency' => 'cny'],
                [],
                ['agreed_salary_cents' => '850000', 'agreed_currency' => 'cNy'],
                850000,
                'CNY',
            ],
            'zero salary' => [
                ['agreed_salary_cents' => 0, 'agreed_currency' => 'usd'],
                [],
                ['agreed_salary_cents' => 0, 'agreed_currency' => 'uSd'],
                0,
                'USD',
            ],
            'legal null salary and currency' => [[], ['agreed_salary_cents' => null, 'agreed_currency' => null], [], null, null],
            'explicit null inherits existing terms' => [
                ['agreed_salary_cents' => 900000, 'agreed_currency' => 'CNY'],
                ['agreed_salary_cents' => null, 'agreed_currency' => null],
                [],
                900000,
                'CNY',
            ],
        ];
    }

    /** @param array<string, mixed> $changedTerms */
    #[DataProvider('differentActivationTerms')]
    public function test_pending_activation_rejects_different_agreed_terms_without_business_writes(array $changedTerms): void
    {
        $employment = $this->employment('AGREE-MISMATCH');
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'AGREE-MISMATCH-C',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-12-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'agreed_salary_cents' => 850000,
            'agreed_currency' => 'CNY',
        ], ['Idempotency-Key' => 'agreed-mismatch-create'])->assertCreated();
        $contractId = (int) $created->json('data.id');
        $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'agreed-mismatch-first'])->assertOk();
        $contractBefore = EmploymentContract::query()->findOrFail($contractId)->getAttributes();
        $historyBefore = app(EmploymentContractVersionLedger::class)->history($contractId);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-12-01',
            ...$changedTerms,
        ], ['Idempotency-Key' => 'agreed-mismatch-retry'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_ACTIVATION_INTENT_MISMATCH');

        $this->assertSame($contractBefore, EmploymentContract::query()->findOrFail($contractId)->getAttributes());
        $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($contractId));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function differentActivationTerms(): array
    {
        return [
            'different salary' => [['agreed_salary_cents' => 850001]],
            'different currency' => [['agreed_currency' => 'USD']],
        ];
    }

    public function test_activation_keeps_exact_start_validation_before_and_after_the_first_activation(): void
    {
        $employment = $this->employment('AGREE-START');
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'AGREE-START-C',
            'contract_type' => 'OPEN_ENDED',
            'start_date' => '2026-12-01',
            'end_date' => null,
            'status' => 'DRAFT',
        ], ['Idempotency-Key' => 'agreed-start-create'])->assertCreated();
        $contractId = (int) $created->json('data.id');

        foreach (['draft', 'pending'] as $state) {
            $contractBefore = EmploymentContract::query()->findOrFail($contractId)->getAttributes();
            $historyBefore = app(EmploymentContractVersionLedger::class)->history($contractId);
            $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();
            $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
                'effective_from' => '2026-12-02',
            ], ['Idempotency-Key' => 'agreed-start-invalid-'.$state])->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED');
            $this->assertSame($contractBefore, EmploymentContract::query()->findOrFail($contractId)->getAttributes());
            $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($contractId));
            $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());

            if ($state === 'draft') {
                $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
                    'effective_from' => '2026-12-01',
                ], ['Idempotency-Key' => 'agreed-start-first'])->assertOk();
            }
        }
    }

    public function test_direct_terms_salary_fields_remain_rejected_without_contract_history_or_audit_writes(): void
    {
        $employment = $this->employment('AGREE-DIRECT-TERMS');
        $baseline = $this->scenario()->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'base_salary_minor' => 900000,
            'salary_currency' => 'CNY',
        ]);
        $termsBefore = $baseline->refresh()->getAttributes();
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();
        foreach (['base_salary_cents' => 1000000, 'base_salary_minor' => 1000000, 'salary_currency' => 'USD'] as $field => $value) {
            $this->postJson("/v1/employments/{$employment->id}/terms", [
                'effective_from' => '2026-12-01',
                'work_location' => 'Synthetic office',
                'work_schedule' => 'STANDARD',
                $field => $value,
            ], ['Idempotency-Key' => 'agreed-direct-reject-'.$field])->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => [$field]]]);
        }

        $this->assertSame($termsBefore, $baseline->refresh()->getAttributes());
        $this->assertSame(1, EmploymentTerms::query()->where('employment_id', $employment->id)->count());
        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('outbox_events', 0);
    }

    public function test_agreed_salary_is_stored_on_an_append_only_contract_version(): void
    {
        $employment = $this->employment('AGREE-0001');

        $response = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'AGREE-C-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'agreed_salary_cents' => 900000,
            'agreed_currency' => 'CNY',
        ], ['Idempotency-Key' => 'agreed-contract-1'])->assertCreated();

        $contractId = (int) $response->json('data.id');
        $version = EmploymentContractVersion::query()
            ->where('contract_id', $contractId)
            ->where('change_type', 'CREATION')
            ->firstOrFail();

        $this->assertSame(900000, (int) $version->agreed_salary_minor);
        $this->assertSame('CNY', (string) $version->agreed_currency);
        $this->assertSame(64, strlen((string) $version->terms_hash));

        try {
            $version->forceFill(['reason' => '不可改写的合成变更'])->save();
            $this->fail('Contract versions must be append-only.');
        } catch (\DomainException $exception) {
            $this->assertStringContainsString('append-only', $exception->getMessage());
        }

        try {
            DB::table('employment_contract_versions')->where('id', $version->id)->update(['reason' => 'raw update']);
            $this->fail('The database must reject a raw contract-version update.');
        } catch (QueryException $exception) {
            $this->assertStringContainsString('append-only', $exception->getMessage());
        }
    }

    public function test_contract_activation_is_effective_dated_and_returns_object_actions(): void
    {
        $employment = $this->employment('ACTIVATE-0001');
        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'ACTIVATE-C-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'agreed_salary_cents' => 850000,
            'agreed_currency' => 'CNY',
        ], ['Idempotency-Key' => 'activate-create-1'])->assertCreated();

        $contractId = (int) $created->json('data.id');

        $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-01-01',
            'reason' => '合成合同激活',
        ], ['Idempotency-Key' => 'activate-1'])
            ->assertOk()
            ->assertJsonPath('data.contract.status', 'ACTIVE')
            ->assertJsonPath('data.version.change_type', 'ACTIVATION')
            ->assertJsonPath('data.version.agreed_salary_minor', 850000);

        $this->postJson("/v1/employment-contracts/{$contractId}/activate", [
            'effective_from' => '2026-01-01',
            'reason' => '不应重复激活',
        ], ['Idempotency-Key' => 'activate-2'])->assertStatus(409);

        $detail = $this->getJson("/v1/employments/{$employment->id}/contracts/{$contractId}")
            ->assertOk()
            ->assertJsonPath('data.state', 'ACTIVE')
            ->assertJsonPath('data.agreed_salary_cents', 850000)
            ->json('data');

        $this->assertContains('people.contract.detail.amend', $detail['allowed_actions']);
        $this->assertContains('people.contract.detail.terminate', $detail['allowed_actions']);
        $this->assertSame(64, strlen((string) $detail['source_version']));

        $versions = $this->getJson("/v1/employments/{$employment->id}/contract-versions?as_of=2026-01-01")
            ->assertOk()
            ->assertJsonPath('data.total', 2)
            ->json('data.items');

        $this->assertSame(['CREATION', 'ACTIVATION'], array_column($versions, 'change_type'));
    }

    public function test_overlapping_active_contract_for_the_same_employment_is_rejected(): void
    {
        $employment = $this->employment('OVERLAP-0001');

        $draft = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'OVERLAP-DRAFT',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-12-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
        ], ['Idempotency-Key' => 'overlap-draft-create'])->assertCreated();
        $draftId = (int) $draft->json('data.id');

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'OVERLAP-C-1',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'ACTIVE',
        ], ['Idempotency-Key' => 'overlap-1'])->assertCreated();

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'OVERLAP-C-2',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-06-01',
            'end_date' => '2027-05-31',
            'status' => 'ACTIVE',
        ], ['Idempotency-Key' => 'overlap-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CONTRACT_PERIOD_OVERLAP');

        $this->assertSame(2, EmploymentContract::query()->where('employment_id', $employment->id)->count());
        $historyBefore = app(EmploymentContractVersionLedger::class)->history($draftId);
        $auditsBefore = AuditEvent::query()->orderBy('id')->get()->toArray();
        $this->postJson("/v1/employment-contracts/{$draftId}/activate", [
            'effective_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'overlap-draft-activate'])->assertConflict()
            ->assertJsonPath('data.reason', 'CONTRACT_PERIOD_OVERLAP');
        $this->assertSame('DRAFT', EmploymentContract::query()->findOrFail($draftId)->status);
        $this->assertSame($historyBefore, app(EmploymentContractVersionLedger::class)->history($draftId));
        $this->assertSame($auditsBefore, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    private function employment(string $employeeNo): Employment
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(['legal_name' => "合成员工 {$employeeNo}"]), $employeeNo);
        $scenario->assignment($employment, $scenario->orgUnit('AGREE-ORG-'.$employeeNo));

        return $employment;
    }
}
