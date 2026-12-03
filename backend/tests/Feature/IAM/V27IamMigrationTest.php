<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\Engagement\Contracts\MigrationRoleReferenceReader as NoticeRoleReferenceReader;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\V27IamMigrationPlanner;
use App\Modules\Lifecycle\Contracts\MigrationRoleReferenceReader as LifecycleRoleReferenceReader;
use App\Modules\Workflow\Contracts\MigrationRoleReferenceReader as WorkflowRoleReferenceReader;
use App\Modules\Workflow\Enums\CaseEffectStatus;
use App\Modules\Workflow\Enums\CaseStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\IamDateShadowBackfill;
use App\Shared\Authorization\IamDateShadowBackfillResult;
use App\Shared\Authorization\IamDateShadowManifest;
use App\Shared\Authorization\IamDateShadowManifestEntry;
use App\Shared\Authorization\IamDateShadowPreflight;
use App\Shared\Authorization\IamDateShadowPreflightResult;
use Illuminate\Database\MySqlConnection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PDO;
use PDOException;
use RuntimeException;
use Tests\TestCase;

final class V27IamMigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_default_command_is_a_read_only_dry_run(): void
    {
        DB::table('roles')->insert([
            'code' => 'SYNTHETIC_ROLE',
            'name' => 'Synthetic role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic test role',
            'expires_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('role_capabilities')->insert([
            'role_code' => 'SYNTHETIC_ROLE',
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'field_profile' => 'P1_INTERNAL',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $before = [
            'roles' => DB::table('roles')->count(),
            'role_capabilities' => DB::table('role_capabilities')->count(),
            'user_roles' => DB::table('user_roles')->count(),
            'authority_bindings' => DB::table('authority_bindings')->count(),
        ];

        $this->artisan('iam:migrate-v27')
            ->expectsOutputToContain('dry-run')
            ->assertExitCode(0);

        self::assertSame($before, [
            'roles' => DB::table('roles')->count(),
            'role_capabilities' => DB::table('role_capabilities')->count(),
            'user_roles' => DB::table('user_roles')->count(),
            'authority_bindings' => DB::table('authority_bindings')->count(),
        ]);
    }

    public function test_capability_without_an_approved_exact_mapping_blocks_the_plan(): void
    {
        DB::table('roles')->insert([
            'code' => 'SYNTHETIC_ROLE',
            'name' => 'Synthetic role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic test role',
            'expires_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('role_capabilities')->insert([
            'role_code' => 'SYNTHETIC_ROLE',
            'capability_code' => 'iam.unmapped.synthetic',
            'anchor_type' => 'COMPANY',
            'field_profile' => 'P1_INTERNAL',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $plan = app(V27IamMigrationPlanner::class)->plan();

        self::assertContains('iam.unmapped.synthetic', $plan['unmapped_capabilities']);
        self::assertSame(0, $plan['approved_capability_mappings']);
        self::assertStringContainsString('MISSING_AUTHORITY_MAP', implode(' ', $plan['blocking_reasons']));
        self::assertStringContainsString('unapproved mappings', implode(' ', $plan['blocking_reasons']));
        self::assertStringContainsString('apply path is deliberately disabled', implode(' ', $plan['blocking_reasons']));
    }

    public function test_unknown_historical_workflow_role_code_is_reported_as_a_blocker(): void
    {
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.workflow',
            'name' => 'Synthetic workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => 'MISSING_SYNTHETIC_ROLE']]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);

        $plan = app(V27IamMigrationPlanner::class)->plan();

        self::assertSame(['MISSING_SYNTHETIC_ROLE'], array_column($plan['unknown_role_references'], 'role_code'));
        self::assertSame(['MISSING_SYNTHETIC_ROLE'], array_column($plan['unresolved_role_mappings'], 'role_code'));
        self::assertStringContainsString('unknown or non-canonical raw role codes', implode(' ', $plan['blocking_reasons']));
    }

    public function test_catalog_template_code_without_installed_role_is_unresolved_not_a_mapping(): void
    {
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.workflow.template-only',
            'name' => 'Synthetic template-only workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN']]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);

        $plan = app(V27IamMigrationPlanner::class)->plan();

        self::assertSame(0, $plan['approved_role_mapping_count']);
        self::assertSame('HR_ADMIN', $plan['unresolved_role_mappings'][0]['role_code']);
        self::assertSame('workflow_templates.definition_json', $plan['unresolved_role_mappings'][0]['source']);
        self::assertFalse($plan['unresolved_role_mappings'][0]['installed_current_role']);
        self::assertTrue($plan['unresolved_role_mappings'][0]['template_candidate']);
        self::assertSame('REVIEW_REQUIRED', $plan['unresolved_role_mappings'][0]['status']);
        self::assertStringContainsString('no approved legacy role mapping', implode(' ', $plan['blocking_reasons']));
    }

    public function test_installed_current_role_with_unapproved_legacy_mapping_is_review_required(): void
    {
        DB::table('roles')->insert([
            'code' => 'HR_ADMIN',
            'name' => 'Synthetic current HR administrator',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic review fixture',
            'expires_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.workflow.installed-role',
            'name' => 'Synthetic installed-role workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN']]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);

        $plan = app(V27IamMigrationPlanner::class)->plan();

        self::assertSame([], $plan['unknown_role_references']);
        self::assertSame('HR_ADMIN', $plan['unresolved_role_mappings'][0]['role_code']);
        self::assertTrue($plan['unresolved_role_mappings'][0]['installed_current_role']);
        self::assertTrue($plan['unresolved_role_mappings'][0]['template_candidate']);
        self::assertSame('REVIEW_REQUIRED', $plan['unresolved_role_mappings'][0]['status']);
        self::assertStringContainsString('no approved legacy role mapping', implode(' ', $plan['blocking_reasons']));
    }

    public function test_workflow_reader_preserves_raw_whitespace_in_role_codes(): void
    {
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.workflow.padded-role',
            'name' => 'Synthetic padded-role workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => ' HR_ADMIN ']]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);

        $references = app(WorkflowRoleReferenceReader::class)->roleReferences();

        self::assertContains(' HR_ADMIN ', array_column($references, 'role_code'));
    }

    public function test_lifecycle_reader_reports_lifecycle_owned_case_snapshot_references(): void
    {
        CaseModel::query()->create([
            'case_no' => 'SYNTHETIC-MIGRATION-001',
            'type' => 'SYNTHETIC',
            'subject_type' => 'SYNTHETIC',
            'subject_id' => null,
            'title' => 'Synthetic lifecycle-owned case',
            'payload_json' => [],
            'status' => CaseStatus::DRAFT,
            'effect_status' => CaseEffectStatus::NONE,
            'requester_user_id' => 1,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => ['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => 'CASE_ROLE_NOT_INSTALLED']]]],
            'business_date' => now()->toDateString(),
        ]);

        $references = app(LifecycleRoleReferenceReader::class)->roleReferences();

        self::assertContains('cases.template_snapshot_json', array_column($references, 'source'));
        self::assertContains('CASE_ROLE_NOT_INSTALLED', array_column($references, 'role_code'));
    }

    public function test_lifecycle_assignee_role_values_are_not_merged_by_mysql_style_collation(): void
    {
        DB::connection()->getPdo()->sqliteCreateCollation(
            'MYSQL_UTF8MB4_UNICODE_CI_PAD',
            static fn (string $left, string $right): int => strcmp(
                strtolower(rtrim($left, ' ')),
                strtolower(rtrim($right, ' ')),
            ),
        );
        DB::statement('DROP TABLE lifecycle_tasks');
        DB::statement('CREATE TABLE lifecycle_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, assignee_role TEXT COLLATE MYSQL_UTF8MB4_UNICODE_CI_PAD NULL)');
        DB::table('lifecycle_tasks')->insert([
            ['assignee_role' => 'HR_ADMIN'],
            ['assignee_role' => 'hr_admin'],
            ['assignee_role' => 'HR_ADMIN '],
        ]);

        $sqlGroups = DB::table('lifecycle_tasks')
            ->select('assignee_role')
            ->selectRaw('COUNT(*) AS reference_count')
            ->groupBy('assignee_role')
            ->get();
        self::assertCount(1, $sqlGroups, 'The MySQL-compatible PAD SPACE collation should merge these SQL groups.');
        self::assertSame(3, (int) $sqlGroups[0]->reference_count);

        $references = app(LifecycleRoleReferenceReader::class)->roleReferences();
        $taskReferences = array_values(array_filter($references, static fn (array $row): bool => $row['source'] === 'lifecycle_tasks.assignee_role'));
        usort($taskReferences, static fn (array $a, array $b): int => strcmp($a['role_code'], $b['role_code']));

        self::assertSame(['HR_ADMIN', 'HR_ADMIN ', 'hr_admin'], array_column($taskReferences, 'role_code'));
        self::assertSame([1, 1, 1], array_column($taskReferences, 'reference_count'));
    }

    public function test_lifecycle_case_snapshot_references_aggregate_across_cases_and_occurrences(): void
    {
        foreach ([
            'SYNTHETIC-MIGRATION-AGGREGATE-001' => ['REPEATED_ROLE', 'REPEATED_ROLE', 'OTHER_ROLE'],
            'SYNTHETIC-MIGRATION-AGGREGATE-002' => ['REPEATED_ROLE'],
        ] as $caseNo => $codes) {
            $nodes = [];
            foreach ($codes as $code) {
                $nodes[] = ['assignee_rule' => ['type' => 'ROLE', 'role_code' => $code]];
            }
            CaseModel::query()->create([
                'case_no' => $caseNo,
                'type' => 'SYNTHETIC',
                'subject_type' => 'SYNTHETIC',
                'subject_id' => null,
                'title' => 'Synthetic duplicate lifecycle role reference',
                'payload_json' => [],
                'status' => CaseStatus::DRAFT,
                'effect_status' => CaseEffectStatus::NONE,
                'requester_user_id' => 1,
                'template_id' => null,
                'template_version' => 1,
                'template_snapshot_json' => ['nodes' => $nodes],
                'business_date' => now()->toDateString(),
            ]);
        }

        $references = app(LifecycleRoleReferenceReader::class)->roleReferences();
        $caseReferences = array_values(array_filter($references, static fn (array $row): bool => $row['source'] === 'cases.template_snapshot_json'));
        usort($caseReferences, static fn (array $a, array $b): int => strcmp($a['role_code'], $b['role_code']));

        self::assertCount(2, $caseReferences);
        self::assertSame(['OTHER_ROLE', 'REPEATED_ROLE'], array_column($caseReferences, 'role_code'));
        self::assertSame([1, 3], array_column($caseReferences, 'reference_count'));
    }

    public function test_workflow_role_code_with_embedded_null_is_preserved_exactly(): void
    {
        $rawCode = "HR_ADMIN\0junk";
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.workflow.embedded-null',
            'name' => 'Synthetic embedded-null workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => $rawCode]]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);

        $references = app(WorkflowRoleReferenceReader::class)->roleReferences();
        $reference = array_values(array_filter($references, static fn (array $row): bool => $row['source'] === 'workflow_templates.definition_json'))[0];

        self::assertSame($rawCode, $reference['role_code']);
        self::assertFalse($reference['canonical']);
    }

    public function test_notice_role_code_with_embedded_null_is_preserved_exactly(): void
    {
        $rawCode = "HR_ADMIN\0junk";
        DB::table('notices')->insert([
            'title' => 'Synthetic embedded-null notice',
            'body' => 'Synthetic body',
            'audience_json' => json_encode(['type' => 'ROLE', 'role_codes' => [$rawCode]], JSON_THROW_ON_ERROR),
            'publish_at' => now(),
            'created_by' => 1,
            'status' => 'DRAFT',
            'requires_ack' => false,
            'audience_count' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $references = app(NoticeRoleReferenceReader::class)->roleReferences();
        $reference = array_values(array_filter($references, static fn (array $row): bool => $row['source'] === 'notices.audience_json'))[0];

        self::assertSame($rawCode, $reference['role_code']);
        self::assertFalse($reference['canonical']);
    }

    public function test_lifecycle_snapshot_role_code_with_embedded_null_is_preserved_and_blocked(): void
    {
        $rawCode = "HR_ADMIN\0junk";
        CaseModel::query()->create([
            'case_no' => 'SYNTHETIC-MIGRATION-NULL-001',
            'type' => 'SYNTHETIC',
            'subject_type' => 'SYNTHETIC',
            'subject_id' => null,
            'title' => 'Synthetic embedded-null role code',
            'payload_json' => [],
            'status' => CaseStatus::DRAFT,
            'effect_status' => CaseEffectStatus::NONE,
            'requester_user_id' => 1,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => ['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => $rawCode]]]],
            'business_date' => now()->toDateString(),
        ]);

        $plan = app(V27IamMigrationPlanner::class)->plan();
        $lifecycleReference = array_values(array_filter(
            $plan['unknown_role_references'],
            static fn (array $reference): bool => $reference['source'] === 'cases.template_snapshot_json',
        ));

        self::assertSame($rawCode, $lifecycleReference[0]['role_code']);
        self::assertFalse($lifecycleReference[0]['canonical']);
        self::assertSame($rawCode, $plan['unresolved_role_mappings'][0]['role_code']);
        self::assertTrue($plan['unresolved_role_mappings'][0]['template_candidate'] === false);
    }

    public function test_date_shadow_operations_block_an_unreachable_mysql_write_pdo(): void
    {
        $this->assertDateShadowOperationsBlockUnreadableSession(static function (): PDO {
            throw new PDOException('Synthetic connection error with internal details');
        });
    }

    public function test_date_shadow_operations_block_a_failed_mysql_metadata_query(): void
    {
        // The SQLite PDO cannot execute MySQL's session metadata query.
        $this->assertDateShadowOperationsBlockUnreadableSession(static fn (): PDO => new PDO('sqlite::memory:'));
    }

    public function test_date_shadow_operations_block_incomplete_mysql_metadata(): void
    {
        $this->assertDateShadowOperationsBlockUnreadableSession(static fn (): PDO => new class('sqlite::memory:') extends PDO
        {
            public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): \PDOStatement|false
            {
                return parent::query("SELECT '+00:00' AS session_time_zone");
            }
        });
    }

    public function test_date_shadow_preflight_failure_preserves_the_sqlite_caller_transaction(): void
    {
        [$userRole] = $this->dateShadowFixture();
        $connection = DB::connection();
        $level = $connection->transactionLevel();
        $this->assertGreaterThan(0, $level);
        $connection->beforeExecuting(static function (string $sql): void {
            if (str_contains($sql, 'sqlite_master')) {
                throw new RuntimeException('Synthetic schema query failure');
            }
        });

        $result = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_BLOCKED, $result->status);
        $this->assertSame($level, $connection->transactionLevel());
        $this->assertTrue($connection->getPdo()->inTransaction());
        $this->assertModelExists($userRole);
    }

    private function assertDateShadowOperationsBlockUnreadableSession(\Closure $pdoFactory): void
    {
        $this->dateShadowFixture();
        $ready = new IamDateShadowPreflightResult(IamDateShadowPreflightResult::STATUS_READY, [], [], []);
        $manifest = new IamDateShadowManifest([]);
        $original = DB::getDefaultConnection();
        $name = 'date_shadow_fault';
        $sourceQueries = [];
        config(['database.connections.'.$name => ['driver' => 'mysql', 'database' => 'synthetic']]);
        DB::extend($name, static function (array $config) use ($pdoFactory, &$sourceQueries): MySqlConnection {
            $connection = new MySqlConnection($pdoFactory, 'synthetic', '', $config);
            $connection->beforeExecuting(static function (string $sql) use (&$sourceQueries): void {
                $sourceQueries[] = $sql;
            });

            return $connection;
        });
        DB::setDefaultConnection($name);

        try {
            $preflight = app(IamDateShadowPreflight::class)->run();
            $backfill = app(IamDateShadowBackfill::class)->apply($ready, $manifest);
        } finally {
            DB::setDefaultConnection($original);
            DB::purge($name);
            DB::forgetExtension($name);
        }

        $blockers = [['table' => 'session', 'reason_code' => 'MYSQL_SESSION_UNREADABLE', 'count' => 1]];
        $this->assertSame(IamDateShadowPreflightResult::STATUS_BLOCKED, $preflight->status);
        $this->assertSame($blockers, $preflight->blockers);
        $this->assertSame([], $preflight->rows);
        $this->assertSame([], $preflight->report['shadow_columns']);
        $this->assertArrayNotHasKey('Synthetic connection error with internal details', $preflight->report);
        $this->assertSame([], $sourceQueries);
        $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $backfill->status);
        $this->assertSame($blockers, $backfill->blockers);
        $this->assertSame([], $backfill->writtenCounts);
        $this->assertSame([], $sourceQueries);
    }

    public function test_date_shadow_preflight_rejects_candidate_that_expands_current_runtime_active_days(): void
    {
        [$userRole, $binding, $role] = $this->dateShadowFixture(bindingValidTo: '2026-12-02 09:15:00');

        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED, $preflight->status);
        $this->assertContains('ACTIVE_DAY_SET_MISMATCH', array_column($preflight->blockers, 'reason_code'));
        $before = [
            DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
            DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
            DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
        ];
        $blocked = app(IamDateShadowBackfill::class)->apply($preflight, new IamDateShadowManifest([]));

        $this->assertSame(IamDateShadowBackfillResult::STATUS_BLOCKED, $blocked->status);
        $this->assertSame([], $blocked->writtenCounts);
        $this->assertSame($before, [
            DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_from_date'),
            DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to_date'),
            DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_from_date'),
            DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to_date'),
        ]);
        $this->assertFalse(BindingValidity::isActiveOn(
            (string) $binding->valid_from,
            (string) $binding->valid_to,
            '2026-12-02',
        ));
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($binding->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($role->fresh()->getAttribute('expires_at_date'));
    }

    public function test_date_shadow_preflight_and_explicit_manifest_backfill_are_additive_and_atomic(): void
    {
        [$userRole, $binding, $role] = $this->dateShadowFixture();
        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_READY, $preflight->status);
        $this->assertSame(1, $preflight->report['row_counts']['user_roles']);
        $this->assertSame(1, $preflight->report['row_counts']['authority_bindings']);
        $this->assertSame(1, $preflight->report['row_counts']['roles']);
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($binding->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($role->fresh()->getAttribute('expires_at_date'));

        $manifest = $this->manifestFromPreflight($preflight);
        $result = app(IamDateShadowBackfill::class)->apply($preflight, $manifest);

        $this->assertTrue($result->isBackfilled());
        $this->assertSame(['user_roles' => 1, 'authority_bindings' => 1, 'roles' => 1], $result->writtenCounts);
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

    public function test_date_shadow_preflight_and_backfill_block_unknown_or_review_rows_without_writes(): void
    {
        [$userRole] = $this->dateShadowFixture(validTo: '2038-01-19 03:14:06');
        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED, $preflight->status);
        $this->assertContains('SENTINEL_WITHOUT_NULL_PROVENANCE', array_column($preflight->blockers, 'reason_code'), json_encode($preflight->blockers, JSON_THROW_ON_ERROR));

        $result = app(IamDateShadowBackfill::class)->apply($preflight, new IamDateShadowManifest([]));

        $this->assertFalse($result->isBackfilled());
        $this->assertSame([], $result->writtenCounts);
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($userRole->fresh()->getAttribute('valid_to_date'));
    }

    public function test_date_shadow_backfill_rejects_a_row_added_after_preflight_without_partial_writes(): void
    {
        [$userRole, $binding, $role] = $this->dateShadowFixture();
        $preflight = app(IamDateShadowPreflight::class)->run();
        $manifest = $this->manifestFromPreflight($preflight);
        UserRole::query()->create([
            'user_id' => (int) User::factory()->create()->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-12-03 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic row added after preflight',
            'auth_version' => 1,
            'created_at' => now(),
        ]);

        $result = app(IamDateShadowBackfill::class)->apply($preflight, $manifest);

        $this->assertFalse($result->isBackfilled());
        $this->assertSame('UNKNOWN_OR_MISSING_SOURCE_ROW', $result->blockers[0]['reason_code']);
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($binding->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($role->fresh()->getAttribute('expires_at_date'));
    }

    public function test_date_shadow_preflight_reports_normalized_collisions_without_writes(): void
    {
        $this->dateShadowFixture();
        $principal = User::factory()->create();
        $base = [
            'principal_id' => (int) $principal->id,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_key' => 0,
            'field_profile' => 'P1_INTERNAL',
            'purpose_code' => 'SYNTHETIC',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'source_binding_key' => '01J00000000000000000000001',
            'auth_version' => 1,
            'created_at' => now(),
        ];
        AuthorityBinding::query()->create([...$base, 'valid_from' => '2026-12-01 01:00:00']);
        AuthorityBinding::query()->create([...$base, 'valid_from' => '2026-12-01 02:00:00']);

        $preflight = app(IamDateShadowPreflight::class)->run();

        $this->assertSame(IamDateShadowPreflightResult::STATUS_REVIEW_REQUIRED, $preflight->status);
        $this->assertContains('NORMALIZED_UNIQUE_KEY_COLLISION', array_column($preflight->blockers, 'reason_code'));
        $this->assertNull(AuthorityBinding::query()->where('principal_id', $principal->id)->first()?->getAttribute('valid_from_date'));
    }

    public function test_preflight_command_is_read_only_and_reports_status(): void
    {
        $user = User::factory()->create();
        $role = Role::query()->create([
            'code' => 'PREFLIGHT_COMMAND_ROLE',
            'name' => 'Synthetic preflight command role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic preflight command fixture',
            'expires_at' => null,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-11-24 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic preflight command binding',
            'auth_version' => 1,
            'created_at' => now(),
        ]);

        $this->artisan('iam:preflight-v27-dates')
            ->expectsOutputToContain('READY_FOR_BACKFILL')
            ->assertExitCode(0);

        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($userRole->fresh()->getAttribute('valid_to_date'));
    }

    /**
     * @return array{0: UserRole, 1: AuthorityBinding, 2: Role}
     */
    private function dateShadowFixture(?string $validTo = null, string $bindingValidTo = '2026-12-03 00:00:00'): array
    {
        $user = User::factory()->create();
        $role = Role::query()->create([
            'code' => 'DATE_SHADOW_ROLE_'.strtoupper(bin2hex(random_bytes(3))),
            'name' => 'Synthetic date shadow role',
            'kind' => 'TEMPORARY',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic date shadow fixture',
            'expires_at' => '2027-01-01 00:00:00',
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-11-24 18:45:00',
            'valid_to' => $validTo,
            'granted_by' => null,
            'reason' => 'Synthetic date shadow user role',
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
            'valid_to' => $bindingValidTo,
            'source_type' => 'TEST',
            'source_binding_key' => '01J00000000000000000000000',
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

    public function test_apply_without_backup_confirmation_and_reason_is_rejected(): void
    {
        $this->artisan('iam:migrate-v27', ['--apply' => true])
            ->expectsOutputToContain('--backup-confirmed')
            ->assertExitCode(1);
    }

    public function test_apply_without_reason_is_rejected_even_with_backup_confirmation(): void
    {
        $this->artisan('iam:migrate-v27', ['--apply' => true, '--backup-confirmed' => true])
            ->expectsOutputToContain('non-empty --reason')
            ->assertExitCode(1);
    }

    public function test_confirmed_apply_stays_fail_closed_for_unknown_role_references(): void
    {
        DB::table('workflow_templates')->insert([
            'code' => 'synthetic.blocked.workflow',
            'name' => 'Synthetic blocked workflow',
            'version' => 1,
            'status' => 'PUBLISHED',
            'definition_json' => json_encode(['nodes' => [['assignee_rule' => ['type' => 'ROLE', 'role_code' => 'MISSING_SYNTHETIC_ROLE']]]], JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);
        $before = DB::table('roles')->count();

        $this->artisan('iam:migrate-v27', [
            '--apply' => true,
            '--backup-confirmed' => true,
            '--reason' => 'Synthetic isolated SQLite test only',
        ])
            ->expectsOutputToContain('unknown or non-canonical raw role codes')
            ->expectsOutputToContain('no approved legacy role mapping')
            ->assertExitCode(1);

        self::assertSame($before, DB::table('roles')->count());
    }

    public function test_confirmed_apply_stays_fail_closed_even_in_an_isolated_test_database(): void
    {
        $before = DB::table('roles')->count();

        $this->artisan('iam:migrate-v27', [
            '--apply' => true,
            '--backup-confirmed' => true,
            '--reason' => 'Synthetic isolated SQLite test only',
        ])
            ->expectsOutputToContain('MISSING_AUTHORITY_MAP')
            ->expectsOutputToContain('apply path is deliberately disabled')
            ->assertExitCode(1);

        self::assertSame($before, DB::table('roles')->count());
    }
}
