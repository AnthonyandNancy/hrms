<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Imports\DepartmentImportHandler;
use App\Modules\Organization\Imports\PositionImportHandler;
use App\Modules\Organization\Services\OrgUnitService;
use App\Modules\Organization\Services\PositionCatalogService;
use App\Modules\Organization\Services\PositionService;
use App\Modules\Payroll\Imports\BenefitImportHandler;
use App\Modules\Payroll\Imports\CompensationImportHandler;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Imports\ContractImportHandler;
use App\Modules\People\Imports\EmployeeImportHandler;
use App\Modules\People\Models\Employment;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Talent\Imports\CandidateImportHandler;
use App\Modules\Time\Imports\LeaveOpeningImportHandler;
use App\Modules\Time\Imports\PunchImportHandler;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

/**
 * Cross-domain safety guarantees that sit above individual row validation:
 * update files cannot target one business key twice, and every clear marker
 * is surfaced in the persisted preview before commit is enabled.
 */
final class ImportUpdateSafetyTest extends PeopleTestCase
{
    public function test_update_mode_duplicate_business_keys_are_rejected_for_both_rows_without_business_writes(): void
    {
        $context = $this->contextWithMode('update');
        $tables = [
            'persons',
            'employments',
            'org_units',
            'positions',
            'employment_contracts',
            'punch_records',
            'leave_ledger_entries',
            'employee_compensations',
            'benefit_enrollments',
            'candidates',
        ];
        $before = [];
        foreach ($tables as $table) {
            $before[$table] = DB::table($table)->count();
        }

        foreach ($this->duplicateCases() as $domain => $case) {
            $handler = ($case['handler'])();
            $entries = [
                ['source_row' => 2, 'normalized' => $case['normalized'], 'error' => null],
                ['source_row' => 3, 'normalized' => $case['normalized'], 'error' => null],
            ];

            $errors = $handler->validateBatch($entries, $context);

            $this->assertSame([2, 3], array_keys($errors), "{$domain} must flag both duplicate rows.");
            foreach ([2, 3] as $sourceRow) {
                $this->assertSame('IMPORT_DUPLICATE_KEY', $errors[$sourceRow]['code'] ?? null, "{$domain} row {$sourceRow} code.");
                $this->assertSame($case['field'], $errors[$sourceRow]['field'] ?? null, "{$domain} row {$sourceRow} field.");
                $this->assertNotSame('', (string) ($errors[$sourceRow]['message'] ?? null), "{$domain} row {$sourceRow} message.");
            }
        }

        foreach ($tables as $table) {
            $this->assertSame($before[$table], DB::table($table)->count(), "Duplicate validation must not write {$table}.");
        }
    }

    public function test_clear_marker_sets_persisted_preview_flags_and_get_returns_them(): void
    {
        $this->employee('UP-SAFETY-CLEAR', 'Synthetic Clear Safety', 'safety-clear@example.test', '13800000041');
        $csv = implode("\n", [
            '"员工编号","姓名","部门编码","入职日期","雇佣类型","邮箱","手机号"',
            '"UP-SAFETY-CLEAR","","","","","","__CLEAR__"',
        ])."\n";

        $jobId = $this->uploadAndValidateEmployeeUpdate($csv, 'safety-clear');
        $response = $this->getJson("/v1/imports/jobs/{$jobId}")->assertOk()
            ->assertJsonPath('data.preview.requires_clear_confirmation', true)
            ->assertJsonPath('data.preview.clear_rows.0', 2);

        $this->assertSame([2], $response->json('data.preview.clear_rows'));

        $job = ImportJob::query()->findOrFail($jobId);
        $jobPreview = $job->preview_json;
        if (! is_array($jobPreview)) {
            $this->fail('Expected the persisted job preview to be an array.');
        }
        $this->assertTrue($jobPreview['requires_clear_confirmation']);
        $this->assertSame([2], $jobPreview['clear_rows']);
    }

    public function test_non_clearing_update_persists_false_flags_and_get_returns_them(): void
    {
        $this->employee('UP-SAFETY-NOCLEAR', 'Synthetic Before Safety', 'safety-before@example.test', '13800000042');
        $csv = implode("\n", [
            '"员工编号","姓名","部门编码","入职日期","雇佣类型","邮箱","手机号"',
            '"UP-SAFETY-NOCLEAR","Synthetic After Safety","","","","",""',
        ])."\n";

        $jobId = $this->uploadAndValidateEmployeeUpdate($csv, 'safety-noclear');
        $response = $this->getJson("/v1/imports/jobs/{$jobId}")->assertOk()
            ->assertJsonPath('data.preview.requires_clear_confirmation', false);

        $this->assertSame([], $response->json('data.preview.clear_rows'));

        $job = ImportJob::query()->findOrFail($jobId);
        $jobPreview = $job->preview_json;
        if (! is_array($jobPreview)) {
            $this->fail('Expected the persisted job preview to be an array.');
        }
        $this->assertFalse($jobPreview['requires_clear_confirmation']);
        $this->assertSame([], $jobPreview['clear_rows']);
    }

    /**
     * @return array<string, array{handler:callable, normalized:array<string, mixed>, field:string}>
     */
    private function duplicateCases(): array
    {
        return [
            'employees' => [
                'handler' => fn (): EmployeeImportHandler => app(EmployeeImportHandler::class),
                'normalized' => ['employee_no' => 'UP-DUP-KEY'],
                'field' => 'employee_no',
            ],
            'departments' => [
                'handler' => fn (): DepartmentImportHandler => new DepartmentImportHandler(
                    app(OrganizationDirectory::class),
                    app(PeopleDirectory::class),
                    app(OrgUnitService::class),
                ),
                'normalized' => ['code' => 'UP-DUP-KEY'],
                'field' => 'code',
            ],
            'positions' => [
                'handler' => fn (): PositionImportHandler => new PositionImportHandler(
                    app(OrganizationDirectory::class),
                    app(PositionService::class),
                    app(PositionCatalogService::class),
                ),
                'normalized' => ['code' => 'UP-DUP-KEY'],
                'field' => 'code',
            ],
            'contracts' => [
                'handler' => fn (): ContractImportHandler => app(ContractImportHandler::class),
                'normalized' => ['contract_no' => 'UP-DUP-KEY'],
                'field' => 'contract_no',
            ],
            'punches' => [
                'handler' => fn (): PunchImportHandler => app(PunchImportHandler::class),
                'normalized' => ['source_key' => 'UP-DUP-KEY'],
                'field' => 'source_key',
            ],
            'leave openers' => [
                'handler' => fn (): LeaveOpeningImportHandler => app(LeaveOpeningImportHandler::class),
                'normalized' => [
                    'employee_no' => 'UP-DUP-EMPLOYEE',
                    'leave_type_code' => 'ANNUAL',
                    'batch_key' => 'UP-DUP-EMPLOYEE|ANNUAL',
                ],
                'field' => 'leave_type_code',
            ],
            'compensations' => [
                'handler' => fn (): CompensationImportHandler => app(CompensationImportHandler::class),
                'normalized' => [
                    'employment_id' => 9001,
                    'employee_no' => 'UP-DUP-EMPLOYEE',
                    'effective_from' => '2026-12-01',
                ],
                'field' => 'effective_from',
            ],
            'benefit enrollments' => [
                'handler' => fn (): BenefitImportHandler => app(BenefitImportHandler::class),
                'normalized' => [
                    'employment_id' => 9001,
                    'plan_id' => 9002,
                    'employee_no' => 'UP-DUP-EMPLOYEE',
                    'plan_code' => 'UP-DUP-PLAN',
                    'effective_from' => '2026-12-01',
                ],
                'field' => 'effective_from',
            ],
            'candidates' => [
                'handler' => fn (): CandidateImportHandler => app(CandidateImportHandler::class),
                'normalized' => [
                    'candidate_id' => 9001,
                    'candidate_key' => '9001',
                ],
                'field' => 'candidate_key',
            ],
        ];
    }

    private function uploadAndValidateEmployeeUpdate(string $csv, string $suffix): int
    {
        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
            'mode' => 'update',
        ], [
            'file' => $this->fakeUpload("employees-{$suffix}.csv", $csv),
        ], [
            'Idempotency-Key' => "safety-{$suffix}-upload",
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => "safety-{$suffix}-validate",
        ])->assertOk()->assertJsonPath('data.status', 'READY');

        return $jobId;
    }

    private function employee(string $employeeNo, string $name, string $email, string $mobile): Employment
    {
        $scenario = $this->scenario();

        return $scenario->employment(
            $scenario->person([
                'legal_name' => $name,
                'email' => $email,
                'mobile' => $mobile,
            ]),
            $employeeNo,
        );
    }
}
