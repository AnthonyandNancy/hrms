<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\People\Imports\ContractImportHandler;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class ContractImportHandlerTest extends PeopleTestCase
{
    public function test_template_metadata_is_the_frozen_contract_schema(): void
    {
        $handler = $this->handler();

        $this->assertInstanceOf(ImportDomainHandler::class, $handler);
        $this->assertSame('contracts', $handler->type());
        $this->assertSame('people.contract.import', $handler->capability());
        $this->assertSame('v1', $handler->schemaVersion());
        $this->assertNotSame('', $handler->label());

        $columns = $handler->columns();
        $this->assertSame([
            '员工编号',
            '合同编号',
            '合同类型',
            '开始日期',
            '结束日期',
            '签署日期',
            '条款摘要',
            '工作地点',
            '试用期结束日期',
        ], array_column($columns, 'header'));

        $byKey = array_column($columns, null, 'key');
        $this->assertSame('employee_no', array_key_first($byKey));
        $this->assertTrue($byKey['employee_no']['required']);
        $this->assertTrue($byKey['contract_no']['required']);
        $this->assertTrue($byKey['contract_type']['required']);
        $this->assertTrue($byKey['start_date']['required']);
        $this->assertFalse($byKey['end_date']['required']);
        $this->assertFalse($byKey['signed_on']['required']);
        $this->assertFalse($byKey['terms_summary']['required']);
        $this->assertFalse($byKey['work_location']['required']);
        $this->assertFalse($byKey['probation_end_date']['required']);
        $this->assertSame(
            ['FIXED_TERM', 'OPEN_ENDED', 'INTERNSHIP', 'CONSULTANT'],
            $byKey['contract_type']['dictionary'] ?? [],
        );
    }

    public function test_normalize_and_classify_resolve_the_subject_and_write_nothing(): void
    {
        $employment = $this->employment('IMP-CON-0001');
        $handler = $this->handler();
        $context = $this->context();

        $contractsBefore = EmploymentContract::withTrashed()->count();
        $auditBefore = DB::table('audit_events')->count();

        $normalized = $handler->normalize($this->row([
            'employee_no' => 'IMP-CON-0001',
            'contract_no' => 'HT-IMP-0001',
        ]), $context);

        $this->assertSame((int) $employment->id, $normalized['employment_id']);
        $this->assertSame('FIXED_TERM', $normalized['contract_type']);
        $this->assertSame('2026-01-01', $normalized['start_date']);
        $this->assertSame('2026-12-31', $normalized['end_date']);

        $classification = $handler->classify($normalized, $context);

        $this->assertSame('new', $classification['action']);
        $this->assertSame([], $classification['conflicts']);
        $this->assertNull($classification['summary']['old']);
        $this->assertSame('HT-IMP-0001', $classification['summary']['new']['contract_no']);

        $this->assertSame($contractsBefore, EmploymentContract::withTrashed()->count());
        $this->assertSame($auditBefore, DB::table('audit_events')->count());
        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => 'HT-IMP-0001']);
    }

    public function test_commit_creates_the_contract_through_the_owning_service(): void
    {
        $employment = $this->employment('IMP-CON-0002');
        $handler = $this->handler();
        $context = $this->context();

        $normalized = $handler->normalize($this->row([
            'employee_no' => 'IMP-CON-0002',
            'contract_no' => 'HT-IMP-0002',
            'work_location' => '上海',
            'terms_summary' => '合成合同条款，不包含真实个人信息。',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('employment_contract', $result['entity_type']);
        $this->assertNotNull($result['entity_id']);

        $contract = EmploymentContract::query()->whereKey((int) $result['entity_id'])->firstOrFail();

        $this->assertSame((int) $employment->id, (int) $contract->employment_id);
        $this->assertSame('HT-IMP-0002', (string) $contract->contract_no);
        $this->assertSame('ACTIVE', (string) $contract->status);
        $this->assertSame(1, (int) $contract->version);
        $this->assertSame('IMPORT', (string) $contract->source_type);
        $this->assertSame($context->jobId, (int) $contract->source_id);
        $this->assertSame('上海', (string) $contract->work_location);
        $this->assertDatabaseHas('employment_contracts', [
            'id' => (int) $contract->id,
            'employment_id' => (int) $employment->id,
            'contract_no' => 'HT-IMP-0002',
        ]);
    }

    public function test_existing_contract_no_is_a_skipped_preview_conflict(): void
    {
        $employment = $this->employment('IMP-CON-0003');
        $handler = $this->handler();
        $context = $this->context();

        $this->contract($employment, 'HT-EXISTS-0003', 'ACTIVE', '2020-01-01', '2020-12-31');

        $normalized = $handler->normalize($this->row([
            'employee_no' => 'IMP-CON-0003',
            'contract_no' => 'HT-EXISTS-0003',
        ]), $context);

        $classification = $handler->classify($normalized, $context);

        $this->assertSame('skipped', $classification['action']);
        $this->assertContains('CONTRACT_NO_EXISTS', $classification['conflicts']);
        $this->assertSame('HT-EXISTS-0003', $classification['summary']['old']['contract_no']);
        $this->assertSame(1, EmploymentContract::withTrashed()->count());
    }

    public function test_duplicate_contract_no_within_the_file_is_a_batch_error(): void
    {
        $handler = $this->handler();
        $context = $this->context();

        $rows = [
            ['source_row' => 2, 'normalized' => ['contract_no' => 'HT-DUP-0001'], 'error' => null],
            ['source_row' => 5, 'normalized' => ['contract_no' => 'HT-DUP-0001'], 'error' => null],
            ['source_row' => 7, 'normalized' => ['contract_no' => 'HT-UNIQUE-0001'], 'error' => null],
        ];

        $errors = $handler->validateBatch($rows, $context);

        $this->assertSame([5], array_keys($errors));
        $this->assertSame('contract_no', $errors[5]['field']);
        $this->assertStringContainsString('第 2 行', $errors[5]['message']);
    }

    public function test_overlapping_operational_contract_is_rejected_in_preview_and_commit(): void
    {
        $employment = $this->employment('IMP-CON-0004');
        $handler = $this->handler();
        $context = $this->context();

        $this->contract($employment, 'HT-OVERLAP-0004', 'ACTIVE', '2026-01-01', '2026-12-31');

        $normalized = $handler->normalize($this->row([
            'employee_no' => 'IMP-CON-0004',
            'contract_no' => 'HT-NEW-0004',
            'start_date' => '2026-06-01',
            'end_date' => '2027-05-31',
        ]), $context);

        $this->assertRowError(
            fn (): array => $handler->classify($normalized, $context),
            'CONTRACT_PERIOD_OVERLAP',
            'start_date',
        );

        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'CONTRACT_PERIOD_OVERLAP',
            'start_date',
        );
        $this->assertSame(1, EmploymentContract::withTrashed()->count());
    }

    public function test_invalid_dates_and_contract_types_are_rejected_without_writes(): void
    {
        $employment = $this->employment('IMP-CON-0005');
        $handler = $this->handler();
        $context = $this->context();
        $before = EmploymentContract::withTrashed()->count();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row([
                'employee_no' => 'IMP-CON-0005',
                'start_date' => '2026-02-30',
            ]), $context),
            'INVALID_DATE',
            'start_date',
        );

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row([
                'employee_no' => 'IMP-CON-0005',
                'contract_type' => 'PERMANENT',
            ]), $context),
            'INVALID_ENUM',
            'contract_type',
        );

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row([
                'employee_no' => 'IMP-CON-0005',
                'end_date' => '',
            ]), $context),
            'CONTRACT_END_REQUIRED',
            'end_date',
        );

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row([
                'employee_no' => 'IMP-CON-0005',
                'start_date' => '2026-12-31',
                'end_date' => '2026-01-01',
            ]), $context),
            'CONTRACT_DATE_RANGE',
            'end_date',
        );

        $this->assertSame($before, EmploymentContract::withTrashed()->count());
    }

    public function test_missing_and_archived_employments_are_rejected(): void
    {
        $handler = $this->handler();
        $context = $this->context();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row(['employee_no' => 'MISSING-9999']), $context),
            'EMPLOYMENT_NOT_FOUND',
            'employee_no',
        );

        $employment = $this->employment('IMP-CON-0006');
        $employment->forceFill([
            'archived_at' => $this->clock->now(),
            'archived_by' => 10,
            'archive_reason' => '合成归档',
        ])->save();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->row(['employee_no' => 'IMP-CON-0006']), $context),
            'EMPLOYMENT_ARCHIVED',
            'employee_no',
        );
    }

    public function test_commit_rejects_a_contract_starting_before_the_employment_is_effective(): void
    {
        $employment = $this->employment('IMP-CON-EFFECTIVE');
        $employment->forceFill(['valid_from' => '2026-06-01'])->save();
        $handler = $this->handler();
        $context = $this->context();

        $normalized = $handler->normalize($this->row([
            'employee_no' => 'IMP-CON-EFFECTIVE',
            'contract_no' => 'HT-BEFORE-HIRE',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
        ]), $context);

        // Preview is a read-only classification, so the range check belongs
        // to the commit/reauthorization boundary.
        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'CONTRACT_START_OUTSIDE_EMPLOYMENT',
            'start_date',
        );

        $this->assertDatabaseMissing('employment_contracts', ['contract_no' => 'HT-BEFORE-HIRE']);
    }

    private function handler(): ContractImportHandler
    {
        return app(ContractImportHandler::class);
    }

    private function context(): ImportContext
    {
        return new ImportContext(
            principal: new AuthenticatedPrincipal(
                userId: 10,
                employmentId: null,
                authVersion: 1,
                privileged: false,
                mfa: true,
                sessionId: 'contract-import-test',
            ),
            jobId: 77,
            businessDate: '2026-11-23',
            scopeHash: hash('sha256', 'contract-import-test-scope'),
        );
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function row(array $overrides = []): array
    {
        return array_merge([
            'employee_no' => 'IMP-CON-0001',
            'contract_no' => 'HT-0001',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'terms_summary' => '合成合同条款。',
            'work_location' => '上海',
            'probation_end_date' => '2026-04-01',
        ], $overrides);
    }

    private function employment(string $employeeNo): Employment
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(['legal_name' => '合成合同员工 '.$employeeNo]), $employeeNo);
        $scenario->assignment($employment, $scenario->orgUnit('CON-IMPORT-'.$employeeNo));

        return $employment;
    }

    private function contract(
        Employment $employment,
        string $contractNo,
        string $status,
        string $startDate,
        ?string $endDate,
    ): EmploymentContract {
        /** @var EmploymentContract $contract */
        $contract = EmploymentContract::query()->create([
            'employment_id' => $employment->id,
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => $startDate,
            'end_date' => $endDate,
            'signed_on' => $startDate,
            'status' => $status,
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        return $contract;
    }

    private function assertRowError(callable $callback, string $code, string $field): void
    {
        try {
            $callback();
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertNotSame('', $exception->getMessage());

            return;
        }

        $this->fail("Expected ImportRowException {$code} on {$field}.");
    }
}
