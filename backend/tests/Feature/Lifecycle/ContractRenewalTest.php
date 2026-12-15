<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Contracts\EmploymentLifecycleDirectory;
use App\Modules\People\Models\EmploymentTerms;
use Illuminate\Support\Facades\DB;
use Tests\Support\LifecycleTestCase;

final class ContractRenewalTest extends LifecycleTestCase
{
    public function test_contract_renewal_creates_next_terms_and_document_version_and_keeps_old_as_of(): void
    {
        $scenario = $this->peopleScenario;
        $employment = $scenario->employment($scenario->person(), 'REN-0001');
        $scenario->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'effective_to' => '9999-12-31',
            'base_salary_minor' => 1_000_000,
            'salary_currency' => 'CNY',
        ]);

        $created = $this->createLifecycleCase('contract-renewals', [
            'employment_id' => $employment->id,
            'effective_date' => '2027-01-01',
            'effective_to' => '2028-01-01',
            'expires_at' => '2028-01-01',
            'base_salary_minor' => 1_200_000,
            'submit' => true,
        ], 'renew-create')->assertCreated();

        $this->approveCase((int) $created->json('data.case_id'), 'renew-approve')->assertOk();

        $directory = app(EmploymentLifecycleDirectory::class);
        $before = $directory->termsAsOf($employment->id, '2026-12-31');
        $after = $directory->termsAsOf($employment->id, '2027-01-01');
        $this->assertNotNull($before);
        $this->assertNotNull($after);
        $this->assertSame(1, $before->version);
        $this->assertSame(1_000_000, $before->baseSalaryMinor);
        $this->assertSame(2, $after->version);
        $this->assertSame(1_200_000, $after->baseSalaryMinor);

        $versions = EmploymentTerms::query()->where('employment_id', $employment->id)->orderBy('version')->get();
        $this->assertCount(2, $versions);
        $this->assertSame('2027-01-01', (string) $versions->first()->effective_to);

        $contract = EmploymentContractVersion::query()->where('employment_id', $employment->id)->firstOrFail();
        $this->assertSame(1, (int) $contract->terms_version);
        $this->assertSame(1, (int) $contract->document_version);
        $this->assertSame(2, (int) data_get($contract->snapshot_json, 'terms.version'));
    }

    public function test_contract_renewal_uses_independent_ledger_sequence_and_is_source_deduplicated(): void
    {
        $scenario = $this->peopleScenario;
        $employment = $scenario->employment($scenario->person(), 'REN-HISTORY-0001');
        $scenario->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'effective_to' => '9999-12-31',
            'base_salary_minor' => 1_000_000,
            'salary_currency' => 'CNY',
        ]);

        foreach (range(1, 4) as $version) {
            EmploymentContractVersion::query()->create([
                'employment_id' => $employment->id,
                'contract_id' => null,
                'change_type' => $version === 1 ? 'CREATION' : 'AMENDMENT',
                'terms_version' => $version,
                'document_version' => $version,
                'effective_from' => '2026-01-01',
                'effective_to' => '9999-12-31',
                'status' => 'RECORDED',
                'recorded_at' => $this->clock->now(),
                'source_type' => 'TEST_HISTORY',
                'source_id' => $version,
            ]);
        }

        $created = $this->createLifecycleCase('contract-renewals', [
            'employment_id' => $employment->id,
            'effective_date' => '2027-01-01',
            'effective_to' => '2028-01-01',
            'expires_at' => '2028-01-01',
            'base_salary_minor' => 1_200_000,
            'submit' => true,
        ], 'renew-history-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');
        $this->approveCase($caseId, 'renew-history-approve')->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $renewal = EmploymentContractVersion::query()
            ->where('employment_id', $employment->id)
            ->where('source_type', 'CONTRACT_RENEW')
            ->where('source_id', $caseId)
            ->firstOrFail();

        $this->assertSame('RENEWAL', $renewal->change_type);
        $this->assertNull($renewal->contract_id);
        $this->assertSame(5, (int) $renewal->terms_version);
        $this->assertSame(5, (int) $renewal->document_version);
        $this->assertSame($caseId, (int) $renewal->source_id);
        $this->assertSame(2, (int) data_get($renewal->snapshot_json, 'terms.version'));
        $this->assertSame(1_200_000, (int) data_get($renewal->snapshot_json, 'agreed_salary_minor'));
        $this->assertSame('CNY', (string) data_get($renewal->snapshot_json, 'agreed_currency'));
        $this->assertSame(1_200_000, (int) $renewal->agreed_salary_minor);
        $this->assertSame('CNY', (string) $renewal->agreed_currency);
        $this->assertSame(1, EmploymentContractVersion::query()
            ->where('source_type', 'CONTRACT_RENEW')
            ->where('source_id', $caseId)
            ->count());
        $this->assertSame(5, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
        $this->assertSame(4, EmploymentContractVersion::query()->where('employment_id', $employment->id)->where('terms_version', '<=', 4)->count());

        $effectId = (int) DB::table('effects')->where('case_id', $caseId)->value('id');
        $this->postJson("/v1/effects/{$effectId}/retry", [
            'reason' => 'Retry after successful renewal.',
        ], ['Idempotency-Key' => 'renew-history-retry'])->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertSame(1, EmploymentContractVersion::query()
            ->where('source_type', 'CONTRACT_RENEW')
            ->where('source_id', $caseId)
            ->count());
        $this->assertSame(2, EmploymentTerms::query()->where('employment_id', $employment->id)->count());
    }

    public function test_contract_renewal_delegates_version_write_to_the_lifecycle_ledger(): void
    {
        $ledger = new class implements EmploymentContractVersionLedger
        {
            public int $appendCalls = 0;

            /** @var array<string, mixed> */
            public array $snapshot = [];

            public function append(
                ?int $contractId,
                int $employmentId,
                string $changeType,
                string $effectiveFrom,
                string $effectiveTo,
                ?string $reason,
                array $snapshot,
                ?int $actorUserId,
                ?string $sourceType = null,
                ?int $sourceId = null,
                ?int $fileObjectId = null,
                ?string $expiresAt = null,
            ): array {
                $this->appendCalls++;
                $this->snapshot = $snapshot;

                return ['id' => 9001];
            }

            public function history(int $contractId, bool $currentRead = false): array
            {
                return [];
            }

            public function findVersion(int $versionId): ?array
            {
                return null;
            }
        };
        $this->app->instance(EmploymentContractVersionLedger::class, $ledger);
        $this->app->forgetInstance(\App\Modules\Workflow\Domain\EffectRegistry::class);
        $this->bindLifecycleEffects();

        $scenario = $this->peopleScenario;
        $employment = $scenario->employment($scenario->person(), 'REN-LEDGER-0001');
        $scenario->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'effective_to' => '9999-12-31',
            'base_salary_minor' => 1_000_000,
            'salary_currency' => 'CNY',
        ]);

        $created = $this->createLifecycleCase('contract-renewals', [
            'employment_id' => $employment->id,
            'effective_date' => '2027-01-01',
            'effective_to' => '2028-01-01',
            'submit' => true,
        ], 'renew-ledger-create')->assertCreated();

        $this->approveCase((int) $created->json('data.case_id'), 'renew-ledger-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertSame(1, $ledger->appendCalls);
        $this->assertSame(1_000_000, $ledger->snapshot['agreed_salary_minor']);
        $this->assertSame('CNY', $ledger->snapshot['agreed_currency']);
        $this->assertSame(0, EmploymentContractVersion::query()->where('employment_id', $employment->id)->count());
    }
}
