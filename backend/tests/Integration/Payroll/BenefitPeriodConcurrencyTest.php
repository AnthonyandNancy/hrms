<?php

declare(strict_types=1);

namespace Tests\Integration\Payroll;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\AuthenticateSession;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Payroll\Imports\BenefitImportHandler;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Models\BenefitTransaction;
use App\Modules\Payroll\Services\BenefitService;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Platform\Models\OutboxEvent;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Contracts\Console\Kernel as ConsoleKernel;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Application as FrameworkApplication;
use Illuminate\Foundation\Bootstrap\BootProviders;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Bootstrap\RegisterFacades;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Foundation\Bootstrap\SetRequestForConsole;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use PDO;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\Support\MySql84\RoleLockBarrier;
use Tests\Support\PeopleScenario;
use Tests\TestCase;
use Throwable;

final class BenefitPeriodConcurrencyTest extends TestCase
{
    private const PASSWORD = 'Correct-Horse-9!';

    private const PERIOD = '2026-05';

    private const WAIT_SECONDS = 20;

    private static bool $catalogSynchronized = false;

    private FrozenClock $clock;

    private string $marker;

    /** @var array<int, string> */
    private array $children = [];

    public function createApplication(): FrameworkApplication
    {
        /** @var FrameworkApplication $app */
        $app = require dirname(__DIR__, 3).'/bootstrap/app.php';
        // The lifecycle discovers traits through its standard fallback; this
        // class does not use cached configuration or cached route traits.
        // The dedicated runner supplies all environment values. Load the real
        // configuration and providers without attempting to read an .env file.
        $app->bootstrapWith([
            LoadConfiguration::class,
            HandleExceptions::class,
            RegisterFacades::class,
            SetRequestForConsole::class,
            RegisterProviders::class,
            BootProviders::class,
        ]);
        $app->make(ConsoleKernel::class)->bootstrap();

        return $app;
    }

    protected function setUp(): void
    {
        parent::setUp();

        if (config('database.default') !== 'mysql') {
            $this->markTestSkipped('Requires the dedicated run-scoped MySQL 8.4 runner.');
        }

        MySql84Environment::assertRunnerEnvironment();
        $this->assertTrue(extension_loaded('pcntl') && function_exists('posix_kill'), 'The dedicated runner requires process control.');
        $this->clock = new FrozenClock('2026-05-25T01:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->marker = strtoupper(bin2hex(random_bytes(6)));
        $this->autoIdempotencyTestKeys = false;
        $this->resetAuthentication();
        if (! self::$catalogSynchronized) {
            $this->assertSame(0, Artisan::call('iam:sync-catalog', [
                '--reason' => 'Synthetic benefit concurrency fixture',
            ]), Artisan::output());
            self::$catalogSynchronized = true;
        }
    }

    protected function tearDown(): void
    {
        try {
            foreach (array_keys($this->children) as $pid) {
                $this->reapChild($pid);
            }

            if ($this->app !== null && config('database.default') === 'mysql') {
                $connection = DB::connection('mysql');
                while ($connection->transactionLevel() > 0) {
                    $connection->rollBack();
                }
                DB::purge('mysql');
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_two_existing_versions_reject_same_plan_month_with_stale_read_view(): void
    {
        $fixture = $this->fixture();
        $race = $this->runRace($fixture, 'stale-existing');
        $records = $this->logicalRecords($fixture);
        $message = $this->reproductionMessage($race, $records->count());
        $this->writeEvidence('stale-existing', $fixture, $race, $records);

        $this->assertSame(201, $race['a']['status']);
        $this->assertSame(409, $race['b']['status'], $message);
        $this->assertSame('BENEFIT_PERIOD_DUPLICATE', $race['b']['body']['data']['reason'] ?? null);
        $this->assertCount(1, $records, $message);
        $this->assertRecord($records->firstOrFail(), (int) $fixture['v2_id'], 96_000, 192_000, (int) $fixture['actor_a']['id']);
        $this->assertEnrollmentHistory($fixture, false);
    }

    public function test_new_third_version_is_visible_after_stale_read_view(): void
    {
        $fixture = $this->fixture();
        $race = $this->runRace($fixture, 'stale-third');
        $records = $this->logicalRecords($fixture);
        $message = $this->reproductionMessage($race, $records->count());
        $this->writeEvidence('stale-third', $fixture, $race, $records);

        $this->assertSame(201, $race['a']['status']);
        $this->assertSame(409, $race['b']['status'], $message);
        $this->assertSame('BENEFIT_PERIOD_DUPLICATE', $race['b']['body']['data']['reason'] ?? null);
        $this->assertCount(1, $records, $message);
        $thirdId = (int) $race['a']['created_enrollment']['id'];
        $this->assertSame(3, $race['a']['created_enrollment']['version']);
        $this->assertRecord($records->firstOrFail(), $thirdId, 112_000, 224_000, (int) $fixture['actor_a']['id']);
        $this->assertEnrollmentHistory($fixture, true);
        $this->assertSame(3, BenefitEnrollment::query()->where('employment_id', $fixture['employment_id'])->where('plan_id', $fixture['plan_id'])->count());
    }

    /** @return iterable<string, array{0: string}> */
    public static function ownerEntries(): iterable
    {
        yield 'createEnrollment' => ['createEnrollment'];
        yield 'reviseEnrollmentIfChanged' => ['reviseEnrollmentIfChanged'];
        yield 'importUpdate' => ['importUpdate'];
    }

    #[DataProvider('ownerEntries')]
    public function test_owner_entry_waits_for_plan_before_enrollment(string $entry): void
    {
        $fixture = $this->fixture();
        $race = $this->runRace($fixture, 'owner', $entry);
        $records = $this->logicalRecords($fixture);
        $this->writeEvidence('owner-'.$entry, $fixture, $race, $records);

        $this->assertSame(201, $race['a']['status']);
        $this->assertSame('PRIMARY', $race['lock_wait']['requested_index']);
        $this->assertSame((string) $fixture['plan_id'], $race['lock_wait']['requested_key']);
        $this->assertSame(0, $race['lock_wait']['waiter_enrollment_x']);
        $this->assertCount(1, $records);
        $this->assertRecord($records->firstOrFail(), (int) $fixture['v2_id'], 96_000, 192_000, (int) $fixture['actor_a']['id']);
        $this->assertEnrollmentHistory($fixture, $entry === 'createEnrollment');
        $latest = BenefitEnrollment::query()->where('employment_id', $fixture['employment_id'])
            ->where('plan_id', $fixture['plan_id'])->orderByDesc('version')->orderByDesc('id')->firstOrFail();
        $this->assertSame(3, (int) $latest->version);
        $this->assertSame(1_400_000, (int) $latest->base_amount_cents);
        $this->assertSame($entry === 'createEnrollment' ? '2026-05-20' : '2026-05-15', (string) $latest->effective_from);
        $this->assertSame((int) $latest->id, (int) $race['b']['enrollment_id']);
        $this->assertSame((int) $fixture['actor_b']['id'], (int) $latest->created_by);

        if ($entry === 'createEnrollment') {
            $this->assertSame(201, $race['b']['status']);
        } elseif ($entry === 'reviseEnrollmentIfChanged') {
            $this->assertNull($race['b']['status']);
            $this->assertTrue($race['b']['changed']);
        } else {
            $this->assertNull($race['b']['status']);
            $this->assertSame('update', $race['b']['action']);
        }

        $this->assertSame(1, AuditEvent::query()->where('aggregate_type', 'benefit_enrollment')
            ->where('aggregate_id', (string) $latest->id)
            ->where('action', $entry === 'createEnrollment' ? 'benefit.enrollment.versioned' : 'benefit.enrollment.revised')
            ->where('actor_user_id', $fixture['actor_b']['id'])->count());
    }

    public function test_different_plans_record_the_same_month_independently(): void
    {
        $fixture = $this->fixture(true);
        $race = $this->runRace($fixture, 'different-plans');
        $records = $this->logicalRecords($fixture, true);
        $this->writeEvidence('different-plans', $fixture, $race, $records);

        $this->assertSame(201, $race['a']['status']);
        $this->assertSame(201, $race['b']['status']);
        $this->assertTrue($race['b_committed_before_a_release']);
        $this->assertCount(2, $records);
        $first = $records->firstWhere('enrollment_id', (int) $fixture['v2_id']);
        $second = $records->firstWhere('enrollment_id', (int) $fixture['second_enrollment_id']);
        $this->assertInstanceOf(BenefitTransaction::class, $first);
        $this->assertInstanceOf(BenefitTransaction::class, $second);
        $this->assertRecord($first, (int) $fixture['v2_id'], 96_000, 192_000, (int) $fixture['actor_a']['id']);
        $this->assertRecord($second, (int) $fixture['second_enrollment_id'], 70_000, 168_000, (int) $fixture['actor_b']['id']);
        $this->assertNotSame($first->source_hash, $second->source_hash);
        $this->assertEnrollmentHistory($fixture, false);
    }

    /** @return array<string, mixed> */
    private function fixture(bool $secondPlan = false): array
    {
        $scenario = new PeopleScenario($this->clock);
        $employment = $scenario->employment($scenario->person([
            'legal_name' => 'Synthetic benefit concurrency employee',
        ]), 'SYN-B184-'.$this->marker);
        $actorA = $this->actor('a');
        $actorB = $this->actor('b');
        $auth = $this->authenticatedClient($actorA);
        $planCode = 'SYNB184_'.$this->marker;
        $plan = $this->fixturePost($auth, '/v1/benefits/plans', [
            'code' => $planCode,
            'name' => 'Synthetic benefit concurrency plan',
            'employee_rate' => '0.080000',
            'employer_rate' => '0.160000',
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-07-01',
        ], 'plan');
        $base = ['plan_id' => (int) $plan['id'], 'employment_id' => (int) $employment->id];
        $v1 = $this->fixturePost($auth, '/v1/benefits/enrollments', [
            ...$base, 'base_amount_cents' => 1_000_000, 'effective_from' => '2026-01-01',
        ], 'v1');
        $v2 = $this->fixturePost($auth, '/v1/benefits/enrollments', [
            ...$base, 'base_amount_cents' => 1_200_000, 'effective_from' => '2026-05-15',
        ], 'v2');
        $fixture = [
            'marker' => $this->marker,
            'employment_id' => (int) $employment->id,
            'employee_no' => (string) $employment->employee_no,
            'plan_id' => (int) $plan['id'],
            'plan_code' => $planCode,
            'v1_id' => (int) $v1['id'],
            'v2_id' => (int) $v2['id'],
            'actor_a' => $actorA,
            'actor_b' => $actorB,
            'plan_original' => BenefitPlan::query()->findOrFail($plan['id'])->getRawOriginal(),
            'v1_original' => BenefitEnrollment::query()->findOrFail($v1['id'])->getRawOriginal(),
            'v2_original' => BenefitEnrollment::query()->findOrFail($v2['id'])->getRawOriginal(),
            'outbox_before' => OutboxEvent::query()->where('aggregate_type', 'benefit_transaction')->count(),
        ];

        if ($secondPlan) {
            $other = $this->fixturePost($auth, '/v1/benefits/plans', [
                'code' => $planCode.'_OTHER',
                'name' => 'Synthetic independent benefit plan',
                'employee_rate' => '0.050000',
                'employer_rate' => '0.120000',
                'effective_from' => '2026-01-01',
                'effective_to' => '2026-07-01',
            ], 'second-plan');
            $enrollment = $this->fixturePost($auth, '/v1/benefits/enrollments', [
                'plan_id' => (int) $other['id'],
                'employment_id' => (int) $employment->id,
                'base_amount_cents' => 1_400_000,
                'effective_from' => '2026-01-01',
            ], 'second-enrollment');
            $fixture['second_plan_id'] = (int) $other['id'];
            $fixture['second_enrollment_id'] = (int) $enrollment['id'];
        }

        return $fixture;
    }

    /** @return array{id: int, username: string} */
    private function actor(string $slot): array
    {
        $user = User::factory()->privileged()->create([
            'username' => 'syn-b184-'.strtolower($this->marker).'-'.$slot,
            'auth_version' => 1,
        ]);
        AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)->openEnded()->create([
                'capability_code' => 'benefit.manage',
                'purpose_code' => 'R34_SYNTHETIC',
                'source_binding_key' => substr(strtoupper(hash('sha256', $this->marker.$slot)), 0, 26),
                'valid_from' => '2026-01-01 00:00:00',
            ]);

        return ['id' => (int) $user->id, 'username' => (string) $user->username];
    }

    private function resetAuthentication(): void
    {
        $this->app['router']->aliasMiddleware('auth.session', AuthenticateSession::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app->forgetInstance(Principal::class);
        $this->app->forgetInstance(AuthenticatedPrincipal::class);
        $this->app->make(AuthenticationContext::class)->clear();
    }

    /** @param array{id: int, username: string} $actor
     * @return array{client: RealEntrypointClient, cookie: string, csrf: string, principal: Principal}
     */
    private function authenticatedClient(array $actor): array
    {
        $this->resetAuthentication();
        $client = new RealEntrypointClient($this->app);
        $session = $client->login($actor['username'], self::PASSWORD);
        $client->stepUp($session['cookie'], $session['csrf']);
        $principal = $this->app->make(AuthenticationContext::class)->requirePrincipal();
        if ($principal->userId() !== $actor['id']) {
            throw new RuntimeException('Synthetic benefit worker authenticated the wrong actor.');
        }

        return ['client' => $client, ...$session, 'principal' => $principal];
    }

    /** @param array{client: RealEntrypointClient, cookie: string, csrf: string, principal: Principal} $auth
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function fixturePost(array $auth, string $uri, array $payload, string $suffix): array
    {
        $response = $auth['client']->post($uri, $payload, $auth['cookie'], $auth['csrf'], 'b184-'.$this->marker.'-fixture-'.$suffix);
        $this->assertSame(201, $response['status']);
        $data = $response['body']['data'] ?? null;
        $this->assertIsArray($data);
        $this->assertIsInt($data['id'] ?? null);

        return $data;
    }

    /** @param array<string, mixed> $fixture
     * @return array<string, mixed>
     */
    private function runRace(array $fixture, string $scenario, ?string $entry = null): array
    {
        $barrier = RoleLockBarrier::create(sys_get_temp_dir());
        $pids = [];
        $result = [];
        $primary = null;
        $cleanupErrors = [];
        $exits = [];

        try {
            if (str_starts_with($scenario, 'stale-')) {
                $pids[] = $this->startWorker($barrier, 'b', $fixture, [
                    'type' => 'record',
                    'enrollment_id' => $scenario === 'stale-third' ? $fixture['v2_id'] : $fixture['v1_id'],
                    'pause_view' => true,
                ]);
                $view = RoleLockBarrier::waitFor($barrier, 'b-view', self::WAIT_SECONDS);
                if ((int) ($view['transaction_level'] ?? 0) < 1 || ($view['scope'] ?? null) !== 'CMD:payroll.benefit.transaction.record') {
                    throw new RuntimeException('The benefit read-view barrier did not observe the real command transaction.');
                }
                $pids[] = $this->startWorker($barrier, 'a', $fixture, [
                    'type' => $scenario === 'stale-third' ? 'third-and-record' : 'record',
                    'enrollment_id' => $fixture['v2_id'],
                ]);
                $a = RoleLockBarrier::waitFor($barrier, 'a-result', self::WAIT_SECONDS);
                $this->requireWorkerResult($a);
                RoleLockBarrier::release($barrier, 'b-release');
                $b = RoleLockBarrier::waitFor($barrier, 'b-result', self::WAIT_SECONDS);
                $result = ['a' => $a, 'b' => $b, 'read_view' => $view];
            } elseif ($scenario === 'owner') {
                if (! in_array($entry, ['createEnrollment', 'reviseEnrollmentIfChanged', 'importUpdate'], true)) {
                    throw new RuntimeException('Invalid synthetic benefit owner entry.');
                }
                $pids[] = $this->startWorker($barrier, 'a', $fixture, [
                    'type' => 'record', 'enrollment_id' => $fixture['v2_id'], 'pause_plan' => true,
                ]);
                $holder = RoleLockBarrier::waitFor($barrier, 'a-plan-locked', self::WAIT_SECONDS);
                $pids[] = $this->startWorker($barrier, 'b', $fixture, [
                    'type' => $entry, 'announce_plan_request' => true,
                ]);
                $waiter = RoleLockBarrier::waitFor($barrier, 'b-plan-requested', self::WAIT_SECONDS);
                $observed = $this->observePlanLockWait((int) $holder['connection_id'], (int) $waiter['connection_id'], (int) $fixture['plan_id']);
                RoleLockBarrier::release($barrier, 'a-release');
                $a = RoleLockBarrier::waitFor($barrier, 'a-result', self::WAIT_SECONDS);
                $b = RoleLockBarrier::waitFor($barrier, 'b-result', self::WAIT_SECONDS);
                $result = ['a' => $a, 'b' => $b, 'holder' => $holder, 'waiter' => $waiter, 'lock_wait' => $observed];
            } elseif ($scenario === 'different-plans') {
                $pids[] = $this->startWorker($barrier, 'a', $fixture, [
                    'type' => 'record', 'enrollment_id' => $fixture['v2_id'], 'pause_plan' => true,
                ]);
                $holder = RoleLockBarrier::waitFor($barrier, 'a-plan-locked', self::WAIT_SECONDS);
                $pids[] = $this->startWorker($barrier, 'b', $fixture, [
                    'type' => 'record', 'enrollment_id' => $fixture['second_enrollment_id'],
                ]);
                $b = RoleLockBarrier::waitFor($barrier, 'b-result', self::WAIT_SECONDS);
                $this->requireWorkerResult($b);
                if (($b['status'] ?? null) !== 201 || RoleLockBarrier::released($barrier, 'a-release', 0)) {
                    throw new RuntimeException('The independent plan did not commit while the first plan lock remained held.');
                }
                RoleLockBarrier::release($barrier, 'a-release');
                $a = RoleLockBarrier::waitFor($barrier, 'a-result', self::WAIT_SECONDS);
                $result = ['a' => $a, 'b' => $b, 'holder' => $holder, 'b_committed_before_a_release' => true];
            } else {
                throw new RuntimeException('Invalid synthetic benefit race.');
            }
        } catch (Throwable $exception) {
            $primary = $exception;
        } finally {
            foreach (['a-release', 'b-release'] as $release) {
                try {
                    RoleLockBarrier::release($barrier, $release);
                } catch (Throwable) {
                    $cleanupErrors[] = 'barrier-release-failed';
                }
            }
            foreach ($pids as $pid) {
                try {
                    $exits[(string) $pid] = $this->reapChild($pid);
                    if ($exits[(string) $pid] !== 0) {
                        $cleanupErrors[] = 'child-nonzero-exit';
                    }
                } catch (Throwable) {
                    $cleanupErrors[] = 'child-reap-failed';
                }
            }
            try {
                RoleLockBarrier::destroy($barrier);
            } catch (Throwable) {
                $cleanupErrors[] = 'barrier-destroy-failed';
            }
        }

        if ($primary !== null) {
            throw $primary;
        }
        if ($cleanupErrors !== []) {
            throw new RuntimeException('Synthetic benefit race cleanup failed: '.implode(',', array_unique($cleanupErrors)));
        }
        $this->requireWorkerResult($result['a']);
        $this->requireWorkerResult($result['b']);
        $aConnection = (int) $result['a']['runtime']['connection_id'];
        $bConnection = (int) $result['b']['runtime']['connection_id'];
        if ($aConnection < 1 || $bConnection < 1 || $aConnection === $bConnection) {
            throw new RuntimeException('Synthetic benefit workers did not use independent connections.');
        }
        $result['child_exits'] = $exits;

        return $result;
    }

    /** @param array<string, mixed> $fixture
     * @param  array<string, mixed>  $operation
     */
    private function startWorker(string $barrier, string $slot, array $fixture, array $operation): int
    {
        if (DB::connection('mysql')->transactionLevel() !== 0) {
            throw new RuntimeException('Refusing to fork with an open parent transaction.');
        }
        DB::purge('mysql');
        $pid = pcntl_fork();
        if ($pid === -1) {
            throw new RuntimeException('Unable to fork the synthetic benefit worker.');
        }
        if ($pid === 0) {
            $this->worker($barrier, $slot, $fixture, $operation);
        }
        $this->children[$pid] = $slot;

        return $pid;
    }

    /** @param array<string, mixed> $fixture
     * @param  array<string, mixed>  $operation
     */
    private function worker(string $barrier, string $slot, array $fixture, array $operation): never
    {
        pcntl_async_signals(true);
        pcntl_alarm(40);
        $exit = 0;
        $response = ['ok' => false];

        try {
            DB::purge('mysql');
            $connection = DB::connection('mysql');
            if ($connection->transactionLevel() !== 0) {
                throw new RuntimeException('A benefit worker inherited an open transaction.');
            }
            $runtime = MySql84Environment::assertCompatibleServer($connection->getPdo());
            $auth = $this->authenticatedClient($fixture['actor_'.$slot]);
            $key = 'b184-'.$fixture['marker'].'-'.$slot.'-record';
            if ($operation['pause_view'] ?? false) {
                $this->pauseAfterIdempotencyRead($barrier, $key, (int) $runtime['connection_id']);
            }
            if ($operation['pause_plan'] ?? false) {
                $this->pauseAfterPlanLock($barrier, (int) $fixture['plan_id'], (int) $runtime['connection_id']);
            }
            if ($operation['announce_plan_request'] ?? false) {
                $this->announcePlanLockRequest($barrier, (int) $fixture['plan_id'], (int) $runtime['connection_id']);
            }
            $result = $this->performOperation($auth, $fixture, $operation, $slot, $key);
            if (DB::connection('mysql')->transactionLevel() !== 0) {
                throw new RuntimeException('The real benefit operation left an open transaction.');
            }
            $response = ['ok' => true, 'runtime' => $runtime, ...$result];
        } catch (Throwable $exception) {
            $exit = 1;
            $response = ['ok' => false, 'error_class' => $exception::class];
        } finally {
            try {
                $connection = DB::connection('mysql');
                while ($connection->transactionLevel() > 0) {
                    $connection->rollBack();
                }
                DB::disconnect('mysql');
            } catch (Throwable) {
                $exit = 1;
                $response['cleanup_error'] = 'worker-connection-cleanup-failed';
            }
            pcntl_alarm(0);
        }

        try {
            RoleLockBarrier::announce($barrier, $slot.'-result', $response);
        } catch (Throwable) {
            $exit = 1;
        }
        exit($exit);
    }

    /** @param array{client: RealEntrypointClient, cookie: string, csrf: string, principal: Principal} $auth
     * @param  array<string, mixed>  $fixture
     * @param  array<string, mixed>  $operation
     * @return array<string, mixed>
     */
    private function performOperation(array $auth, array $fixture, array $operation, string $slot, string $key): array
    {
        $type = (string) $operation['type'];
        if ($type === 'record' || $type === 'third-and-record') {
            $enrollmentId = (int) $operation['enrollment_id'];
            $created = null;
            if ($type === 'third-and-record') {
                $enrollment = $auth['client']->post('/v1/benefits/enrollments', [
                    'plan_id' => (int) $fixture['plan_id'],
                    'employment_id' => (int) $fixture['employment_id'],
                    'base_amount_cents' => 1_400_000,
                    'effective_from' => '2026-05-20',
                ], $auth['cookie'], $auth['csrf'], 'b184-'.$fixture['marker'].'-a-third');
                if ($enrollment['status'] !== 201) {
                    throw new RuntimeException('The third enrollment version was not created by the real API.');
                }
                $created = $enrollment['body']['data'];
                $enrollmentId = (int) $created['id'];
            }
            $result = $auth['client']->post('/v1/benefits/transactions', [
                'enrollment_id' => $enrollmentId, 'period' => self::PERIOD,
            ], $auth['cookie'], $auth['csrf'], $key, allowErrorResponse: $slot === 'b');

            return ['transport' => 'http', ...$result, 'created_enrollment' => $created];
        }
        if ($type === 'createEnrollment') {
            $result = $auth['client']->post('/v1/benefits/enrollments', [
                'plan_id' => (int) $fixture['plan_id'],
                'employment_id' => (int) $fixture['employment_id'],
                'base_amount_cents' => 1_400_000,
                'effective_from' => '2026-05-20',
            ], $auth['cookie'], $auth['csrf'], 'b184-'.$fixture['marker'].'-b-owner');

            return ['transport' => 'http', ...$result, 'enrollment_id' => (int) $result['body']['data']['id']];
        }
        if ($type === 'reviseEnrollmentIfChanged') {
            $result = $this->app->make(BenefitService::class)->reviseEnrollmentIfChanged(
                $auth['principal'], (int) $fixture['v2_id'], ['base_amount_cents' => 1_400_000],
            );

            return ['transport' => 'owning_method', 'status' => null, 'body' => [],
                'enrollment_id' => (int) $result['enrollment']->id, 'changed' => $result['changed']];
        }
        if ($type === 'importUpdate') {
            $context = new ImportContext(
                principal: $auth['principal'], jobId: 1, businessDate: '2026-05-25',
                scopeHash: hash('sha256', 'synthetic-benefit-import-'.$fixture['marker']), mode: 'update',
            );
            $handler = $this->app->make(BenefitImportHandler::class);
            $normalized = $handler->normalize([
                'employee_no' => (string) $fixture['employee_no'],
                'plan_code' => (string) $fixture['plan_code'],
                'effective_from' => '2026-05-15',
                'base_amount' => '14000.00',
                'effective_to' => '',
            ], $context);
            $result = $handler->commit($normalized, $context);

            return ['transport' => 'owning_method', 'status' => null, 'body' => [],
                'enrollment_id' => (int) $result['entity_id'], 'action' => $result['action']];
        }

        throw new RuntimeException('Unknown synthetic benefit operation.');
    }

    private function pauseAfterIdempotencyRead(string $barrier, string $key, int $connectionId): void
    {
        $paused = false;
        DB::listen(function (QueryExecuted $event) use ($barrier, $key, $connectionId, &$paused): void {
            $sql = $this->normalizedSql($event->sql);
            if ($paused || ! str_starts_with($sql, 'select ') || ! str_contains($sql, 'idempotency_keys')
                || str_contains($sql, 'for update') || ! in_array($key, $event->bindings, true)
                || ! in_array('CMD:payroll.benefit.transaction.record', $event->bindings, true)) {
                return;
            }
            if ($event->connection->transactionLevel() < 1) {
                throw new RuntimeException('The benefit idempotency SELECT ran outside the real command transaction.');
            }
            $paused = true;
            RoleLockBarrier::announce($barrier, 'b-view', [
                'connection_id' => $connectionId, 'transaction_level' => $event->connection->transactionLevel(),
                'scope' => 'CMD:payroll.benefit.transaction.record', 'key' => $key,
            ]);
            if (! RoleLockBarrier::released($barrier, 'b-release', self::WAIT_SECONDS)) {
                throw new RuntimeException('Timed out awaiting release of the benefit read-view barrier.');
            }
        });
    }

    private function pauseAfterPlanLock(string $barrier, int $planId, int $connectionId): void
    {
        $paused = false;
        DB::listen(function (QueryExecuted $event) use ($barrier, $planId, $connectionId, &$paused): void {
            if ($paused || ! $this->isPlanLock($event->sql, $event->bindings, $planId)) {
                return;
            }
            if ($event->connection->transactionLevel() < 1) {
                throw new RuntimeException('The benefit plan lock ran outside the real transaction.');
            }
            $paused = true;
            RoleLockBarrier::announce($barrier, 'a-plan-locked', [
                'connection_id' => $connectionId, 'transaction_level' => $event->connection->transactionLevel(), 'plan_id' => $planId,
            ]);
            if (! RoleLockBarrier::released($barrier, 'a-release', self::WAIT_SECONDS)) {
                throw new RuntimeException('Timed out awaiting release of the benefit plan barrier.');
            }
        });
    }

    private function announcePlanLockRequest(string $barrier, int $planId, int $connectionId): void
    {
        $announced = false;
        DB::connection('mysql')->beforeExecuting(function (string $sql, array $bindings, Connection $connection) use ($barrier, $planId, $connectionId, &$announced): void {
            if ($announced || ! $this->isPlanLock($sql, $bindings, $planId)) {
                return;
            }
            if ($connection->transactionLevel() < 1) {
                throw new RuntimeException('The benefit owner plan-lock request was outside its transaction.');
            }
            $announced = true;
            RoleLockBarrier::announce($barrier, 'b-plan-requested', [
                'connection_id' => $connectionId, 'transaction_level' => $connection->transactionLevel(), 'plan_id' => $planId,
            ]);
        });
    }

    private function normalizedSql(string $sql): string
    {
        return strtolower(trim(str_replace(chr(96), '', $sql)));
    }

    /** @param array<mixed> $bindings */
    private function isPlanLock(string $sql, array $bindings, int $planId): bool
    {
        $normalized = $this->normalizedSql($sql);

        return str_starts_with($normalized, 'select ') && str_contains($normalized, 'benefit_plans')
            && str_contains($normalized, 'for update') && count($bindings) === 1 && (int) $bindings[0] === $planId;
    }

    /** @return array<string, mixed> */
    private function observePlanLockWait(int $holderConnectionId, int $waiterConnectionId, int $planId): array
    {
        $observer = MySql84Environment::connect();
        $runtime = MySql84Environment::assertCompatibleServer($observer);
        if (in_array((int) $runtime['connection_id'], [$holderConnectionId, $waiterConnectionId], true)) {
            throw new RuntimeException('The benefit lock observer reused a writer connection.');
        }
        $statement = $observer->prepare(<<<'SQL'
SELECT requested.INDEX_NAME AS requested_index,
       requested.LOCK_TYPE AS requested_type,
       requested.LOCK_MODE AS requested_mode,
       requested.LOCK_DATA AS requested_key,
       held.LOCK_DATA AS held_key,
       requesting_thread.THREAD_ID AS requesting_thread_id,
       blocking_thread.THREAD_ID AS blocking_thread_id
FROM performance_schema.data_lock_waits AS waits
JOIN performance_schema.data_locks AS requested
  ON requested.ENGINE = waits.ENGINE
 AND requested.ENGINE_LOCK_ID = waits.REQUESTING_ENGINE_LOCK_ID
JOIN performance_schema.data_locks AS held
  ON held.ENGINE = waits.ENGINE
 AND held.ENGINE_LOCK_ID = waits.BLOCKING_ENGINE_LOCK_ID
JOIN performance_schema.threads AS requesting_thread
  ON requesting_thread.THREAD_ID = waits.REQUESTING_THREAD_ID
JOIN performance_schema.threads AS blocking_thread
  ON blocking_thread.THREAD_ID = waits.BLOCKING_THREAD_ID
WHERE requesting_thread.PROCESSLIST_ID = :waiter
  AND blocking_thread.PROCESSLIST_ID = :holder
  AND requested.OBJECT_SCHEMA = :database
  AND held.OBJECT_SCHEMA = requested.OBJECT_SCHEMA
  AND requested.OBJECT_NAME = 'benefit_plans'
  AND held.OBJECT_NAME = 'benefit_plans'
  AND requested.INDEX_NAME = 'PRIMARY'
  AND held.INDEX_NAME = 'PRIMARY'
  AND requested.LOCK_TYPE = 'RECORD'
  AND held.LOCK_TYPE = 'RECORD'
  AND requested.LOCK_DATA = :requested_plan
  AND held.LOCK_DATA = :held_plan
SQL);
        $deadline = microtime(true) + 5;
        do {
            $statement->execute([
                'waiter' => $waiterConnectionId, 'holder' => $holderConnectionId,
                'database' => MySql84Environment::database(),
                'requested_plan' => (string) $planId, 'held_plan' => (string) $planId,
            ]);
            $row = $statement->fetch(PDO::FETCH_ASSOC);
            $statement->closeCursor();
            if (is_array($row)) {
                $enrollmentLocks = $observer->prepare(<<<'SQL'
SELECT COUNT(*)
FROM performance_schema.data_locks AS locks
JOIN performance_schema.threads AS owner_thread ON owner_thread.THREAD_ID = locks.THREAD_ID
WHERE owner_thread.PROCESSLIST_ID = :waiter
  AND locks.OBJECT_SCHEMA = :database
  AND locks.OBJECT_NAME = 'benefit_enrollments'
  AND locks.LOCK_TYPE = 'RECORD'
  AND locks.LOCK_STATUS = 'GRANTED'
  AND (locks.LOCK_MODE = 'X' OR locks.LOCK_MODE LIKE 'X,%')
SQL);
                $enrollmentLocks->execute(['waiter' => $waiterConnectionId, 'database' => MySql84Environment::database()]);
                $count = (int) $enrollmentLocks->fetchColumn();
                $enrollmentLocks->closeCursor();
                if ($count !== 0) {
                    throw new RuntimeException('The benefit owner acquired enrollment X locks before the plan lock.');
                }

                return [...$row, 'waiter_enrollment_x' => $count,
                    'holder_connection_id' => $holderConnectionId, 'waiter_connection_id' => $waiterConnectionId,
                    'observer_connection_id' => (int) $runtime['connection_id']];
            }
            usleep(20_000);
        } while (microtime(true) < $deadline);

        throw new RuntimeException('The exact benefit plan PRIMARY lock wait was not observed.');
    }

    private function reapChild(int $pid): int
    {
        if (! array_key_exists($pid, $this->children)) {
            throw new RuntimeException('Refusing to reap an untracked benefit worker.');
        }
        $deadline = microtime(true) + 10;
        do {
            $waited = pcntl_waitpid($pid, $status, WNOHANG);
            if ($waited === $pid) {
                unset($this->children[$pid]);

                return pcntl_wifexited($status) ? pcntl_wexitstatus($status) : 128 + pcntl_wtermsig($status);
            }
            if ($waited === -1) {
                unset($this->children[$pid]);
                throw new RuntimeException('The benefit worker could not be reaped.');
            }
            usleep(20_000);
        } while (microtime(true) < $deadline);

        posix_kill($pid, SIGTERM);
        $deadline = microtime(true) + 1;
        do {
            $waited = pcntl_waitpid($pid, $status, WNOHANG);
            if ($waited === $pid) {
                unset($this->children[$pid]);

                return pcntl_wifexited($status) ? pcntl_wexitstatus($status) : 128 + pcntl_wtermsig($status);
            }
            usleep(20_000);
        } while (microtime(true) < $deadline);
        posix_kill($pid, SIGKILL);
        $waited = pcntl_waitpid($pid, $status);
        unset($this->children[$pid]);
        if ($waited !== $pid) {
            throw new RuntimeException('The terminated benefit worker could not be reaped.');
        }

        return pcntl_wifexited($status) ? pcntl_wexitstatus($status) : 128 + pcntl_wtermsig($status);
    }

    /** @param array<string, mixed> $result */
    private function requireWorkerResult(array $result): void
    {
        if (($result['ok'] ?? false) !== true || isset($result['cleanup_error'])) {
            $type = (string) ($result['error_class'] ?? 'UnknownWorkerFailure');
            throw new RuntimeException('Synthetic benefit worker failed: '.$type);
        }
        if (! isset($result['runtime']) || ! is_array($result['runtime'])) {
            throw new RuntimeException('Synthetic benefit worker omitted the real server identity.');
        }
    }

    /** @param array<string, mixed> $fixture
     * @return Collection<int, BenefitTransaction>
     */
    private function logicalRecords(array $fixture, bool $includeSecond = false): Collection
    {
        $planIds = [(int) $fixture['plan_id']];
        if ($includeSecond) {
            $planIds[] = (int) $fixture['second_plan_id'];
        }
        $ids = BenefitEnrollment::query()->where('employment_id', $fixture['employment_id'])
            ->whereIn('plan_id', $planIds)->select('id');

        return BenefitTransaction::query()->where('employment_id', $fixture['employment_id'])
            ->whereIn('enrollment_id', $ids)->where('period', self::PERIOD)
            ->where('entry_type', 'RECORD')->orderBy('id')->get();
    }

    /** @param array<string, mixed> $race */
    private function reproductionMessage(array $race, int $recordCount): string
    {
        return sprintf('REPRO_BENEFIT_PERIOD_DUPLICATE a=%d b=%d records=%d',
            (int) $race['a']['status'], (int) $race['b']['status'], $recordCount);
    }

    private function assertRecord(BenefitTransaction $record, int $enrollmentId, int $employeeCents, int $employerCents, int $actorId): void
    {
        $this->assertSame($enrollmentId, (int) $record->enrollment_id);
        $this->assertSame($employeeCents, (int) $record->employee_amount_cents);
        $this->assertSame($employerCents, (int) $record->employer_amount_cents);
        $this->assertSame($employeeCents + $employerCents, (int) $record->total_amount_cents);
        $this->assertSame($actorId, (int) $record->created_by);
        $this->assertSame(self::PERIOD, (string) $record->period);
        $this->assertSame('RECORD', (string) $record->entry_type);
        $this->assertNull($record->payroll_run_id);
        $this->assertSame(hash('sha256', implode('|', [
            (string) $enrollmentId, self::PERIOD, (string) $employeeCents, (string) $employerCents, '',
        ])), (string) $record->source_hash);
        $this->assertSame(1, AuditEvent::query()->where('action', 'benefit.transaction.recorded')
            ->where('aggregate_type', 'benefit_transaction')->where('aggregate_id', (string) $record->id)
            ->where('actor_user_id', $actorId)->count());
    }

    /** @param array<string, mixed> $fixture */
    private function assertEnrollmentHistory(array $fixture, bool $continued): void
    {
        $this->assertSame($fixture['plan_original'], BenefitPlan::query()->findOrFail($fixture['plan_id'])->getRawOriginal());
        $this->assertSame($fixture['v1_original'], BenefitEnrollment::query()->findOrFail($fixture['v1_id'])->getRawOriginal());
        $expected = $fixture['v2_original'];
        if ($continued) {
            $expected['effective_to'] = '2026-05-20';
        }
        $this->assertSame($expected, BenefitEnrollment::query()->findOrFail($fixture['v2_id'])->getRawOriginal());
    }

    /** @param array<string, mixed> $fixture
     * @param  array<string, mixed>  $race
     * @param  Collection<int, BenefitTransaction>  $records
     */
    private function writeEvidence(string $scenario, array $fixture, array $race, Collection $records): void
    {
        $workerEvidence = [];
        foreach (['a', 'b'] as $slot) {
            $workerEvidence[$slot] = [
                'runtime' => $race[$slot]['runtime'], 'transport' => $race[$slot]['transport'],
                'status' => $race[$slot]['status'],
                'reason' => $race[$slot]['body']['data']['reason'] ?? null,
                'enrollment_id' => $race[$slot]['enrollment_id'] ?? $race[$slot]['body']['data']['enrollment_id'] ?? null,
            ];
        }
        $recordIds = $records->map(static fn (BenefitTransaction $record): string => (string) $record->id)->all();
        $evidence = [
            'schema' => 'factoryhr.r34.benefit-rr.v1', 'run_id' => MySql84Environment::runId(),
            'phase' => getenv('HRMS_BENEFIT_PHASE') ?: null, 'scenario' => $scenario,
            'employment_id' => (int) $fixture['employment_id'], 'plan_id' => (int) $fixture['plan_id'],
            'second_plan_id' => $fixture['second_plan_id'] ?? null, 'period' => self::PERIOD,
            'workers' => $workerEvidence, 'logical_record_count' => $records->count(),
            'records' => $records->map(static fn (BenefitTransaction $record): array => [
                'id' => (int) $record->id, 'enrollment_id' => (int) $record->enrollment_id,
                'employee_amount_cents' => (int) $record->employee_amount_cents,
                'employer_amount_cents' => (int) $record->employer_amount_cents,
                'source_hash' => (string) $record->source_hash,
            ])->all(),
            'recorded_audits' => AuditEvent::query()->where('action', 'benefit.transaction.recorded')
                ->where('aggregate_type', 'benefit_transaction')->whereIn('aggregate_id', $recordIds)->count(),
            'benefit_outbox_delta' => OutboxEvent::query()->where('aggregate_type', 'benefit_transaction')->count() - (int) $fixture['outbox_before'],
            'read_view' => $race['read_view'] ?? null, 'holder' => $race['holder'] ?? null,
            'waiter' => $race['waiter'] ?? null, 'lock_wait' => $race['lock_wait'] ?? null,
            'b_committed_before_a_release' => $race['b_committed_before_a_release'] ?? null,
            'child_exits' => $race['child_exits'],
        ];
        fwrite(STDERR, '[benefit-rr-evidence] '.json_encode($evidence, JSON_THROW_ON_ERROR).PHP_EOL);
    }
}
