<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Payroll\Imports\BenefitImportHandler;
use App\Modules\Payroll\Imports\CompensationImportHandler;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Auth\AuthenticatedPrincipal;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\Support\PayrollTestCase;

/**
 * Step 6 payroll import handlers. These tests instantiate the handlers
 * directly so they prove domain behavior without relying on routes,
 * controllers or other unfinished import handlers.
 */
final class PayrollImportHandlersTest extends PayrollTestCase
{
    private int $employmentId;

    protected function setUp(): void
    {
        parent::setUp();

        $base = $this->seedPayrollBase(1_004_567);
        $this->employmentId = (int) $base['employment_id'];
    }

    public function test_compensation_template_contract_is_stable(): void
    {
        $handler = app(CompensationImportHandler::class);

        $this->assertSame('compensations', $handler->type());
        $this->assertSame('v1', $handler->schemaVersion());
        $this->assertSame('payroll.compensation.import', $handler->capability());
        $this->assertSame([
            'employee_no' => '员工编号',
            'effective_from' => '生效日期',
            'base_salary' => '基本工资',
            'currency' => '币种',
            'salary_scheme_code' => '薪资方案编码',
            'effective_to' => '失效日期',
        ], $this->headerMap($handler->columns()));

        foreach (['employee_no', 'effective_from', 'base_salary', 'currency'] as $required) {
            $this->assertTrue($this->column($handler->columns(), $required)['required'], "{$required} must be required.");
        }

        foreach (['salary_scheme_code', 'effective_to'] as $optional) {
            $this->assertFalse($this->column($handler->columns(), $optional)['required'], "{$optional} must be optional.");
        }

        $this->assertSame('date', $this->column($handler->columns(), 'effective_from')['type']);
        $this->assertSame('date', $this->column($handler->columns(), 'effective_to')['type']);
    }

    public function test_benefit_template_contract_is_stable(): void
    {
        $handler = app(BenefitImportHandler::class);

        $this->assertSame('benefit_enrollments', $handler->type());
        $this->assertSame('v1', $handler->schemaVersion());
        $this->assertSame('benefit.import', $handler->capability());
        $this->assertSame([
            'employee_no' => '员工编号',
            'plan_code' => '福利方案编码',
            'base_amount' => '缴费基数',
            'effective_from' => '生效日期',
            'effective_to' => '失效日期',
        ], $this->headerMap($handler->columns()));

        foreach (['employee_no', 'plan_code', 'base_amount', 'effective_from'] as $required) {
            $this->assertTrue($this->column($handler->columns(), $required)['required'], "{$required} must be required.");
        }

        $this->assertFalse($this->column($handler->columns(), 'effective_to')['required']);
    }

    public function test_compensation_money_is_converted_without_floats_and_preview_writes_nothing(): void
    {
        $handler = app(CompensationImportHandler::class);
        $context = $this->context();

        $normalized = $handler->normalize([
            'employee_no' => 'E0001',
            'effective_from' => '2026-01-01',
            'base_salary' => '1,234.56',
            'currency' => 'cny',
            'salary_scheme_code' => 'SCHEME-A',
            'effective_to' => '',
        ], $context);

        $this->assertSame($this->employmentId, $normalized['employment_id']);
        $this->assertSame(123_456, $normalized['base_salary_cents']);
        $this->assertIsInt($normalized['base_salary_cents']);
        $this->assertSame('CNY', $normalized['currency']);
        $this->assertSame('2026-01-01', $normalized['effective_from']);
        $this->assertSame('SCHEME-A', $normalized['salary_scheme_code']);
        $this->assertNull($normalized['effective_to']);

        $this->assertSame(0, EmployeeCompensation::query()->count());
        $this->assertSame(0, BenefitEnrollment::query()->count());
    }

    public function test_benefit_money_is_converted_without_floats_and_preview_writes_nothing(): void
    {
        $handler = app(BenefitImportHandler::class);
        $plan = $this->plan('MEDICAL', '2026-01-01', '2026-12-31');

        $normalized = $handler->normalize([
            'employee_no' => 'E0001',
            'plan_code' => ' medical ',
            'base_amount' => '2 345.67',
            'effective_from' => '2026-02-01',
            'effective_to' => '2026-12-31',
        ], $this->context());

        $this->assertSame($this->employmentId, $normalized['employment_id']);
        $this->assertSame((int) $plan->id, $normalized['plan_id']);
        $this->assertSame(234_567, $normalized['base_amount_cents']);
        $this->assertIsInt($normalized['base_amount_cents']);
        $this->assertSame('2026-02-01', $normalized['effective_from']);
        $this->assertSame('2026-12-31', $normalized['effective_to']);

        $this->assertSame(0, EmployeeCompensation::query()->count());
        $this->assertSame(0, BenefitEnrollment::query()->count());
    }

    public function test_compensation_classify_is_read_only_and_commit_uses_the_compensation_service(): void
    {
        $handler = app(CompensationImportHandler::class);
        $normalized = $handler->normalize($this->compensationRow(), $this->context());

        $classified = $handler->classify($normalized, $this->context());

        $this->assertSame('new', $classified['action']);
        $this->assertSame([], $classified['conflicts']);
        $this->assertSame(0, EmployeeCompensation::query()->count());

        $result = $handler->commit($normalized, $this->context());

        $this->assertSame('new', $result['action']);
        $this->assertSame('employee_compensation', $result['entity_type']);
        $this->assertIsInt($result['entity_id']);

        $row = EmployeeCompensation::query()->findOrFail($result['entity_id']);
        $this->assertSame($this->employmentId, (int) $row->employment_id);
        $this->assertSame('2026-01-01', (string) $row->effective_from);
        $this->assertSame(123_456, (int) $row->base_salary_cents);
        $this->assertSame('CNY', (string) $row->currency);
        $this->assertSame('SCHEME-A', (string) $row->salary_scheme_code);
        $this->assertSame(10, (int) $row->created_by);
        $this->assertDatabaseCount('payslips', 0);
        $this->assertDatabaseCount('payroll_runs', 0);
    }

    public function test_benefit_classify_is_read_only_and_commit_uses_the_benefit_service(): void
    {
        $handler = app(BenefitImportHandler::class);
        $plan = $this->plan('MEDICAL', '2026-01-01', null);
        $normalized = $handler->normalize($this->benefitRow('MEDICAL', '2026-02-01'), $this->context());

        $classified = $handler->classify($normalized, $this->context());

        $this->assertSame('new', $classified['action']);
        $this->assertSame([], $classified['conflicts']);
        $this->assertSame(0, BenefitEnrollment::query()->count());

        $result = $handler->commit($normalized, $this->context());

        $this->assertSame('new', $result['action']);
        $this->assertSame('benefit_enrollment', $result['entity_type']);
        $this->assertIsInt($result['entity_id']);

        $row = BenefitEnrollment::query()->findOrFail($result['entity_id']);
        $this->assertSame($this->employmentId, (int) $row->employment_id);
        $this->assertSame((int) $plan->id, (int) $row->plan_id);
        $this->assertSame(234_567, (int) $row->base_amount_cents);
        $this->assertSame('2026-02-01', (string) $row->effective_from);
        $this->assertSame(1, (int) $row->version);
        $this->assertSame(10, (int) $row->created_by);
        $this->assertDatabaseCount('payslips', 0);
        $this->assertDatabaseCount('payroll_runs', 0);
    }

    public function test_compensation_duplicate_and_out_of_order_preview_are_skipped_with_conflicts(): void
    {
        $handler = app(CompensationImportHandler::class);
        $first = $this->compensationRow('2026-03-01');
        $normalizedFirst = $handler->normalize($first, $this->context());
        $handler->commit($normalizedFirst, $this->context());

        $duplicate = $handler->classify($normalizedFirst, $this->context());
        $this->assertSame('skipped', $duplicate['action']);
        $this->assertContains('COMPENSATION_DUPLICATE_EFFECTIVE_DATE', $duplicate['conflicts']);
        $this->assertSame(1, EmployeeCompensation::query()->count());

        $outOfOrder = $handler->classify(
            $handler->normalize($this->compensationRow('2026-02-01'), $this->context()),
            $this->context(),
        );
        $this->assertSame('skipped', $outOfOrder['action']);
        $this->assertContains('COMPENSATION_EFFECTIVE_DATE_OUT_OF_ORDER', $outOfOrder['conflicts']);
        $this->assertSame(1, EmployeeCompensation::query()->count());
    }

    public function test_benefit_duplicate_and_out_of_order_preview_are_skipped_with_conflicts(): void
    {
        $handler = app(BenefitImportHandler::class);
        $this->plan('MEDICAL', '2026-01-01', null);
        $first = $this->benefitRow('MEDICAL', '2026-03-01');
        $normalizedFirst = $handler->normalize($first, $this->context());
        $handler->commit($normalizedFirst, $this->context());

        $duplicate = $handler->classify($normalizedFirst, $this->context());
        $this->assertSame('skipped', $duplicate['action']);
        $this->assertContains('BENEFIT_ENROLLMENT_DUPLICATE_EFFECTIVE_DATE', $duplicate['conflicts']);
        $this->assertSame(1, BenefitEnrollment::query()->count());

        $outOfOrder = $handler->classify(
            $handler->normalize($this->benefitRow('MEDICAL', '2026-02-01'), $this->context()),
            $this->context(),
        );
        $this->assertSame('skipped', $outOfOrder['action']);
        $this->assertContains('BENEFIT_ENROLLMENT_EFFECTIVE_DATE_OUT_OF_ORDER', $outOfOrder['conflicts']);
        $this->assertSame(1, BenefitEnrollment::query()->count());
    }

    public function test_unknown_employee_is_rejected_for_both_handlers(): void
    {
        foreach ([
            [app(CompensationImportHandler::class), $this->compensationRow()],
            [app(BenefitImportHandler::class), $this->benefitRow('UNKNOWN-PLAN', '2026-01-01')],
        ] as [$handler, $row]) {
            $unknown = $row;
            $unknown['employee_no'] = 'E-MISSING';

            try {
                $handler->normalize($unknown, $this->context());
                $this->fail("{$handler->type()} accepted an unknown employee.");
            } catch (ImportRowException $exception) {
                $this->assertSame('EMPLOYEE_NOT_FOUND', $exception->errorCode);
                $this->assertSame('employee_no', $exception->field);
            }
        }
    }

    public function test_unknown_plan_is_rejected_with_a_field_error(): void
    {
        $handler = app(BenefitImportHandler::class);

        try {
            $handler->normalize($this->benefitRow('MISSING', '2026-01-01'), $this->context());
            $this->fail('Benefit import accepted an unknown plan.');
        } catch (ImportRowException $exception) {
            $this->assertSame('BENEFIT_PLAN_NOT_FOUND', $exception->errorCode);
            $this->assertSame('plan_code', $exception->field);
        }
    }

    public function test_benefit_commit_rejects_a_non_iam_principal_instead_of_casting(): void
    {
        $handler = app(BenefitImportHandler::class);
        $this->plan('MEDICAL', '2026-01-01', null);

        $principal = new class implements AuthenticatedPrincipal
        {
            public function userId(): int
            {
                return 10;
            }
        };
        $context = new ImportContext($principal, 99, '2026-11-23', str_repeat('a', 64));

        $normalized = $handler->normalize($this->benefitRow('MEDICAL', '2026-01-01'), $this->context());

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('IAM Principal');

        $handler->commit($normalized, $context);
    }

    public function test_invalid_money_and_non_effective_plan_are_rejected(): void
    {
        $compensation = app(CompensationImportHandler::class);

        try {
            $compensation->normalize([
                'employee_no' => 'E0001',
                'effective_from' => '2026-01-01',
                'base_salary' => '1.234',
                'currency' => 'CNY',
            ], $this->context());
            $this->fail('Three-decimal money was accepted.');
        } catch (ImportRowException $exception) {
            $this->assertSame('INVALID_MONEY', $exception->errorCode);
            $this->assertSame('base_salary', $exception->field);
        }

        $this->plan('MEDICAL', '2026-06-01', null);
        $benefit = app(BenefitImportHandler::class);

        try {
            $benefit->normalize($this->benefitRow('MEDICAL', '2026-01-01'), $this->context());
            $this->fail('A plan outside its effective range was accepted.');
        } catch (ImportRowException $exception) {
            $this->assertSame('BENEFIT_PLAN_NOT_EFFECTIVE', $exception->errorCode);
            $this->assertSame('plan_code', $exception->field);
        }
    }

    public function test_suspended_terminated_and_archived_employments_are_rejected(): void
    {
        foreach (['SUSPENDED', 'TERMINATED'] as $status) {
            $employment = $this->scenario->employment('E-'.$status, 900_000);
            $employment->forceFill(['status' => $status])->save();

            try {
                app(CompensationImportHandler::class)->normalize([
                    'employee_no' => 'E-'.$status,
                    'effective_from' => '2026-01-01',
                    'base_salary' => '9000.00',
                    'currency' => 'CNY',
                ], $this->context());
                $this->fail("Compensation import accepted a {$status} employment.");
            } catch (ImportRowException $exception) {
                $this->assertSame('EMPLOYMENT_NOT_IMPORTABLE', $exception->errorCode);
                $this->assertSame('employee_no', $exception->field);
            }
        }

        $archived = $this->scenario->employment('E-ARCHIVED', 900_000);
        $archived->forceFill(['archived_at' => $this->clock->now(), 'archive_reason' => 'Synthetic archive'])->save();

        try {
            app(CompensationImportHandler::class)->normalize([
                'employee_no' => 'E-ARCHIVED',
                'effective_from' => '2026-01-01',
                'base_salary' => '9000.00',
                'currency' => 'CNY',
            ], $this->context());
            $this->fail('Compensation import accepted an archived employment.');
        } catch (ImportRowException $exception) {
            $this->assertSame('EMPLOYMENT_NOT_IMPORTABLE', $exception->errorCode);
        }
    }

    public function test_effective_range_must_be_after_the_effective_date(): void
    {
        try {
            app(CompensationImportHandler::class)->normalize([
                'employee_no' => 'E0001',
                'effective_from' => '2026-05-01',
                'effective_to' => '2026-05-01',
                'base_salary' => '9000.00',
                'currency' => 'CNY',
            ], $this->context());
            $this->fail('An empty effective range was accepted.');
        } catch (ImportRowException $exception) {
            $this->assertSame('INVALID_EFFECTIVE_RANGE', $exception->errorCode);
            $this->assertSame('effective_to', $exception->field);
        }

        $this->plan('MEDICAL', '2026-01-01', null);

        try {
            app(BenefitImportHandler::class)->normalize([
                'employee_no' => 'E0001',
                'plan_code' => 'MEDICAL',
                'base_amount' => '1000.00',
                'effective_from' => '2026-05-01',
                'effective_to' => '2026-05-01',
            ], $this->context());
            $this->fail('An empty benefit effective range was accepted.');
        } catch (ImportRowException $exception) {
            $this->assertSame('INVALID_EFFECTIVE_RANGE', $exception->errorCode);
            $this->assertSame('effective_to', $exception->field);
        }
    }

    public function test_external_key_is_stable_and_source_tables_are_unchanged_by_preview(): void
    {
        $compensation = app(CompensationImportHandler::class);
        $benefit = app(BenefitImportHandler::class);
        $this->plan('MEDICAL', '2026-01-01', null);

        $this->assertSame('E0001|2026-01-01', $compensation->externalKey([
            'employee_no' => 'E0001',
            'effective_from' => '2026-01-01',
        ]));
        $this->assertSame('E0001|MEDICAL|2026-02-01', $benefit->externalKey([
            'employee_no' => 'E0001',
            'plan_code' => 'MEDICAL',
            'effective_from' => '2026-02-01',
        ]));

        $before = [
            'compensations' => EmployeeCompensation::query()->count(),
            'enrollments' => BenefitEnrollment::query()->count(),
            'payslips' => Schema::hasTable('payslips') ? (int) \DB::table('payslips')->count() : 0,
            'payroll_runs' => Schema::hasTable('payroll_runs') ? (int) \DB::table('payroll_runs')->count() : 0,
        ];

        $compensation->classify($compensation->normalize($this->compensationRow(), $this->context()), $this->context());
        $benefit->classify($benefit->normalize($this->benefitRow('MEDICAL', '2026-02-01'), $this->context()), $this->context());

        $this->assertSame($before['compensations'], EmployeeCompensation::query()->count());
        $this->assertSame($before['enrollments'], BenefitEnrollment::query()->count());
        $this->assertSame($before['payslips'], (int) \DB::table('payslips')->count());
        $this->assertSame($before['payroll_runs'], (int) \DB::table('payroll_runs')->count());
    }

    private function context(): ImportContext
    {
        return new ImportContext(
            principal: $this->app->make(Principal::class),
            jobId: 42,
            businessDate: '2026-11-23',
            scopeHash: str_repeat('b', 64),
        );
    }

    /**
     * @return array<string, mixed>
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
     * @return array<string, mixed>
     */
    private function benefitRow(string $planCode, string $effectiveFrom): array
    {
        return [
            'employee_no' => 'E0001',
            'plan_code' => $planCode,
            'base_amount' => '2345.67',
            'effective_from' => $effectiveFrom,
            'effective_to' => '',
        ];
    }

    private function plan(string $code, string $from, ?string $to): BenefitPlan
    {
        return BenefitPlan::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'employer_rate' => '0.160000',
            'employee_rate' => '0.080000',
            'effective_from' => $from,
            'effective_to' => $to,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }

    /**
     * @param  list<array{key:string, header:string, required:bool, type:string, description:string}>  $columns
     * @return array<string, string>
     */
    private function headerMap(array $columns): array
    {
        $map = [];

        foreach ($columns as $column) {
            $map[(string) $column['key']] = (string) $column['header'];
        }

        return $map;
    }

    /**
     * @param  list<array{key:string, header:string, required:bool, type:string, description:string}>  $columns
     * @return array{key:string, header:string, required:bool, type:string, description:string}
     */
    private function column(array $columns, string $key): array
    {
        foreach ($columns as $column) {
            if ($column['key'] === $key) {
                return $column;
            }
        }

        $this->fail("Column {$key} is missing.");
    }
}
