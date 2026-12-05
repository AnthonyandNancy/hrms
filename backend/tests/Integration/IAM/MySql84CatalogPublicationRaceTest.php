<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\RoleAuthorizationService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Query\Builder;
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
            $this->assertCatalogDryRun(0);
            $this->assertDatabaseCount('iam_pages', 0);
            $this->assertDatabaseCount('iam_page_actions', 0);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);
            $first = $this->publishWorker('first', 0, ['hold' => 'guard']);
            $this->waitFor('first.locked');
            $second = $this->publishWorker('second', 0);

            $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id'], 'second');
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
        $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id'], 'second');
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
        $this->observeWait(self::REVISION, (int) $first['connection_id'], (int) $role['connection_id'], 'role');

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
        $actor = $this->actor('iam.page.sync', 'iam.permission.read', 'iam.page.bind-permission');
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
        $this->assertPagePermissionMoveSerializesPublication($client, $actor, $auth, $version + 2);
    }

    public function test_rollback_releases_publication_guard(): void
    {
        $actor = User::factory()->create();
        $this->withEmptyCatalog(function () use ($actor): void {
            $first = $this->publishWorker('first', 0, ['action' => 'rollback', 'actor_id' => $actor->id]);
            $this->assertSame(1, $this->waitFor('first.locked')['version']);
            $second = $this->publishWorker('second', 0);
            $this->observeWait(self::GUARD, (int) $first['connection_id'], (int) $second['connection_id'], 'second');
            $this->release('first');

            $this->assertSame('rolled_back', $this->waitFor('first.result')['status']);
            $this->assertSame('published', $this->waitFor('second.result')['status']);
            $this->assertDirectory(1);
            $this->assertSame('Synthetic catalog second', IamCatalogRevision::query()->sole()->reason);
            $this->assertSame(0, $this->catalogAudits($actor)->count());
        });
    }

    /** @param array{cookie: string, csrf: string} $auth */
    private function assertPagePermissionMoveSerializesPublication(RealEntrypointClient $client, User $actor, array $auth, int $version): void
    {
        $source = IamPage::query()->where('page_code', 'system-pages')->sole();
        $target = IamPage::query()->where('page_code', 'system-permissions')->sole();
        $sourceAction = IamPageAction::query()->where('page_code', $source->page_code)
            ->where('action_key', 'system.pages.configure-permissions')->sole();
        $targetAction = IamPageAction::query()->where('page_code', $target->page_code)
            ->where('action_key', 'system.permissions.bind-page')->sole();
        $sourceAction->update(['state' => 'ACTIVE']);
        $targetAction->update(['state' => 'RETIRED']);

        $sourceVersion = $source->version;
        $targetVersion = $target->version;
        $sourceActionVersion = $sourceAction->version;
        $targetActionVersion = $targetAction->version;
        $this->assertCatalogDryRun($version);
        $this->assertSame($sourceVersion, $source->refresh()->version);
        $this->assertSame($targetVersion, $target->refresh()->version);
        $this->assertSame('ACTIVE', $sourceAction->refresh()->state);
        $this->assertSame('RETIRED', $targetAction->refresh()->state);

        $actions = IamPageAction::query()->where('page_code', $target->page_code)->orderBy('sort_order')->get()
            ->map(static fn (IamPageAction $action): array => [
                ...$action->only(['action_key', 'capability_code', 'sort_order']),
                'state' => $action->action_key === $targetAction->action_key ? 'ACTIVE' : $action->state,
            ])->all();
        $payload = [
            'expected_version' => $targetVersion,
            'catalog_version' => $version,
            'read_capability' => $target->required_read_code,
            'actions' => $actions,
            'reason' => 'Synthetic permission move with a competing catalog publisher',
            'confirm_move' => true,
            'move_from' => [
                'page_code' => $source->page_code,
                'action_key' => $sourceAction->action_key,
                'expected_version' => $sourceVersion,
                'target_action_key' => $targetAction->action_key,
            ],
        ];
        $uri = '/v1/system/pages/'.$target->page_code.'/permissions';
        $this->assertMoveSeesConcurrentRoleGrant($client, $actor, $auth, $uri, $payload, $source, $target, $sourceAction, $targetAction);

        $roleGrants = RoleCapability::query()->where('capability_code', $sourceAction->capability_code);
        $bindings = AuthorityBinding::query()->where('capability_code', $sourceAction->capability_code);
        $grantsBefore = $roleGrants->orderBy('id')->get()->all();
        $bindingsBefore = $bindings->orderBy('id')->get()->all();
        $revisionsBefore = IamCatalogRevision::query()->count();
        $audits = DB::table('audit_events')->where('actor_user_id', (int) $actor->id)
            ->where('action', 'iam.page.permissions.changed');
        $this->assertSame(0, $audits->count());

        $waitObserved = false;
        DB::listen(function (QueryExecuted $query) use ($version, &$waitObserved): void {
            if ($waitObserved || ! str_contains($query->sql, 'from `'.self::GUARD.'`') || ! str_contains($query->sql, 'for update')) {
                return;
            }

            $holder = (int) $query->connection->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
            $contender = $this->publishWorker('move-publisher', $version);
            $this->observeWait(self::GUARD, $holder, (int) $contender['connection_id'], 'move-publisher');
            $waitObserved = true;
        });

        $key = 'catalog-move-'.bin2hex(random_bytes(8));
        $write = $client->put($uri, $payload, $auth['cookie'], $auth['csrf'], $key, true);
        $this->assertSame(200, $write['status'], json_encode($write['body'], JSON_THROW_ON_ERROR));
        $this->assertTrue($waitObserved);
        $this->assertSame([
            'status' => 'version_conflict',
            'expected_catalog_version' => $version,
            'current_catalog_version' => $version + 1,
        ], $this->waitFor('move-publisher.result'));
        $this->assertSame($version + 1, $write['body']['data']['catalog_version']);
        $this->assertSame($sourceVersion + 1, $write['body']['data']['move']['source']['page_version']);
        $this->assertSame($targetVersion + 1, $write['body']['data']['move']['target']['page_version']);

        $replay = $client->put($uri, $payload, $auth['cookie'], $auth['csrf'], $key, true);
        $this->assertSame(200, $replay['status']);
        $this->assertEquals($write['body']['data'], $replay['body']['data']);
        $stale = $client->put($uri, $payload, $auth['cookie'], $auth['csrf'], $key.'-stale', true);
        $this->assertSame(409, $stale['status']);
        $this->assertSame('CATALOG_VERSION_CONFLICT', $stale['body']['data']['reason'] ?? null);

        $this->assertSame($sourceVersion + 1, $source->refresh()->version);
        $this->assertSame($targetVersion + 1, $target->refresh()->version);
        $this->assertSame('RETIRED', $sourceAction->refresh()->state);
        $this->assertSame($sourceActionVersion + 1, $sourceAction->version);
        $this->assertSame('ACTIVE', $targetAction->refresh()->state);
        $this->assertSame($targetActionVersion + 1, $targetAction->version);
        $this->assertSame($revisionsBefore + 1, IamCatalogRevision::query()->count());
        $revision = IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole();
        $this->assertSame($version + 1, $revision->version);
        $this->assertSame($payload['reason'], $revision->reason);
        $this->assertSame([$source->page_code, $target->page_code], $audits->orderBy('aggregate_id')->pluck('aggregate_id')->all());
        $this->assertEquals($grantsBefore, $roleGrants->get()->all());
        $this->assertEquals($bindingsBefore, $bindings->get()->all());
        $this->assertSame(['owned' => true, 'active' => true, 'reason' => null], app(PageCatalogRepository::class)
            ->exactRouteState($sourceAction->capability_code, 'PUT', '/v1/system/pages/{pageCode}/permissions'));
    }

    /**
     * @param  array{cookie: string, csrf: string}  $auth
     * @param  array<string, mixed>  $payload
     */
    private function assertMoveSeesConcurrentRoleGrant(
        RealEntrypointClient $client,
        User $actor,
        array $auth,
        string $uri,
        array $payload,
        IamPage $source,
        IamPage $target,
        IamPageAction $sourceAction,
        IamPageAction $targetAction,
    ): void {
        $writer = $this->actor('iam.role.authorize', $source->required_read_code, $sourceAction->capability_code);
        $writerAuth = $client->login($writer->username, self::PASSWORD);
        $client->stepUp($writerAuth['cookie'], $writerAuth['csrf']);
        $roleCode = 'CATALOG_RACE_'.strtoupper(bin2hex(random_bytes(8)));
        $role = Role::query()->create([
            'code' => $roleCode, 'name' => $roleCode, 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'purpose' => 'Synthetic catalog move concurrency',
        ]);
        $rows = [$source, $target, $sourceAction, $targetAction, IamCatalogRevision::query()->where('status', 'PUBLISHED')->sole()];
        $before = array_map(static fn ($row): array => $row->getRawOriginal(), $rows);
        $revisionCount = IamCatalogRevision::query()->count();
        $grants = array_map(static fn (string $capability): array => [
            'capability' => $capability,
            'anchor_type' => AnchorType::COMPANY->value,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ], [$source->required_read_code, $sourceAction->capability_code]);
        $key = 'catalog-role-race-'.bin2hex(random_bytes(8));
        $slot = 'role-race-move';

        try {
            // Retain the role writer's actual revision lock after its HTTP command returns.
            DB::transaction(function () use ($client, $auth, $writerAuth, $uri, $payload, $source, $grants, $roleCode, $key, $slot): void {
                $roleWrite = $client->put('/v1/roles/'.$roleCode.'/authorization', [
                    'expected_version' => 1,
                    'catalog_version' => $payload['catalog_version'],
                    'pages' => [$source->page_code],
                    'ui_permissions' => [],
                    'capabilities' => $grants,
                    'reason' => 'Synthetic grant racing a page permission move',
                ], $writerAuth['cookie'], $writerAuth['csrf'], $key.'-grant', true);
                $this->assertSame(200, $roleWrite['status'], json_encode($roleWrite['body'], JSON_THROW_ON_ERROR));

                $holder = (int) DB::connection()->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
                $contender = $this->startWorker($slot, ['uri' => $uri, 'body' => $payload, 'auth' => $auth, 'key' => $key], ['-r', <<<'PHP'
                    require 'vendor/autoload.php';

                    use Illuminate\Contracts\Console\Kernel;
                    use Illuminate\Database\Events\QueryExecuted;
                    use Illuminate\Support\Facades\DB;
                    use Tests\Support\MySql84\RealEntrypointClient;
                    use Tests\Support\MySql84\RoleLockBarrier;

                    $input = json_decode(file_get_contents($argv[1]), true, 512, JSON_THROW_ON_ERROR);
                    $barrier = $input['barrier'];
                    $slot = $input['slot'];
                    $app = require 'bootstrap/app.php';
                    $app->make(Kernel::class)->bootstrap();
                    config()->set('cache.default', 'array');

                    try {
                        $connectionId = (int) DB::connection()->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
                        RoleLockBarrier::announce($barrier, $slot.'.ready', ['connection_id' => $connectionId]);
                        DB::listen(static function (QueryExecuted $query) use ($barrier, $slot, $input): void {
                            $sql = strtolower($query->sql);
                            if ($query->connection->transactionLevel() > 0
                                && str_starts_with($sql, 'select ')
                                && str_contains($sql, 'from `idempotency_keys`')
                                && ! str_contains($sql, 'for update')
                                && ! str_contains($sql, 'lock in share mode')
                                && ! str_contains($sql, 'for share')
                                && in_array($input['key'], $query->bindings, true)) {
                                RoleLockBarrier::announce($barrier, $slot.'.snapshot', ['established' => true]);
                            }
                        });
                        $result = (new RealEntrypointClient($app))->put(
                            $input['uri'], $input['body'], $input['auth']['cookie'], $input['auth']['csrf'], $input['key'], true,
                        );
                        RoleLockBarrier::announce($barrier, $slot.'.result', $result);
                    } catch (Throwable $exception) {
                        RoleLockBarrier::announce($barrier, $slot.'.result', ['error' => $exception->getMessage()]);
                        throw $exception;
                    }
                    PHP]);

                $this->observeWait(self::REVISION, $holder, (int) $contender['connection_id'], $slot);
                $this->assertSame(['established' => true], $this->waitFor($slot.'.snapshot'));
            });

            $write = $this->waitFor($slot.'.result');
            $this->assertSame(409, $write['status'] ?? null, json_encode($write, JSON_THROW_ON_ERROR));
            $this->assertSame('PAGE_ACTION_MOVE_ORPHANS_ROLE', $write['body']['data']['reason'] ?? null);
            $this->assertSame([$roleCode], $write['body']['data']['affected_roles'] ?? null);
            $this->assertSame([$sourceAction->capability_code], $write['body']['data']['orphaned_capabilities'] ?? null);
            $this->assertSame(2, $role->refresh()->version);
            $this->assertSame([$source->page_code], RolePage::query()->where('role_code', $roleCode)->pluck('page_code')->all());
            $this->assertSame([$sourceAction->capability_code, $source->required_read_code], RoleCapability::query()
                ->where('role_code', $roleCode)->orderBy('capability_code')->pluck('capability_code')->all());
            $this->assertDatabaseHas('audit_events', [
                'action' => RoleAuthorizationService::AUDIT_ACTION, 'aggregate_id' => $roleCode, 'actor_user_id' => $writer->id,
            ]);
            $this->assertDatabaseMissing('audit_events', ['action' => 'iam.page.permissions.changed', 'actor_user_id' => $actor->id]);
            $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
            $this->assertSame($before, array_map(static fn ($row): array => $row->refresh()->getRawOriginal(), $rows));
        } finally {
            $this->stopWorkers();
            DB::transaction(static function () use ($role, $roleCode): void {
                RolePage::query()->where('role_code', $roleCode)->delete();
                RoleCapability::query()->where('role_code', $roleCode)->delete();
                $role->delete();
            });
        }
    }

    private function assertCatalogDryRun(int $expectedVersion): void
    {
        $status = Artisan::call('iam:sync-catalog', ['--dry-run' => true]);
        $output = Artisan::output();
        $this->assertSame(0, $status, $output);
        $this->assertSame(1, preg_match('/^dry-run preview=(.+)$/m', $output, $matches));
        $preview = json_decode($matches[1], true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame($expectedVersion, $preview['catalog_version']);
        $pageCodes = array_column($preview['menu']['page_nodes'], 'page_code');
        $this->assertContains('system-pages', $pageCodes);
        $this->assertContains('system-permissions', $pageCodes);
        $this->assertSame($expectedVersion, app(PageCatalogRepository::class)->catalogVersion());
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

    private function actor(string ...$capabilities): User
    {
        $actor = User::factory()->create(['is_privileged' => true]);
        $this->grantedActorIds[] = (int) $actor->id;
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()->forPrincipal((int) $actor->id, (int) $actor->auth_version)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)->openEnded()
                ->create(['capability_code' => $capability, 'valid_from' => app(Clock::class)->now()->subDay()]);
        }
        $this->enableMfa($actor);

        return $actor;
    }

    private function catalogAudits(User $actor): Builder
    {
        return DB::table('audit_events')->where('actor_user_id', (int) $actor->id)
            ->where('action', 'iam.page.catalog.synced');
    }

    private function withEmptyCatalog(\Closure $test): void
    {
        $pages = IamPage::query()->get()->map->getAttributes()->all();
        $actions = IamPageAction::query()->get()->map->getAttributes()->all();
        $revisions = IamCatalogRevision::query()->get()->map->getAttributes()->all();
        $uiPermissions = IamUiPermission::query()->get()->map->getAttributes()->all();
        $clear = static function (): void {
            IamPageAction::query()->delete();
            IamUiPermission::query()->delete();
            IamPage::query()->delete();
            IamCatalogRevision::query()->delete();
        };
        DB::transaction($clear);

        try {
            $this->assertDatabaseCount('iam_pages', 0);
            $this->assertDatabaseCount('iam_page_actions', 0);
            $this->assertDatabaseCount('iam_ui_permissions', 0);
            $this->assertDatabaseCount('iam_catalog_revisions', 0);
            $test();
        } finally {
            $this->stopWorkers();
            DB::transaction(static function () use ($clear, $pages, $actions, $revisions, $uiPermissions): void {
                $clear();
                IamPage::query()->insert($pages);
                IamPageAction::query()->insert($actions);
                IamCatalogRevision::query()->insert($revisions);
                if ($uiPermissions !== []) {
                    IamUiPermission::query()->insert($uiPermissions);
                }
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
     * @param  string|list<string>  $script
     * @return array<string, mixed>
     */
    private function startWorker(string $slot, array $payload, string|array $script = 'catalog_publication_worker.php'): array
    {
        $path = $this->barrier.'/'.$slot.'.input.json';
        file_put_contents($path, json_encode([...$payload, 'barrier' => $this->barrier, 'slot' => $slot], JSON_THROW_ON_ERROR));
        $arguments = is_string($script) ? [base_path('tests/Support/MySql84/'.$script)] : $script;
        $process = proc_open(
            [PHP_BINARY, ...$arguments, $path],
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

    private function observeWait(string $table, int $holder, int $contender, string $slot): void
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
            $result = $this->barrier.'/'.$slot.'.result.json';
            if (is_file($result)) {
                $this->fail('The contender finished before waiting on '.$table.'. '.file_get_contents($result));
            }
            usleep(50_000);
        } while (microtime(true) < $deadline);

        $this->fail('No InnoDB wait observed on '.$table.' from connection '.$contender.' to '.$holder.'.');
    }
}
