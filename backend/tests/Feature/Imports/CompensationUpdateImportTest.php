<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Payroll\Imports\CompensationImportHandler;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PayrollTestCase;

/**
 * Compensation import update mode. The business key is the existing
 * employee/effective-date pair; preview is read-only and the owning service
 * is the only writer. A snapshot reference freezes the row.
 */
final class CompensationUpdateImportTest extends PayrollTestCase
{
    private int $schemeId;

    protected function setUp(): void
    {
        parent::setUp();

        $base = $this->seedPayrollBase(1_004_567);
        $this->schemeId = (int) $base['scheme']->id;
    }

    public function test_update_changes_base_salary_with_integer_minor_units_and_never_uses_a_float(): void
    {
        $created = $this->createCompensation();
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $normalized = $handler->normalize($this->updateRow([
            'base_salary' => '9876.54',
        ]), $context);
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame(123_456, $preview['summary']['old']['base_salary_cents']);
        $this->assertSame(987_654, $preview['summary']['new']['base_salary_cents']);
        $this->assertSame(1, EmployeeCompensation::query()->count(), 'Preview must not write.');

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('employee_compensation', $result['entity_type']);
        $this->assertSame((int) $created['entity_id'], (int) $result['entity_id']);

        $stored = DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->first();
        $this->assertNotNull($stored);
        $this->assertIsInt($stored->base_salary_cents);
        $this->assertSame(987_654, $stored->base_salary_cents);
        $this->assertSame(1, EmployeeCompensation::query()->count());
    }

    public function test_blank_base_salary_leaves_the_existing_amount_unchanged(): void
    {
        $created = $this->createCompensation();
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $normalized = $handler->normalize($this->updateRow([
            'base_salary' => '   ',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('employee_compensation', $result['entity_type']);
        $this->assertSame((int) $created['entity_id'], (int) $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame(
            123_456,
            (int) DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->value('base_salary_cents'),
        );
    }

    public function test_explicit_clear_clears_effective_to_but_cannot_clear_base_salary(): void
    {
        $created = $this->createCompensation(effectiveTo: '2026-12-31');
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $normalized = $handler->normalize($this->updateRow([
            'effective_to' => '__CLEAR__',
        ]), $context);
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('clear', $preview['summary']['new']['effective_to']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->value('effective_to'));

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'base_salary' => '__CLEAR__',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'base_salary',
        );

        $this->assertSame(
            123_456,
            (int) DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->value('base_salary_cents'),
        );
    }

    public function test_unknown_compensation_key_is_a_stable_row_error(): void
    {
        $this->createCompensation();
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'effective_from' => '2026-03-01',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'effective_from',
        );

        $this->assertSame(1, EmployeeCompensation::query()->count());
    }

    public function test_changing_the_effective_date_is_rejected_as_non_updatable(): void
    {
        $created = $this->createCompensation();
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'effective_from' => '2026-02-01',
                'base_salary' => '9999.99',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'effective_from',
        );

        $this->assertSame(1, EmployeeCompensation::query()->count());
        $this->assertSame(
            123_456,
            (int) DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->value('base_salary_cents'),
        );
    }

    public function test_changing_the_employee_identity_is_rejected(): void
    {
        $this->createCompensation();
        $this->scenario->employment('E0002', 900_000);
        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'employee_no' => 'E0002',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'employee_no',
        );
    }

    public function test_a_payroll_input_snapshot_reference_locks_the_compensation(): void
    {
        $created = $this->createCompensation();
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => $this->schemeId, 'period' => '2026-01']);
        $runs->lockInputs((int) $run->id, 10);

        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertSame(
            (int) $created['entity_id'],
            (int) ($snapshot->payload_json['compensation']['compensation_id'] ?? 0),
        );

        $context = $this->context('update');
        $handler = app(CompensationImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'base_salary' => '9999.99',
            ]), $context),
            'COMPENSATION_LOCKED',
            'effective_from',
        );

        $this->assertSame(
            123_456,
            (int) DB::table('employee_compensations')->where('id', (int) $created['entity_id'])->value('base_salary_cents'),
        );
    }

    public function test_create_mode_still_creates_a_compensation(): void
    {
        $context = $this->context('create');
        $handler = app(CompensationImportHandler::class);
        $normalized = $handler->normalize($this->compensationRow(), $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('employee_compensation', $result['entity_type']);
        $this->assertSame(1, EmployeeCompensation::query()->count());
        $this->assertSame(
            123_456,
            (int) EmployeeCompensation::query()->findOrFail((int) $result['entity_id'])->base_salary_cents,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function createCompensation(
        string $effectiveFrom = '2026-01-01',
        ?string $effectiveTo = null,
    ): array {
        $handler = app(CompensationImportHandler::class);
        $context = $this->context('create', 41);
        $row = $this->compensationRow($effectiveFrom);

        if ($effectiveTo !== null) {
            $row['effective_to'] = $effectiveTo;
        }

        return $handler->commit($handler->normalize($row, $context), $context);
    }

    private function context(string $mode, int $jobId = 42): ImportContext
    {
        return new ImportContext(
            principal: $this->app->make(Principal::class),
            jobId: $jobId,
            businessDate: '2026-11-23',
            scopeHash: str_repeat($mode === 'update' ? 'c' : 'b', 64),
            mode: $mode,
        );
    }

    /**
     * @return array<string, string>
     */
    private function compensationRow(string $effectiveFrom = '2026-01-01'): array
    {
        return [
            'employee_no' => 'E0001',
            'effective_from' => $effectiveFrom,
            'base_salary' => '1234.56',
            'currency' => 'CNY',
            'salary_scheme_code' => 'SCHEME-A',
            'effective_to' => '',
        ];
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(array $overrides = []): array
    {
        return array_merge([
            'employee_no' => 'E0001',
            'effective_from' => '2026-01-01',
            'base_salary' => '',
            'currency' => '',
            'salary_scheme_code' => '',
            'effective_to' => '',
        ], $overrides);
    }

    /**
     * @param  callable(): array<string, mixed>  $operation
     */
    private function assertRowError(callable $operation, string $code, string $field): void
    {
        try {
            $operation();
            $this->fail("Expected ImportRowException {$code}.");
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }
    }
}
