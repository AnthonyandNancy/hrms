<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthoritySource;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RoleLockBarrier;
use Tests\Support\PeopleScenario;
use Tests\TestCase;

/**
 * R07: two real connections, one real production entrypoint and one real role
 * delete. The writer pauses while it holds the `roles` row lock, then the
 * delete blocks on that same row. The wait is read from
 * performance_schema.data_lock_waits, never inferred from timing.
 */
final class MySql84RoleWriterServiceConcurrencyTest extends TestCase
{
    use AuthenticatesRequests;

    /** @var list<array{process: resource, stdout: resource, stderr: string, file: string}> */
    private array $workers = [];

    private string $barrierRoot = '';

    protected function setUp(): void
    {
        parent::setUp();

        $this->barrierRoot = sys_get_temp_dir().'/v27-barrier-root-'.bin2hex(random_bytes(6));

        if (! mkdir($this->barrierRoot, 0700, true) && ! is_dir($this->barrierRoot)) {
            throw new RuntimeException('Unable to create the R07 barrier root directory.');
        }
    }

    protected function tearDown(): void
    {
        if ($this->barrierRoot !== '' && is_dir($this->barrierRoot)) {
            @rmdir($this->barrierRoot);
        }

        parent::tearDown();
    }

    /**
     * @return iterable<string, array{0: string, 1: string}>
     */
    public static function writerKinds(): iterable
    {
        yield 'HTTP role binding replacement' => ['http_replace', 'http'];
        yield 'Workflow template writer' => ['workflow_create', 'workflow'];
        yield 'Notice ROLE audience writer' => ['notice_create', 'notice'];
    }

    #[DataProvider('writerKinds')]
    public function test_real_writer_first_then_real_role_delete_sees_reference_without_orphan(
        string $action,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $this->roleCodeFor($action, $suffix);
        $marker = 'r07-writer-first-'.strtolower($suffix);
        $barrier = RoleLockBarrier::create($this->barrierRoot);

        // The compiled catalog must be published before any fixture authority
        // exists: publishing after would look like a security reduction.
        $this->publishCatalog();

        $fixture = $this->fixture($action, $roleCode, $marker);

        try {
            $writer = $this->startWorker([
                'role' => 'writer',
                'slot' => 'writer',
                'action' => $action,
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);

            $writerReady = RoleLockBarrier::waitFor($barrier, 'writer.ready', 60.0);
            $writerLocked = RoleLockBarrier::waitFor($barrier, 'writer.locked', 60.0);

            $this->assertSame($action, $writerLocked['action'] ?? null);
            $this->assertSame($roleCode, $writerLocked['role_code'] ?? null);

            $deleter = $this->startWorker([
                'role' => 'deleter',
                'slot' => 'deleter',
                'action' => 'delete',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
            ]);

            // The deleter blocks inside lockForUpdate(), so it cannot announce
            // `deleter.locked` before the writer releases. Only its pre-entry
            // connection identity is available while the wait is happening.
            $deleterReady = RoleLockBarrier::waitFor($barrier, 'deleter.ready', 60.0);

            $observed = $this->requireObservedRoleLockWait(
                (int) $writerLocked['connection_id'],
                (int) $deleterReady['connection_id'],
                $roleCode,
            );

            RoleLockBarrier::release($barrier, 'release');

            $writerResult = RoleLockBarrier::waitFor($barrier, 'writer.result', 60.0);
            $this->assertTrue($writerResult['ok'] ?? false, json_encode($writerResult, JSON_THROW_ON_ERROR));

            $this->finishWorker($writer);

            $deleterResult = RoleLockBarrier::waitFor($barrier, 'deleter.result', 60.0);
            $this->finishWorker($deleter);
            $this->assertWorkerFailed($deleterResult);

            // RoleAdminService checks domain references BEFORE holders, so the
            // reason follows the reference kind the entrypoint wrote.
            $expectedReason = in_array($action, ['workflow_create', 'notice_create'], true)
                ? 'ROLE_REFERENCED'
                : 'ROLE_IN_USE';
            $this->assertSame($expectedReason, $deleterResult['reason'] ?? null, json_encode($deleterResult, JSON_THROW_ON_ERROR));

            $this->assertTrue($observed['waited'], 'No performance_schema lock wait was observed for the delete.');
            // The conflict must protect the role: a referenced role survives.
            $this->assertNotNull(Role::query()->whereKey($roleCode)->first(), 'The referenced role was deleted.');
            $this->assertSame(0, $this->orphanCount($roleCode), 'The delete left orphaned authority rows.');
        } finally {
            $this->cleanup($barrier, $roleCode, $fixture);
        }
    }

    #[DataProvider('writerKinds')]
    public function test_real_role_delete_first_then_real_writer_fails_without_orphan(
        string $action,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $this->roleCodeFor($action, $suffix);
        $marker = 'r07-delete-first-'.strtolower($suffix);
        $barrier = RoleLockBarrier::create($this->barrierRoot);

        // The compiled catalog must be published before any fixture authority
        // exists: publishing after would look like a security reduction.
        $this->publishCatalog();

        $fixture = $this->fixture($action, $roleCode, $marker);

        try {
            $deleter = $this->startWorker([
                'role' => 'deleter',
                'slot' => 'deleter',
                'action' => 'delete',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
            ]);

            $deleterReady = RoleLockBarrier::waitFor($barrier, 'deleter.ready', 60.0);
            $deleterLocked = RoleLockBarrier::waitFor($barrier, 'deleter.locked', 60.0);

            $writer = $this->startWorker([
                'role' => 'writer',
                'slot' => 'writer',
                'action' => $action,
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);

            // The writer blocks inside its role lock, so it cannot announce
            // `writer.locked` until the deleter releases the row.
            $writerReady = RoleLockBarrier::waitFor($barrier, 'writer.ready', 60.0);

            $observed = $this->requireObservedRoleLockWait(
                (int) $deleterLocked['connection_id'],
                (int) $writerReady['connection_id'],
                $roleCode,
            );

            RoleLockBarrier::release($barrier, 'release');

            $deleterResult = RoleLockBarrier::waitFor($barrier, 'deleter.result', 60.0);
            $this->assertTrue($deleterResult['ok'] ?? false, json_encode($deleterResult, JSON_THROW_ON_ERROR));
            $this->finishWorker($deleter);

            $writerResult = RoleLockBarrier::waitFor($barrier, 'writer.result', 60.0);
            $this->finishWorker($writer);
            $this->assertWorkerFailed($writerResult);

            $this->assertTrue($observed['waited'], 'No performance_schema lock wait was observed for the writer.');
            // The delete committed first, so the late writer must not revive it.
            $this->assertNull(Role::query()->whereKey($roleCode)->first(), 'The deleted role was resurrected.');
            $this->assertSame(0, $this->orphanCount($roleCode), 'The failed writer left orphaned authority rows.');
        } finally {
            $this->cleanup($barrier, $roleCode, $fixture);
        }
    }

    /**
     * CLI bind-role only accepts catalog-owned roles, and those roles are
     * PROTECTED: RoleAdminService refuses to delete them before it ever takes a
     * row lock. The CLI cell therefore proves the same `roles` PRIMARY RECORD
     * lock through two real CLI writers competing for the same role instead of
     * inventing a delete that production would reject.
     */
    public function test_cli_writer_first_then_second_cli_writer_blocks_on_the_same_role_row(): void
    {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = 'SYSTEM_ADMIN';
        $marker = 'r07-cli-first-'.strtolower($suffix);
        $barrier = RoleLockBarrier::create($this->barrierRoot);
        $fixture = $this->fixture('cli_bind', $roleCode, $marker);

        $secondUser = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        try {
            $first = $this->startWorker([
                'role' => 'writer',
                'slot' => 'first',
                'action' => 'cli_bind',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);

            $firstLocked = RoleLockBarrier::waitFor($barrier, 'first.locked', 60.0);

            $second = $this->startWorker([
                'role' => 'writer',
                'slot' => 'second',
                'action' => 'cli_bind',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                'target_user_id' => (int) $secondUser->id,
            ]);

            $secondReady = RoleLockBarrier::waitFor($barrier, 'second.ready', 60.0);

            $observed = $this->requireObservedRoleLockWait(
                (int) $firstLocked['connection_id'],
                (int) $secondReady['connection_id'],
                $roleCode,
            );

            RoleLockBarrier::release($barrier, 'release');

            $firstResult = RoleLockBarrier::waitFor($barrier, 'first.result', 60.0);
            $secondResult = RoleLockBarrier::waitFor($barrier, 'second.result', 60.0);

            $this->assertTrue($observed['waited'], 'No performance_schema lock wait was observed for the second CLI writer.');
            $this->assertTrue(
                ($firstResult['ok'] ?? false) || ($secondResult['ok'] ?? false),
                'At least one CLI writer must succeed.',
            );
            $this->assertSame(1, (int) Role::query()->whereKey($roleCode)->count(), 'The shared role directory row was lost.');
            $this->assertGreaterThan(0, RoleCapability::query()->where('role_code', $roleCode)->count(), 'Catalog grants for the role were lost.');

            $this->finishWorker($first);
            $this->finishWorker($second);
        } finally {
            $this->cleanup($barrier, $roleCode, $fixture);
        }
    }

    public function test_cli_second_writer_first_then_first_cli_writer_blocks_on_the_same_role_row(): void
    {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = 'SYSTEM_ADMIN';
        $marker = 'r07-cli-second-'.strtolower($suffix);
        $barrier = RoleLockBarrier::create($this->barrierRoot);
        $this->publishCatalog();

        $fixture = $this->fixture('cli_bind', $roleCode, $marker);
        $secondUser = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        try {
            $holder = $this->startWorker([
                'role' => 'writer',
                'slot' => 'holder',
                'action' => 'cli_bind',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                'target_user_id' => (int) $secondUser->id,
            ]);

            $holderLocked = RoleLockBarrier::waitFor($barrier, 'holder.locked', 60.0);

            $contender = $this->startWorker([
                'role' => 'writer',
                'slot' => 'contender',
                'action' => 'cli_bind',
                'barrier' => $barrier,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);

            $contenderReady = RoleLockBarrier::waitFor($barrier, 'contender.ready', 60.0);

            $observed = $this->requireObservedRoleLockWait(
                (int) $holderLocked['connection_id'],
                (int) $contenderReady['connection_id'],
                $roleCode,
            );

            RoleLockBarrier::release($barrier, 'release');

            $holderResult = RoleLockBarrier::waitFor($barrier, 'holder.result', 60.0);
            $contenderResult = RoleLockBarrier::waitFor($barrier, 'contender.result', 60.0);

            $this->assertTrue($observed['waited'], 'No performance_schema lock wait was observed for the competing CLI writer.');
            $this->assertTrue(
                ($holderResult['ok'] ?? false) || ($contenderResult['ok'] ?? false),
                'At least one CLI writer must succeed.',
            );
            $this->assertSame(1, (int) Role::query()->whereKey($roleCode)->count(), 'The shared role directory row was lost.');

            $this->finishWorker($holder);
            $this->finishWorker($contender);
        } finally {
            $this->cleanup($barrier, $roleCode, $fixture);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function fixture(string $action, string $roleCode, string $marker): array
    {
        $this->seedRole($roleCode);

        $actor = User::factory()->create([
            'auth_version' => 1,
            'is_privileged' => true,
        ]);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->enableMfa($actor);

        $employmentId = $this->attachEmployment($actor);

        $capabilities = match ($action) {
            'http_replace' => ['iam.user.assign-roles'],
            'workflow_create' => ['workflow.template.manage'],
            'notice_create' => ['engagement.notice.manage'],
            default => [],
        };

        // The escalation guard requires the actor's own grants to cover the
        // capability, anchor and field profile being delegated. Mirror the
        // fixture role's own grant shape (COMPANY / P1_INTERNAL) so this test
        // exercises the row lock, not an unrelated ceiling rejection.
        $actorCapabilities = $action === 'http_replace'
            ? ['iam.user.assign-roles', 'people.employee.read']
            : $capabilities;

        foreach ($actorCapabilities as $capability) {
            $profile = $capability === 'people.employee.read'
                ? FieldProfile::P1_INTERNAL
                : FieldProfile::P3_RESTRICTED;

            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, $profile)
                ->openEnded()
                ->create([
                    'capability_code' => $capability,
                    'purpose_code' => 'R07_SYNTHETIC',
                    'source_type' => 'TEST',
                    'source_binding_key' => substr(strtoupper(hash('sha256', $marker.$capability)), 0, 26),
                    'valid_from' => '2025-01-01 00:00:00',
                ]);
        }

        return [
            'target_user_id' => (int) $target->id,
            'actor_user_id' => (int) $actor->id,
            'actor_employment_id' => $employmentId,
            'username' => (string) $actor->username,
            'password' => 'Correct-Horse-9!',
            'business_date' => '2026-11-23',
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
        ];
    }

    private function roleCodeFor(string $action, string $suffix): string
    {
        return $action === 'cli_bind'
            ? 'SYSTEM_ADMIN'
            : 'R07_'.strtoupper($action).'_'.$suffix;
    }

    private function seedRole(string $roleCode): void
    {
        // The CLI path only accepts catalog-owned roles, so SYSTEM_ADMIN is
        // created by iam:sync-catalog rather than by this fixture.
        if ($roleCode === 'SYSTEM_ADMIN') {
            return;
        }

        if (Role::query()->whereKey($roleCode)->exists()) {
            throw new RuntimeException('R07 fixture requires a fresh role code: '.$roleCode);
        }

        Role::query()->create([
            'code' => $roleCode,
            'name' => $roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic R07 role',
            'expires_at' => null,
        ]);

        RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }

    private function attachEmployment(User $user): int
    {
        $scenario = new PeopleScenario(app(Clock::class));
        $suffix = strtoupper(bin2hex(random_bytes(4)));
        $employment = $scenario->employment($scenario->person(), 'R07-'.$suffix);
        $orgUnit = $scenario->orgUnit('R07-ORG-'.$suffix);
        $scenario->assignment($employment, $orgUnit);
        $scenario->userLink((int) $user->id, $employment);

        $employmentId = app(PeopleDirectory::class)->employmentForUser((int) $user->id);

        if ($employmentId === null || $employmentId <= 0) {
            throw new RuntimeException('R07 fixture could not link an employment to the actor.');
        }

        return $employmentId;
    }

    private function publishCatalog(): void
    {
        $code = \Illuminate\Support\Facades\Artisan::call('iam:sync-catalog', ['--reason' => 'R07 synthetic fixture']);
        $out = \Illuminate\Support\Facades\Artisan::output();

        if ($code !== 0) {
            throw new RuntimeException('R07 catalog publication failed: '.$out);
        }

        // iam:sync-catalog publishes the capability/page catalog only. The
        // code-owned role directory (including SYSTEM_ADMIN) is created by the
        // preset seeder, and iam:bind-role requires that row to exist and be
        // lockable.
        $presetCode = \Illuminate\Support\Facades\Artisan::call('iam:seed-role-presets');
        $presetOut = \Illuminate\Support\Facades\Artisan::output();

        if ($presetCode !== 0) {
            throw new RuntimeException('R07 role preset seeding failed: '.$presetOut);
        }
    }

    private function catalogVersion(): int
    {
        return (int) DB::table('iam_catalog_revisions')->max('version');
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{process: resource, stdout: resource, stderr: string, file: string}
     */
    private function startWorker(array $payload): array
    {
        $payloadFile = $this->payloadFile($payload);
        $stderrFile = $payloadFile.'.stderr';

        $command = [
            PHP_BINARY,
            '-d',
            'memory_limit=1G',
            base_path('tests/Support/MySql84/service_writer_worker.php'),
            $payloadFile,
        ];

        $descriptors = [1 => ['pipe', 'w'], 2 => ['file', $stderrFile, 'w']];
        $process = proc_open($command, $descriptors, $pipes, base_path());

        if (! is_resource($process)) {
            throw new RuntimeException('Unable to start the R07 worker process.');
        }

        /** @var array{process: resource, stdout: resource, stderr: string, file: string} $worker */
        $worker = ['process' => $process, 'stdout' => $pipes[1], 'stderr' => $stderrFile, 'file' => $payloadFile];
        $this->workers[] = $worker;

        return $worker;
    }

    /**
     * @param  array<string, mixed>  $worker
     */
    private function finishWorker(array $worker): int
    {
        $stdout = (string) stream_get_contents($worker['stdout']);
        fclose($worker['stdout']);
        $status = proc_close($worker['process']);

        if ($status !== 0 && is_file($worker['stderr'])) {
            $stderr = (string) file_get_contents($worker['stderr']);

            if ($stderr !== '') {
            }
        }

        if (trim($stdout) !== '') {
        }

        return $status;
    }

    /**
     * @param  array<string, mixed>  $result
     */
    private function assertWorkerFailed(array $result): void
    {
        $this->assertFalse(
            $result['ok'] ?? true,
            'The worker unexpectedly succeeded: '.json_encode($result, JSON_THROW_ON_ERROR),
        );
    }

    /**
     * @return array{waited: bool, row: array<string, mixed>|null}
     */
    private function requireObservedRoleLockWait(int $holderConnectionId, int $waiterConnectionId, string $roleCode): array
    {
        // THREAD_ID (performance_schema) is not CONNECTION_ID(); map the worker
        // connection ids through performance_schema.threads.
        $deadline = microtime(true) + 30.0;
        $holderThread = $this->threadIdForConnection($holderConnectionId);
        $waiterThread = $this->threadIdForConnection($waiterConnectionId);

        do {
            $row = DB::selectOne(
                'SELECT w.REQUESTING_THREAD_ID AS requesting, w.BLOCKING_THREAD_ID AS blocking,'
                .' l.LOCK_MODE AS lock_mode, l.LOCK_STATUS AS lock_status, l.LOCK_DATA AS lock_data'
                .' FROM performance_schema.data_lock_waits w'
                .' JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID'
                .' WHERE l.OBJECT_SCHEMA = DATABASE() AND l.OBJECT_NAME = ? AND l.INDEX_NAME = ?'
                .' AND l.LOCK_TYPE = ?',
                ['roles', 'PRIMARY', 'RECORD'],
            );

            if ($row !== null
                && (int) $row->requesting === $waiterThread
                && (int) $row->blocking === $holderThread
                && str_contains((string) $row->lock_mode, 'X')) {
                // LOCK_DATA renders the key with SQL quoting, so compare on the
                // unquoted value.
                $this->assertSame($roleCode, trim((string) $row->lock_data, " '"), 'Lock wait was on a different row.');

                return ['waited' => true, 'row' => (array) $row];
            }

            usleep(100000);
        } while (microtime(true) < $deadline);

        throw new RuntimeException(
            'Timed out waiting for an InnoDB lock wait on roles/'.$roleCode
            .' between holder connection '.$holderConnectionId.' and waiter connection '.$waiterConnectionId.'.',
        );
    }

    private function threadIdForConnection(int $connectionId): int
    {
        $deadline = microtime(true) + 15.0;

        do {
            $threadId = DB::table('performance_schema.threads')
                ->where('PROCESSLIST_ID', $connectionId)
                ->value('THREAD_ID');

            if ($threadId !== null) {
                return (int) $threadId;
            }

            usleep(100000);
        } while (microtime(true) < $deadline);

        throw new RuntimeException('Unable to resolve THREAD_ID for connection '.$connectionId.'.');
    }

    /**
     * An orphan is authority that references a role code that no longer exists
     * in the directory. Surviving holders of a role that still exists are not
     * orphans: refusing the delete is the correct outcome.
     */
    private function orphanCount(string $roleCode): int
    {
        if (Role::query()->whereKey($roleCode)->exists()) {
            return 0;
        }

        return AuthorityBinding::query()
            ->where('capability_code', 'people.employee.read')
            ->where('purpose_code', RoleAuthoritySource::purposeCode($roleCode))
            ->count();
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function payloadFile(array $payload): string
    {
        $file = tempnam(sys_get_temp_dir(), 'r07-worker-');

        if ($file === false) {
            throw new RuntimeException('Unable to create the R07 worker payload file.');
        }

        file_put_contents($file, json_encode($payload, JSON_THROW_ON_ERROR));

        return $file;
    }

    /**
     * @param  array<string, mixed>  $fixture
     */
    private function cleanup(string $barrier, string $roleCode, array $fixture): void
    {
        RoleLockBarrier::release($barrier, 'release');

        foreach ($this->workers as $worker) {
            if (is_resource($worker['process'])) {
                proc_terminate($worker['process']);
            }

            if (is_resource($worker['stdout'])) {
                fclose($worker['stdout']);
            }

            if (is_resource($worker['process'])) {
                proc_close($worker['process']);
            }

            @unlink($worker['file']);
            @unlink($worker['stderr']);
        }

        $this->workers = [];
        RoleLockBarrier::destroy($barrier);

        DB::table('authority_bindings')->where('purpose_code', 'R07_SYNTHETIC')->delete();
        DB::table('authority_bindings')->where('principal_id', (int) ($fixture['target_user_id'] ?? 0))->delete();
        DB::table('user_roles')->where('role_code', $roleCode)->delete();

        // SYSTEM_ADMIN is a shared, catalog-owned role. Its directory row and
        // grants belong to the catalog sync, not to this fixture, so only the
        // bindings created here are removed.
        if ($roleCode !== 'SYSTEM_ADMIN') {
            DB::table('role_capabilities')->where('role_code', $roleCode)->delete();
            DB::table('roles')->where('code', $roleCode)->delete();
        }
    }
}
