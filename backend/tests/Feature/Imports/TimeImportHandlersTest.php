<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Imports\LeaveOpeningImportHandler;
use App\Modules\Time\Imports\PunchImportHandler;
use App\Modules\Time\Models\LeaveAccount;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Models\PunchRecord;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

/**
 * V2.5 Time import handlers.
 *
 * These tests instantiate the real handlers and real Time services. The only
 * seam is the authenticated principal in ImportContext, because an import job
 * never accepts an actor id from the uploaded file.
 */
final class TimeImportHandlersTest extends PeopleTestCase
{
    private PunchImportHandler $punches;

    private LeaveOpeningImportHandler $leaveOpenings;

    private ImportContext $context;

    protected function setUp(): void
    {
        parent::setUp();

        $this->punches = app(PunchImportHandler::class);
        $this->leaveOpenings = app(LeaveOpeningImportHandler::class);

        $this->context = new ImportContext(
            principal: new TestPrincipal(userId: 901, employmentId: null),
            jobId: 77,
            businessDate: '2026-11-29',
            scopeHash: 'test-scope',
        );
    }

    public function test_punch_template_metadata_is_versioned_and_has_stable_keys(): void
    {
        $this->assertSame('punches', $this->punches->type());
        $this->assertSame('打卡原始记录', $this->punches->label());
        $this->assertSame('time.attendance.import', $this->punches->capability());
        $this->assertSame('v1', $this->punches->schemaVersion());

        $columns = $this->punches->columns();
        $this->assertSame(
            ['employee_no', 'punched_at', 'device_id', 'source', 'source_key', 'reason'],
            array_column($columns, 'key'),
        );
        $this->assertSame(
            ['员工编号', '打卡时间', '设备编号', '来源', '原始打卡键', '原因'],
            array_column($columns, 'header'),
        );
        $this->assertSame(
            [true, true, false, false, false, false],
            array_column($columns, 'required'),
        );
        $this->assertSame(
            ['DEVICE', 'MANUAL', 'IMPORT'],
            $columns[3]['dictionary'] ?? null,
        );
    }

    public function test_leave_opening_template_metadata_is_versioned_and_has_stable_keys(): void
    {
        $this->assertSame('leave_openings', $this->leaveOpenings->type());
        $this->assertSame('假期期初余额', $this->leaveOpenings->label());
        $this->assertSame('time.leave.import', $this->leaveOpenings->capability());
        $this->assertSame('v1', $this->leaveOpenings->schemaVersion());

        $columns = $this->leaveOpenings->columns();
        $this->assertSame(
            ['employee_no', 'leave_type_code', 'opening_minutes', 'effective_on', 'reason'],
            array_column($columns, 'key'),
        );
        $this->assertSame(
            ['员工编号', '假期类型编码', '期初分钟数', '生效日期', '原因'],
            array_column($columns, 'header'),
        );
        $this->assertSame(
            [true, true, true, true, false],
            array_column($columns, 'required'),
        );
    }

    public function test_punch_normalize_and_classify_perform_zero_business_writes(): void
    {
        $employment = $this->employee('0007', 'Synthetic Punch Employee');
        $row = [
            'employee_no' => '0007',
            'punched_at' => '2026-11-28 09:01:02',
            'device_id' => 'D-07',
            'source' => 'DEVICE',
        ];

        $normalized = $this->punches->normalize($row, $this->context);
        $classified = $this->punches->classify($normalized, $this->context);

        $this->assertSame((int) $employment->id, $normalized['employment_id']);
        $this->assertSame('2026-11-28T01:01:02Z', $normalized['punched_at_utc']);
        $this->assertSame('+08:00', $normalized['source_local_offset']);
        $this->assertSame('DEVICE', $normalized['source']);
        $this->assertSame('new', $classified['action']);
        $this->assertSame(0, PunchRecord::query()->count());
    }

    public function test_punch_commit_creates_real_utc_record_and_deterministic_dedup_key(): void
    {
        $this->employee('0007', 'Synthetic Punch Employee');
        $row = [
            'employee_no' => '0007',
            'punched_at' => '2026-11-28 09:01:02',
            'device_id' => 'D-07',
            'source' => 'IMPORT',
        ];

        $normalized = $this->punches->normalize($row, $this->context);
        $first = $this->punches->commit($normalized, $this->context);
        $second = $this->punches->commit($normalized, $this->context);

        $this->assertSame('punch_record', $first['entity_type']);
        $this->assertSame($first['entity_id'], $second['entity_id']);
        $this->assertSame(1, PunchRecord::query()->count());

        $record = PunchRecord::query()->firstOrFail();
        $this->assertSame('2026-11-28 01:01:02', $record->punched_at_utc->format('Y-m-d H:i:s'));
        $this->assertSame('+08:00', $record->source_local_offset);
        $this->assertSame('IMPORT', $record->source);
        $this->assertSame('D-07', $record->device_id);
        $this->assertSame(
            hash('sha256', '0007|2026-11-28 09:01:02|D-07|IMPORT'),
            $record->raw_payload_hash,
        );
    }

    public function test_punch_handler_uses_configured_timezone_when_no_company_calendar_exists(): void
    {
        config()->set('hrms.default_timezone', 'Asia/Tokyo');
        $this->employee('0008', 'Synthetic Timezone Employee');

        $normalized = $this->punches->normalize([
            'employee_no' => '0008',
            'punched_at' => '2026-11-28 09:00:00',
        ], $this->context);

        $this->assertSame('2026-11-28T00:00:00Z', $normalized['punched_at_utc']);
        $this->assertSame('+09:00', $normalized['source_local_offset']);
        $this->assertSame('IMPORT', $normalized['source']);
    }

    public function test_punch_normalize_rejects_unknown_employee(): void
    {
        $this->assertImportError(
            'EMPLOYEE_NOT_FOUND',
            'employee_no',
            fn (): array => $this->punches->normalize([
                'employee_no' => '9999',
                'punched_at' => '2026-11-28 09:00:00',
            ], $this->context),
        );
        $this->assertSame(0, PunchRecord::query()->count());
    }

    public function test_punch_normalize_rejects_inactive_or_archived_employment(): void
    {
        $this->employee('0011', 'Synthetic Suspended Employee', ['status' => 'SUSPENDED']);
        $this->employee('0012', 'Synthetic Archived Employee', [
            'archived_at' => $this->clock->now(),
        ]);

        foreach (['0011', '0012'] as $employeeNo) {
            $this->assertImportError(
                'EMPLOYMENT_NOT_ACTIVE',
                'employee_no',
                fn (): array => $this->punches->normalize([
                    'employee_no' => $employeeNo,
                    'punched_at' => '2026-11-28 09:00:00',
                ], $this->context),
            );
        }

        $this->assertSame(0, PunchRecord::query()->count());
    }

    public function test_punch_normalize_rejects_invalid_local_datetime_and_source(): void
    {
        $this->employee('0007', 'Synthetic Punch Employee');

        $this->assertImportError('INVALID_DATETIME', 'punched_at', fn (): array => $this->punches->normalize([
            'employee_no' => '0007',
            'punched_at' => '2026-02-30 09:00:00',
        ], $this->context));

        $this->assertImportError('INVALID_DATETIME', 'punched_at', fn (): array => $this->punches->normalize([
            'employee_no' => '0007',
            'punched_at' => '2026-11-28T09:00:00+08:00',
        ], $this->context));

        $this->assertImportError('INVALID_ENUM', 'source', fn (): array => $this->punches->normalize([
            'employee_no' => '0007',
            'punched_at' => '2026-11-28 09:00:00',
            'source' => 'IMPORTED',
        ], $this->context));
    }

    public function test_punch_batch_validation_detects_duplicate_source_keys(): void
    {
        $this->employee('0007', 'Synthetic Punch Employee');
        $first = $this->punches->normalize([
            'employee_no' => '0007',
            'punched_at' => '2026-11-28 09:00:00',
            'device_id' => 'D-1',
            'source' => 'DEVICE',
        ], $this->context);
        $second = $this->punches->normalize([
            'employee_no' => '0007',
            'punched_at' => '2026-11-28 09:00:00',
            'device_id' => 'D-1',
            'source' => 'DEVICE',
        ], $this->context);

        $errors = $this->punches->validateBatch([
            ['source_row' => 2, 'normalized' => $first, 'error' => null],
            ['source_row' => 5, 'normalized' => $second, 'error' => null],
        ], $this->context);

        $this->assertArrayHasKey(5, $errors);
        $this->assertSame('punched_at', $errors[5]['field']);
        $this->assertStringContainsString('第 2 行', $errors[5]['message']);
        $this->assertSame(0, PunchRecord::query()->count());
    }

    public function test_leave_opening_normalize_and_classify_perform_zero_business_writes(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => '年假',
            'is_statutory' => false,
            'is_annual' => false,
            'unit' => 'MINUTE',
            'status' => 'ACTIVE',
            'requires_attachment' => false,
            'allow_negative' => false,
            'version' => 1,
        ]);

        $normalized = $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context);
        $classified = $this->leaveOpenings->classify($normalized, $this->context);

        $this->assertSame('ANNUAL', $normalized['leave_type_code']);
        $this->assertSame(2400, $normalized['opening_minutes']);
        $this->assertSame('new', $classified['action']);
        $this->assertSame(0, LeaveAccount::query()->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    public function test_leave_opening_commit_creates_account_and_real_ledger_grant(): void
    {
        $employment = $this->employee('0007', 'Synthetic Leave Employee');
        $type = $this->leaveType();
        $this->bindOpenPayrollPeriods();

        $normalized = $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context);
        $first = $this->leaveOpenings->commit($normalized, $this->context);
        $second = $this->leaveOpenings->commit($normalized, $this->context);

        $this->assertSame('leave_ledger_entry', $first['entity_type']);
        $this->assertSame($first['entity_id'], $second['entity_id']);

        $account = LeaveAccount::query()
            ->where('employment_id', $employment->id)
            ->where('leave_type_id', $type->id)
            ->firstOrFail();
        $this->assertSame('2026-11-29', \Carbon\CarbonImmutable::parse((string) $account->opened_on)->format('Y-m-d'));

        $entry = LeaveLedgerEntry::query()->firstOrFail();
        $this->assertSame(1, LeaveLedgerEntry::query()->count());
        $this->assertSame($employment->id, $entry->employment_id);
        $this->assertSame($type->id, $entry->leave_type_id);
        $this->assertSame('GRANT', $entry->account);
        $this->assertSame(2400, $entry->quantity_minutes);
        $this->assertSame('IMPORT', $entry->source_type);
        $this->assertSame('import:77:0007:ANNUAL', $entry->source_id);
        $this->assertSame('2026-11-29', \Carbon\CarbonImmutable::parse((string) $entry->business_date)->format('Y-m-d'));
        $this->assertSame('2026-10-01', \Carbon\CarbonImmutable::parse((string) $entry->effective_on)->format('Y-m-d'));
        $this->assertSame('期初导入', $entry->reason);
        $this->assertSame((int) $entry->id, $first['entity_id']);
    }

    public function test_leave_opening_commit_uses_context_business_date_and_row_effective_date(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        $this->leaveType();
        $this->bindOpenPayrollPeriods();

        $row = $this->leaveOpeningRow();
        $row['effective_on'] = '2026-10-15';
        $row['reason'] = '历史余额迁移';
        $normalized = $this->leaveOpenings->normalize($row, $this->context);
        $this->leaveOpenings->commit($normalized, $this->context);

        $entry = LeaveLedgerEntry::query()->firstOrFail();
        $this->assertSame('2026-11-29', \Carbon\CarbonImmutable::parse((string) $entry->business_date)->format('Y-m-d'));
        $this->assertSame('2026-10-15', \Carbon\CarbonImmutable::parse((string) $entry->effective_on)->format('Y-m-d'));
        $this->assertSame('历史余额迁移', $entry->reason);
    }

    public function test_leave_opening_rejects_unknown_leave_type(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');

        $this->assertImportError(
            'LEAVE_TYPE_NOT_FOUND',
            'leave_type_code',
            fn (): array => $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context),
        );
        $this->assertSame(0, LeaveAccount::query()->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    public function test_leave_opening_rejects_inactive_leave_type(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => '年假',
            'is_statutory' => false,
            'is_annual' => false,
            'unit' => 'MINUTE',
            'status' => 'INACTIVE',
            'requires_attachment' => false,
            'allow_negative' => false,
            'version' => 1,
        ]);

        $this->assertImportError(
            'LEAVE_TYPE_INACTIVE',
            'leave_type_code',
            fn (): array => $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context),
        );
    }

    public function test_leave_opening_rejects_non_positive_and_non_integer_minutes(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        $this->leaveType();

        foreach (['0' => 'OUT_OF_RANGE', '-30' => 'INVALID_INTEGER', '1.5' => 'INVALID_INTEGER', 'abc' => 'INVALID_INTEGER'] as $value => $code) {
            $row = $this->leaveOpeningRow();
            $row['opening_minutes'] = $value;

            $this->assertImportError(
                $code,
                'opening_minutes',
                fn (): array => $this->leaveOpenings->normalize($row, $this->context),
            );
        }

        $this->assertSame(0, LeaveAccount::query()->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    public function test_leave_opening_rejects_invalid_date_and_unknown_employee(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        $this->leaveType();

        $invalidDate = $this->leaveOpeningRow();
        $invalidDate['effective_on'] = '2026-02-30';
        $this->assertImportError(
            'INVALID_DATE',
            'effective_on',
            fn (): array => $this->leaveOpenings->normalize($invalidDate, $this->context),
        );

        $unknown = $this->leaveOpeningRow();
        $unknown['employee_no'] = '9999';
        $this->assertImportError(
            'EMPLOYEE_NOT_FOUND',
            'employee_no',
            fn (): array => $this->leaveOpenings->normalize($unknown, $this->context),
        );

        $this->assertSame(0, LeaveAccount::query()->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    public function test_leave_opening_requires_an_active_employment_on_the_effective_date(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee', [
            'valid_from' => '2026-11-01',
            'valid_to' => '9999-12-31',
        ]);
        $this->leaveType();

        $this->assertImportError(
            'EMPLOYMENT_NOT_ACTIVE',
            'effective_on',
            fn (): array => $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context),
        );
    }

    public function test_leave_opening_batch_validation_detects_duplicate_employee_and_type(): void
    {
        $this->employee('0007', 'Synthetic Leave Employee');
        $this->leaveType();
        $normalized = $this->leaveOpenings->normalize($this->leaveOpeningRow(), $this->context);

        $errors = $this->leaveOpenings->validateBatch([
            ['source_row' => 2, 'normalized' => $normalized, 'error' => null],
            ['source_row' => 3, 'normalized' => $normalized, 'error' => null],
        ], $this->context);

        $this->assertArrayHasKey(3, $errors);
        $this->assertSame('leave_type_code', $errors[3]['field']);
        $this->assertStringContainsString('第 2 行', $errors[3]['message']);
        $this->assertSame(0, LeaveAccount::query()->count());
        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function employee(string $employeeNo, string $name, array $overrides = []): \App\Modules\People\Models\Employment
    {
        $scenario = $this->scenario();
        $person = $scenario->person(['legal_name' => $name]);
        $employment = $scenario->employment($person, $employeeNo, $overrides);
        $org = $scenario->orgUnit('ORG-'.$employeeNo);
        $scenario->assignment($employment, $org);

        return $employment;
    }

    private function leaveType(): LeaveType
    {
        return LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => '年假',
            'is_statutory' => false,
            'is_annual' => false,
            'unit' => 'MINUTE',
            'status' => 'ACTIVE',
            'requires_attachment' => false,
            'allow_negative' => false,
            'version' => 1,
        ]);
    }

    /**
     * @return array<string, string>
     */
    private function leaveOpeningRow(): array
    {
        return [
            'employee_no' => '0007',
            'leave_type_code' => 'annual',
            'opening_minutes' => '2400',
            'effective_on' => '2026-10-01',
            'reason' => '期初导入',
        ];
    }

    private function bindOpenPayrollPeriods(): void
    {
        $this->app->instance(
            \App\Modules\Time\Contracts\PayrollPeriodLockReader::class,
            new class implements \App\Modules\Time\Contracts\PayrollPeriodLockReader
            {
                public function isFrozen(int $employmentId, string $period): bool
                {
                    return false;
                }
            },
        );
    }

    /**
     * @param  callable(): array<string, mixed>  $operation
     */
    private function assertImportError(string $code, string $field, callable $operation): void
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
