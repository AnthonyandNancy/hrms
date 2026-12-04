<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\MySql84\MySql84Environment;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\Support\MySql84\RoleLockBarrier;
use Tests\TestCase;

final class MySql84IamMutationConcurrencyTest extends TestCase
{
    use AuthenticatesRequests;

    private const CAPABILITY = 'people.employee.read';

    private const PASSWORD = 'Correct-Horse-9!';

    private CarbonImmutable $today;

    private int $catalogVersion;

    protected function setUp(): void
    {
        parent::setUp();
        MySql84Environment::assertRunnerEnvironment();
        $this->assertSame(0, Artisan::call('iam:sync-catalog', ['--reason' => 'Synthetic IAM mutation fixture']), Artisan::output());
        $this->catalogVersion = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
        $this->today = app(Clock::class)->now()->utc()->startOfDay();
    }

    public function test_assignment_commit_after_patch_snapshot_blocks_expiry_update(): void
    {
        $role = $this->role();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $assign = $this->replacement($role, $target, [$this->binding($role)]);
        $patch = $this->expiry($role, $this->actor('iam.role.update'));

        [$success, $conflict] = $this->race($assign, $patch);

        $this->assertStatus(200, $success);
        $this->assertStatus(409, $conflict, 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE');
        $this->assertNull($role->refresh()->expires_at);
        $this->assertSame(1, (int) $role->version);
        $this->assertDatabaseMissing('audit_events', ['aggregate_id' => $role->code, 'action' => 'iam.role.renamed']);
        $this->assertLiveGrant($target, $role);
    }

    public function test_expiry_commit_blocks_late_assignment(): void
    {
        $role = $this->role();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $patch = $this->expiry($role, $this->actor('iam.role.update'));
        $assign = $this->replacement($role, $target, [$this->binding($role, $this->today->addDays(3)->toDateString())]);

        [$success, $rejection] = $this->race($patch, $assign);

        $this->assertStatus(200, $success);
        $this->assertStatus(422, $rejection, 'ROLE_INACTIVE');
        $this->assertSame($this->today->addDays(2)->toDateString(), CarbonImmutable::parse((string) $role->refresh()->expires_at)->toDateString());
        $this->assertSame(2, (int) $role->version);
        $this->assertSame(1, (int) $target->refresh()->row_version);
        $this->assertSame(1, (int) $target->auth_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id]);
        $this->assertDatabaseMissing('audit_events', [
            'aggregate_type' => 'user',
            'aggregate_id' => (string) $target->id,
            'action' => 'iam.user.role-bindings.replaced',
        ]);
    }

    public function test_replace_then_stale_member_revoke_conflicts(): void
    {
        $this->assertReplacementRace(memberFirst: false);
    }

    public function test_member_revoke_then_stale_replace_conflicts(): void
    {
        $this->assertReplacementRace(memberFirst: true);
    }

    public function test_concurrent_removal_preserves_a_recoverable_super_admin(): void
    {
        $this->assertSame(0, Artisan::call('iam:seed-role-presets'), Artisan::output());
        $role = Role::query()->findOrFail('SUPER_ADMIN');
        $first = $this->actor('iam.user.assign-roles');
        $second = $this->actor('iam.user.assign-roles');
        $ids = [(int) $first->id, (int) $second->id];

        try {
            foreach ([$first, $second] as $admin) {
                $this->assertSame(0, Artisan::call('iam:bind-role', ['--user' => (int) $admin->id, '--role' => $role->code]), Artisan::output());
                $admin->refresh();
                $this->assertTrue(app(AdminProtectionGuard::class)->isSuperAdmin((int) $admin->id));
            }

            $firstRemoval = $this->replacement($role, $first, [], $first);
            $secondRemoval = $this->replacement($role, $second, [], $second);
            $firstRemoval['data']['acknowledge_sod_risk'] = true;
            $secondRemoval['data']['acknowledge_sod_risk'] = true;
            [$success, $conflict] = $this->race(
                $firstRemoval,
                $secondRemoval,
                revisionMaySerialize: true,
            );
            $this->assertStatus(200, $success);
            $this->assertStatus(422, $conflict, AdminProtectionGuard::REASON_LAST_SUPER_ADMIN);
            $this->assertFalse(app(AdminProtectionGuard::class)->isSuperAdmin((int) $first->id));
            $this->assertTrue(app(AdminProtectionGuard::class)->isSuperAdmin((int) $second->id));
            $this->loginAs($second);
            $this->getJson('/v1/roles/'.$role->code)->assertOk()->assertJsonPath('data.code', $role->code);
        } finally {
            AuthorityBinding::query()->whereIn('principal_id', $ids)->delete();
            UserRole::query()->whereIn('user_id', $ids)->delete();
        }
    }

    private function assertReplacementRace(bool $memberFirst): void
    {
        $role = $this->role();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $actor = $this->actor();
        $this->assertSessionMutation(200, $this->replacement($role, $target, [$this->binding($role)], $actor));
        $initial = $this->assertLiveGrant($target, $role);
        $version = (int) $target->row_version;
        $audit = DB::table('audit_events')->where('aggregate_type', 'user')
            ->where('aggregate_id', (string) $target->id)->where('action', 'iam.user.role-bindings.replaced');
        $baselineAudits = $audit->count();
        $replacement = $this->replacement($role, $target, [$this->binding($role)], $actor);
        if (! $memberFirst) {
            $replacement['data']['bindings'][0]['binding_id'] = $initial->binding_key;
        }
        $member = $this->payload($role, $this->actor(), 'replace_members', [
            'expected_role_version' => (int) $role->version,
            'catalog_version' => $this->catalogVersion,
            'changes' => [[
                'user_id' => (int) $target->id,
                'expected_user_version' => $version,
                'operation' => 'REVOKE',
                'binding_id' => $initial->binding_key,
            ]],
            'reason' => 'Synthetic remove current role member',
        ]);

        [$success, $conflict] = $memberFirst
            ? $this->race($member, $replacement, revisionMaySerialize: true)
            : $this->race($replacement, $member, revisionMaySerialize: true);
        $this->assertStatus(200, $success);
        $this->assertStatus(409, $conflict, 'USER_VERSION_CONFLICT');
        $this->assertSame($version + 1, (int) $target->refresh()->row_version);
        $this->assertSame($baselineAudits + 1, $audit->count());
        if ($memberFirst) {
            $this->assertNoLiveGrant($target, $role);
            $replacement['data']['expected_version'] = (int) $target->row_version;
            $this->assertSessionMutation(200, $replacement);
            $this->assertLiveGrant($target, $role);
        } else {
            $this->assertLiveGrant($target, $role);
            $member['data']['changes'][0]['expected_user_version'] = (int) $target->row_version;
            $this->assertSessionMutation(200, $member);
            $this->assertNoLiveGrant($target, $role);
        }
        $this->assertSame($version + 2, (int) $target->refresh()->row_version);
        $this->assertSame($baselineAudits + 2, $audit->count());
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => (int) $target->id,
            'auth_version' => (int) $initial->auth_version,
            'source_binding_key' => $initial->binding_key,
        ]);
    }

    private function role(): Role
    {
        $code = 'MUTATION_'.strtoupper(bin2hex(random_bytes(8)));
        $role = Role::query()->create([
            'code' => $code, 'name' => $code, 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'purpose' => 'Synthetic IAM role mutation',
        ]);
        RoleCapability::query()->create([
            'role_code' => $code, 'capability_code' => self::CAPABILITY,
            'anchor_type' => 'COMPANY', 'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'field_profile' => 'P1_INTERNAL',
        ]);

        return $role;
    }

    private function actor(string $capability = 'iam.user.assign-roles'): User
    {
        $user = User::factory()->create(['auth_version' => 1, 'row_version' => 1, 'is_privileged' => true]);
        foreach ([$capability, self::CAPABILITY] as $code) {
            AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)->openEnded()
                ->create(['capability_code' => $code, 'valid_from' => $this->today->subDay()]);
        }
        $this->enableMfa($user);

        return $user;
    }

    /**
     * @param  list<array<string, mixed>>  $bindings
     * @return array<string, mixed>
     */
    private function replacement(Role $role, User $target, array $bindings, ?User $actor = null): array
    {
        return [
            ...$this->payload($role, $actor ?? $this->actor(), 'replace_bindings', [
                'expected_version' => (int) $target->row_version,
                'catalog_version' => $this->catalogVersion,
                'bindings' => $bindings,
                'reason' => 'Synthetic replace user role binding',
            ]),
            'target_user_id' => (int) $target->id,
        ];
    }

    /** @return array<string, mixed> */
    private function binding(Role $role, ?string $date = null): array
    {
        return ['role_code' => $role->code, 'valid_from' => $date ?? $this->today->toDateString(), 'valid_to' => null, 'parameters' => []];
    }

    /** @return array<string, mixed> */
    private function expiry(Role $role, User $actor): array
    {
        return $this->payload($role, $actor, 'patch_expiry', [
            'kind' => 'TEMPORARY', 'expires_at' => $this->today->addDays(2)->toDateString(),
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function payload(Role $role, User $actor, string $action, array $data): array
    {
        return [
            'role' => 'writer', 'action' => $action, 'data' => $data, 'role_code' => $role->code,
            'username' => $actor->username, 'password' => self::PASSWORD,
            'marker' => 'iam-mutation-'.bin2hex(random_bytes(8)),
        ];
    }

    private function assertLiveGrant(User $target, Role $role): UserRole
    {
        $binding = UserRole::query()->where('user_id', $target->id)->where('role_code', $role->code)
            ->where('auth_version', (int) $target->refresh()->auth_version)
            ->where('state', 'ACTIVE')->whereNull('revoked_at')->sole();
        $this->assertSame(1, AuthorityBinding::query()->where('principal_id', $target->id)
            ->where('auth_version', (int) $target->auth_version)
            ->where('source_type', 'ROLE')->where('capability_code', self::CAPABILITY)
            ->where('source_binding_key', $binding->binding_key)->count());

        return $binding;
    }

    private function assertNoLiveGrant(User $target, Role $role): void
    {
        $version = (int) $target->refresh()->auth_version;
        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id, 'role_code' => $role->code, 'auth_version' => $version, 'state' => 'ACTIVE']);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id, 'auth_version' => $version, 'source_type' => 'ROLE']);
    }

    /** @param array<string, mixed> $payload */
    private function assertSessionMutation(int $status, array $payload): void
    {
        $client = new RealEntrypointClient($this->app);
        $auth = $client->login($payload['username'], self::PASSWORD);
        $client->stepUp($auth['cookie'], $auth['csrf']);
        $response = $payload['action'] === 'replace_bindings'
            ? $client->put('/v1/users/'.$payload['target_user_id'].'/role-bindings', $payload['data'], $auth['cookie'], $auth['csrf'])
            : $client->post('/v1/roles/'.$payload['role_code'].'/member-changes', $payload['data'], $auth['cookie'], $auth['csrf']);
        $this->assertSame($status, $response['status']);
    }

    /** @param array<string, mixed> $result */
    private function assertStatus(int $status, array $result, ?string $reason = null): void
    {
        $this->assertSame($status, $result['status'] ?? $result['result']['status'] ?? null, json_encode($result, JSON_THROW_ON_ERROR));
        if ($reason !== null) {
            $this->assertSame($reason, $result['reason'] ?? null, json_encode($result, JSON_THROW_ON_ERROR));
        }
    }

    /**
     * @param  array<string, mixed>  $first
     * @param  array<string, mixed>  $second
     * @return array{array<string, mixed>, array<string, mixed>}
     */
    private function race(array $first, array $second, bool $revisionMaySerialize = false): array
    {
        $barrier = RoleLockBarrier::create(sys_get_temp_dir());
        $processes = [];
        try {
            $processes[] = $this->startWorker($barrier, 'first', $first);
            $holder = RoleLockBarrier::waitFor($barrier, 'first.locked', 20.0);
            $processes[] = $this->startWorker($barrier, 'second', $second);
            $contender = RoleLockBarrier::waitFor($barrier, 'second.ready', 20.0);
            $this->observeWait((int) $holder['connection_id'], (int) $contender['connection_id'], $first['role_code'], $revisionMaySerialize);
            RoleLockBarrier::release($barrier, 'release');

            return [
                RoleLockBarrier::waitFor($barrier, 'first.result', 20.0),
                RoleLockBarrier::waitFor($barrier, 'second.result', 20.0),
            ];
        } finally {
            RoleLockBarrier::release($barrier, 'release');
            foreach ($processes as $process) {
                proc_terminate($process);
                proc_close($process);
            }
            RoleLockBarrier::destroy($barrier);
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return resource
     */
    private function startWorker(string $barrier, string $slot, array $payload)
    {
        $input = $barrier.'/'.$slot.'.json';
        file_put_contents($input, json_encode([...$payload, 'barrier' => $barrier, 'slot' => $slot], JSON_THROW_ON_ERROR));
        $process = proc_open(
            [PHP_BINARY, base_path('tests/Support/MySql84/service_writer_worker.php'), $input],
            [1 => ['file', $barrier.'/'.$slot.'.out', 'w'], 2 => ['file', $barrier.'/'.$slot.'.err', 'w']],
            $pipes,
            base_path(),
        );
        $this->assertIsResource($process);

        return $process;
    }

    private function observeWait(int $holder, int $contender, string $role, bool $revisionMaySerialize): void
    {
        $deadline = microtime(true) + 12.0;
        do {
            $row = DB::selectOne(
                "SELECT l.OBJECT_NAME AS table_name, l.LOCK_DATA AS lock_data
                FROM performance_schema.data_lock_waits w
                JOIN performance_schema.data_locks l ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID
                JOIN performance_schema.threads requesting ON requesting.THREAD_ID = w.REQUESTING_THREAD_ID
                JOIN performance_schema.threads blocking ON blocking.THREAD_ID = w.BLOCKING_THREAD_ID
                WHERE requesting.PROCESSLIST_ID = ? AND blocking.PROCESSLIST_ID = ?
                AND l.OBJECT_SCHEMA = DATABASE() AND l.LOCK_TYPE = 'RECORD' AND l.LOCK_MODE LIKE '%X%'
                AND l.OBJECT_NAME IN ('roles', 'iam_catalog_revisions')",
                [$contender, $holder],
            );
            if ($row !== null) {
                if ($row->table_name === 'roles') {
                    $this->assertSame($role, trim((string) $row->lock_data, " '"));
                } else {
                    $this->assertTrue($revisionMaySerialize, 'Expected the contender to reach the role lock.');
                }

                return;
            }
            usleep(50_000);
        } while (microtime(true) < $deadline);

        $this->fail('The second IAM mutation did not wait on the first writer’s role or catalog revision.');
    }
}
