<?php

declare(strict_types=1);

namespace Tests\Integration\Lifecycle;

use App\Modules\Lifecycle\Contracts\EmploymentContractVersionLedger;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Contracts\EmploymentHistoryLock;
use App\Modules\People\Models\EmploymentContract;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RoleLockBarrier;
use Tests\Support\PeopleScenario;
use Tests\TestCase;
use Throwable;

/**
 * Real MySQL 8.4 empty-ledger race.
 *
 * The child starts a REPEATABLE-READ transaction and performs the ordinary
 * public history read while the ledger is empty. The parent then owns the
 * People employment anchor and appends source A. The child enters the real
 * ledger append through its own connection, waits on that anchor, and after
 * the parent commits appends source B using current locking reads for the
 * source, terms and document sequences.
 */
final class EmploymentHistoryConcurrencyTest extends TestCase
{
    private string $barrierRoot = '';

    public function test_empty_history_anchor_and_current_reads_serialize_two_real_appends(): void
    {
        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped('Employment history concurrency requires the isolated MySQL 8.4 runner.');
        }

        MySql84Environment::assertRunnerEnvironment();

        if (! function_exists('pcntl_fork') || ! function_exists('posix_kill')) {
            $this->markTestSkipped('The MySQL 8.4 runner must provide pcntl_fork for the two-connection race.');
        }

        $scenario = new PeopleScenario(app(Clock::class));
        $employment = $scenario->employment($scenario->person(), 'MYSQL84-CONCURRENCY-'.strtoupper(bin2hex(random_bytes(5))));
        $contract = EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => 'MYSQL84-CONTRACT-'.strtoupper(bin2hex(random_bytes(5))),
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'DRAFT',
            'recorded_at' => app(Clock::class)->now(),
            'source_type' => 'TEST',
        ]);

        $ledger = app(EmploymentContractVersionLedger::class);
        $this->assertSame([], $ledger->history((int) $contract->id));

        $this->barrierRoot = RoleLockBarrier::create(sys_get_temp_dir());
        $sourceAId = random_int(10_000, 900_000);
        $sourceBId = $sourceAId + 1;
        $this->assertSame(0, DB::transactionLevel(), 'Never fork an active Laravel transaction.');
        DB::purge('mysql');
        $childPid = pcntl_fork();

        if ($childPid === -1) {
            RoleLockBarrier::destroy($this->barrierRoot);
            $this->barrierRoot = '';
            $this->fail('Unable to fork the MySQL 8.4 ledger child connection.');
        }

        if ($childPid === 0) {
            $this->runChild(
                (int) $employment->id,
                (int) $contract->id,
                $sourceAId,
                $sourceBId,
            );
        }

        $parentTransactionOpen = false;

        try {
            $ready = RoleLockBarrier::waitFor($this->barrierRoot, 'child.ready', 30.0);
            $this->assertSame([], $ready['snapshot'] ?? null);

            $parentConnectionId = $this->connectionId();
            DB::beginTransaction();
            $parentTransactionOpen = true;
            app(EmploymentHistoryLock::class)->lock((int) $employment->id);
            RoleLockBarrier::announce($this->barrierRoot, 'parent.locked', [
                'connection_id' => $parentConnectionId,
                'employment_id' => (int) $employment->id,
            ]);
            RoleLockBarrier::release($this->barrierRoot, 'go');
            RoleLockBarrier::waitFor($this->barrierRoot, 'child.try', 30.0);

            $this->assertTrue(
                $this->waitForEmploymentLockWait(
                    (int) ($ready['connection_id'] ?? 0),
                    $parentConnectionId,
                    (int) $employment->id,
                ),
                'The child ledger append did not produce a real InnoDB wait on the People employment anchor.',
            );

            $first = $ledger->append(
                contractId: (int) $contract->id,
                employmentId: (int) $employment->id,
                changeType: 'AMENDMENT',
                effectiveFrom: '2026-01-01',
                effectiveTo: '2026-12-31',
                reason: 'Synthetic source A',
                snapshot: [
                    'agreed_salary_minor' => 100_000,
                    'agreed_currency' => 'USD',
                    'marker' => 'source-a',
                ],
                actorUserId: null,
                sourceType: 'MYSQL84_CONCURRENCY',
                sourceId: $sourceAId,
            );

            $this->assertSame(1, $first['terms_version']);
            $this->assertSame(1, $first['document_version']);
            DB::commit();
            $parentTransactionOpen = false;
            RoleLockBarrier::announce($this->barrierRoot, 'parent.committed', [
                'version_id' => $first['id'],
                'terms_version' => $first['terms_version'],
                'document_version' => $first['document_version'],
            ]);

            $child = RoleLockBarrier::waitFor($this->barrierRoot, 'child.result', 30.0);
            $this->assertTrue($child['ok'] ?? false, json_encode($child, JSON_THROW_ON_ERROR));
            $this->assertSame(2, $child['append']['terms_version'] ?? null);
            $this->assertSame(2, $child['append']['document_version'] ?? null);
            $this->assertEquals($child['append'] ?? null, $child['retry'] ?? null);
            $this->assertEquals($first, $child['source_a_retry'] ?? null);
            $this->assertSame(2, $child['current_history_count'] ?? null);
            $this->assertSame(
                ['source-a', 'source-b'],
                array_map(
                    static fn (array $row): string => (string) data_get($row, 'snapshot.marker'),
                    $child['current_history'] ?? [],
                ),
            );

            $status = 0;
            $this->assertSame($childPid, pcntl_waitpid($childPid, $status));
            $this->assertSame(0, pcntl_wexitstatus($status), json_encode($child, JSON_THROW_ON_ERROR));

            $rows = EmploymentContractVersion::query()
                ->where('contract_id', (int) $contract->id)
                ->orderBy('terms_version')
                ->orderBy('id')
                ->get();

            $this->assertCount(2, $rows);
            $this->assertSame([1, 2], $rows->pluck('terms_version')->map(static fn (mixed $value): int => (int) $value)->all());
            $this->assertSame([1, 2], $rows->pluck('document_version')->map(static fn (mixed $value): int => (int) $value)->all());
            $this->assertSame(['source-a', 'source-b'], $rows->map(static fn (EmploymentContractVersion $row): string => (string) data_get($row->snapshot_json, 'marker'))->all());
            $this->assertSame(['USD', 'EUR'], $rows->pluck('agreed_currency')->all());
            $this->assertSame([100_000, 200_000], $rows->pluck('agreed_salary_minor')->map(static fn (mixed $value): int => (int) $value)->all());
            $this->assertSame([$sourceAId, $sourceBId], $rows->pluck('source_id')->map(static fn (mixed $value): int => (int) $value)->all());
            $this->assertSame(1, EmploymentContractVersion::query()->where('source_type', 'MYSQL84_CONCURRENCY')->where('source_id', $sourceAId)->count());
            $this->assertSame(1, EmploymentContractVersion::query()->where('source_type', 'MYSQL84_CONCURRENCY')->where('source_id', $sourceBId)->count());

            $firstRow = $rows->firstOrFail();
            $this->assertSame('source-a', data_get($firstRow->snapshot_json, 'marker'));
            $this->assertSame(100_000, (int) $firstRow->agreed_salary_minor);
            $this->assertSame('USD', $firstRow->agreed_currency);
            $this->assertSame(1, EmploymentContractVersion::query()->whereKey((int) $first['id'])->count());
            $this->assertSame(2, count($ledger->history((int) $contract->id)));
            fwrite(STDERR, sprintf(
                "MYSQL84_LEDGER_CONCURRENCY_PASS employment_id=%d child_snapshot_rows=0 terms_versions=1,2 document_versions=1,2 source_retry_a=%d source_retry_b=%d immutable_rows=2\n",
                (int) $employment->id,
                (int) $first['id'],
                (int) $child['append']['id'],
            ));
        } finally {
            RoleLockBarrier::release($this->barrierRoot, 'go');

            if ($parentTransactionOpen) {
                DB::rollBack();
            }

            $this->reapChild($childPid);
            RoleLockBarrier::destroy($this->barrierRoot);
            $this->barrierRoot = '';
        }
    }

    private function runChild(int $employmentId, int $contractId, int $sourceAId, int $sourceId): never
    {
        try {
            DB::purge('mysql');
            DB::reconnect('mysql');
            MySql84Environment::assertRunnerEnvironment();
            $connectionId = $this->connectionId();
            $ledger = app(EmploymentContractVersionLedger::class);

            DB::beginTransaction();
            $snapshot = $ledger->history($contractId);
            RoleLockBarrier::announce($this->barrierRoot, 'child.ready', [
                'connection_id' => $connectionId,
                'snapshot' => $snapshot,
            ]);
            RoleLockBarrier::waitFor($this->barrierRoot, 'go', 30.0);
            RoleLockBarrier::announce($this->barrierRoot, 'child.try', ['connection_id' => $connectionId]);

            $append = $ledger->append(
                contractId: $contractId,
                employmentId: $employmentId,
                changeType: 'AMENDMENT',
                effectiveFrom: '2026-02-01',
                effectiveTo: '2026-12-31',
                reason: 'Synthetic source B',
                snapshot: [
                    'agreed_salary_minor' => 200_000,
                    'agreed_currency' => 'EUR',
                    'marker' => 'source-b',
                ],
                actorUserId: null,
                sourceType: 'MYSQL84_CONCURRENCY',
                sourceId: $sourceId,
            );
            $retry = $ledger->append(
                contractId: $contractId,
                employmentId: $employmentId,
                changeType: 'AMENDMENT',
                effectiveFrom: '2026-02-01',
                effectiveTo: '2026-12-31',
                reason: 'Synthetic source B retry',
                snapshot: [
                    'agreed_salary_minor' => 999_999,
                    'agreed_currency' => 'XXX',
                    'marker' => 'retry-must-not-rewrite',
                ],
                actorUserId: null,
                sourceType: 'MYSQL84_CONCURRENCY',
                sourceId: $sourceId,
            );
            $sourceARetry = $ledger->append(
                contractId: $contractId,
                employmentId: $employmentId,
                changeType: 'AMENDMENT',
                effectiveFrom: '2026-01-01',
                effectiveTo: '2026-12-31',
                reason: 'Synthetic source A retry must not rewrite',
                snapshot: ['marker' => 'retry-a-must-not-rewrite'],
                actorUserId: null,
                sourceType: 'MYSQL84_CONCURRENCY',
                sourceId: $sourceAId,
            );
            $currentHistory = $ledger->history($contractId, currentRead: true);
            DB::commit();

            RoleLockBarrier::announce($this->barrierRoot, 'child.result', [
                'ok' => true,
                'append' => $append,
                'retry' => $retry,
                'source_a_retry' => $sourceARetry,
                'current_history_count' => count($currentHistory),
                'current_history' => $currentHistory,
            ]);
            exit(0);
        } catch (Throwable $exception) {
            if (DB::transactionLevel() > 0) {
                DB::rollBack();
            }

            RoleLockBarrier::announce($this->barrierRoot, 'child.result', [
                'ok' => false,
                'class' => $exception::class,
                'error' => $exception->getMessage(),
            ]);
            exit(1);
        }
    }

    private function connectionId(): int
    {
        return (int) DB::connection('mysql')->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
    }

    private function waitForEmploymentLockWait(int $requestingConnectionId, int $blockingConnectionId, int $employmentId): bool
    {
        if ($requestingConnectionId < 1 || $blockingConnectionId < 1) {
            throw new RuntimeException('MySQL lock-wait observation requires both connection IDs.');
        }

        $deadline = microtime(true) + 15.0;

        do {
            $wait = DB::selectOne(
                "SELECT l.OBJECT_NAME AS table_name, l.LOCK_DATA AS lock_data, l.INDEX_NAME AS index_name
                FROM performance_schema.data_lock_waits w
                JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID
                JOIN performance_schema.threads requesting ON requesting.THREAD_ID = w.REQUESTING_THREAD_ID
                JOIN performance_schema.threads blocking ON blocking.THREAD_ID = w.BLOCKING_THREAD_ID
                WHERE requesting.PROCESSLIST_ID = ? AND blocking.PROCESSLIST_ID = ?
                AND l.OBJECT_SCHEMA = DATABASE() AND l.LOCK_TYPE = 'RECORD' AND l.LOCK_MODE LIKE '%X%'
                AND l.OBJECT_NAME = 'employments' AND l.INDEX_NAME = 'PRIMARY' AND l.LOCK_STATUS = 'WAITING'",
                [$requestingConnectionId, $blockingConnectionId],
            );

            if ($wait !== null) {
                $this->assertSame('employments', $wait->table_name);
                $this->assertSame('PRIMARY', $wait->index_name);
                $this->assertSame((string) $employmentId, trim((string) $wait->lock_data, " '"));
                fwrite(STDERR, sprintf(
                    "MYSQL84_EMPLOYMENT_LOCK_WAIT requesting_connection_id=%d blocking_connection_id=%d table=employments lock_data=%s\n",
                    $requestingConnectionId,
                    $blockingConnectionId,
                    (string) $wait->lock_data,
                ));

                return true;
            }

            usleep(20_000);
        } while (microtime(true) < $deadline);

        return false;
    }

    private function reapChild(int $childPid): void
    {
        if ($childPid < 1) {
            return;
        }

        $status = 0;
        $result = pcntl_waitpid($childPid, $status, WNOHANG);

        if ($result === 0) {
            posix_kill($childPid, SIGTERM);
            pcntl_waitpid($childPid, $status);
        }
    }
}
