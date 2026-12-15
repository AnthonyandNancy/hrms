<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Models\Role;
use App\Modules\People\Imports\EmployeeImportHandler;
use App\Modules\People\Models\Person;
use App\Modules\Platform\Imports\Contracts\ImportHandlerRegistry;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Workflow\Contracts\ActorDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use Illuminate\Support\Facades\DB;
use Tests\Support\ImportFileFixtures;
use Tests\Support\PeopleTestCase;

/**
 * End-to-end acceptance for the shared import platform through its real,
 * capability-guarded HTTP routes. The employee domain handler is the pilot.
 */
final class ImportPlatformTest extends PeopleTestCase
{
    public function test_employee_csv_preview_has_zero_business_writes_and_commit_creates_no_iam_user(): void
    {
        $this->authorizer->deniedCapabilities = [];
        $this->bindWorkflowFixture();
        $org = $this->scenario()->orgUnit('IMPORT-E2E-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['E2E-0001', '合成导入甲', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
            ['E2E-0002', '合成导入乙', (string) $org->code, '2026-12-02', 'FULL_TIME', '18000'],
        ]);

        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => $this->fakeUpload('employees.csv', $csv),
        ], [
            'Idempotency-Key' => 'import-e2e-upload-1',
        ])->assertCreated();

        $jobId = (int) $upload->json('data.id');
        $this->assertSame('UPLOADED', $upload->json('data.status'));
        $this->assertSame('employees', $upload->json('data.type'));

        $peopleBefore = Person::query()->count();
        $employmentBefore = DB::table('employments')->count();
        $usersBefore = DB::table('users')->count();

        $preview = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'import-e2e-validate-1',
        ])->assertOk();

        $this->assertSame('READY', $preview->json('data.status'));
        $this->assertSame(2, $preview->json('data.total_rows'));
        $this->assertSame(2, $preview->json('data.valid_rows'));
        $this->assertSame(0, $preview->json('data.invalid_rows'));
        $this->assertSame(2, $preview->json('data.preview.new'));
        $this->assertSame(0, $preview->json('data.preview.error'));
        $this->assertNotEmpty($preview->json('data.preview_hash'));

        $this->assertSame($peopleBefore, Person::query()->count(), 'Preview must not create a person.');
        $this->assertSame($employmentBefore, DB::table('employments')->count(), 'Preview must not create an employment.');
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Preview must not create an IAM user.');

        $job = ImportJob::query()->findOrFail($jobId);
        $this->assertSame('READY', (string) $job->status);
        $this->assertSame(2, ImportRow::query()->where('job_id', $jobId)->where('validation_status', 'VALID')->count());
        $this->assertDatabaseHas('audit_events', [
            'action' => 'platform.import.validated',
            'aggregate_id' => (string) $jobId,
        ]);

        $commit = $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => (string) $preview->json('data.preview_hash'),
        ], [
            'Idempotency-Key' => 'import-e2e-commit-1',
        ])->assertOk();

        $this->assertContains($commit->json('data.status'), ['SUCCEEDED', 'PARTIAL']);
        $this->assertSame(2, $commit->json('data.committed_rows'));
        $this->assertSame(0, $commit->json('data.failed_rows'));
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Employee import must never create an IAM account.');
        $this->assertSame(0, DB::table('employment_user_links')->count(), 'Employee import must never link an IAM account.');

        $rows = ImportRow::query()->where('job_id', $jobId)->orderBy('source_row')->get();
        $this->assertSame(2, $rows->count());
        foreach ($rows as $row) {
            $this->assertSame('SUCCEEDED', (string) $row->result_status);
            $this->assertSame('onboarding_case', (string) $row->entity_type);
            $this->assertGreaterThan(0, (int) $row->entity_id);
        }

        $this->assertDatabaseHas('audit_events', [
            'action' => 'platform.import.committed',
            'aggregate_id' => (string) $jobId,
        ]);
    }

    public function test_employee_import_without_compensation_creates_a_pending_case_and_no_account(): void
    {
        $this->authorizer->deniedCapabilities = [];
        $this->bindWorkflowFixture();
        $org = $this->scenario()->orgUnit('IMPORT-PENDING-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['0007', '合成待补薪酬', (string) $org->code, '2026-12-01', 'FULL_TIME', ''],
        ]);

        $jobId = (int) $this->postFiles('/v1/imports/jobs', ['type' => 'employees'], [
            'file' => $this->fakeUpload('employees-pending.csv', $csv),
        ], ['Idempotency-Key' => 'import-pending-upload'])->assertCreated()->json('data.id');

        $preview = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'import-pending-validate',
        ])->assertOk();

        $this->assertSame(1, $preview->json('data.valid_rows'), json_encode($preview->json('data.rows')));
        // Preview must not write; the exact leading-zero key is asserted
        // after commit below.
        $this->assertDatabaseMissing('people_onboarding_drafts', ['employee_no' => '7']);
        $this->assertSame(0, $preview->json('data.invalid_rows'));

        $usersBefore = DB::table('users')->count();
        $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => (string) $preview->json('data.preview_hash'),
        ], ['Idempotency-Key' => 'import-pending-commit'])
            ->assertOk()
            ->assertJsonPath('data.committed_rows', 1);

        $this->assertSame($usersBefore, DB::table('users')->count());
        $this->assertSame(0, DB::table('employment_user_links')->count());
        $this->assertDatabaseHas('people_onboarding_drafts', ['employee_no' => '0007']);
        $this->assertSame('0007', (string) DB::table('people_onboarding_drafts')->where('employee_no', '0007')->value('employee_no'));
    }

    public function test_employee_import_rejects_a_position_outside_the_target_department(): void
    {
        $this->authorizer->deniedCapabilities = [];
        $this->bindWorkflowFixture();
        $home = $this->scenario()->orgUnit('IMPORT-POS-HOME');
        $other = $this->scenario()->orgUnit('IMPORT-POS-OTHER');
        $position = $this->scenario()->position($other, 'IMPORT-POS-MISMATCH');
        $csv = ImportFileFixtures::employeeCsvWithPosition([
            ['IMP-POS-1', '合成错部门岗位', (string) $home->code, (string) $position->code, '2026-12-01', 'FULL_TIME', '100000'],
        ]);

        $jobId = (int) $this->postFiles('/v1/imports/jobs', ['type' => 'employees'], [
            'file' => $this->fakeUpload('employees-position-mismatch.csv', $csv),
        ], ['Idempotency-Key' => 'import-position-upload'])->assertCreated()->json('data.id');

        $preview = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'import-position-validate',
        ])->assertOk();

        $this->assertSame(0, $preview->json('data.valid_rows'));
        $this->assertSame(1, $preview->json('data.invalid_rows'));
        $rows = (array) $preview->json('data.rows');
        $this->assertSame('POSITION_ORG_MISMATCH', $rows[0]['error_code'] ?? null);
        $this->assertSame(0, \App\Modules\People\Models\OnboardingDraft::query()->count());
    }

    public function test_stale_preview_hash_is_rejected_without_writing(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-STALE-ORG');
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['STALE-0001', '合成过期预览', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));

        $before = Person::query()->count();

        $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => str_repeat('0', 64),
        ], [
            'Idempotency-Key' => 'import-stale-commit-1',
        ])->assertStatus(409)->assertJsonPath('data.reason', 'IMPORT_PREVIEW_STALE');

        $this->assertSame($before, Person::query()->count());
        $this->assertSame('READY', (string) ImportJob::query()->findOrFail($jobId)->status);
    }

    public function test_capability_revoked_between_preview_and_commit_returns_forbidden(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-REVOKE-ORG');
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['REVOKE-0001', '合成撤权', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));
        $previewHash = (string) ImportJob::query()->findOrFail($jobId)->preview_hash;
        $job = ImportJob::query()->findOrFail($jobId);

        $this->authorizer->deniedCapabilities = ['people.employee.import'];
        $peopleBefore = Person::query()->count();

        $response = $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => $previewHash,
        ], [
            'Idempotency-Key' => 'import-revoke-commit-1',
        ]);

        $response->assertStatus(403);
        $this->assertSame($peopleBefore, Person::query()->count());
        $this->assertSame('READY', (string) $job->refresh()->status);
    }

    public function test_unknown_or_invalid_headers_are_rejected_before_a_job_exists(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-HEADER-ORG');
        $before = ImportJob::query()->count();
        $csv = "\xEF\xBB\xBF员工编号,姓名,部门编码,入职日期,雇佣类型,基本工资(分),币种,未知列\n"
            ."HDR-0001,合成表头,{$org->code},2026-12-01,FULL_TIME,15000,CNY,x\n";

        $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => $this->fakeUpload('employees.csv', $csv),
        ], [
            'Idempotency-Key' => 'import-header-unknown-1',
        ])->assertStatus(422);

        $this->assertSame($before, ImportJob::query()->count());
        $this->assertSame(0, DB::table('file_objects')->where('purpose', 'IMPORT_UPLOAD')->count());
    }

    public function test_import_list_and_error_download_are_capability_guarded_and_formula_safe(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-ERROR-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['=1+1', '合成公式', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['GOOD-0001', '合成正常', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));

        $this->getJson('/v1/imports/types')->assertOk()->assertJsonStructure([
            'data' => ['items'],
        ]);

        $row = ImportRow::query()->where('job_id', $jobId)->firstOrFail();
        $row->forceFill([
            'error_message' => '=HYPERLINK("https://invalid.example","x")',
            'error_code' => '+SUM(1,1)',
            'error_field' => '-A1',
            'result_status' => 'FAILED',
        ])->save();

        $download = $this->get("/v1/imports/jobs/{$jobId}/errors.csv")->assertOk();
        $this->assertStringContainsString('text/csv', (string) $download->headers->get('Content-Type'));
        $body = (string) $download->getContent();
        $this->assertStringContainsString("'=HYPERLINK", $body);
        $this->assertStringContainsString("'+SUM", $body);
        $this->assertStringContainsString("'-A1", $body);
        $this->assertStringNotContainsString('HDR-0001', $body);
    }

    public function test_import_history_is_scoped_to_authorized_domains_and_filterable(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-HISTORY-ORG');
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['HIST-0001', '合成历史', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));

        $this->actingAsUserWithCapabilities(['platform.import.job.manage', 'people.employee.import']);
        $history = $this->getJson('/v1/imports/jobs?type=employees')->assertOk();
        $ids = array_map(
            static fn (array $row): int => (int) $row['id'],
            (array) $history->json('data.items'),
        );
        $this->assertContains($jobId, $ids);
        foreach ((array) $history->json('data.items') as $row) {
            $this->assertSame('employees', $row['type'], 'History must only contain an authorized domain.');
            $this->assertArrayNotHasKey('mode', $row, 'The history summary intentionally omits per-job mode.');
        }

        // A type outside the caller's domain grants is forbidden rather than
        // silently returning an empty page or another domain's jobs.
        $this->getJson('/v1/imports/jobs?type=benefit_enrollments')->assertForbidden();

        // The generic job capability alone does not authorize reading a
        // domain's import history.
        $this->actingAsUserWithCapabilities(['platform.import.job.manage']);
        $this->getJson('/v1/imports/jobs')->assertForbidden();
    }

    public function test_other_actor_job_is_not_disclosed(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-ACTOR-ORG');
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['ACTOR-0001', '合成他人', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));

        $this->actAs(99);
        $job = ImportJob::query()->findOrFail($jobId);
        $this->assertNotSame(99, (int) $job->uploaded_by);

        // The test authorization seam treats every catalogued capability as
        // held; the real row-level rule is that a non-uploader is only allowed
        // when holding the job capability at COMPANY. Deny it explicitly.
        $this->authorizer->deniedCapabilities = ['platform.import.job.manage'];
        $this->getJson("/v1/imports/jobs/{$jobId}")->assertForbidden();
    }

    public function test_running_job_cannot_be_claimed_by_a_second_commit(): void
    {
        $this->authorizer->deniedCapabilities = [];
        $this->bindWorkflowFixture();
        $org = $this->scenario()->orgUnit('IMPORT-CAS-ORG');
        $jobId = $this->uploadAndValidate(ImportFileFixtures::employeeCsv([
            ['CAS-0001', '合成并发导入', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]));
        $job = ImportJob::query()->findOrFail($jobId);
        $previewHash = (string) $job->preview_hash;

        ImportJob::query()->whereKey($jobId)->update(['status' => ImportJob::STATUS_RUNNING]);

        $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => $previewHash,
        ], ['Idempotency-Key' => 'import-cas-claim'])->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT');

        $this->assertSame(ImportJob::STATUS_RUNNING, (string) ImportJob::query()->findOrFail($jobId)->status);
        $this->assertSame(0, ImportRow::query()->where('job_id', $jobId)->where('result_status', ImportRow::RESULT_SUCCEEDED)->count());
    }

    private function bindWorkflowFixture(): void
    {
        Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            [
                'name' => 'Synthetic HR administrator',
                'kind' => 'NORMAL',
                'purpose' => 'Import workflow fixture role',
                'status' => 'ACTIVE',
            ],
        );
        $this->artisan('iam:sync-catalog', ['--reason' => 'Import workflow authorization fixture baseline'])
            ->assertExitCode(0);

        $actor = app(\App\Shared\Authorization\PrincipalResolver::class)->resolve();
        $resolver = new \Tests\Support\FakeWorkflowPrincipalResolver;
        $resolver->setPrincipal(new \App\Modules\Workflow\Contracts\WorkflowPrincipal(
            userId: $actor->userId(),
            employmentId: $actor->employmentId(),
            authVersion: 1,
            isPrivileged: false,
            capabilities: ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'workflow.case.admin'],
        ));
        $this->app->instance(WorkflowPrincipalResolver::class, $resolver);
        $this->app->instance(ActorDirectory::class, new \Tests\Support\FakeActorDirectory);
        $this->app->instance(AssigneeDirectory::class, new class implements AssigneeDirectory
        {
            /** @return list<int> */
            public function managerUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate, int $caseId, int $requesterUserId, bool $assignedApproval = false): array
            {
                $id = $this->managerUserIdForSubject($subjectType, $subjectId, $businessDate);

                return $id !== null && $id !== $requesterUserId ? [$id] : [];
            }

            public function managerUserIdForSubject(string $subjectType, int $subjectId, string $businessDate): ?int
            {
                return null;
            }

            /** @return list<int> */
            public function orgHeadUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate): array
            {
                return [];
            }

            /** @return list<int> */
            public function userIdsWithRole(string $roleCode, string $businessDate, ?int $assignedApprovalCaseId = null): array
            {
                return [20];
            }

            public function independentAdministratorIds(int $caseId, int $requesterUserId, string $businessDate): array
            {
                return [];
            }

            /** @return list<int> */
            public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
            {
                return [];
            }
        });
        $this->app->instance(AssigneeEligibility::class, new \Tests\Support\FakeAssigneeEligibility);

        // The registry is populated during provider boot, before this test
        // can replace the workflow directory. Re-register a fresh handler so
        // its LifecycleService is composed with the fake assignee directory.
        $this->app->make(ImportHandlerRegistry::class)
            ->register($this->app->make(EmployeeImportHandler::class));
    }

    private function uploadAndValidate(string $csv): int
    {
        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => $this->fakeUpload('employees.csv', $csv),
        ], [
            'Idempotency-Key' => 'upload-'.bin2hex(random_bytes(6)),
        ])->assertCreated();

        $jobId = (int) $upload->json('data.id');
        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'validate-'.bin2hex(random_bytes(6)),
        ])->assertOk();

        return $jobId;
    }
}
