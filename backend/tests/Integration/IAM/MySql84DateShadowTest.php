<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\IamDateShadowBackfill;
use App\Shared\Authorization\IamDateShadowBackfillResult;
use App\Shared\Authorization\IamDateShadowManifest;
use App\Shared\Authorization\IamDateShadowManifestEntry;
use App\Shared\Authorization\IamDateShadowPreflight;
use App\Shared\Authorization\IamDateShadowPreflightResult;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\MySql84\MySql84Environment;
use Tests\TestCase;

final class MySql84DateShadowTest extends TestCase
{
    /** @var list<int> */
    private array $fixtureUserIds = [];

    /** @var list<string> */
    private array $fixtureRoleCodes = [];

    protected function setUp(): void
    {
        parent::setUp();
        MySql84Environment::assertRunnerEnvironment();
        MySql84Environment::assertCompatibleServer(DB::connection()->getPdo());
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->fixtureUserIds as $userId) {
                DB::table('authority_bindings')->where('principal_id', $userId)->delete();
                DB::table('user_roles')->where('user_id', $userId)->delete();
                DB::table('users')->where('id', $userId)->delete();
            }
            foreach ($this->fixtureRoleCodes as $roleCode) {
                DB::table('roles')->where('code', $roleCode)->delete();
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_shadow_ddl_is_additive_nullable_dates_and_old_timestamps_remain(): void
    {
        $columns = DB::select(
            'SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type, IS_NULLABLE AS is_nullable '
            .'FROM information_schema.COLUMNS '
            ."WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('user_roles','authority_bindings','roles') "
            ."AND COLUMN_NAME IN ('valid_from_date','valid_to_date','expires_at_date') "
            .'ORDER BY TABLE_NAME, COLUMN_NAME',
        );

        $this->assertCount(5, $columns);
        foreach ($columns as $column) {
            $this->assertSame('date', $column->data_type);
            $this->assertSame('YES', $column->is_nullable);
        }

        $this->assertTrue(DB::getSchemaBuilder()->hasColumns('user_roles', ['valid_from', 'valid_to']));
        $this->assertTrue(DB::getSchemaBuilder()->hasColumns('authority_bindings', ['valid_from', 'valid_to']));
        $this->assertTrue(DB::getSchemaBuilder()->hasColumn('roles', 'expires_at'));
    }

    public function test_preflight_and_manifest_backfill_write_only_shadow_columns(): void
    {
        [$userRole, $binding, $role] = $this->fixture();
        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_READY, $preflight->status, json_encode($preflight->blockers, JSON_THROW_ON_ERROR));
        $manifest = $this->manifestFromPreflight($preflight);
        $result = app(IamDateShadowBackfill::class)->apply($preflight, $manifest);

        $this->assertTrue($result->isBackfilled());
        $this->assertSame(1, $result->writtenCounts['user_roles']);
        $this->assertSame(1, $result->writtenCounts['authority_bindings']);
        $this->assertSame(1, $result->writtenCounts['roles']);

        $this->assertDatabaseHas('user_roles', [
            'id' => (int) $userRole->id,
            'valid_from' => '2026-11-24 18:45:00',
            'valid_to' => null,
            'valid_from_date' => '2026-11-24',
            'valid_to_date' => null,
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'id' => (int) $binding->id,
            'valid_from' => '2026-12-01 10:00:00',
            'valid_to' => '2026-12-03 00:00:00',
            'valid_from_date' => '2026-12-01',
            'valid_to_date' => '2026-12-03',
        ]);
        $this->assertDatabaseHas('roles', [
            'code' => (string) $role->code,
            'expires_at' => '2027-01-01 00:00:00',
            'expires_at_date' => '2027-01-01',
        ]);
    }

    public function test_review_collision_and_unknown_rows_fail_without_shadow_writes(): void
    {
        [$userRole, $binding] = $this->fixture();
        AuthorityBinding::query()->create([
            'principal_id' => (int) $binding->principal_id,
            'capability_code' => (string) $binding->capability_code,
            'anchor_type' => (string) $binding->anchor_type,
            'anchor_id' => null,
            'anchor_key' => (int) $binding->anchor_key,
            'field_profile' => (string) $binding->field_profile,
            'purpose_code' => (string) $binding->purpose_code,
            'valid_from' => '2026-12-01 11:00:00',
            'valid_to' => '2026-12-05 00:00:00',
            'source_type' => (string) $binding->source_type,
            'source_id' => null,
            'source_binding_key' => (string) $binding->source_binding_key,
            'auth_version' => 1,
            'created_at' => now(),
        ]);

        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED, $preflight->status);
        $this->assertContains('NORMALIZED_UNIQUE_KEY_COLLISION', array_column($preflight->blockers, 'reason_code'));
        $blocked = app(IamDateShadowBackfill::class)->apply($preflight, new IamDateShadowManifest([]));
        $this->assertFalse($blocked->isBackfilled());
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertSame(0, (int) DB::table('user_roles')->whereNotNull('valid_from_date')->count());
    }

    /** @return array<string, array{string, string, string}> */
    public static function invalidSessionCases(): array
    {
        return [
            'non UTC session' => ['+08:00', 'REPEATABLE-READ', 'MYSQL_SESSION_NOT_UTC'],
            'non repeatable read session' => ['+00:00', 'READ-COMMITTED', 'MYSQL_SESSION_NOT_REPEATABLE_READ'],
        ];
    }

    #[DataProvider('invalidSessionCases')]
    public function test_preflight_and_backfill_fail_closed_for_invalid_mysql_sessions(
        string $timeZone,
        string $isolation,
        string $expectedReason,
    ): void {
        $this->clearMySqlTestListeners();
        [$userRole, $binding, $role] = $this->fixture();
        $ready = app(IamDateShadowPreflight::class)->run();
        $this->assertSame(IamDateShadowPreflightResult::STATUS_READY, $ready->status);
        $manifest = $this->manifestFromPreflight($ready);
        $connectionName = (string) config('database.default');
        $sourceReads = [];
        $sourceMutations = [];
        DB::listen(static function (QueryExecuted $query) use (&$sourceReads, &$sourceMutations, $connectionName): void {
            if ($query->connection->getName() !== $connectionName) {
                return;
            }
            if (preg_match('/^\s*select\b.*\bfrom\s+[`"]?(user_roles|authority_bindings|roles)\b/i', $query->sql) === 1) {
                $sourceReads[] = $query->sql;
            }
            if (preg_match('/(?:FROM\s+[`"]?(user_roles|authority_bindings|roles)\b.*FOR UPDATE|UPDATE\s+[`"]?(user_roles|authority_bindings|roles)\b)/i', $query->sql) === 1) {
                $sourceMutations[] = $query->sql;
            }
        });

        $original = DB::selectOne('SELECT @@session.time_zone AS time_zone, @@session.transaction_isolation AS isolation');
        try {
            DB::statement('SET SESSION time_zone = ?', [$timeZone]);
            DB::statement('SET SESSION transaction_isolation = ?', [$isolation]);
            $preflight = app(IamDateShadowPreflight::class)->run();
            $this->assertSame(IamDateShadowPreflightResult::STATUS_BLOCKED, $preflight->status);
            $this->assertSame([$expectedReason], array_values(array_unique(array_column($preflight->blockers, 'reason_code'))));
            $this->assertSame([], $preflight->rows);
            $this->assertSame('BLOCKED', $preflight->report['status']);
            $this->assertSame([], $preflight->report['shadow_columns']);
            $this->assertSame(['user_roles' => 0, 'authority_bindings' => 0, 'roles' => 0], $preflight->report['row_counts']);
            $this->assertSame([], $sourceReads);

            $result = app(IamDateShadowBackfill::class)->apply($ready, $manifest);
            $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $result->status);
            $this->assertSame([$expectedReason], array_values(array_unique(array_column($result->blockers, 'reason_code'))));
            $this->assertSame([], $result->writtenCounts);
            $this->assertSame([], $sourceReads);
            $this->assertSame([], $sourceMutations);
        } finally {
            DB::statement('SET SESSION time_zone = ?', [(string) $original->time_zone]);
            DB::statement('SET SESSION transaction_isolation = ?', [(string) $original->isolation]);
        }

        DB::statement('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        DB::statement('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        DB::beginTransaction();
        try {
            $this->assertSame('REPEATABLE-READ', strtoupper((string) DB::scalar('SELECT @@session.transaction_isolation')));
            $this->assertTrue(DB::connection()->getPdo()->inTransaction());

            $activePreflight = app(IamDateShadowPreflight::class)->run();
            $this->assertSame(IamDateShadowPreflightResult::STATUS_BLOCKED, $activePreflight->status);
            $this->assertSame(['MYSQL_TRANSACTION_ALREADY_ACTIVE'], array_values(array_unique(array_column($activePreflight->blockers, 'reason_code'))));
            $this->assertSame([], $activePreflight->rows);
            $this->assertSame([], $sourceReads);

            $activeBackfill = app(IamDateShadowBackfill::class)->apply($ready, $manifest);
            $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $activeBackfill->status);
            $this->assertSame(['MYSQL_TRANSACTION_ALREADY_ACTIVE'], array_values(array_unique(array_column($activeBackfill->blockers, 'reason_code'))));
            $this->assertSame([], $activeBackfill->writtenCounts);
            $this->assertSame([], $sourceReads);
            $this->assertSame([], $sourceMutations);
        } finally {
            DB::rollBack();
        }

        $pdo = DB::connection()->getPdo();
        $pdo->beginTransaction();
        try {
            $this->assertTrue($pdo->inTransaction());
            $this->assertSame(0, DB::connection()->transactionLevel());
            $pdoOnlyPreflight = app(IamDateShadowPreflight::class)->run();
            $this->assertSame(IamDateShadowPreflightResult::STATUS_BLOCKED, $pdoOnlyPreflight->status);
            $this->assertSame(['MYSQL_TRANSACTION_ALREADY_ACTIVE'], array_values(array_unique(array_column($pdoOnlyPreflight->blockers, 'reason_code'))));
            $this->assertSame([], $pdoOnlyPreflight->rows);

            $pdoOnlyBackfill = app(IamDateShadowBackfill::class)->apply($ready, $manifest);
            $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $pdoOnlyBackfill->status);
            $this->assertSame(['MYSQL_TRANSACTION_ALREADY_ACTIVE'], array_values(array_unique(array_column($pdoOnlyBackfill->blockers, 'reason_code'))));
            $this->assertSame([], $pdoOnlyBackfill->writtenCounts);
            $this->assertSame([], $sourceReads);
            $this->assertSame([], $sourceMutations);
        } finally {
            $pdo->rollBack();
        }

        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($userRole->fresh()->getAttribute('valid_to_date'));
        $this->assertNull($binding->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($binding->fresh()->getAttribute('valid_to_date'));
        $this->assertNull($role->fresh()->getAttribute('expires_at_date'));
    }

    public function test_sentinel_without_provenance_blocks_backfill_without_shadow_writes(): void
    {
        [$userRole, $binding, $role] = $this->fixture();
        DB::table('user_roles')->where('id', (int) $userRole->id)->update([
            'valid_to' => '2038-01-19 03:14:06',
        ]);
        $userRole->refresh();
        $binding->refresh();
        $role->refresh();
        $before = [
            'user_roles' => [
                'valid_from_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
                'valid_to_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            ],
            'authority_bindings' => [
                'valid_from_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
                'valid_to_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
            ],
            'roles' => [
                'expires_at_date' => DB::table('roles')->where('code', (string) $role->code)->value('expires_at_date'),
            ],
        ];

        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertNotSame(IamDateShadowPreflightResult::STATUS_READY, $preflight->status);
        $this->assertContains('SENTINEL_WITHOUT_NULL_PROVENANCE', array_column($preflight->blockers, 'reason_code'));
        $blocked = app(IamDateShadowBackfill::class)->apply($preflight, new IamDateShadowManifest([]));
        $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $blocked->status);
        $this->assertSame([], $blocked->writtenCounts);
        $this->assertSame('2038-01-19 03:14:06', (string) DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to'));
        $this->assertSame($before, [
            'user_roles' => [
                'valid_from_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
                'valid_to_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            ],
            'authority_bindings' => [
                'valid_from_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
                'valid_to_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
            ],
            'roles' => [
                'expires_at_date' => DB::table('roles')->where('code', (string) $role->code)->value('expires_at_date'),
            ],
        ]);
    }

    public function test_active_day_mismatch_blocks_backfill_without_shadow_writes(): void
    {
        [$userRole, $binding, $role] = $this->fixture();
        DB::table('authority_bindings')->where('id', (int) $binding->id)->update([
            'valid_to' => '2026-12-02 09:15:00',
        ]);
        $userRole->refresh();
        $binding->refresh();
        $role->refresh();
        $before = [
            'user_roles.valid_from_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
            'user_roles.valid_to_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            'authority_bindings.valid_from_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
            'authority_bindings.valid_to_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
            'roles.expires_at_date' => DB::table('roles')->where('code', (string) $role->code)->value('expires_at_date'),
        ];

        $this->assertFalse(BindingValidity::isActiveOn(
            (string) DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from'),
            (string) DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to'),
            '2026-12-02',
        ));
        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED, $preflight->status);
        $this->assertSame('REVIEW_REQUIRED', $preflight->report['status']);
        $this->assertContains('ACTIVE_DAY_SET_MISMATCH', array_column($preflight->blockers, 'reason_code'));
        $blocked = app(IamDateShadowBackfill::class)->apply($preflight, new IamDateShadowManifest([]));
        $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $blocked->status);
        $this->assertSame([], $blocked->writtenCounts);
        $this->assertSame($before, [
            'user_roles.valid_from_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
            'user_roles.valid_to_date' => DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            'authority_bindings.valid_from_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
            'authority_bindings.valid_to_date' => DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
            'roles.expires_at_date' => DB::table('roles')->where('code', (string) $role->code)->value('expires_at_date'),
        ]);
        $this->assertSame('2026-12-02 09:15:00', (string) DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to'));
    }

    public function test_backfill_rejects_a_source_changed_after_preflight_without_shadow_writes(): void
    {
        [$userRole, $binding, $role] = $this->fixture();
        $preflight = app(IamDateShadowPreflight::class)->run();
        $this->assertSame(IamDateShadowPreflightResult::STATUS_READY, $preflight->status);
        $manifest = $this->manifestFromPreflight($preflight);
        DB::table('user_roles')->where('id', (int) $userRole->id)->update([
            'valid_to' => '2026-12-05 00:00:00',
        ]);

        $result = app(IamDateShadowBackfill::class)->apply($preflight, $manifest);

        $this->assertFalse($result->isBackfilled());
        $this->assertContains('SOURCE_ROW_CHANGED_SINCE_PREFLIGHT', array_column($result->blockers, 'reason_code'));
        $this->assertSame(0, (int) DB::table('user_roles')->whereNotNull('valid_from_date')->count());
        $this->assertSame(0, (int) DB::table('authority_bindings')->whereNotNull('valid_from_date')->count());
        $this->assertNull($role->fresh()->getAttribute('expires_at_date'));
    }

    private function clearMySqlTestListeners(): void
    {
        $connection = DB::connection();
        $dispatcher = $connection->getEventDispatcher();
        $connection->unsetEventDispatcher();
        $connection->setEventDispatcher($dispatcher);
    }

    /** @return array{0: UserRole, 1: AuthorityBinding, 2: Role} */
    private function fixture(): array
    {
        $suffix = strtoupper(bin2hex(random_bytes(4)));
        $user = User::factory()->create();
        $this->fixtureUserIds[] = (int) $user->id;
        $role = Role::query()->create([
            'code' => 'MYSQL84_SHADOW_'.$suffix,
            'name' => 'Synthetic MySQL shadow role',
            'kind' => 'TEMPORARY',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic MySQL 8.4 date shadow fixture',
            'expires_at' => '2027-01-01 00:00:00',
        ]);
        $this->fixtureRoleCodes[] = (string) $role->code;
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-11-24 18:45:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic MySQL shadow user role',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        $binding = AuthorityBinding::query()->create([
            'principal_id' => (int) $user->id,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => 'P1_INTERNAL',
            'purpose_code' => 'SYNTHETIC',
            'valid_from' => '2026-12-01 10:00:00',
            'valid_to' => '2026-12-03 00:00:00',
            'source_type' => 'TEST',
            'source_binding_key' => str_pad('01J'.$suffix, 26, '0'),
            'auth_version' => 1,
            'created_at' => now(),
        ]);

        return [$userRole, $binding, $role];
    }

    private function manifestFromPreflight(IamDateShadowPreflightResult $preflight): IamDateShadowManifest
    {
        return new IamDateShadowManifest(array_map(
            static fn (array $row): IamDateShadowManifestEntry => new IamDateShadowManifestEntry(
                table: (string) $row['table'],
                sourceKey: (string) $row['source_key'],
                sourceHash: (string) $row['source_hash'],
                validFromDate: $row['valid_from_date'],
                validToDate: $row['valid_to_date'],
                expiresAtDate: $row['expires_at_date'],
            ),
            $preflight->rows,
        ));
    }
}
