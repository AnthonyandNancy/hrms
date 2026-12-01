<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\Lifecycle\Contracts\MigrationRoleReferenceReader as LifecycleRoleReferenceReader;
use App\Modules\Workflow\Contracts\MigrationRoleReferenceReader as WorkflowRoleReferenceReader;
use App\Modules\Workflow\Models\CaseModel;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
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

        $plan = app(\App\Modules\IAM\Services\V27IamMigrationPlanner::class)->plan();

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

        $plan = app(\App\Modules\IAM\Services\V27IamMigrationPlanner::class)->plan();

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

        $plan = app(\App\Modules\IAM\Services\V27IamMigrationPlanner::class)->plan();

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

        $plan = app(\App\Modules\IAM\Services\V27IamMigrationPlanner::class)->plan();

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
            'status' => \App\Modules\Workflow\Enums\CaseStatus::DRAFT,
            'effect_status' => \App\Modules\Workflow\Enums\CaseEffectStatus::NONE,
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
