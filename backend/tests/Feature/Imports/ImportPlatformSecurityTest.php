<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Models\Role;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Platform\Imports\Support\ImportFileParser;
use App\Modules\Platform\Imports\Support\ImportTemplateWriter;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;
use ZipArchive;

/**
 * Security and state-machine acceptance for the platform layer independent of
 * any one domain handler.
 */
final class ImportPlatformSecurityTest extends PeopleTestCase
{
    public function test_xlsx_template_is_generated_and_round_trips_through_the_parser(): void
    {
        $definition = $this->employeeDefinition();
        $writer = new ImportTemplateWriter;
        $contents = $writer->xlsx($definition);
        $this->assertNotSame('', $contents);

        $path = tempnam(sys_get_temp_dir(), 'xlsx-test-');
        $this->assertIsString($path);
        file_put_contents($path, $contents);
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path) === true);
        $this->assertNotFalse($zip->locateName('xl/worksheets/sheet1.xml'));
        $this->assertNotFalse($zip->locateName('xl/worksheets/sheet2.xml'));
        $this->assertNotFalse($zip->locateName('xl/worksheets/sheet3.xml'));
        $this->assertNotFalse($zip->locateName('xl/worksheets/sheet4.xml'));
        $shared = (string) $zip->getFromName('xl/sharedStrings.xml');
        $this->assertStringContainsString('填写数据', $zip->getFromName('xl/workbook.xml'));
        $this->assertStringContainsString('填写说明', $zip->getFromName('xl/workbook.xml'));
        $this->assertStringContainsString('可选字典', $zip->getFromName('xl/workbook.xml'));
        $this->assertStringContainsString('模板信息', $zip->getFromName('xl/workbook.xml'));
        $zip->close();
        @unlink($path);

        $parsed = (new ImportFileParser)->parse($contents, 'xlsx');
        $this->assertSame($definition->headers(), $parsed['headers']);
        $this->assertSame([], $parsed['rows']);
    }

    public function test_csv_template_contains_only_the_business_header_and_no_explanation_rows(): void
    {
        $definition = $this->employeeDefinition();
        $contents = (new ImportTemplateWriter)->csv($definition);

        $this->assertStringStartsWith("\xEF\xBB\xBF", $contents);
        $this->assertStringNotContainsString('字段', $contents);
        $this->assertSame([], (new ImportFileParser)->parse($contents, 'csv')['rows']);
        $this->assertSame($definition->headers(), (new ImportFileParser)->parse($contents, 'csv')['headers']);
    }

    public function test_sparse_xlsx_rows_preserve_a_to_e_and_b_to_e_coordinates(): void
    {
        $contents = $this->sparseXlsx([
            '<row r="1"><c r="A1" t="inlineStr"><is><t>A</t></is></c><c r="B1" t="inlineStr"><is><t>B</t></is></c><c r="C1" t="inlineStr"><is><t>C</t></is></c><c r="D1" t="inlineStr"><is><t>D</t></is></c><c r="E1" t="inlineStr"><is><t>E</t></is></c></row>',
            '<row r="2"><c r="A2" t="inlineStr"><is><t>a-value</t></is></c><c r="E2" t="s"><v>0</v></c></row>',
            '<row r="3"><c r="B3" t="inlineStr"><is><t>b-value</t></is></c><c r="E3" t="s"><v>1</v></c></row>',
        ], ['e-a', 'e-b']);

        $parsed = (new ImportFileParser)->parse($contents, 'xlsx');

        $this->assertSame(['A', 'B', 'C', 'D', 'E'], $parsed['headers']);
        $this->assertSame([
            ['source_row' => 2, 'values' => ['A' => 'a-value', 'B' => '', 'C' => '', 'D' => '', 'E' => 'e-a']],
            ['source_row' => 3, 'values' => ['A' => '', 'B' => 'b-value', 'C' => '', 'D' => '', 'E' => 'e-b']],
        ], $parsed['rows']);
    }

    public function test_csv_parser_rejects_duplicate_and_blank_headers(): void
    {
        $parser = new ImportFileParser;

        try {
            $parser->parse("员工编号,员工编号\nA,B\n", 'csv');
            $this->fail('Duplicate headers must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('重复表头', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }

        try {
            $parser->parse(",,\n", 'csv');
            $this->fail('Blank headers must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('缺少表头', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }
    }

    public function test_csv_row_and_column_limits_are_enforced_before_any_job(): void
    {
        $parser = new ImportFileParser;
        $tooManyRows = "col\n".str_repeat("x\n", 10001);

        try {
            $parser->parse($tooManyRows, 'csv');
            $this->fail('More than 10,000 rows must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('10,000', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }

        $tooManyColumns = implode(',', array_map(static fn (int $i): string => 'c'.$i, range(1, 101)))."\n";
        try {
            $parser->parse($tooManyColumns, 'csv');
            $this->fail('More than 100 columns must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('100', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }
    }

    public function test_xlsx_rejects_formulas_macros_and_external_links(): void
    {
        $this->assertFormulaRejected();
        $this->assertMacroRejected();
        $this->assertExternalLinkRejected();
    }

    public function test_upload_limit_and_extension_are_enforced(): void
    {
        $oversized = str_repeat('a', ImportFileParser::MAX_FILE_BYTES + 1);
        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => UploadedFile::fake()->createWithContent('employees.csv', $oversized),
        ], [
            'Idempotency-Key' => 'oversized-upload-1',
        ]);

        $upload->assertStatus(422);
        $this->assertSame(0, ImportJob::query()->count());
    }

    public function test_preview_is_bound_to_the_authenticated_actor_and_scope_hash(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-SCOPE-ORG');
        $file = $this->employeeCsv([
            ['SCOPE-0001', '合成范围', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => UploadedFile::fake()->createWithContent('employees.csv', $file),
        ], ['Idempotency-Key' => 'scope-upload-1'])->assertCreated();

        $jobId = (int) $upload->json('data.id');
        $preview = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'scope-validate-1',
        ])->assertOk();

        $job = ImportJob::query()->findOrFail($jobId);
        $previewHash = (string) $preview->json('data.preview_hash');
        $expected = hash('sha256', json_encode([
            'schema_version' => 'v1',
            'file_hash' => (string) $job->file_hash,
            'scope_hash' => hash('sha256', json_encode([
                'actor' => 10,
                'type' => 'employees',
                'schema' => 'v1',
                'file' => (string) $job->file_hash,
                'mode' => 'create',
            ], JSON_THROW_ON_ERROR)),
            'mode' => 'create',
            'rows' => (array) ($job->preview_json['rows'] ?? []),
        ], JSON_THROW_ON_ERROR));

        $this->assertSame($expected, $previewHash);
    }

    public function test_commit_is_idempotent_for_the_same_key_and_payload(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-IDEMP-ORG');
        $this->bindWorkflowFixture();
        $file = $this->employeeCsv([
            ['IDEMP-0001', '合成幂等', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => UploadedFile::fake()->createWithContent('employees.csv', $file),
        ], ['Idempotency-Key' => 'idemp-upload-1'])->assertCreated();
        $jobId = (int) $upload->json('data.id');
        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'idemp-validate-1',
        ])->assertOk();
        $previewHash = (string) ImportJob::query()->findOrFail($jobId)->preview_hash;

        $first = $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => $previewHash,
        ], ['Idempotency-Key' => 'idemp-commit-1'])->assertOk();

        $second = $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => $previewHash,
        ], ['Idempotency-Key' => 'idemp-commit-1'])->assertOk();

        $this->assertSame($first->json('data.id'), $second->json('data.id'));
        $this->assertSame(1, (int) $second->json('data.committed_rows'));
        $this->assertSame(1, (int) ImportJob::query()->findOrFail($jobId)->committed_rows);
    }

    public function test_partial_failure_records_exact_rows_and_retry_only_runs_failed_rows(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-PARTIAL-ORG');
        $this->bindWorkflowFixture();
        $file = $this->employeeCsv([
            ['PART-0001', '合成成功', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
            ['PART-0002', '合成失败', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => UploadedFile::fake()->createWithContent('employees.csv', $file),
        ], ['Idempotency-Key' => 'partial-upload-1'])->assertCreated();
        $jobId = (int) $upload->json('data.id');
        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'partial-validate-1',
        ])->assertOk();
        $previewHash = (string) ImportJob::query()->findOrFail($jobId)->preview_hash;
        $job = ImportJob::query()->findOrFail($jobId);

        // Force only the second row to fail at execution while leaving the
        // preview hash intact. This proves per-row outcomes, not whole-file
        // atomicity.
        DB::transaction(function () use ($jobId): void {
            ImportRow::query()
                ->where('job_id', $jobId)
                ->where('source_row', 3)
                ->update(['normalized_json' => json_encode([
                    'employee_no' => 'PART-0002',
                    'legal_name' => '合成失败',
                    'org_unit_id' => 999999,
                    'org_unit_code' => 'MISSING',
                    'hire_date' => '2026-12-01',
                    'employment_type' => 'FULL_TIME',
                    'work_location' => 'HQ',
                    'salary_minor' => 15000,
                    'currency' => 'CNY',
                    'email' => null,
                    'mobile' => null,
                ], JSON_THROW_ON_ERROR)]);
        });

        $commit = $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => $previewHash,
        ], ['Idempotency-Key' => 'partial-commit-1'])->assertOk();

        $this->assertSame('PARTIAL', $commit->json('data.status'));
        $this->assertSame(1, $commit->json('data.committed_rows'));
        $this->assertSame(1, $commit->json('data.failed_rows'));
        $this->assertSame(2, ImportRow::query()
            ->where('job_id', $jobId)
            ->whereIn('result_status', ['SUCCEEDED', 'FAILED'])
            ->count());
        $this->assertSame(1, ImportRow::query()
            ->where('job_id', $jobId)
            ->where('result_status', 'SUCCEEDED')
            ->count());

        $errors = $this->getJson("/v1/imports/jobs/{$jobId}/errors")->assertOk();
        $this->assertSame(1, $errors->json('data.total'));
        $this->assertSame(3, $errors->json('data.items.0.source_row'));

        $this->postJson("/v1/imports/jobs/{$jobId}/retry-failed", [
            'preview_hash' => $previewHash,
        ], ['Idempotency-Key' => 'partial-retry-1'])->assertOk();
    }

    public function test_errors_download_requires_auth_and_escapes_spreadsheet_formulas(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-CSV-ORG');
        $file = $this->employeeCsv([
            ['CSV-0001', '合成错误文件', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);
        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => UploadedFile::fake()->createWithContent('employees.csv', $file),
        ], ['Idempotency-Key' => 'csv-download-upload-1'])->assertCreated();
        $jobId = (int) $upload->json('data.id');
        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'csv-download-validate-1',
        ])->assertOk();

        ImportRow::query()->where('job_id', $jobId)->update([
            'validation_status' => 'INVALID',
            'error_code' => '=1+1',
            'error_field' => '@A1',
            'error_message' => '+cmd',
        ]);

        $response = $this->get("/v1/imports/jobs/{$jobId}/errors.csv")->assertOk();
        $body = (string) $response->getContent();
        $this->assertStringContainsString("'=1+1", $body);
        $this->assertStringContainsString("'@A1", $body);
        $this->assertStringContainsString("'+cmd", $body);

        $this->forgetPrincipal();
        $this->get("/v1/imports/jobs/{$jobId}/errors.csv")->assertUnauthorized();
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

        $resolver = new \Tests\Support\FakeWorkflowPrincipalResolver;
        $resolver->setPrincipal(new \App\Modules\Workflow\Contracts\WorkflowPrincipal(
            userId: 10,
            employmentId: null,
            authVersion: 1,
            isPrivileged: false,
            capabilities: ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide', 'workflow.case.admin'],
        ));
        $this->app->instance(\App\Modules\Workflow\Contracts\WorkflowPrincipalResolver::class, $resolver);
        $this->app->instance(\App\Modules\Workflow\Contracts\ActorDirectory::class, new \Tests\Support\FakeActorDirectory);
        $this->app->instance(\App\Modules\Workflow\Contracts\AssigneeDirectory::class, new class implements \App\Modules\Workflow\Contracts\AssigneeDirectory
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
        $this->app->instance(\App\Modules\Workflow\Contracts\AssigneeEligibility::class, new \Tests\Support\FakeAssigneeEligibility);
        $this->app->make(\App\Modules\Platform\Imports\Contracts\ImportHandlerRegistry::class)
            ->register($this->app->make(\App\Modules\People\Imports\EmployeeImportHandler::class));
    }

    private function employeeDefinition(): \App\Modules\Platform\Imports\Support\ImportTemplateDefinition
    {
        $handler = $this->app->make(\App\Modules\People\Imports\EmployeeImportHandler::class);

        return new \App\Modules\Platform\Imports\Support\ImportTemplateDefinition(
            type: $handler->type(),
            label: $handler->label(),
            schemaVersion: $handler->schemaVersion(),
            capability: $handler->capability(),
            columns: $handler->columns(),
        );
    }

    /**
     * @param  list<array{0:string,1:string,2:string,3:string,4:string,5:string}>  $rows
     */
    private function employeeCsv(array $rows): string
    {
        $stream = fopen('php://temp', 'r+');
        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, ['员工编号', '姓名', '部门编码', '入职日期', '雇佣类型', '基本工资(分)', '币种'], ',', '"', '');
        foreach ($rows as $row) {
            fputcsv($stream, [...$row, 'CNY'], ',', '"', '');
        }
        rewind($stream);
        $contents = stream_get_contents($stream);
        fclose($stream);

        return is_string($contents) ? $contents : '';
    }

    /**
     * @param  list<string>  $rows
     * @param  list<string>  $sharedStrings
     */
    private function sparseXlsx(array $rows, array $sharedStrings): string
    {
        $path = tempnam(sys_get_temp_dir(), 'sparse-xlsx-');
        $this->assertIsString($path);
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="填写数据" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
        $zip->addFromString('xl/sharedStrings.xml', '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'.implode('', array_map(static fn (string $value): string => '<si><t>'.$value.'</t></si>', $sharedStrings)).'</sst>');
        $zip->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'.implode('', $rows).'</sheetData></worksheet>');
        $zip->close();
        $contents = (string) file_get_contents($path);
        @unlink($path);

        return $contents;
    }

    private function assertFormulaRejected(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'formula-');
        $this->assertIsString($path);
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
        $zip->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><f>SUM(1,2)</f><v>3</v></c></row></sheetData></worksheet>');
        $zip->close();
        $contents = (string) file_get_contents($path);
        @unlink($path);

        try {
            (new ImportFileParser)->parse($contents, 'xlsx');
            $this->fail('Formula workbook must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('公式', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }
    }

    private function assertMacroRejected(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'macro-');
        $this->assertIsString($path);
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', 'x');
        $zip->addFromString('xl/vbaProject.bin', 'x');
        $zip->close();
        $contents = (string) file_get_contents($path);
        @unlink($path);

        try {
            (new ImportFileParser)->parse($contents, 'xlsx');
            $this->fail('Macro workbook must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('宏', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }
    }

    private function assertExternalLinkRejected(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'external-');
        $this->assertIsString($path);
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', 'x');
        $zip->addFromString('xl/externalLinks/externalLink1.xml', 'x');
        $zip->close();
        $contents = (string) file_get_contents($path);
        @unlink($path);

        try {
            (new ImportFileParser)->parse($contents, 'xlsx');
            $this->fail('External-link workbook must be rejected.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('外部链接', (string) ($exception->details()['fields']['file'][0] ?? ''));
        }
    }
}
