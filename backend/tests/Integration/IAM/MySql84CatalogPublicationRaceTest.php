<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\Support\MySql84\RoleLockBarrier;
use Tests\TestCase;

final class MySql84CatalogPublicationRaceTest extends TestCase
{
    use AuthenticatesRequests;

    private const GUARD = 'iam_catalog_publication_guard';

    private const REVISION = 'iam_catalog_revisions';

    private const PASSWORD = 'Correct-Horse-9!';

    private string $barrier;

    /** @var array<string, resource> */
    private array $processes = [];

    /** @var list<int> */
    private array $grantedActorIds = [];

    protected function setUp(): void
    {
        parent::setUp();
        MySql84Environment::assertRunnerEnvironment();
        $this->barrier = RoleLockBarrier::create(sys_get_temp_dir());
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->barrier)) {
                $this->stopWorkers();
                RoleLockBarrier::destroy($this->barrier);
            }

            if ($this->grantedActorIds !== []) {
                AuthorityBinding::query()->whereIn('principal_id', $this->grantedActorIds)->delete();
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_concurrent_first_publication(): void
    {
        $this->withEmptyCatalog(function (): void {
            $first = $this->publishWorker('first', 0, ['hold' => 'guard']);
            $this->waitFor('first.locked');
            $second = $this->publishWorker('second', 0);

            $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id']);
            $this->release('first');
            $result = $this->waitFor('first.result');
            $this->assertSame('published', $result['status'], json_encode($result, JSON_THROW_ON_ERROR));
            $this->assertSame([
                'status' => 'version_conflict',
                'expected_catalog_version' => 0,
                'current_catalog_version' => 1,
            ], $this->waitFor('second.result'));
            $this->assertDirectory(1);
            $this->assertSame('Synthetic catalog first', IamCatalogRevision::query()->sole()->reason);
        });
    }

    public function test_expired_lease_still_waits_on_publication_transaction(): void
    {
        $version = $this->installCatalog();
        $actor = $this->actor('iam.user.assign-roles');
        $target = User::factory()->create(['row_version' => 1]);
        $first = $this->publishWorker('first', $version, ['hold' => 'revision', 'shared_cache' => true, 'ttl' => 3]);
        $this->waitFor('first.locked');
        $owner = $this->leaseOwner();
        $this->assertNotNull($owner);
        $this->assertNotSame($first['connection_id'], $first['cache_connection_id']);

        $second = $this->publishWorker('second', $version, ['hold' => 'guard', 'shared_cache' => true, 'ttl' => 30]);
        $this->assertNotSame($second['connection_id'], $second['cache_connection_id']);
        $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id']);
        $successor = $this->leaseOwner();
        $this->assertNotNull($successor);
        $this->assertNotSame($owner, $successor);

        $role = $this->startWorker('role', [
            'role' => 'writer', 'action' => 'replace_bindings', 'role_code' => 'SUPER_ADMIN',
            'username' => $actor->username, 'password' => self::PASSWORD, 'target_user_id' => $target->id,
            'marker' => 'catalog-role-'.bin2hex(random_bytes(8)),
            'data' => [
                'expected_version' => (int) $target->row_version,
                'catalog_version' => $version,
                'bindings' => [],
                'reason' => 'Synthetic role version conflict',
            ],
        ], 'service_writer_worker.php');
        $this->observeWait(self::REVISION, (int) $first['connection_id'], (int) $role['connection_id']);

        $this->release('first');
        $result = $this->waitFor('first.result');
        $this->assertSame('published', $result['status'], json_encode($result, JSON_THROW_ON_ERROR));
        $this->waitFor('second.locked');
        $this->assertSame($successor, $this->leaseOwner(), 'The old owner must leave the new lease intact.');
        $this->release('second');
        $this->assertSame('version_conflict', $this->waitFor('second.result')['status']);
        $roleResult = $this->waitFor('role.result');
        $this->assertSame(409, $roleResult['status'] ?? null, json_encode($roleResult, JSON_THROW_ON_ERROR));
        $this->assertSame('STALE_CATALOG', $roleResult['reason']);
        $this->assertDirectory($version + 1);
        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('audit_events', ['action' => 'iam.user.role-bindings.replaced', 'aggregate_id' => (string) $target->id]);
    }

    public function test_stale_publication_conflicts_and_fresh_retry_succeeds(): void
    {
        $version = $this->installCatalog();
        $actor = $this->actor('iam.page.sync');
        $client = new RealEntrypointClient($this->app);
        $auth = $client->login($actor->username, self::PASSWORD);
        $client->stepUp($auth['cookie'], $auth['csrf']);
        $first = $this->publishWorker('first', $version);
        $this->assertGreaterThan(0, $first['connection_id']);
        $this->assertSame('published', $this->waitFor('first.result')['status']);

        $request = [
            'reason' => 'Synthetic HTTP publication '.bin2hex(random_bytes(8)),
            'dry_run' => false, 'catalog_version' => $version,
        ];
        $audits = $this->catalogAudits($actor)->count();
        $key = 'catalog-sync-'.bin2hex(random_bytes(8));
        $response = $client->post('/v1/system/pages/sync', $request, $auth['cookie'], $auth['csrf'], $key.'-stale', allowErrorResponse: true);
        $this->assertSame(409, $response['status'], json_encode($response['body'], JSON_THROW_ON_ERROR));
        $this->assertSame('CATALOG_VERSION_CONFLICT', $response['body']['data']['reason'] ?? null);
        $this->assertSame($version + 1, $response['body']['data']['current_catalog_version'] ?? null);
        $this->assertSame($audits, $this->catalogAudits($actor)->count());
        $this->assertDirectory($version + 1);

        $preview = $client->post('/v1/system/pages/sync', [...$request, 'dry_run' => true, 'catalog_version' => $version + 1], $auth['cookie'], $auth['csrf'], $key.'-preview');
        $this->assertSame(200, $preview['status']);
        $this->assertSame($audits, $this->catalogAudits($actor)->count());
        $this->assertDirectory($version + 1);

        $response = $client->post('/v1/system/pages/sync', [...$request, 'catalog_version' => $preview['body']['data']['catalog_version']], $auth['cookie'], $auth['csrf'], $key.'-retry');
        $this->assertSame(200, $response['status']);
        $this->assertSame($version + 2, $response['body']['data']['catalog_version'] ?? null);
        $this->assertSame($audits + 1, $this->catalogAudits($actor)->count());
        $this->assertDirectory($version + 2);
    }

    public function test_rollback_releases_publication_guard(): void
    {
        $actor = User::factory()->create();
        $this->withEmptyCatalog(function () use ($actor): void {
            $first = $this->publishWorker('first', 0, ['action' => 'rollback', 'actor_id' => $actor->id]);
            $this->assertSame(1, $this->waitFor('first.locked')['version']);
            $second = $this->publishWorker('second', 0);
            $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id']);
            $this->release('first');

            $this->assertSame('rolled_back', $this->waitFor('first.result')['status']);
            $this->assertSame('published', $this->waitFor('second.result')['status']);
            $this->assertDirectory(1);
            $this->assertSame('Synthetic catalog second', IamCatalogRevision::query()->sole()->reason);
            $this->assertSame(0, $this->catalogAudits($actor)->count());
        });
    }

    private function installCatalog(): int
    {
        $this->assertSame(0, Artisan::call('iam:sync-catalog'), Artisan::output());

        return (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole()->version;
    }

    private function assertDirectory(int $version): void
    {
        $published = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $this->assertSame($version, (int) $published->version);
        $codes = array_keys(app(RegisteredResourceCatalog::class)->resources()['pages']);
        sort($codes);
        $this->assertSame($codes, IamPage::query()->where('node_type', '!=', 'DIRECTORY')->where('state', '!=', 'RETIRED')->orderBy('page_code')->pluck('page_code')->all());
    }

    private function actor(string $capability): User
    {
        $actor = User::factory()->create(['is_privileged' => true]);
        $this->grantedActorIds[] = (int) $actor->id;
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, (int) $actor->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)->openEnded()
            ->create(['capability_code' => $capability, 'valid_from' => app(Clock::class)->now()->subDay()]);
        $this->enableMfa($actor);

        return $actor;
    }

    private function catalogAudits(User $actor): \Illuminate\Database\Query\Builder
    {
        return DB::table('audit_events')->where('actor_user_id', (int) $actor->id)
            ->where('action', 'iam.page.catalog.synced');
    }

    private function withEmptyCatalog(\Closure $test): void
    {
        $pages = IamPage::query()->get()->map->getAttributes()->all();
        $actions = IamPageAction::query()->get()->map->getAttributes()->all();
        $revisions = IamCatalogRevision::query()->get()->map->getAttributes()->all();
        $clear = static function (): void {
            IamPageAction::query()->delete();
            IamPage::query()->delete();
            IamCatalogRevision::query()->delete();
        };
        DB::transaction($clear);

        try {
            $this->assertDatabaseCount('iam_pages', 0);
            $this->assertDatabaseCount('iam_page_actions', 0);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);
            $test();
        } finally {
            $this->stopWorkers();
            DB::transaction(static function () use ($clear, $pages, $actions, $revisions): void {
                $clear();
                IamPage::query()->insert($pages);
                IamPageAction::query()->insert($actions);
                IamCatalogRevision::query()->insert($revisions);
            });
        }
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function publishWorker(string $slot, int $expected, array $overrides = []): array
    {
        return $this->startWorker($slot, [
            'action' => 'publish', 'expected' => $expected, 'reason' => 'Synthetic catalog '.$slot,
            ...$overrides,
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function startWorker(string $slot, array $payload, string $script = 'catalog_publication_worker.php'): array
    {
        $path = $this->barrier.'/'.$slot.'.input.json';
        file_put_contents($path, json_encode([...$payload, 'barrier' => $this->barrier, 'slot' => $slot], JSON_THROW_ON_ERROR));
        $process = proc_open(
            [PHP_BINARY, base_path('tests/Support/MySql84/'.$script), $path],
            [1 => ['file', $this->barrier.'/'.$slot.'.out', 'w'], 2 => ['file', $this->barrier.'/'.$slot.'.err', 'w']],
            $pipes,
            base_path(),
        );
        $this->assertIsResource($process);
        $this->processes[$slot] = $process;

        return $this->waitFor($slot.'.ready');
    }

    /** @return array<string, mixed> */
    private function waitFor(string $message): array
    {
        return RoleLockBarrier::waitFor($this->barrier, $message, 20.0);
    }

    private function release(string $slot): void
    {
        RoleLockBarrier::release($this->barrier, $slot.'.release');
    }

    private function stopWorkers(): void
    {
        foreach ($this->processes as $process) {
            proc_terminate($process);
            proc_close($process);
        }
        $this->processes = [];
    }

    private function leaseOwner(): ?string
    {
        return DB::table('cache_locks')
            ->where('key', (string) config('cache.prefix').CatalogPublicationLock::KEY)
            ->value('owner');
    }

    private function observeWait(string $table, int $holder, int $contender): void
    {
        $deadline = microtime(true) + 12.0;
        do {
            $row = DB::selectOne(
                "SELECT l.INDEX_NAME AS index_name, l.LOCK_DATA AS lock_data
                 FROM performance_schema.data_lock_waits w
                 JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID
                 JOIN performance_schema.threads requesting ON requesting.THREAD_ID = w.REQUESTING_THREAD_ID
                 JOIN performance_schema.threads blocking ON blocking.THREAD_ID = w.BLOCKING_THREAD_ID
                 WHERE requesting.PROCESSLIST_ID = ? AND blocking.PROCESSLIST_ID = ?
                 AND l.OBJECT_SCHEMA = DATABASE() AND l.OBJECT_NAME = ?
                 AND l.LOCK_TYPE = 'RECORD' AND l.LOCK_MODE LIKE '%X%'",
                [$contender, $holder, $table],
            );
            if ($row !== null) {
                if ($table === self::GUARD) {
                    $this->assertSame('PRIMARY', $row->index_name);
                    $this->assertSame('1', (string) $row->lock_data);
                }

                fwrite(STDERR, "\nV27_CATALOG_LOCK_OBSERVED=".$table."\n");

                return;
            }
            $result = $table === self::REVISION ? $this->barrier.'/role.result.json' : $this->barrier.'/second.result.json';
            if (is_file($result)) {
                $this->fail('The contender finished before waiting on '.$table.'. '.file_get_contents($result));
            }
            usleep(50_000);
        } while (microtime(true) < $deadline);

        $this->fail('No InnoDB wait observed on '.$table.' from connection '.$contender.' to '.$holder.'.');
    }
}
