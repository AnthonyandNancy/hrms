<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\RoleAdminService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\MySql84\MySql84Environment;
use Tests\TestCase;

final class MySql84RoleWriterServiceConcurrencyTest extends TestCase
{
    /**
     * @return iterable<string, array{0: string, 1: string, 2: string}>
     */
    public static function writerKinds(): iterable
    {
        yield 'CLI bind-role' => ['cli_bind', 'user_roles', 'cli'];
        yield 'HTTP role binding replacement' => ['http_replace', 'user_roles', 'http'];
        yield 'Workflow template writer' => ['workflow_create', 'workflow_templates', 'workflow'];
        yield 'Notice ROLE audience writer' => ['notice_create', 'notices', 'notice'];
    }

    #[DataProvider('writerKinds')]
    public function test_real_writer_first_then_real_role_delete_sees_reference_without_orphan(
        string $action,
        string $ownerTable,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();
        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $label === 'cli' ? 'SYSTEM_ADMIN' : 'MYSQL84_WRITER_'.strtoupper($label).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_'.$suffix;
        $fixture = $this->fixture($action, $roleCode, $marker);
        $triggerName = 'v27_'.strtolower($suffix).'_writer';
        $markerTable = 'v27_'.strtolower($suffix).'_writer_marker';
        $worker = null;
        $payloadFile = null;
        $outputFile = null;

        try {
            $this->createPauseTrigger($ownerTable, $triggerName, $markerTable);
            $payloadFile = $this->payloadFile([
                'action' => $action,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);
            $outputFile = tempnam(sys_get_temp_dir(), 'v27_service_writer_');
            $worker = $this->startWorker($payloadFile, $outputFile);

            $this->waitForMarker($markerTable, $worker, $outputFile);
            $conflict = $this->deleteRoleExpectingReference($roleCode);
            $this->assertContains($conflict, ['ROLE_IN_USE', 'ROLE_REFERENCED']);

            $status = $this->finishWorker($worker);
            $worker = null;
            $output = (string) file_get_contents($outputFile);
            $this->assertSame(0, $status, $output);
            $decoded = json_decode(trim($output), true, 512, JSON_THROW_ON_ERROR);
            $this->assertTrue((bool) ($decoded['ok'] ?? false), $output);
            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
            $this->assertGreaterThanOrEqual(1, $this->ownerReferenceCount($ownerTable, $roleCode, $marker));
        } finally {
            if ($worker !== null) {
                $this->finishWorker($worker);
            }
            $this->dropPauseTrigger($ownerTable, $triggerName, $markerTable);
            $this->cleanupFixture($action, $roleCode, $marker, $fixture);
            foreach ([$payloadFile, $outputFile] as $file) {
                if (is_string($file) && is_file($file)) {
                    unlink($file);
                }
            }
        }
    }

    #[DataProvider('writerKinds')]
    public function test_real_role_delete_first_then_real_writer_fails_without_orphan(
        string $action,
        string $ownerTable,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();
        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $label === 'cli' ? 'SYSTEM_ADMIN' : 'MYSQL84_DELETE_'.strtoupper($label).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_DEL_'.$suffix;
        $fixture = $this->fixture($action, $roleCode, $marker);
        $worker = null;
        $payloadFile = null;
        $outputFile = null;

        try {
            app(RoleAdminService::class)->delete($roleCode);
            $this->assertNull(DB::table('roles')->where('code', $roleCode)->first());

            $payloadFile = $this->payloadFile([
                'action' => $action,
                'role_code' => $roleCode,
                'marker' => $marker,
                ...$fixture,
            ]);
            $outputFile = tempnam(sys_get_temp_dir(), 'v27_service_writer_');
            $worker = $this->startWorker($payloadFile, $outputFile);
            $status = $this->finishWorker($worker);
            $worker = null;
            $output = (string) file_get_contents($outputFile);

            $this->assertSame(1, $status, $output);
            $decoded = json_decode(trim($output), true, 512, JSON_THROW_ON_ERROR);
            $this->assertFalse((bool) ($decoded['ok'] ?? true), $output);
            $this->assertSame(0, $this->ownerReferenceCount($ownerTable, $roleCode, $marker));
        } finally {
            if ($worker !== null) {
                $this->finishWorker($worker);
            }
            $this->cleanupFixture($action, $roleCode, $marker, $fixture);
            foreach ([$payloadFile, $outputFile] as $file) {
                if (is_string($file) && is_file($file)) {
                    unlink($file);
                }
            }
        }
    }

    /**
     * @return array{user_id: int, actor_user_id: int, auth_version: int, expected_version: int, catalog_version: int}
     */
    private function fixture(string $action, string $roleCode, string $marker): array
    {
        $this->seedRole($roleCode);
        $actor = User::factory()->create(['auth_version' => 1]);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        if ($action === 'notice_create') {
            AuthorityBinding::query()->create([
                'principal_id' => (int) $actor->id,
                'capability_code' => CapabilityWildcard::WILDCARD,
                'anchor_type' => AnchorType::SELF->value,
                'anchor_id' => null,
                'anchor_key' => 0,
                'field_profile' => FieldProfile::P3_RESTRICTED->value,
                'purpose_code' => 'SYNTHETIC',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
                'source_type' => 'TEST',
                'source_id' => null,
                'source_binding_key' => substr(strtoupper(hash('sha256', $marker)), 0, 26),
                'auth_version' => 1,
                'created_at' => now(),
            ]);
        }

        return [
            'user_id' => (int) $target->id,
            'actor_user_id' => (int) $actor->id,
            'auth_version' => 1,
            'expected_version' => 1,
            'catalog_version' => 0,
        ];
    }

    private function seedRole(string $roleCode): void
    {
        DB::table('roles')->insert([
            'code' => $roleCode,
            'name' => 'Synthetic service writer concurrency role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic MySQL service writer concurrency fixture',
            'expires_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function createPauseTrigger(string $ownerTable, string $triggerName, string $markerTable): void
    {
        DB::statement("DROP TRIGGER IF EXISTS `{$triggerName}`");
        DB::statement("DROP TABLE IF EXISTS `{$markerTable}`");
        DB::statement("CREATE TABLE `{$markerTable}` (`id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, `created_at` DATETIME(6) NOT NULL) ENGINE=MyISAM");
        DB::statement(
            "CREATE TRIGGER `{$triggerName}` BEFORE INSERT ON `{$ownerTable}` FOR EACH ROW "
            ."BEGIN INSERT INTO `{$markerTable}` (`created_at`) VALUES (NOW(6)); "
            .'SET @v27_writer_sleep = SLEEP(2); END',
        );
    }

    private function dropPauseTrigger(string $ownerTable, string $triggerName, string $markerTable): void
    {
        try {
            DB::statement("DROP TRIGGER IF EXISTS `{$triggerName}`");
            DB::statement("DROP TABLE IF EXISTS `{$markerTable}`");
        } catch (\Throwable) {
            // Cleanup is best-effort inside the dedicated test database.
        }
    }

    /** @param array{process: resource, pipes: array<int, resource>} $worker */
    private function waitForMarker(string $markerTable, array $worker, string $outputFile): void
    {
        for ($attempt = 0; $attempt < 200; $attempt++) {
            if ((int) DB::table($markerTable)->count() > 0) {
                return;
            }
            $status = proc_get_status($worker['process']);
            if (! $status['running']) {
                throw new RuntimeException('Service writer exited before acquiring the role lock: '.(string) file_get_contents($outputFile));
            }
            usleep(50000);
        }

        throw new RuntimeException('Timed out waiting for the service writer role-lock marker: '.(string) file_get_contents($outputFile));
    }

    private function deleteRoleExpectingReference(string $roleCode): string
    {
        try {
            app(RoleAdminService::class)->delete($roleCode);
            $this->fail('Role delete unexpectedly succeeded while a concurrent writer held a reference.');
        } catch (ConflictException $exception) {
            return (string) ($exception->details()['reason'] ?? '');
        }
    }

    /** @param array<string, mixed> $payload */
    private function payloadFile(array $payload): string
    {
        $path = tempnam(sys_get_temp_dir(), 'v27_service_payload_');
        file_put_contents($path, json_encode($payload, JSON_THROW_ON_ERROR));

        return $path;
    }

    /** @return array{process: resource, pipes: array<int, resource>} */
    private function startWorker(string $payloadFile, string $outputFile): array
    {
        $descriptors = [
            0 => ['file', '/dev/null', 'r'],
            1 => ['file', $outputFile, 'w'],
            2 => ['file', $outputFile, 'a'],
        ];
        $process = proc_open(
            [PHP_BINARY, __DIR__.'/../../Support/MySql84/service_writer_worker.php', $payloadFile],
            $descriptors,
            $pipes,
            base_path(),
        );
        if (! is_resource($process)) {
            throw new RuntimeException('Unable to start service writer worker.');
        }

        return ['process' => $process, 'pipes' => $pipes];
    }

    /** @param array{process: resource, pipes: array<int, resource>} $worker */
    private function finishWorker(array $worker): int
    {
        $deadline = microtime(true) + 30.0;
        $timedOut = false;
        do {
            $status = proc_get_status($worker['process']);
            if ($status['running'] && microtime(true) >= $deadline) {
                $timedOut = true;
                proc_terminate($worker['process']);
                usleep(100000);
                $status = proc_get_status($worker['process']);
                break;
            }
            if ($status['running']) {
                usleep(50000);
            }
        } while ($status['running']);

        foreach ($worker['pipes'] as $pipe) {
            if (is_resource($pipe)) {
                fclose($pipe);
            }
        }

        $exitCode = is_resource($worker['process']) ? (proc_close($worker['process']) ?: $status['exitcode']) : $status['exitcode'];
        if ($timedOut) {
            throw new RuntimeException('Service writer worker exceeded the 30 second deadline and was terminated.');
        }

        return $exitCode;
    }

    private function ownerReferenceCount(string $ownerTable, string $roleCode, string $marker): int
    {
        return match ($ownerTable) {
            'user_roles' => (int) DB::table('user_roles')->where('role_code', $roleCode)->count(),
            'workflow_templates' => (int) DB::table('workflow_templates')->where('code', $marker)->count(),
            'notices' => (int) DB::table('notices')->where('title', $marker)->count(),
            default => 0,
        };
    }

    /** @param array<string, mixed> $fixture */
    private function cleanupFixture(string $action, string $roleCode, string $marker, array $fixture): void
    {
        try {
            DB::table('user_roles')->where('role_code', $roleCode)->delete();
            DB::table('workflow_templates')->where('code', $marker)->delete();
            DB::table('notices')->where('title', $marker)->delete();
            DB::table('authority_bindings')->whereIn('principal_id', [(int) $fixture['user_id'], (int) $fixture['actor_user_id']])->delete();
            DB::table('roles')->where('code', $roleCode)->delete();
            DB::table('users')->whereIn('id', [(int) $fixture['user_id'], (int) $fixture['actor_user_id']])->delete();
        } catch (\Throwable) {
            // Best-effort cleanup in the isolated test database.
        }
    }
}
