<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\MySql84\MySql84Environment;
use Tests\TestCase;

final class MySql84RoleReferenceDeleteConcurrencyTest extends TestCase
{
    /**
     * @return iterable<string, array{0: string, 1: string, 2: string}>
     */
    public static function referenceKinds(): iterable
    {
        yield 'CLI binding' => ['insert_user_role', 'user_roles', 'cli'];
        yield 'HTTP assignment' => ['insert_user_role', 'user_roles', 'http'];
        yield 'Workflow template' => ['insert_workflow_ref', 'workflow', 'workflow'];
        yield 'Notice role audience' => ['insert_notice_ref', 'notices', 'notice'];
    }

    #[DataProvider('referenceKinds')]
    public function test_writer_first_commits_then_delete_observes_the_reference(
        string $insertCommand,
        string $referenceKey,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();
        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = 'MYSQL84_REF_'.strtoupper(substr($label, 0, 4)).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_'.$suffix;
        $writer = null;
        $deleter = null;

        try {
            $this->seedRole($roleCode);
            $writer = $this->startWorker();
            $this->assertCommand($writer, ['cmd' => 'begin']);
            $this->assertCommand($writer, ['cmd' => 'lock_role', 'role' => $roleCode]);
            $this->assertLocked($writer);
            $this->assertCommand($writer, [
                'cmd' => $insertCommand,
                'role' => $roleCode,
                'marker' => $marker,
                'user_id' => random_int(100000, 900000),
            ]);

            $deleter = $this->startWorker();
            $this->assertCommand($deleter, ['cmd' => 'begin']);
            $this->send($deleter, ['cmd' => 'lock_role', 'role' => $roleCode]);
            $this->assertPhase($this->read($deleter), 'attempting');

            $this->assertCommand($writer, ['cmd' => 'commit']);
            $this->closeWorker($writer);
            $writer = null;

            $this->assertLocked($deleter);
            $counts = $this->assertCommand($deleter, ['cmd' => 'count_refs', 'role' => $roleCode]);
            $this->assertGreaterThan(0, (int) $counts['references'][$referenceKey], json_encode($counts, JSON_THROW_ON_ERROR));
            $this->assertCommand($deleter, ['cmd' => 'rollback']);
            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
            $this->assertGreaterThan(0, $this->referenceCount($referenceKey, $roleCode, $marker));
        } finally {
            $this->closeWorker($writer);
            $this->closeWorker($deleter);
            $this->cleanup($roleCode, $marker);
        }
    }

    #[DataProvider('referenceKinds')]
    public function test_delete_first_commits_then_writer_sees_missing_role_and_rolls_back(
        string $insertCommand,
        string $referenceKey,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();
        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = 'MYSQL84_DEL_'.strtoupper(substr($label, 0, 4)).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_DEL_'.$suffix;
        $writer = null;
        $deleter = null;

        try {
            $this->seedRole($roleCode);
            $deleter = $this->startWorker();
            $this->assertCommand($deleter, ['cmd' => 'begin']);
            $this->assertCommand($deleter, ['cmd' => 'lock_role', 'role' => $roleCode]);
            $this->assertLocked($deleter);

            $writer = $this->startWorker();
            $this->assertCommand($writer, ['cmd' => 'begin']);
            $this->send($writer, ['cmd' => 'lock_role', 'role' => $roleCode]);
            $this->assertPhase($this->read($writer), 'attempting');

            $this->assertCommand($deleter, ['cmd' => 'delete_role', 'role' => $roleCode]);
            $this->assertCommand($deleter, ['cmd' => 'commit']);
            $this->closeWorker($deleter);
            $deleter = null;

            $this->assertSame(false, $this->read($writer)['locked'] ?? null);
            $this->assertCommand($writer, ['cmd' => 'rollback']);
            $this->closeWorker($writer);
            $writer = null;

            $this->assertNull(DB::table('roles')->where('code', $roleCode)->first());
            $this->assertSame(0, $this->referenceCount($referenceKey, $roleCode, $marker));
        } finally {
            $this->closeWorker($writer);
            $this->closeWorker($deleter);
            $this->cleanup($roleCode, $marker);
        }
    }

    private function seedRole(string $roleCode): void
    {
        DB::table('roles')->insert([
            'code' => $roleCode,
            'name' => 'Synthetic concurrency role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic MySQL role reference concurrency fixture',
            'expires_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * @param  array{process: resource, pipes: array<int, resource>}  $worker
     * @param  array<string, mixed>  $command
     * @return array<string, mixed>
     */
    private function assertCommand(array $worker, array $command): array
    {
        $this->writeCommand($worker, $command);
        $response = $this->read($worker);

        return $response;
    }

    /**
     * @param  array{process: resource, pipes: array<int, resource>}  $worker
     * @param  array<string, mixed>  $command
     */
    private function writeCommand(array $worker, array $command): void
    {
        $encoded = json_encode($command, JSON_THROW_ON_ERROR)."\n";
        if (fwrite($worker['pipes'][0], $encoded) === false) {
            throw new RuntimeException('Unable to write to MySQL concurrency worker.');
        }
        fflush($worker['pipes'][0]);
    }

    /**
     * @param  array{process: resource, pipes: array<int, resource>}  $worker
     * @param  array<string, mixed>  $command
     */
    private function send(array $worker, array $command): void
    {
        $this->writeCommand($worker, $command);
    }

    /**
     * @param  array{process: resource, pipes: array<int, resource>}  $worker
     * @return array<string, mixed>
     */
    private function read(array $worker): array
    {
        $line = fgets($worker['pipes'][1]);

        if ($line === false) {
            $error = stream_get_contents($worker['pipes'][2]);
            throw new RuntimeException('MySQL concurrency worker did not respond: '.$error);
        }

        $response = json_decode(trim($line), true, 512, JSON_THROW_ON_ERROR);
        $this->assertTrue((bool) ($response['ok'] ?? false), json_encode($response, JSON_THROW_ON_ERROR));

        return $response;
    }

    /** @param array<string, mixed> $worker */
    private function assertLocked(array $worker): void
    {
        $response = $this->read($worker);
        $this->assertSame(true, $response['locked'] ?? null, json_encode($response, JSON_THROW_ON_ERROR));
    }

    /** @param array<string, mixed> $response */
    private function assertPhase(array $response, string $phase): void
    {
        $this->assertSame($phase, $response['phase'] ?? null, json_encode($response, JSON_THROW_ON_ERROR));
    }

    /** @return array{process: resource, pipes: array<int, resource>} */
    private function startWorker(): array
    {
        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];
        $process = proc_open(
            [PHP_BINARY, __DIR__.'/../../Support/MySql84/concurrency_worker.php'],
            $descriptors,
            $pipes,
            base_path(),
        );

        if (! is_resource($process)) {
            throw new RuntimeException('Unable to start MySQL concurrency worker.');
        }

        stream_set_timeout($pipes[1], 20);
        stream_set_timeout($pipes[2], 20);

        return ['process' => $process, 'pipes' => $pipes];
    }

    /** @param array<string, mixed>|null $worker */
    private function closeWorker(?array $worker): void
    {
        if ($worker === null) {
            return;
        }

        foreach ($worker['pipes'] as $pipe) {
            if (is_resource($pipe)) {
                fclose($pipe);
            }
        }
        if (is_resource($worker['process'])) {
            proc_terminate($worker['process']);
            proc_close($worker['process']);
        }
    }

    private function referenceCount(string $referenceKey, string $roleCode, string $marker): int
    {
        return match ($referenceKey) {
            'user_roles' => (int) DB::table('user_roles')->where('role_code', $roleCode)->count(),
            'workflow' => (int) DB::table('workflow_templates')->where('code', $marker)->count(),
            'notices' => (int) DB::table('notices')->where('title', $marker)->count(),
            default => 0,
        };
    }

    private function cleanup(string $roleCode, string $marker): void
    {
        DB::table('user_roles')->where('role_code', $roleCode)->delete();
        DB::table('workflow_templates')->where('code', $marker)->delete();
        DB::table('notices')->where('title', $marker)->delete();
        DB::table('roles')->where('code', $roleCode)->delete();
    }
}
