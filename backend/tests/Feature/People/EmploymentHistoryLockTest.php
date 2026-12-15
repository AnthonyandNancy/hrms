<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Contracts\EmploymentHistoryLock;
use App\Modules\People\Contracts\PeopleEmploymentWriter;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Services\ContractLifecycleService;
use App\Modules\People\Services\EmploymentContractService;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Query\Grammars\SQLiteGrammar;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\PeopleTestCase;

final class EmploymentHistoryLockTest extends PeopleTestCase
{
    public function test_empty_history_locks_real_employment_before_dedup_sequences_and_insert(): void
    {
        $employment = $this->employment('LOCK-EMPTY');
        $grammar = $this->traceQueries();
        $ledger = app(EmploymentContractVersionLedger::class);
        $first = $this->append($ledger, (int) $employment->id, sourceId: 901);

        $this->assertSame(1, $first['terms_version']);
        $this->assertSame(1, $first['document_version']);
        $this->assertNull($first['contract_id']);
        $this->assertAnchorBeforeHistory($grammar);
        $this->assertTrue(app()->bound(EmploymentHistoryLock::class));

        $grammar->queries = [];
        $replay = $this->append($ledger, (int) $employment->id, sourceId: 901);
        $this->assertSame($first['id'], $replay['id']);
        $this->assertAnchorBeforeHistory($grammar);
        $this->assertDatabaseCount('employment_contract_versions', 1);
        $this->assertDatabaseCount('employment_contracts', 0);
    }

    public function test_legacy_positional_caller_uses_the_same_anchor_and_contract_document_sequence(): void
    {
        $employment = $this->employment('LOCK-LEGACY');
        $firstContract = $this->contract($employment, 'LOCK-LEGACY-1');
        $secondContract = $this->contract($employment, 'LOCK-LEGACY-2');
        $grammar = $this->traceQueries();
        $ledger = app(EmploymentContractVersionLedger::class);

        $first = $ledger->append((int) $firstContract->id, (int) $employment->id, 'CREATION', '2026-01-01', '2026-12-31', null, [], 10);
        $second = $ledger->append((int) $secondContract->id, (int) $employment->id, 'CREATION', '2027-01-01', '2027-12-31', null, [], 10);
        $third = $ledger->append((int) $firstContract->id, (int) $employment->id, 'AMENDMENT', '2026-06-01', '2026-12-31', null, [], 10);

        $this->assertSame([1, 2, 3], array_column([$first, $second, $third], 'terms_version'));
        $this->assertSame([1, 1, 2], array_column([$first, $second, $third], 'document_version'));
        $this->assertSame('API', $third['source_type']);
        $this->assertNull($third['source_id']);
        $this->assertAnchorBeforeHistory($grammar);
    }

    public function test_sequence_reads_are_current_reads_even_when_the_outer_caller_has_a_snapshot(): void
    {
        $employment = $this->employment('LOCK-SNAPSHOT');
        $ledger = app(EmploymentContractVersionLedger::class);
        $this->append($ledger, (int) $employment->id, sourceId: 903);
        $grammar = $this->traceQueries();

        DB::transaction(function () use ($ledger, $employment, $grammar): void {
            EmploymentContractVersion::query()->where('employment_id', $employment->id)->get();
            $grammar->queries = [];
            $next = $this->append($ledger, (int) $employment->id, sourceId: 904);
            $this->assertSame(2, $next['terms_version']);
            $this->assertSame(2, $next['document_version']);

            $historyQueries = array_values(array_filter(
                $grammar->queries,
                static fn (array $query): bool => $query['table'] === 'employment_contract_versions' && $query['kind'] === 'select',
            ));
            if ($historyQueries === []) {
                throw new RuntimeException('The ledger must issue a locking history read.');
            }

            foreach ($historyQueries as $query) {
                $this->assertTrue($query['lock'], 'A pre-established REPEATABLE READ snapshot must never allocate history sequences.');
                $this->assertNull($query['aggregate']);
            }
        });
    }

    /** @return iterable<string, array{0: int}> */
    public static function invalidSourceIds(): iterable
    {
        yield 'zero' => [0];
        yield 'negative' => [-1];
    }

    #[DataProvider('invalidSourceIds')]
    public function test_nonpositive_source_id_is_rejected_without_business_writes(int $sourceId): void
    {
        $employment = $this->employment('LOCK-SOURCE-'.$sourceId);
        $exception = null;

        try {
            $this->append(app(EmploymentContractVersionLedger::class), (int) $employment->id, sourceId: $sourceId);
        } catch (ValidationException $caught) {
            $exception = $caught;
        }

        $this->assertInstanceOf(ValidationException::class, $exception);
        $this->assertSame('CONTRACT_VERSION_SOURCE_INVALID', $exception->details()['reason'] ?? null);
        $this->assertDatabaseCount('employment_contract_versions', 0);
        $this->assertDatabaseCount('employment_contracts', 0);
    }

    public function test_source_type_without_id_is_not_an_idempotency_key(): void
    {
        $employment = $this->employment('LOCK-SOURCE-NULL');
        $ledger = app(EmploymentContractVersionLedger::class);
        $first = $this->append($ledger, (int) $employment->id, sourceType: 'IMPORT', sourceId: null);
        $second = $this->append($ledger, (int) $employment->id, sourceType: 'IMPORT', sourceId: null);

        $this->assertNotSame($first['id'], $second['id']);
        $this->assertSame([1, 2], array_column([$first, $second], 'terms_version'));
        $this->assertNull($second['source_id']);
        $this->assertNull($second['contract_id']);
    }

    public function test_renewal_without_a_positive_case_source_id_is_rejected(): void
    {
        $employment = $this->employment('LOCK-RENEWAL-NULL');
        $this->expectException(ValidationException::class);
        app(EmploymentContractVersionLedger::class)->append(null, (int) $employment->id, 'RENEWAL', '2026-01-01', '2027-01-01', null, [], null, 'CONTRACT_RENEW', null);
    }

    public function test_missing_employment_cannot_create_orphan_history_or_a_fake_contract(): void
    {
        $exception = null;

        try {
            $this->append(app(EmploymentContractVersionLedger::class), 987654321);
        } catch (NotFoundOrForbiddenException $caught) {
            $exception = $caught;
        }

        $this->assertInstanceOf(NotFoundOrForbiddenException::class, $exception);
        $this->assertDatabaseCount('employments', 0);
        $this->assertDatabaseCount('employment_contracts', 0);
        $this->assertDatabaseCount('employment_contract_versions', 0);
    }

    public function test_outer_rollback_discards_history_and_does_not_consume_a_sequence(): void
    {
        $employment = $this->employment('LOCK-ROLLBACK');
        $ledger = app(EmploymentContractVersionLedger::class);
        $grammar = $this->traceQueries();

        try {
            DB::transaction(function () use ($ledger, $employment): void {
                $this->append($ledger, (int) $employment->id, sourceId: 902);
                throw new RuntimeException('Synthetic caller rollback.');
            });
        } catch (RuntimeException $exception) {
            $this->assertSame('Synthetic caller rollback.', $exception->getMessage());
        }

        $this->assertAnchorBeforeHistory($grammar);
        $this->assertDatabaseCount('employment_contract_versions', 0);
        $next = $this->append($ledger, (int) $employment->id, sourceId: 902);
        $this->assertSame(1, $next['terms_version']);
        $this->assertSame(1, $next['document_version']);
    }

    public function test_append_terms_locks_employment_before_the_terms_history(): void
    {
        $employment = $this->employment('LOCK-TERMS');
        $this->scenario()->terms($employment, 1, ['effective_from' => '2026-01-01']);
        $grammar = $this->traceQueries();

        DB::transaction(fn (): int => app(PeopleEmploymentWriter::class)->appendTerms((int) $employment->id, [
            'effective_from' => '2026-06-01',
            'work_location' => 'Synthetic office',
            'work_schedule' => 'STANDARD',
        ], null));

        $this->assertFirstLockIsEmployment($grammar);
        $terms = array_values(array_filter($grammar->queries, static fn (array $query): bool => $query['table'] === 'employment_terms' && $query['kind'] === 'select'));
        $this->assertNotEmpty($terms);
        $this->assertTrue($terms[0]['lock']);
    }

    /** @return iterable<string, array{0: string, 1: string}> */
    public static function contractMutations(): iterable
    {
        yield 'activation' => ['activate', 'DRAFT'];
        yield 'draft amendment' => ['amendDraft', 'DRAFT'];
        yield 'amendment' => ['amend', 'ACTIVE'];
        yield 'termination' => ['terminate', 'ACTIVE'];
    }

    #[DataProvider('contractMutations')]
    public function test_contract_mutations_lock_employment_before_contract_and_ledger(string $method, string $status): void
    {
        $employment = $this->employment('LOCK-CONTRACT-'.$method);
        $contract = $this->contract($employment, 'LOCK-C-'.$method, $status);
        $grammar = $this->traceQueries();
        $service = app(ContractLifecycleService::class);
        $data = ['effective_date' => '2026-06-01', 'reason' => 'Synthetic change', 'changes' => ['terms_summary' => 'Synthetic terms']];

        if ($method === 'amendDraft') {
            $service->amendDraft((int) $contract->id, ['terms_summary' => 'Synthetic terms'], 'Synthetic draft change', 10);
        } elseif ($method === 'activate') {
            $service->activate((int) $contract->id, ['reason' => 'Synthetic activation'], 10);
        } else {
            $service->{$method}((int) $contract->id, $data, 10);
        }

        $this->assertFirstLockIsEmployment($grammar);
        $contractLocks = array_values(array_filter($grammar->queries, static fn (array $query): bool => $query['table'] === 'employment_contracts' && $query['kind'] === 'select' && $query['lock']));
        $this->assertNotEmpty($contractLocks);
        $this->assertAnchorBeforeHistory($grammar);
        $this->assertDatabaseCount('employment_contract_versions', 1);
    }

    public function test_public_history_defaults_to_nonlocking_read_even_inside_a_transaction(): void
    {
        $employment = $this->employment('LOCK-PUBLIC-HISTORY');
        $contract = $this->contract($employment, 'LOCK-PUBLIC-HISTORY-1');
        $ledger = app(EmploymentContractVersionLedger::class);
        $ledger->append((int) $contract->id, (int) $employment->id, 'CREATION', '2026-01-01', '2026-12-31', null, [], null);
        $grammar = $this->traceQueries();

        $history = DB::transaction(fn (): array => $ledger->history((int) $contract->id));

        $this->assertCount(1, $history);
        $this->assertCount(1, $grammar->queries);
        $this->assertFalse($grammar->queries[0]['lock'], 'The public history API must not infer locks from transactionLevel.');
    }

    public function test_activation_period_overlap_uses_current_read_after_owner_lock(): void
    {
        $employment = $this->employment('LOCK-ACTIVATE-OVERLAP');
        $contract = $this->contract($employment, 'LOCK-ACTIVATE-OVERLAP-1', 'DRAFT');
        $grammar = $this->traceQueries();

        app(ContractLifecycleService::class)->activate((int) $contract->id, ['reason' => 'Synthetic activation'], 10);

        $this->assertFirstLockIsEmployment($grammar);
        $this->assertOverlapReadsAreCurrent($grammar);
    }

    public function test_open_period_overlap_uses_current_read_with_existing_caller_snapshot(): void
    {
        $employment = $this->employment('LOCK-OPEN-OVERLAP');
        $this->contract($employment, 'LOCK-OPEN-OVERLAP-1');
        $grammar = $this->traceQueries();

        DB::transaction(function () use ($employment, $grammar): void {
            EmploymentContract::query()->where('employment_id', $employment->id)->get();
            $grammar->queries = [];
            app(EmploymentContractService::class)->open((int) $employment->id, [
                'contract_no' => 'LOCK-OPEN-OVERLAP-2',
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2027-01-01',
                'end_date' => '2027-12-31',
                'status' => 'ACTIVE',
            ], 10);
        });

        $this->assertFirstLockIsEmployment($grammar);
        $this->assertOverlapReadsAreCurrent($grammar);
    }

    public function test_contract_open_locks_employment_before_current_contract_and_legacy_append_callback(): void
    {
        $employment = $this->employment('LOCK-OPEN');
        $this->contract($employment, 'LOCK-OPEN-1');
        $grammar = $this->traceQueries();

        app(EmploymentContractService::class)->open((int) $employment->id, [
            'contract_no' => 'LOCK-OPEN-2',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'status' => 'ACTIVE',
        ], 10, function (array $contract) use ($employment): void {
            app(EmploymentContractVersionLedger::class)->append((int) $contract['id'], (int) $employment->id, 'CREATION', '2027-01-01', '2027-12-31', null, [], 10);
        });

        $this->assertFirstLockIsEmployment($grammar);
        $this->assertDatabaseCount('employment_contracts', 2);
        $this->assertDatabaseCount('employment_contract_versions', 1);
    }

    private function employment(string $number): Employment
    {
        $scenario = $this->scenario();

        return $scenario->employment($scenario->person(), $number);
    }

    private function contract(Employment $employment, string $number, string $status = 'ACTIVE'): EmploymentContract
    {
        return EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => $number,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => $status,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
    }

    /** @return array<string, mixed> */
    private function append(EmploymentContractVersionLedger $ledger, int $employmentId, ?string $sourceType = 'TEST', ?int $sourceId = 900): array
    {
        return $ledger->append(null, $employmentId, 'AMENDMENT', '2026-01-01', '2027-01-01', null, [], null, $sourceType, $sourceId);
    }

    private function traceQueries(): EmploymentHistoryQueryGrammar
    {
        $connection = DB::connection();
        $grammar = new EmploymentHistoryQueryGrammar($connection);
        $connection->setQueryGrammar($grammar);

        return $grammar;
    }

    private function assertFirstLockIsEmployment(EmploymentHistoryQueryGrammar $grammar): void
    {
        $locks = array_values(array_filter($grammar->queries, static fn (array $query): bool => $query['kind'] === 'select' && $query['lock']));
        $this->assertNotEmpty($locks);
        $this->assertSame('employments', $locks[0]['table'], 'All history writers must acquire the stable employment anchor before child locks.');
    }

    private function assertAnchorBeforeHistory(EmploymentHistoryQueryGrammar $grammar): void
    {
        $this->assertFirstLockIsEmployment($grammar);
        $anchorSeen = false;
        $historySeen = false;

        foreach ($grammar->queries as $query) {
            if ($query['table'] === 'employments' && $query['lock']) {
                $anchorSeen = true;
            }

            if ($query['table'] !== 'employment_contract_versions') {
                continue;
            }

            $historySeen = true;
            $this->assertTrue($anchorSeen, 'Source dedup, sequence reads and insert must all follow the employment anchor.');
            if ($query['kind'] === 'select') {
                $this->assertTrue($query['lock'], 'Ledger sequence and source reads must be current/locking reads, not a repeatable-read snapshot.');
                $this->assertNull($query['aggregate'], 'Do not allocate a sequence with a snapshot MAX aggregate.');
            }
        }

        $this->assertTrue($historySeen);
    }

    private function assertOverlapReadsAreCurrent(EmploymentHistoryQueryGrammar $grammar): void
    {
        $overlaps = array_values(array_filter($grammar->queries, static fn (array $query): bool => $query['table'] === 'employment_contracts'
            && $query['kind'] === 'select'
            && str_contains($query['sql'], '"start_date" <=')));
        $this->assertNotEmpty($overlaps, 'The mutation must inspect period overlap.');

        foreach ($overlaps as $query) {
            $this->assertTrue($query['lock'], 'Period overlap must use a locking/current read after the employment anchor.');
        }
    }
}

final class EmploymentHistoryQueryGrammar extends SQLiteGrammar
{
    /** @var list<array{kind: string, table: mixed, lock: bool, aggregate: string|null, sql: string}> */
    public array $queries = [];

    public function compileSelect(Builder $query): string
    {
        $sql = parent::compileSelect($query);
        $this->queries[] = [
            'kind' => 'select',
            'table' => $query->from,
            'lock' => $query->lock === true,
            'aggregate' => $query->aggregate['function'] ?? null,
            'sql' => $sql,
        ];

        return $sql;
    }

    /** @param  array<int, mixed>  $values */
    public function compileInsert(Builder $query, array $values): string
    {
        $sql = parent::compileInsert($query, $values);
        $this->queries[] = ['kind' => 'insert', 'table' => $query->from, 'lock' => false, 'aggregate' => null, 'sql' => $sql];

        return $sql;
    }
}
